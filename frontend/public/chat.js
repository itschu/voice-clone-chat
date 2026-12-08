// Chat page
// Exposes window.chatPage = { init }

// Module-level state variables
let chatVoices = [];
let conversations = [];
let activeConversationId = null;
let isRecording = false;
let mediaRecorder = null;
let audioChunks = [];
let turnQueue = [];
let isProcessingTurn = false;
let navigationToken = 0; // For context-staleness guard
let openrouterActive = false;
let openRouterModels = [];
let activeLlmModel = null;
let preferredLlmModel = null;
let activeLanguage = null;
let defaultLanguage = 'en';
let chatInitialised = false;

// Utility to escape HTML
function escapeHtml(text) {
	const div = document.createElement('div');
	div.textContent = text;
	return div.innerHTML;
}

// Helper function to render AI content with "No response" handling
function renderAiContent(content) {
	if (!content || content === 'No response') {
		return '<span class="no-response">No response</span>';
	}
	return escapeHtml(content);
}

// Show a toast message
function showToast(message, duration = 4000) {
	const toast = document.getElementById('toast');
	if (toast) {
		toast.textContent = message;
		toast.classList.remove('hidden');

		setTimeout(() => {
			toast.classList.add('hidden');
		}, duration);
	}
}

// Create a system event bubble
function createSystemEventBubble(evt) {
	const bubble = document.createElement('div');
	const languageNames = { en: 'English', fr: 'French', es: 'Spanish', de: 'German', ar: 'Arabic', ja: 'Japanese' };

	if (evt.type === 'voiceSwitch') {
		bubble.className = evt.subtype === 'recovery' ? 'system-event recovery' : 'system-event';
		if (evt.subtype === 'recovery') {
			bubble.textContent = `⚠️ Previous voice unavailable; switched to ${evt.toVoiceName}.`;
		} else {
			bubble.textContent = `🎙️ Voice switched to ${evt.toVoiceName}`;
		}
	} else if (evt.type === 'languageSwitch') {
		bubble.className = 'system-event';
		if (evt.subtype === 'switch') {
			bubble.textContent = `🌐 Language switched to ${languageNames[evt.toLanguage] || evt.toLanguage}`;
		} else if (evt.subtype === 'lowConfidence') {
			bubble.textContent = `🌐 Language unchanged (low confidence detection)`;
		}
	} else if (evt.type === 'llmSwitch') {
		if (evt.subtype === 'switch') {
			bubble.className = 'system-event';
			bubble.textContent = `🤖 LLM switched to ${getModelFriendlyName(evt.model)}`;
		} else if (evt.subtype === 'fallback') {
			bubble.className = 'system-event recovery';
			bubble.textContent = `⚠️ Model unavailable — switched to ${getModelFriendlyName(evt.model) || 'default'}`;
		}
	}

	return bubble;
}

// Helper function to get friendly model name
function getModelFriendlyName(modelId) {
	if (!modelId) return 'Default';
	const model = openRouterModels.find((m) => m.id === modelId);
	return model ? model.name : 'Default';
}

// Language names mapping for display
const languageNames = {
	en: 'English',
	fr: 'French',
	es: 'Spanish',
	de: 'German',
	ar: 'Arabic',
	ja: 'Japanese',
	zh: 'Chinese',
	ru: 'Russian',
	pt: 'Portuguese',
	it: 'Italian',
	ko: 'Korean',
	nl: 'Dutch',
	sv: 'Swedish',
	da: 'Danish',
	no: 'Norwegian',
	fi: 'Finnish',
	pl: 'Polish',
	tr: 'Turkish',
	he: 'Hebrew',
	hi: 'Hindi',
	th: 'Thai',
	vi: 'Vietnamese',
	id: 'Indonesian',
	ms: 'Malay',
	uk: 'Ukrainian',
	cs: 'Czech',
	hu: 'Hungarian',
};

