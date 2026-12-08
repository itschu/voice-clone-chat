/**
 * VoiceRA - Frontend server
 * Serves the static frontend and exposes runtime configuration to the browser.
 */
require('dotenv').config();
const express = require('express');
const path = require('path');

const app = express();
const PORT = process.env.FRONTEND_PORT || 8080;
// An empty value means "same origin" (relative /api paths).
const API_BASE_URL = process.env.API_BASE_URL ?? 'http://localhost:3000';

// Runtime configuration consumed by public/api.js
app.get('/config.js', (_req, res) => {
	res.type('application/javascript');
	res.set('Cache-Control', 'no-store');
	res.send(`window.APP_CONFIG = ${JSON.stringify({ API_BASE_URL })};`);
});

app.use(express.static(path.join(__dirname, 'public')));

app.listen(PORT, () => {
	console.log(`🖥️  VoiceRA frontend running on http://localhost:${PORT}`);
	console.log(`🔗 API base URL: ${API_BASE_URL}`);
});
