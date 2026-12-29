import axios from 'axios';

/**
 * Single axios instance for the Vendora API.
 * - Sends the httpOnly session cookie (`withCredentials`).
 * - Echoes the readable `vendora_csrf` cookie in `X-CSRF-Token` for unsafe methods
 *   (double-submit CSRF protection required by the backend for cookie sessions).
 */
export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || '/api/v1',
  withCredentials: true,
  timeout: 30000,
});

function readCookie(name) {
  if (typeof document === 'undefined') return '';
  const prefix = `${name}=`;
  const found = document.cookie.split('; ').find((row) => row.startsWith(prefix));
  return found ? decodeURIComponent(found.slice(prefix.length)) : '';
}

const SAFE_METHODS = new Set(['get', 'head', 'options']);

api.interceptors.request.use((config) => {
  const method = String(config.method || 'get').toLowerCase();
  if (!SAFE_METHODS.has(method)) {
    const csrf = readCookie('vendora_csrf');
    if (csrf) config.headers['X-CSRF-Token'] = csrf;
  }
  return config;
});

let unauthorizedHandler = null;

/** Registered by the auth store so a dead session clears client state everywhere. */
export function setUnauthorizedHandler(handler) {
  unauthorizedHandler = handler;
}

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error?.response?.status;
    const url = String(error?.config?.url || '');
    const isAuthAttempt = url.includes('/auth/login') || url.includes('/auth/register') || url.includes('/auth/me');
    if (status === 401 && !isAuthAttempt && unauthorizedHandler) unauthorizedHandler();
    return Promise.reject(error);
  },
);

/** Extracts a human-friendly message from the API error envelope. */
export function apiErrorMessage(error, fallback = 'Something went wrong. Please try again.') {
  if (error?.code === 'ECONNABORTED') return 'The request timed out. Please check your connection and try again.';
  if (!error?.response) return 'Could not reach the server. Please check your connection and try again.';
  const err = error.response.data?.error;
  if (!err) return fallback;
  if (Array.isArray(err.details) && err.details.length > 0) {
    const first = err.details[0];
    const path = first.path ? `${String(first.path).replace(/\./g, ' ')}: ` : '';
    return `${err.message || 'Validation failed'} — ${path}${first.message}`;
  }
  return err.message || fallback;
}

export function apiErrorCode(error) {
  return error?.response?.data?.error?.code || '';
}

export function apiErrorStatus(error) {
  return error?.response?.status || 0;
}

/** Unwraps `{ success, data }` envelopes. */
export function unwrap(response) {
  return response.data?.data ?? response.data;
}

export function newIdempotencyKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `key-${Date.now()}-${Math.random().toString(16).slice(2, 12)}`;
}
