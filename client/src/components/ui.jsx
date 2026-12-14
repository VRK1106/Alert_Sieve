export function ErrorBox({ message }) {
  if (!message) return null;
  return <div className="error">Something went wrong: {message}</div>;
}

export function Loading() {
  return <p className="muted">Loading…</p>;
}

export function Badge({ value }) {
  return <span className={`badge badge-${value}`}>{value}</span>;
}

export function StatCard({ label, value, hint }) {
  return (
    <div className="card stat">
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value ?? <span className="todo">not built yet</span>}</div>
      {hint && <div className="muted small">{hint}</div>}
    </div>
  );
}

export function Todo({ children = 'not built yet' }) {
  return <span className="todo">{children}</span>;
}

export const formatTime = (iso) => (iso ? new Date(iso).toLocaleString() : '-');