// Update LLM pill display
function updateLlmPill() {
	const wrapper = document.getElementById('llm-pill-wrapper');
	const pill = document.getElementById('llm-pill');
	const label = document.getElementById('llm-pill-label');

	if (!openrouterActive) {
		wrapper.classList.add('hidden');
		return;
	}

	wrapper.classList.remove('hidden');
	const effectiveModel = activeLlmModel ?? preferredLlmModel;
	label.textContent = getModelFriendlyName(effectiveModel);
}

// Update language pill display
function updateLanguagePill(languageCode) {
	const wrapper = document.getElementById('language-pill-wrapper');
	const label = document.getElementById('language-pill-label');

	if (!languageCode) {
		wrapper.classList.add('hidden');
		return;
	}

	wrapper.classList.remove('hidden');
	label.textContent = languageNames[languageCode] || languageCode;
}

// Toggle LLM dropdown
function toggleLlmDropdown() {
	const dropdown = document.getElementById('llm-dropdown');
	const pill = document.getElementById('llm-pill');

	if (dropdown.classList.contains('hidden')) {
		// Show dropdown
		dropdown.innerHTML = '';
		openRouterModels.forEach((model) => {
			const item = document.createElement('div');
			item.className = 'llm-dropdown-item';
			item.dataset.modelId = model.id;
			item.textContent = model.name;
			if (model.id === activeLlmModel) {
				item.classList.add('active');
			}
			item.addEventListener('click', () => handleLlmModelSelect(model.id));
			dropdown.appendChild(item);
		});
		dropdown.classList.remove('hidden');

		// Close on outside click
		document.addEventListener('click', closeLlmDropdownOnOutsideClick, { capture: true });
	} else {
		// Hide dropdown
		dropdown.classList.add('hidden');
		document.removeEventListener('click', closeLlmDropdownOnOutsideClick, { capture: true });
	}
}

// Close dropdown on outside click
function closeLlmDropdownOnOutsideClick(event) {
	const dropdown = document.getElementById('llm-dropdown');
	const pill = document.getElementById('llm-pill');
	const wrapper = document.getElementById('llm-pill-wrapper');

	if (!pill.contains(event.target) && !dropdown.contains(event.target) && !wrapper.contains(event.target)) {
		dropdown.classList.add('hidden');
		document.removeEventListener('click', closeLlmDropdownOnOutsideClick, { capture: true });
	}
}

// Handle LLM model selection
async function handleLlmModelSelect(modelId) {
	const dropdown = document.getElementById('llm-dropdown');
	dropdown.classList.add('hidden');
	document.removeEventListener('click', closeLlmDropdownOnOutsideClick, { capture: true });

	try {
		const response = await fetch(apiUrl(`/api/conversations/${activeConversationId}`), {
			method: 'PATCH',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ activeLlmModel: modelId }),
		});

		if (!response.ok) throw new Error('Failed to switch model');

		const result = await response.json();

		// Update active model
		activeLlmModel = modelId;
		updateLlmPill();

		// Extract and render the llmSwitch event from the returned conversation messages
		const llmSwitchEvent = result.messages[result.messages.length - 1];
		if (llmSwitchEvent && llmSwitchEvent.type === 'llmSwitch' && llmSwitchEvent.subtype === 'switch') {
			const chatMessages = document.getElementById('chat-messages');
			const systemBubble = createSystemEventBubble(llmSwitchEvent);
			chatMessages.appendChild(systemBubble);
			chatMessages.scrollTop = chatMessages.scrollHeight;
		}
	} catch (error) {
		console.error('Error switching model:', error);
		showToast('Failed to switch model.');
	}
}

