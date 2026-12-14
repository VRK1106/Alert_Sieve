// Small wrapper around fetch: parses JSON and turns API errors into thrown Errors
// with the server's message, so every page can show it the same way.
async function request(path, options = {}) {
  const res = await fetch(`/api${path}`, {
    headers: { 'content-type': 'application/json' },
    ...options,
  });
  if (res.status === 204) return null;
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const message = body?.error?.message || `Request failed with HTTP ${res.status}`;
    throw new Error(message);
  }
  return body;
}

export const api = {
  summary: () => request('/stats/summary'),
  alertsPerMinute: () => request('/stats/alerts-per-minute'),
  incidents: (params = {}) => {
    const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null));
    return request(`/incidents?${query}`);
  },
  incident: (id) => request(`/incidents/${id}`),
  acknowledge: (id) => request(`/incidents/${id}/ack`, { method: 'PATCH' }),
  resolve: (id) => request(`/incidents/${id}/resolve`, { method: 'PATCH' }),
  noisyRules: () => request('/reports/noisy-rules'),
  replayDemo: () => request('/demo/replay', { method: 'POST' }),
  resetDemo: () => request('/demo/data', { method: 'DELETE' }),
};
