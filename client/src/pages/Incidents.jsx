import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { useApi } from '../api/useApi.js';
import { Badge, ErrorBox, Loading, formatTime } from '../components/ui.jsx';

export default function Incidents() {
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const { data, error, loading } = useApi(() => api.incidents({ status, page, limit: 20 }), [status, page]);

  return (
    <section>
      <div className="page-head">
        <h1>Incidents</h1>
        <label>
          Status{' '}
          <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <option value="">All</option>
            <option value="open">Open</option>
            <option value="acknowledged">Acknowledged</option>
            <option value="resolved">Resolved</option>
          </select>
        </label>
      </div>
      <ErrorBox message={error} />
      {loading && !data ? (
        <Loading />
      ) : data?.items.length === 0 ? (
        <p className="muted">No incidents. Replay the demo storm from the Overview page.</p>
      ) : (
        data && (
          <>
            <table>
              <thead>
                <tr><th>Incident</th><th>Service</th><th>Severity</th><th>Status</th><th>Alerts</th><th>Last seen</th></tr>
              </thead>
              <tbody>
                {data.items.map((inc) => (
                  <tr key={inc._id}>
                    <td><Link to={`/incidents/${inc._id}`}>{inc.title}</Link></td>
                    <td>{inc.service}</td>
                    <td><Badge value={inc.severity} /></td>
                    <td><Badge value={inc.status} /></td>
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