// Initialize the chat page
function init() {
	if (chatInitialised === true) {
		renderConvList();
		return;
	}
	// Set the HTML content for the chat page
	const chatView = document.getElementById('view-chat');
	chatView.innerHTML = `
    <div class="chat-layout">
      <!-- Sidebar -->
      <div class="sidebar">
        <div class="sidebar-header">
          <h1>VoiceRA</h1>
          <button id="new-chat-btn" class="btn btn-primary">+ New Chat</button>
        </div>
        <div class="conv-list" id="conv-list"></div>
        <div class="nav-links">
          <a href="#/voices" class="nav-link">Manage Voices</a>
          <a href="#/chat" class="nav-link active">Chat</a>
          <a href="#/settings" class="nav-link">Settings</a>
        </div>
      </div>

      <div class="sidebar-overlay" id="sidebar-overlay"></div>

      <!-- Chat Area -->
      <div class="chat-area">
        <div class="chat-toolbar">
          <button id="menu-btn" class="menu-btn">☰</button>
          <div class="toolbar-row">
            <label>Speaking as:</label>
            <select id="voice-select" disabled>
              <option value="">Select a voice...</option>
            </select>
            <div id="language-pill-wrapper" class="toolbar-divider hidden">
              <div class="toolbar-divider-line"></div>
              <div id="language-pill" class="language-pill">🌐 <span id="language-pill-label">English</span></div>
            </div>
            <div id="llm-pill-wrapper" class="toolbar-divider hidden">
              <div class="toolbar-divider-line"></div>
              <div id="llm-pill" class="llm-pill">🤖 <span id="llm-pill-label">Default</span> ▾</div>
            </div>
          </div>
          <div id="llm-dropdown" class="llm-dropdown hidden"></div>
        </div>
        <div id="chat-messages" class="chat-messages">
          <div class="chat-empty">
            <div class="empty-icon">💬</div>
            <p>Select a voice to begin.</p>
          </div>
        </div>
        <div class="chat-input-bar">
          <div class="input-row">
            <input type="text" id="text-input" class="text-input" placeholder="Type your message..." disabled>
            <button id="send-btn" class="send-btn" disabled>Send</button>
            <button id="mic-btn" class="mic-btn" disabled>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"></path>
                <path d="M19 10v2a7 7 0 0 1-14 0v-2"></path>
                <line x1="12" y1="19" x2="12" y2="23"></line>
                <line x1="8" y1="23" x2="16" y2="23"></line>
              </svg>
            </button>
          </div>
          <div id="status-label" class="status-label">Select a voice to begin.</div>
        </div>
      </div>
    </div>

    <!-- Toast -->
    <div id="toast" class="toast hidden"></div>
  `;

	// Fetch initial data
	fetchInitialData();

	// Attach event listeners
	document.getElementById('new-chat-btn').addEventListener('click', handleNewChat);
	document.getElementById('voice-select').addEventListener('change', handleVoiceSelect);
	document.getElementById('mic-btn').addEventListener('click', handleMicClick);
	document.getElementById('send-btn').addEventListener('click', handleSendText);
	document.getElementById('text-input').addEventListener('keypress', (e) => {
		if (e.key === 'Enter') {
			handleSendText();
		}
	});

	// Mobile sidebar toggle
	document.getElementById('menu-btn').addEventListener('click', () => {
		const sidebar = document.querySelector('.sidebar');
		const overlay = document.getElementById('sidebar-overlay');
		if (sidebar && overlay) {
			sidebar.classList.add('open');
			overlay.classList.add('visible');
		}
	});

	document.getElementById('sidebar-overlay').addEventListener('click', () => {
		const sidebar = document.querySelector('.sidebar');
		const overlay = document.getElementById('sidebar-overlay');
		if (sidebar && overlay) {
			sidebar.classList.remove('open');
			overlay.classList.remove('visible');
		}
	});

	chatInitialised = true;
}

