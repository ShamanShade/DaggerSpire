/**
 * Network access to a DaggerSpire server. In the desktop app requests go through Rust (tauri-plugin-http and
 * tauri-plugin-websocket), which avoids the webview's mixed-content and CORS limits, so a plain http:// LAN
 * server works as well as an https:// one. In a browser the standard fetch/WebSocket are used.
 */
import { isTauri } from './native.ts';

export async function httpFetch(url: string, init: RequestInit = {}): Promise<Response> {
  if (isTauri) {
    const { fetch: tfetch } = await import('@tauri-apps/plugin-http');
    return tfetch(url, init);
  }
  return fetch(url, init);
}

export type Socket = { send: (text: string) => void; close: () => void };

/** Opens a socket; onMessage gets text frames, onClose fires once however the socket ends. */
export async function openSocket(url: string, onMessage: (text: string) => void, onClose: () => void): Promise<Socket> {
  let closed = false;
  const closeOnce = () => {
    if (!closed) {
      closed = true;
      onClose();
    }
  };
  if (isTauri) {
    const WS = (await import('@tauri-apps/plugin-websocket')).default;
    const ws = await WS.connect(url);
    ws.addListener((m) => {
      if (m.type === 'Text') onMessage(m.data as string);
      else if (m.type === 'Close') closeOnce();
    });
    return { send: (t) => void ws.send(t).catch(closeOnce), close: () => void ws.disconnect().finally(closeOnce) };
  }
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.onopen = () => resolve({ send: (t) => ws.readyState === 1 && ws.send(t), close: () => ws.close() });
    ws.onmessage = (e) => onMessage(String(e.data));
    ws.onerror = () => reject(new Error('Could not connect.'));
    ws.onclose = closeOnce;
  });
}

export const normalizeServerUrl = (raw: string) => {
  let s = raw.trim().replace(/\/+$/, '');
  if (!s) return '';
  if (!/^https?:\/\//i.test(s)) s = (/^(localhost|127\.|192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(s) ? 'http://' : 'https://') + s;
  return s.replace(/\/api$/, '');
};
export const wsUrl = (server: string) => server.replace(/^http/, 'ws') + '/ws';
