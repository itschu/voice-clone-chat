# VoiceRA MVP

AI-powered voice cloning web application for preserving loved ones' voices.

## Features

- Upload 1-3 voice samples (MP3/WAV/M4A, max 10MB each)
- Enter text (max 2,500 characters)
- Generate voice message using ElevenLabs Instant Voice Cloning
- Download generated audio
- Automatic cleanup after download

## Tech Stack

- **Backend**: Node.js, Express
- **Storage**: Local filesystem (files stored on server)
- **Voice Cloning**: ElevenLabs API
- **Frontend**: Vanilla JavaScript, HTML, CSS

## Architecture

The application runs as **two separate servers**:

| Service  | Location    | Default port | Role |
|----------|-------------|--------------|------|
| Backend  | `backend/`  | `3000` | Express REST API (`/api/*`), SQLite/PostgreSQL, ElevenLabs + LLM integrations, audio storage |
| Frontend | `frontend/` | `8080` | Express server that serves the static UI (`frontend/public/`) and a runtime `config.js` |

The browser loads the UI from the frontend server and calls the API at the base URL
configured by `API_BASE_URL` (exposed to the page through `/config.js`). All API calls in the
browser go through the `apiUrl()` helper in `frontend/public/api.js`.

Because the two servers run on different origins, the backend allows the frontend's origin via
`CORS_ORIGINS`.

## Setup Instructions

### Prerequisites

- Node.js 20+
- An ElevenLabs API key and a key for one LLM provider (OpenAI, OpenRouter, Gemini, Grok, or a local Ollama)

### 1. Install dependencies

```bash
npm run install:backend     # backend  (root package.json)
npm run install:frontend    # frontend (frontend/package.json)
```

### 2. Configure environment variables

```bash
cp .env.example .env                     # backend
cp frontend/.env.example frontend/.env   # frontend
```

Backend `.env` (key values):

```env
PORT=3000
LLM_PROVIDER=openai
OPENAI_API_KEY=your-openai-key
ELEVENLABS_API_KEY=your-elevenlabs-key
CORS_ORIGINS=http://localhost:8080
# Leave DATABASE_URL unset to use SQLite (data/voicera.db)
```

Frontend `frontend/.env`:

```env
FRONTEND_PORT=8080
API_BASE_URL=http://localhost:3000
```

> The backend exits at startup if the selected LLM provider has no API key.

### 3. Run both servers (two terminals)

Development (auto-restart on changes with nodemon):

```bash
npm run dev:backend         # backend  → http://localhost:3000
```

```bash
npm run dev:frontend        # frontend → http://localhost:8080
```

Production-style (no file watching):

```bash
npm run start:backend
```

```bash
npm run start:frontend
```

| Script | What it does |
|--------|--------------|
| `install:backend` / `install:frontend` | Install each server's own dependencies |
| `dev:backend` | nodemon; restarts when `backend/**` or `.env` changes |
| `dev:frontend` | nodemon; restarts when `frontend/server.js` or `frontend/.env` changes. Static files in `frontend/public/` are served fresh, so just reload the browser. |
| `start:backend` / `start:frontend` | Plain `node`, no watching |

Open **http://localhost:8080** in your browser.

Quick checks:

```bash
curl http://localhost:3000/api/health     # backend health
curl http://localhost:8080/config.js      # runtime config served to the browser
```

## Deployment Requirements

The target deployment must satisfy the following:

- The application is reached through a **single public entry point**.
- The **backend must remain private**: it must not expose a public host port.
- Browser-side code must not depend on internal service addresses.
- Existing functionality (voices, conversations, audio playback, settings) must be preserved.

## API Endpoints

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/api/health` | GET | Health check |
| `/api/voices` | GET, POST | List voices / create a cloned voice (1-3 samples, max 10 MB each) |
| `/api/voices/:id` | PUT, DELETE | Update / delete a voice |
| `/api/conversations` | GET, POST | List / create conversations |
| `/api/conversations/:id` | GET, PATCH, DELETE | Read / update / delete a conversation |
| `/api/conversations/:id/transcribe` | POST | Transcribe a recorded voice note |
| `/api/conversations/:id/turn` | POST | Send a turn (LLM reply + TTS audio) |
| `/api/audio/:conversationId/:filename` | GET | Stream generated audio |
| `/api/settings` | GET, PUT | Read / update settings |

## Project Structure

```
voice-clone-chat/
├── package.json               # Backend dependencies and scripts
├── .env.example               # Backend environment template
├── backend/
│   ├── server.js              # Backend API entry point
│   ├── routes/                # voices, conversations, audio, settings
│   ├── services/              # db, storage, elevenlabs, llm providers, settings
│   └── middleware/
├── frontend/
│   ├── package.json           # Frontend server dependencies
│   ├── .env.example           # Frontend environment template
│   ├── server.js              # Frontend server (static files + /config.js)
│   └── public/                # Static UI: index.html, api.js, *.js, styles.css
└── data/                      # SQLite DB, audio files, OpenRouter model cache
```

## Notes

- MVP has no authentication (anyone with URL can use)
- Generated audio is stored on the backend's local filesystem under `STORAGE_DIR` (default `data/audio`)
- ElevenLabs free tier: 10,000 characters/month

## Deploying to Railway

### Prerequisites

- A Railway account and project
- `railway` CLI installed (optional, dashboard works too)

### Steps

1. **PostgreSQL** — In Railway dashboard, add a PostgreSQL plugin. `DATABASE_URL` is automatically injected.
2. **Persistent Volume** — Service → Storage → Add Volume. Mount path: `/data`. Name: `voicera-data` (or any name).
3. **Environment variables** — Set on the Railway service:
   - `NODE_ENV=production`
   - `STORAGE_DIR=/data/audio`
   - `LLM_PROVIDER=<your choice>`
   - `ELEVENLABS_API_KEY=<your key>`
   - All other keys from `.env.example` as needed
4. **Deploy** — Connect your GitHub repo to Railway or run `railway up`. Every `git push` to the linked branch triggers a new deploy.
5. **Audio persistence** — The `/data` volume survives all deploys. New audio files are written there and remain accessible after every redeploy.

### Startup behaviour on deploy

- On each startup, the app automatically removes any DB conversation records whose audio files are missing (e.g. if switching from ephemeral to volume storage mid-use).
- It also removes any audio directories on the volume that have no matching conversation in the DB.
- These cleanup runs are logged and never prevent the server from starting.
