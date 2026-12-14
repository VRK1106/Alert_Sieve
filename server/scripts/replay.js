// Sends the sample storm to the running API over HTTP, exactly like Alertmanager would.
// Usage: npm run replay                 (sends to http://localhost:4000)
//        npm run replay -- --reset      (clears old data first, development only)
//        API_URL=http://host:4000 npm run replay
import { loadStorm } from '../src/services/replay.js';

const API = process.env.API_URL || 'http://localhost:4000';
const reset = process.argv.includes('--reset');

async function main() {
  if (reset) {
    const res = await fetch(`${API}/api/demo/data`, { method: 'DELETE' });
    if (!res.ok) throw new Error(`Reset failed: HTTP ${res.status}`);
    console.log('Cleared existing data.');
  }

  const payloads = await loadStorm();
  const totals = { received: 0, new: 0, updated: 0, duplicate: 0, grouped: 0, flapping: 0 };

  for (const [i, payload] of payloads.entries()) {
    const res = await fetch(`${API}/api/ingest/alertmanager`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const body = await res.json();
    if (res.status !== 202) {
      throw new Error(`Webhook ${i + 1} rejected: HTTP ${res.status} ${JSON.stringify(body)}`);
    }
    for (const key of Object.keys(totals)) totals[key] += body[key] || 0;
  }

  console.log(`Sent ${payloads.length} webhooks to ${API}`);
  console.log(totals);
}

main().catch((err) => {
  console.error(err.message);
  console.error('Is the API running? Start it with: npm run dev');
  process.exit(1);
});