// Fetch initial data (voices and conversations)
async function fetchInitialData() {
	try {
		// Fetch voices
		const voicesResponse = await fetch(apiUrl('/api/voices'));
		if (!voicesResponse.ok) throw new Error('Failed to fetch voices');
		chatVoices = await voicesResponse.json();

		// Populate voice select dropdown
		const voiceSelect = document.getElementById('voice-select');
		voiceSelect.innerHTML = '<option value="">Select a voice...</option>';
		chatVoices.forEach((voice) => {
			const option = document.createElement('option');
			option.value = voice.id;
			option.textContent = voice.name;
			voiceSelect.appendChild(option);
		});

		// Fetch conversations
		const convResponse = await fetch(apiUrl('/api/conversations'));
		if (!convResponse.ok) throw new Error('Failed to fetch conversations');
		conversations = await convResponse.json();

		// Fetch settings
		const settingsResponse = await fetch(apiUrl('/api/settings'));
		if (!settingsResponse.ok) throw new Error('Failed to fetch settings');
		const settingsData = await settingsResponse.json();
		openrouterActive = settingsData.openrouterActive;
		preferredLlmModel = settingsData.settings.preferredLlmModel;
		defaultLanguage = settingsData.settings.defaultLanguage || 'en';

		// Fetch OpenRouter models
		const modelsResponse = await fetch(apiUrl('/api/settings/openrouter-models'));
		if (!modelsResponse.ok) throw new Error('Failed to fetch models');
		openRouterModels = await modelsResponse.json();

		// Render conversation list
		renderConvList();

		// Update LLM pill
		updateLlmPill();

		// Attach LLM pill click handler
		document.getElementById('llm-pill').addEventListener('click', toggleLlmDropdown);
	} catch (error) {
		console.error('Error fetching initial data:', error);
		showToast('Failed to load data. Please refresh the page.');
	}
}

// Render the conversation list
function renderConvList() {
	const convList = document.getElementById('conv-list');
	convList.innerHTML = '';

	conversations.forEach((conv) => {
		const convItem = document.createElement('div');
		convItem.className = 'conv-item';
		convItem.dataset.id = conv.id;

		// Find voice name
		const voice = chatVoices.find((v) => v.id === conv.voiceId);
		const voiceName = voice ? voice.name : 'Unknown Voice';

		convItem.innerHTML = `
      <div class="conv-item-content">
        <div class="conv-title">${escapeHtml(conv.title || 'New Conversation')}</div>
        <div class="conv-voice">${escapeHtml(voiceName)}</div>
      </div>
      <button class="conv-delete-btn" title="Delete conversation">×</button>
    `;

		// Mark as active if this is the active conversation
		if (conv.id === activeConversationId) {
			convItem.classList.add('active');
		}

		convItem.addEventListener('click', () => {
			loadConversation(conv.id);

			// Close sidebar on mobile
			const sidebar = document.querySelector('.sidebar');
			const overlay = document.getElementById('sidebar-overlay');
			if (sidebar && overlay) {
				sidebar.classList.remove('open');
				overlay.classList.remove('visible');
			}
		});

		// Add event listener for delete button
		const deleteBtn = convItem.querySelector('.conv-delete-btn');
		deleteBtn.addEventListener('click', (event) => {
			event.stopPropagation();
			deleteConversation(conv.id);
		});
		convList.appendChild(convItem);
	});
}

// Delete a conversation
async function deleteConversation(id) {
	try {
		const response = await fetch(apiUrl(`/api/conversations/${id}`), {
			method: 'DELETE',
		});

		if (!response.ok) {
			throw new Error('Failed to delete conversation');
		}

		// Remove the conversation from the conversations array
		conversations = conversations.filter(c => c.id !== id);

		// Re-render the conversation list
		renderConvList();

		// If this was the active conversation, reset the UI
		if (id === activeConversationId) {
			activeConversationId = null;
			activeLlmModel = null;
			activeLanguage = null;
			updateLanguagePill(null);

			// Clear chat messages and show empty state
			const chatMessages = document.getElementById('chat-messages');
			chatMessages.innerHTML = `
				<div class="chat-empty">
					<div class="empty-icon">💬</div>
					<p>Select a voice to begin.</p>
				</div>
			`;

			// Disable mic button, text input, and send button
			document.getElementById('mic-btn').disabled = true;
			document.getElementById('text-input').disabled = true;
			document.getElementById('send-btn').disabled = true;

			// Reset voice select value and enable it
			const voiceSelect = document.getElementById('voice-select');
			voiceSelect.value = '';
			voiceSelect.disabled = false;

			// Update status label
			document.getElementById('status-label').textContent = 'Select a voice to begin.';

			// Update LLM pill
			updateLlmPill();
		}
	} catch (error) {
		console.error('Error deleting conversation:', error);
		showToast('Failed to delete conversation.');
	}
}

