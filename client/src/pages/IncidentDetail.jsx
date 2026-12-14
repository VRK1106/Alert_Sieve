import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api/client.js';
import { useApi } from '../api/useApi.js';
import { Badge, ErrorBox, Loading, formatTime } from '../components/ui.jsx';

export default function IncidentDetail() {
  const { id } = useParams();
  const { data: inc, error, loading, reload } = useApi(() => api.incident(id), [id]);
  const [actionError, setActionError] = useState(null);

  async function act(action, ...args) {
    setActionError(null);
    try {
      await action(id, ...args);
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
          <button onClick={() => act(api.resolve, 'fixed')} disabled={inc.status === 'resolved'}>
            Resolve: fixed
          </button>
          <button
            className="secondary"
            title="Nothing needed doing. After 3 in a row, the model handles this alert type (never critical)."
            onClick={() => act(api.resolve, 'noise')}
            disabled={inc.status === 'resolved'}
          >
            Resolve: noise
          </button>
        </div>
      </div>
      <ErrorBox message={actionError} />
      {inc.modelReason && (
        <div className="card model-note">
          <strong>{inc.modelOverridden ? 'Handed back by the model' : 'Handled by the model'}</strong>
          <span>{inc.modelReason}</span>
        </div>
      )}
      <div className="grid">
        <div className="card"><div className="stat-label">Status</div><Badge value={inc.status} /></div>
        <div className="card"><div className="stat-label">Severity</div><Badge value={inc.severity} /></div>
        <div className="card"><div className="stat-label">Alerts</div>{inc.alertCount}</div>
        <div className="card"><div className="stat-label">First seen</div>{formatTime(inc.firstSeen)}</div>
        <div className="card"><div className="stat-label">Acknowledged</div>{formatTime(inc.ackedAt)}</div>
        <div className="card"><div className="stat-label">Resolved</div>{formatTime(inc.resolvedAt)}</div>
        <div className="card"><div className="stat-label">Handled by</div>{inc.handledBy === 'model' ? 'Model' : 'Manual'}</div>
        {inc.resolveReason && <div className="card"><div className="stat-label">Resolved as</div>{inc.resolveReason}</div>}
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
                <td>
                  {a.alertname}{a.flapping && <span className="badge badge-flapping">flapping</span>}
                  {a.annotations?.summary && <div className="muted small">{a.annotations.summary}</div>}
                </td>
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
