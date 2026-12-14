import { Fragment, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { useApi } from '../api/useApi.js';
import AlertsChart from '../components/AlertsChart.jsx';
import { ErrorBox, Loading, StatCard } from '../components/ui.jsx';

// The storm, step by step: what came in, what was filtered, what is left for a human.
function Funnel({ s }) {
  const steps = [
    { label: 'Raw alerts', value: s.rawAlerts },
    { label: 'Flapping, suppressed', value: s.flappingAlerts },
    { label: 'Incidents', value: s.incidents },
    { label: 'Handled by the model', value: s.modelHandledIncidents },
  ];
  return (
    <div className="funnel">
      {steps.map((step) => (
        <Fragment key={step.label}>
          <div className="funnel-step">
            <div className="stat-label">{step.label}</div>
            <div className="stat-value">{step.value}</div>
          </div>
          <span className="funnel-arrow" aria-hidden="true">›</span>
        </Fragment>
      ))}
      <Link to="/incidents?status=open" className="funnel-step needs-human">
        <div className="stat-label">Needs a human</div>
        <div className="stat-value">{s.needsHumanIncidents}</div>
      </Link>
    </div>
  );
}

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
          <>
            <Funnel s={s} />
            <div className="grid">
              <StatCard label="Noise removed" value={`${s.reductionPct}%`} hint="1 - incidents / alerts" />
              <StatCard label="Avg time to acknowledge" value={s.avgMttaMinutes != null ? `${s.avgMttaMinutes} min` : '—'} hint="human response only" />
              <StatCard label="Avg time to resolve" value={s.avgMttrMinutes != null ? `${s.avgMttrMinutes} min` : '—'} hint="human response only" />
            </div>
          </>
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