// Handle new chat button click
function handleNewChat() {
	turnQueue = [];
	navigationToken++; // Increment navigation token

	activeConversationId = null;

	// Reset LLM model for new chat
	activeLlmModel = null;
	updateLlmPill();

	// Reset language for new chat
	activeLanguage = null;
	updateLanguagePill(null);

	// Clear chat messages and show empty state
	const chatMessages = document.getElementById('chat-messages');
	chatMessages.innerHTML = `
    <div class="chat-empty">
      <div class="empty-icon">💬</div>
      <p>Select a voice to begin.</p>
    </div>
  `;

	// Enable voice select and reset its value
	const voiceSelect = document.getElementById('voice-select');
	voiceSelect.value = '';
	voiceSelect.disabled = false;

	// Update status label
	document.getElementById('status-label').textContent = 'Select a voice to begin.';

	// Disable mic button, text input, and send button
	document.getElementById('mic-btn').disabled = true;
	document.getElementById('text-input').disabled = true;
	document.getElementById('send-btn').disabled = true;

	// Remove active class from all conversation items
	document.querySelectorAll('.conv-item').forEach((item) => {
		item.classList.remove('active');
	});
}

// Handle voice selection
async function handleVoiceSelect() {
	const voiceSelect = document.getElementById('voice-select');
	const voiceId = voiceSelect.value;

	if (!voiceId) return;

	try {
		// Create a new conversation
		const response = await fetch(apiUrl('/api/conversations'), {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
			},
			body: JSON.stringify({ voiceId }),
		});

		if (!response.ok) {
			const errorData = await response.json();
			throw new Error(errorData.error || 'Failed to create conversation');
		}

		const newConversation = await response.json();

		// Set as active conversation
		activeConversationId = newConversation.id;

		// Reset LLM model for new conversation
		activeLlmModel = null;
		updateLlmPill();

		// Set initial language for new conversation
		activeLanguage = defaultLanguage;
		updateLanguagePill(activeLanguage);

		// Add to conversations array
		conversations.unshift(newConversation);

		// Update conversation list
		renderConvList();

		// Update status label
		const voice = chatVoices.find((v) => v.id === voiceId);
		const voiceName = voice ? voice.name : 'Voice';
		document.getElementById('status-label').textContent = `${escapeHtml(voiceName)} is ready. Press the mic to start talking.`;

		// Enable mic button, text input, and send button
		document.getElementById('mic-btn').disabled = false;
		document.getElementById('text-input').disabled = false;
		document.getElementById('send-btn').disabled = false;

		// Clear chat messages
		document.getElementById('chat-messages').innerHTML = '';
	} catch (error) {
		console.error('Error creating conversation:', error);
		showToast(error.message || 'Failed to create conversation');

		// Reset voice select
		voiceSelect.value = '';
	}
}

