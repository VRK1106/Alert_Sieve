import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api/client.js';
import { useApi } from '../api/useApi.js';
import { Badge, ErrorBox, Loading, formatTime } from '../components/ui.jsx';

export default function IncidentDetail() {
  const { id } = useParams();
  const { data: inc, error, loading, reload } = useApi(() => api.incident(id), [id]);
  const [actionError, setActionError] = useState(null);

  async function act(action) {
    setActionError(null);
    try {
      await action(id);
      await reload();
    } catch (err) {
      setActionError(err.message);
    }
  }

  if (loading && !inc) return <Loading />;
  if (error) return <ErrorBox message={error} />;
  if (!inc) return null;

  return (
    <section>
      <p><Link to="/incidents">← All incidents</Link></p>
      <div className="page-head">
        <h1>{inc.title}</h1>
        <div className="actions">
          <button onClick={() => act(api.acknowledge)} disabled={inc.status !== 'open'}>Acknowledge</button>
          <button onClick={() => act(api.resolve)} disabled={inc.status === 'resolved'}>Resolve</button>
        </div>
      </div>
      <ErrorBox message={actionError} />
      <div className="grid">
        <div className="card"><div className="stat-label">Status</div><Badge value={inc.status} /></div>
        <div className="card"><div className="stat-label">Severity</div><Badge value={inc.severity} /></div>
        <div className="card"><div className="stat-label">Alerts</div>{inc.alertCount}</div>
        <div className="card"><div className="stat-label">First seen</div>{formatTime(inc.firstSeen)}</div>
        <div className="card"><div className="stat-label">Acknowledged</div>{formatTime(inc.ackedAt)}</div>
        <div className="card"><div className="stat-label">Resolved</div>{formatTime(inc.resolvedAt)}</div>
      </div>
      <div className="card">
        <h2>Alert timeline</h2>
        <table>
          <thead>
            <tr><th>Started</th><th>Alert</th><th>Where</th><th>Severity</th><th>Status</th><th>Ended</th></tr>
          </thead>
          <tbody>
            {inc.alerts.map((a) => (
              <tr key={a._id}>
                <td>{formatTime(a.startsAt)}</td>
                <td>{a.alertname}{a.flapping && <span className="badge badge-flapping">flapping</span>}</td>
                <td className="muted small">{a.labels?.pod || a.labels?.instance || a.labels?.probe_region || a.service}</td>
                <td><Badge value={a.severity} /></td>
                <td><Badge value={a.status} /></td>
                <td>{formatTime(a.endsAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
