// A tiny bar chart in plain SVG: alerts started per minute.
export default function AlertsChart({ points }) {
  if (!points?.length) return <p className="muted">No alerts yet. Replay the demo storm to see data.</p>;

  const width = 720;
  const height = 140;
  const max = Math.max(...points.map((p) => p.count));
  const barWidth = Math.max(2, width / points.length - 1);

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="chart" role="img" aria-label="Alerts per minute">
      {points.map((p, i) => {
        const h = Math.max(1, (p.count / max) * (height - 20));
        return (
          <rect key={p.minute} x={i * (width / points.length)} y={height - h} width={barWidth} height={h}>
            <title>{`${new Date(p.minute).toLocaleTimeString()}: ${p.count} alerts`}</title>
          </rect>
        );
      })}
      <text x="4" y="12" className="chart-label">peak {max}/min</text>
    </svg>
  );
}