// Load a conversation
async function loadConversation(id) {
	turnQueue = [];
	navigationToken++; // Increment navigation token

	try {
		const response = await fetch(apiUrl(`/api/conversations/${id}`));
		if (!response.ok) {
			const errorData = await response.json();
			throw new Error(errorData.error || 'Failed to load conversation');
		}

		const conversation = await response.json();

		// Set as active conversation
		activeConversationId = id;

		// Sync LLM model state
		activeLlmModel = conversation.activeLlmModel || null;
		updateLlmPill();

		// Sync language state
		activeLanguage = conversation.activeLanguage || defaultLanguage;
		updateLanguagePill(activeLanguage);

		// Render messages
		renderMessages(conversation.messages);

		// Update active class in sidebar FIRST (before early return)
		document.querySelectorAll('.conv-item').forEach((item) => {
			item.classList.remove('active');
			if (item.dataset.id === id) {
				item.classList.add('active');
			}
		});

		// Set voice select value and disable it
		const voiceSelect = document.getElementById('voice-select');
		voiceSelect.value = conversation.voiceId;

		// No-voices guard
		if (chatVoices.length === 0) {
			document.getElementById('mic-btn').disabled = true;
			document.getElementById('text-input').disabled = true;
			document.getElementById('send-btn').disabled = true;
			document.getElementById('status-label').textContent = 'Select a voice to begin.';
			return;
		}

		voiceSelect.disabled = true;

		// Update status label
		document.getElementById('status-label').textContent = 'Press mic to speak';

		// Enable mic button, text input, and send button
		document.getElementById('mic-btn').disabled = false;
		document.getElementById('text-input').disabled = false;
		document.getElementById('send-btn').disabled = false;
	} catch (error) {
		console.error('Error loading conversation:', error);
		showToast(error.message || 'Failed to load conversation');
	}
}

// Render messages in the chat
function renderMessages(messages) {
	const chatMessages = document.getElementById('chat-messages');
	chatMessages.innerHTML = '';

	if (!messages || messages.length === 0) {
		chatMessages.innerHTML = `
      <div class="chat-empty">
        <div class="empty-icon">💬</div>
        <p>This conversation is empty. Press the mic to start talking.</p>
      </div>
    `;
		return;
	}

	messages.forEach((message) => {
		// Handle system messages
		if (message.role === 'system') {
			if (['voiceSwitch', 'languageSwitch', 'llmSwitch'].includes(message.type)) {
				const systemBubble = createSystemEventBubble(message);
				chatMessages.appendChild(systemBubble);
			}
			// Skip rendering for other system message types
			return;
		}

		const bubble = document.createElement('div');
		bubble.className = `bubble ${message.role}`;

		if (message.role === 'user') {
			bubble.innerHTML = escapeHtml(message.content);
		} else if (message.role === 'assistant') {
			bubble.innerHTML = `
        ${renderAiContent(message.content)}
        <audio class="bubble-audio" src="${escapeHtml(apiUrl(message.audioUrl))}" controls></audio>
      `;
		}

		chatMessages.appendChild(bubble);
	});

	// Scroll to bottom
	chatMessages.scrollTop = chatMessages.scrollHeight;
}

// Handle send text button click
function handleSendText() {
	const textInput = document.getElementById('text-input');
	const text = textInput.value.trim();

	if (text && activeConversationId) {
		// Push text turn to queue
		turnQueue.push({ text, conversationId: activeConversationId });

		// Clear input
		textInput.value = '';

		// Process queue if not already processing
		if (!isProcessingTurn) {
			drainQueue();
		}
	}
}

// Handle mic button click
function handleMicClick() {
	if (!isRecording) {
		startRecording();
	} else {
		stopRecording();
	}
}

// Start recording
async function startRecording() {
	try {
		const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
		mediaRecorder = new MediaRecorder(stream);

		mediaRecorder.ondataavailable = (e) => {
			if (e.data.size > 0) {
				audioChunks.push(e.data);
			}
		};

		mediaRecorder.onstop = handleRecordingStop;

		mediaRecorder.start();
		isRecording = true;

		// Update UI
		const micBtn = document.getElementById('mic-btn');
		micBtn.classList.add('recording');
		document.getElementById('status-label').textContent = 'Listening… click to stop';
	} catch (error) {
		console.error('Error starting recording:', error);
		showToast('Failed to access microphone. Please check permissions.');
	}
}

