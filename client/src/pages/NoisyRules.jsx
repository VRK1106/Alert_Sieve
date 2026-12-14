import { api } from '../api/client.js';
import { useApi } from '../api/useApi.js';
import { ErrorBox, Loading, Todo } from '../components/ui.jsx';

const pct = (share) => (share == null ? <Todo /> : `${Math.round(share * 100)}%`);

export default function NoisyRules() {
  const { data, error, loading } = useApi(() => api.noisyRules());

  return (
    <section>
      <div className="page-head">
        <h1>Noisy rules</h1>
      </div>
      <p className="muted">
        Alert rules ranked by how much noise they make, with a suggested fix for each. Columns marked
        "not built yet" come from the scoring you build in <code>server/src/services/noisyRules.js</code>.
      </p>
      <ErrorBox message={error} />
      {loading && !data ? (
        <Loading />
      ) : data?.items.length === 0 ? (
        <p className="muted">No alerts yet. Replay the demo storm from the Overview page.</p>
      ) : (
        data && (
          <table>
            <thead>
              <tr>
                <th>Rule</th><th>Services</th><th>Fires</th><th>Resolved within 2 min</th>
                <th>Flapping</th><th>Acknowledged</th><th>Noise score</th><th>Suggested fix</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((r) => (
                <tr key={r.alertname}>
                  <td><strong>{r.alertname}</strong></td>
                  <td className="small">{r.services.join(', ')}</td>
                  <td>{r.fires}</td>
                  <td>{pct(r.autoResolvedShare)}</td>
                  <td>{r.flapCount ?? <Todo />}</td>
                  <td>{pct(r.ackRate)}</td>
                  <td>{r.noiseScore ?? <Todo />}</td>
                  <td>{r.suggestion ?? <Todo />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )
      )}
    </section>
  );
}
