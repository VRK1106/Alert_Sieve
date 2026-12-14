import { useState } from 'react';
import { api } from '../api/client.js';
import { useApi } from '../api/useApi.js';
import AlertsChart from '../components/AlertsChart.jsx';
import { ErrorBox, Loading, StatCard } from '../components/ui.jsx';

export default function Overview() {
  const summary = useApi(() => api.summary());
  const chart = useApi(() => api.alertsPerMinute());
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState(null);
  const [lastReplay, setLastReplay] = useState(null);

  async function run(action) {
    setBusy(true);
    setActionError(null);
    try {
      const result = await action();
      if (result) setLastReplay(result);
      await Promise.all([summary.reload(), chart.reload()]);
    } catch (err) {
      setActionError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const s = summary.data;

  return (
    <section>
      <div className="page-head">
        <h1>Overview</h1>
        <div className="actions">
          <button onClick={() => run(api.replayDemo)} disabled={busy}>
            {busy ? 'Working…' : 'Replay demo storm'}
          </button>
          <button className="secondary" onClick={() => run(api.resetDemo)} disabled={busy}>
            Clear data
          </button>
        </div>
      </div>
      <ErrorBox message={summary.error || actionError} />
      {lastReplay && (
        <p className="muted small">
          Last replay: {lastReplay.webhooks} webhooks, {lastReplay.received} alert entries, {lastReplay.new} new,{' '}
          {lastReplay.duplicate} duplicates ignored, {lastReplay.flapping} flapping.
        </p>
      )}
      {summary.loading && !s ? (
        <Loading />
      ) : (
        s && (
          <div className="grid">
            <StatCard label="Raw alerts" value={s.rawAlerts} />
            <StatCard label="Incidents" value={s.incidents} hint={`${s.openIncidents} still open`} />
            <StatCard label="Noise removed" value={`${s.reductionPct}%`} hint="1 - incidents / alerts" />
            <StatCard label="Flapping alerts" value={s.flappingAlerts} />
            <StatCard label="Model handled" value={s.modelHandledIncidents ?? 0} hint={`${s.learnedPoliciesCount ?? 0} learned rules`} />
            <StatCard label="Avg time to acknowledge" value={s.avgMttaMinutes != null ? `${s.avgMttaMinutes} min` : null} />
            <StatCard label="Avg time to resolve" value={s.avgMttrMinutes != null ? `${s.avgMttrMinutes} min` : null} />
          </div>
        )
      )}
      <div className="card">
        <h2>Alerts per minute</h2>
        <ErrorBox message={chart.error} />
        <AlertsChart points={chart.data?.items} />
      </div>
    </section>
  );
}