// Stop recording
function stopRecording() {
	if (mediaRecorder && isRecording) {
		mediaRecorder.stop();
		isRecording = false;

		// Update UI
		const micBtn = document.getElementById('mic-btn');
		micBtn.classList.remove('recording');
	}
}

// Handle recording stop
function handleRecordingStop() {
	const audioBlob = new Blob(audioChunks, { type: mediaRecorder.mimeType });
	audioChunks = [];

	// Push turn to queue
	turnQueue.push({ audioBlob, mimeType: mediaRecorder.mimeType, conversationId: activeConversationId });

	// Process queue if not already processing
	if (!isProcessingTurn) {
		drainQueue();
	}

	// Stop all tracks in the stream
	if (mediaRecorder && mediaRecorder.stream) {
		mediaRecorder.stream.getTracks().forEach((track) => track.stop());
	}
}

// Drain the turn queue
async function drainQueue() {
	isProcessingTurn = true;
	let failed = false;

	while (turnQueue.length > 0) {
		const item = turnQueue.shift();

		try {
			await submitTurn(item);

			// If there are more items in the queue, update status
			if (turnQueue.length > 0) {
				document.getElementById('status-label').textContent = `Thinking… (${turnQueue.length} more queued)`;
			}
		} catch (error) {
			// Failure policy: clear queue and show toast
			turnQueue = [];
			failed = true;
			showToast('Turn failed. Remaining queued turns cleared.');
			document.getElementById('status-label').textContent = 'Turn failed. Queue cleared.';
			break;
		}
	}

	isProcessingTurn = false;

	// If we didn't fail, set status to ready
	if (!failed) {
		document.getElementById('status-label').textContent = 'Press mic to speak';
	}
}

