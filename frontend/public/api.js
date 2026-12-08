/**
 * API URL helper.
 * The backend base URL comes from window.APP_CONFIG.API_BASE_URL,
 * which the frontend server injects at runtime via /config.js.
 */
window.APP_CONFIG = window.APP_CONFIG || {};

function apiUrl(path) {
	if (!path || /^https?:\/\//i.test(path)) return path;
	const base = (window.APP_CONFIG.API_BASE_URL || '').replace(/\/+$/, '');
	return base + path;
}
