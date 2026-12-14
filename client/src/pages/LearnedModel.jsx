import { useState } from 'react';
import { api } from '../api/client.js';
import { useApi } from '../api/useApi.js';
import { ErrorBox, Loading, formatTime } from '../components/ui.jsx';

export default function LearnedModel() {
  const { data, error, loading, reload } = useApi(() => api.learnedPolicies());
  const [busyId, setBusyId] = useState(null);
  const [actionError, setActionError] = useState(null);

  async function run(id, fn) {
    setBusyId(id);
    setActionError(null);
    try {
      await fn();
      await reload();
    } catch (err) {
      setActionError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section>
      <div className="page-head">
        <h1>Learned model</h1>
      </div>
      <p className="muted">
        The model learns which alert types humans keep closing as noise. When you resolve an incident as
        "noise" 3 times in a row (and at least 80% of the last 10 times), the model starts acknowledging that
        alert type for you and resolves it when its alerts clear. It never handles critical incidents. One
        "fixed" resolve sends the alert type back to learning.
      </p>
      <ErrorBox message={error || actionError} />
      {loading && !data ? (
        <Loading />
      ) : data?.items.length === 0 ? (
        <p className="muted">No learned policies yet. Resolve an incident on the Incidents page to teach the model.</p>
      ) : (
        data && (
          <table>
            <thead>
              <tr>
                <th>Service</th>
                <th>Alert rule</th>
                <th>Status</th>
                <th>Noise (recent)</th>
                <th>Noise / fixed (all time)</th>
                <th>Auto-handled</th>
                <th>Last applied</th>
                <th>Why</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((p) => (
                <tr key={p._id}>
                  <td><strong>{p.service}</strong></td>
                  <td>{p.alertname}</td>
                  <td><span className={`badge badge-policy-${p.status}`}>{p.status}</span></td>
                  <td>{p.recentNoise} of {p.recentTotal}</td>
                  <td>{p.noiseCount} / {p.fixedCount}</td>
                  <td>{p.timesApplied}</td>
                  <td className="small">{p.lastAppliedAt ? formatTime(p.lastAppliedAt) : '—'}</td>
                  <td className="small muted">{p.statusReason || '—'}</td>
                  <td className="actions">
                    <button className="secondary" disabled={busyId === p._id} onClick={() => run(p._id, () => api.deletePolicy(p._id))}>
                      Forget
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )
      )}
    </section>
  );
}