// Submit a turn (two-phase: transcribe then process for audio, direct for text)
async function submitTurn(item) {
	const turnId = crypto.randomUUID();
	const conversationId = item.conversationId;

	// Add pending user bubble
	const chatMessages = document.getElementById('chat-messages');
	const pendingBubble = document.createElement('div');
	pendingBubble.className = 'bubble user pending';
	pendingBubble.id = 'pending-user';

	if (item.text) {
		// For text input, show the text directly
		pendingBubble.textContent = item.text;
	} else {
		// For audio input, show transcribing status
		pendingBubble.textContent = 'Transcribing…';
	}

	chatMessages.appendChild(pendingBubble);

	// Scroll to bottom
	chatMessages.scrollTop = chatMessages.scrollHeight;

	// Update status label
	if (item.text) {
		document.getElementById('status-label').textContent = 'Thinking…';
	} else {
		document.getElementById('status-label').textContent = 'Transcribing…';
	}

	try {
		let userText;

		if (item.text) {
			// For text input, use the text directly
			userText = item.text;
		} else {
			// For audio input, transcribe first
			const transcribeFormData = new FormData();
			transcribeFormData.append('audio', item.audioBlob, 'recording.webm');

			const transcribeResponse = await fetch(apiUrl(`/api/conversations/${conversationId}/transcribe`), {
				method: 'POST',
				body: transcribeFormData,
			});

			if (!transcribeResponse.ok) {
				const errorData = await transcribeResponse.json();
				throw new Error('Transcription failed: ' + (errorData.error || 'Unknown error'));
			}

			const transcribeResult = await transcribeResponse.json();
			userText = transcribeResult.text;

			// Update pending bubble text to transcribed text
			pendingBubble.textContent = userText;
		}

		// Update status label to "Thinking…" with queue info if needed
		if (turnQueue.length > 0) {
			document.getElementById('status-label').textContent = `Thinking… (${turnQueue.length} more queued)`;
		} else {
			document.getElementById('status-label').textContent = 'Thinking…';
		}

		// Phase 2: Process turn with text
		const turnFormData = new FormData();
		turnFormData.append('turnId', turnId);
		turnFormData.append('transcribedText', userText);

		const turnResponse = await fetch(apiUrl(`/api/conversations/${conversationId}/turn`), {
			method: 'POST',
			body: turnFormData,
		});

		if (!turnResponse.ok) {
			const errorData = await turnResponse.json();
			throw new Error(errorData.error || 'Failed to process turn');
		}

		const result = await turnResponse.json();

		// Remove pending user bubble
		const pendingUser = document.getElementById('pending-user');
		if (pendingUser) {
			pendingUser.remove();
		}

		// Add user message bubble
		const userBubble = document.createElement('div');
		userBubble.className = 'bubble user';
		userBubble.innerHTML = escapeHtml(result.userMessage.content);
		chatMessages.appendChild(userBubble);

		// Add AI message bubble
		const aiBubble = document.createElement('div');
		aiBubble.className = 'bubble ai';
		aiBubble.innerHTML = `
      ${renderAiContent(result.aiMessage.content)}
      <audio class="bubble-audio" src="${escapeHtml(apiUrl(result.aiMessage.audioUrl))}" controls></audio>
    `;
		chatMessages.appendChild(aiBubble);

		// Auto-play AI audio
		const audio = aiBubble.querySelector('audio');
		if (audio) {
			audio.play().catch((e) => console.log('Auto-play prevented:', e));
		}

		// Handle voice switch event
		if (result.voiceSwitchEvent) {
			const systemBubble = createSystemEventBubble(result.voiceSwitchEvent);
			chatMessages.insertBefore(systemBubble, aiBubble);

			// Update voice select value
			const voiceSelect = document.getElementById('voice-select');
			if (voiceSelect) {
				voiceSelect.value = result.voiceSwitchEvent.toVoiceId;
			}
		}

		// Handle language switch event
		if (result.languageSwitchEvent) {
			const systemBubble = createSystemEventBubble(result.languageSwitchEvent);
			chatMessages.insertBefore(systemBubble, aiBubble);
			// Update active language if it was a successful switch
			if (result.languageSwitchEvent.subtype === 'switch') {
				activeLanguage = result.languageSwitchEvent.toLanguage;
				updateLanguagePill(activeLanguage);
			}
		}

		// Handle LLM switch event
		if (result.llmSwitchEvent) {
			const systemBubble = createSystemEventBubble(result.llmSwitchEvent);
			chatMessages.insertBefore(systemBubble, aiBubble);
			activeLlmModel = result.llmSwitchEvent.model;
			updateLlmPill();
		}

		// Handle LLM fallback event
		if (result.llmFallbackEvent) {
			const systemBubble = createSystemEventBubble(result.llmFallbackEvent);
			chatMessages.insertBefore(systemBubble, aiBubble);
			activeLlmModel = result.llmFallbackEvent.model || null;
			updateLlmPill();
		}

		// Check if conversation title needs to be updated
		const conversation = conversations.find((c) => c.id === conversationId);
		if (conversation && conversation.title === 'New Conversation') {
			// Re-fetch conversations to get updated title
			try {
				const convResponse = await fetch(apiUrl('/api/conversations'));
				if (convResponse.ok) {
					conversations = await convResponse.json();
					renderConvList();
				}
			} catch (error) {
				console.error('Error refreshing conversations:', error);
			}
		}

		// Scroll to bottom
		chatMessages.scrollTop = chatMessages.scrollHeight;
	} catch (error) {
		console.error('Error submitting turn:', error);

		// Remove pending user bubble
		const pendingUser = document.getElementById('pending-user');
		if (pendingUser) {
			pendingUser.remove();
		}

		// Re-throw error so drainQueue can catch it and apply failure policy
		throw error;
	}
}

// Expose the init function to the global scope
window.chatPage = { init };
