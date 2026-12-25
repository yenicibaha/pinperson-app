import { API_BASE } from './api';

/**
 * Counts a visit from one of our own posts (pinperson.com/?k=tt-dil#/quiz/lang).
 * Only the link's name is sent. It is then removed from the address, so a reload
 * or a copied address is not counted again.
 */
export function countLink(): void {
  const url = new URL(window.location.href);
  const k = url.searchParams.get('k');
  if (!k) return;
  url.searchParams.delete('k');
  window.history.replaceState(window.history.state, '', url);
  if (!/^(tt|ig|yt)-[a-z0-9-]{1,20}$/.test(k)) return;
  void fetch(`${API_BASE}/api/visit`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ k }),
    keepalive: true,
  }).catch(() => {});
}
