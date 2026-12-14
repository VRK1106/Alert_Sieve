import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { useApi } from '../api/useApi.js';
import { Badge, ErrorBox, Loading, formatTime } from '../components/ui.jsx';

export default function Incidents() {
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState([]);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState(null);
  const { data, error, loading, reload } = useApi(() => api.incidents({ status, page, limit: 20 }), [status, page]);

  const items = data?.items || [];
  const allSelected = items.length > 0 && items.every((i) => selected.includes(i._id));

  function toggleOne(id) {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function toggleAll() {
    setSelected(allSelected ? [] : items.map((i) => i._id));
  }

  async function runBulk(fn, ...args) {
    setBusy(true);
    setActionError(null);
    try {
      await fn(selected, ...args);
      setSelected([]);
      await reload();
    } catch (err) {
      setActionError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section>
      <div className="page-head">
        <h1>Incidents</h1>
        <div className="actions">
          <button className="secondary" disabled={busy || selected.length === 0} onClick={() => runBulk(api.bulkAcknowledge)}>
            Acknowledge ({selected.length})
          </button>
          <button disabled={busy || selected.length === 0} onClick={() => runBulk(api.bulkResolve, 'fixed')}>
            Resolve: fixed ({selected.length})
          </button>
          <button
            className="secondary"
            title="Nothing needed doing. Teaches the model; it never auto-handles critical incidents."
            disabled={busy || selected.length === 0}
            onClick={() => runBulk(api.bulkResolve, 'noise')}
          >
            Resolve: noise ({selected.length})
          </button>
          <label>
            Status{' '}
            <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); setSelected([]); }}>
              <option value="">All</option>
              <option value="open">Open</option>
              <option value="acknowledged">Acknowledged</option>
              <option value="resolved">Resolved</option>
            </select>
          </label>
        </div>
      </div>
      <ErrorBox message={error || actionError} />
      {loading && !data ? (
        <Loading />
      ) : items.length === 0 ? (
        <p className="muted">No incidents. Replay the demo storm from the Overview page.</p>
      ) : (
        data && (
          <>
            <table>
              <thead>
                <tr>
                  <th><input type="checkbox" checked={allSelected} onChange={toggleAll} /></th>
                  <th>Incident</th><th>Service</th><th>Severity</th><th>Status</th><th>Handled by</th><th>Alerts</th><th>Last seen</th>
                </tr>
              </thead>
              <tbody>
                {items.map((inc) => (
                  <tr key={inc._id}>
                    <td>
                      <input
                        type="checkbox"
                        checked={selected.includes(inc._id)}
                        onChange={() => toggleOne(inc._id)}
                      />
                    </td>
                    <td><Link to={`/incidents/${inc._id}`}>{inc.title}</Link></td>
                    <td>{inc.service}</td>
                    <td><Badge value={inc.severity} /></td>
                    <td><Badge value={inc.status} /></td>
                    <td className="small">{inc.handledBy === 'model' ? 'Model' : 'Manual'}</td>
                    <td>{inc.alertCount}</td>
                    <td>{formatTime(inc.lastSeen)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="pager">
              <button className="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
              <span>Page {data.page} of {Math.max(1, data.pages)} ({data.total} incidents)</span>
              <button className="secondary" disabled={page >= data.pages} onClick={() => setPage(page + 1)}>Next</button>
            </div>
          </>
        )
      )}
    </section>
  );
}
