type Series = { label: string; values: (number | null)[]; color: string };

const W = 640;
const H = 180;
const PAD = { top: 12, right: 12, bottom: 24, left: 44 };

function niceMax(value: number) {
  if (value <= 5) return 5;
  const pow = 10 ** Math.floor(Math.log10(value));
  const n = value / pow;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * pow;
}

function compact(value: number) {
  return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(value);
}

export function LineChart({ title, days, series }: { title: string; days: string[]; series: Series[] }) {
  const all = series.flatMap((s) => s.values).filter((v): v is number => v !== null);
  const hasData = all.length > 0;
  const max = niceMax(Math.max(0, ...all));
  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const x = (i: number) => PAD.left + (days.length <= 1 ? 0 : (i / (days.length - 1)) * innerW);
  const y = (v: number) => PAD.top + innerH - (v / max) * innerH;
  const ticks = [0, 0.5, 1].map((t) => t * max);
  const labelIdx = days.length > 1 ? [0, Math.floor((days.length - 1) / 2), days.length - 1] : [0];

  return (
    <div className="rounded-xl bg-card p-5 border border-border shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-medium">{title}</h2>
        <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
          {series.map((s) => (
            <span key={s.label} className="flex items-center gap-1.5">
              <span className="inline-block size-2 rounded-full" style={{ background: s.color }} />
              {s.label}
            </span>
          ))}
        </div>
      </div>
      {hasData ? (
        <svg viewBox={`0 0 ${W} ${H}`} className="mt-3 h-auto w-full" role="img" aria-label={title}>
          {ticks.map((tick) => (
            <g key={tick}>
              <line x1={PAD.left} x2={W - PAD.right} y1={y(tick)} y2={y(tick)} stroke="currentColor" strokeOpacity={0.1} />
              <text x={PAD.left - 8} y={y(tick) + 4} textAnchor="end" fontSize={10} fill="currentColor" fillOpacity={0.55}>
                {compact(tick)}
              </text>
            </g>
          ))}
          {labelIdx.map((i) => (
            <text key={i} x={x(i)} y={H - 6} textAnchor={i === 0 ? "start" : i === days.length - 1 ? "end" : "middle"} fontSize={10} fill="currentColor" fillOpacity={0.55}>
              {days[i]?.slice(5)}
            </text>
          ))}
          {series.map((s) => {
            let path = "";
            let pen = false;
            s.values.forEach((value, i) => {
              if (value === null) {
                pen = false;
                return;
              }
              path += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(value).toFixed(1)} `;
              pen = true;
            });
            return <path key={s.label} d={path} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />;
          })}
        </svg>
      ) : (
        <p className="mt-6 text-sm text-muted-foreground">No data in this range yet.</p>
      )}
    </div>
  );
}

export function BarChart({ title, days, values, color }: { title: string; days: string[]; values: number[]; color: string }) {
  const max = niceMax(Math.max(0, ...values));
  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const slot = innerW / Math.max(1, values.length);
  const barW = Math.max(2, slot * 0.7);
  const total = values.reduce((a, b) => a + b, 0);

  return (
    <div className="rounded-xl bg-card p-5 border border-border shadow-card">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-medium">{title}</h2>
        <span className="text-xs text-muted-foreground">{total.toLocaleString()} total</span>
      </div>
      {total > 0 ? (
        <svg viewBox={`0 0 ${W} ${H}`} className="mt-3 h-auto w-full" role="img" aria-label={title}>
          {[0, 0.5, 1].map((t) => {
            const yy = PAD.top + innerH - t * innerH;
            return (
              <g key={t}>
                <line x1={PAD.left} x2={W - PAD.right} y1={yy} y2={yy} stroke="currentColor" strokeOpacity={0.1} />
                <text x={PAD.left - 8} y={yy + 4} textAnchor="end" fontSize={10} fill="currentColor" fillOpacity={0.55}>
                  {compact(t * max)}
                </text>
              </g>
            );
          })}
          {values.map((value, i) => {
            const h = (value / max) * innerH;
            return (
              <rect key={days[i]} x={PAD.left + i * slot + (slot - barW) / 2} y={PAD.top + innerH - h} width={barW} height={h} rx={2} fill={color}>
                <title>{`${days[i]}: ${value}`}</title>
              </rect>
            );
          })}
          <text x={PAD.left} y={H - 6} fontSize={10} fill="currentColor" fillOpacity={0.55}>{days[0]?.slice(5)}</text>
          <text x={W - PAD.right} y={H - 6} textAnchor="end" fontSize={10} fill="currentColor" fillOpacity={0.55}>{days[days.length - 1]?.slice(5)}</text>
        </svg>
      ) : (
        <p className="mt-6 text-sm text-muted-foreground">No data in this range yet.</p>
      )}
    </div>
  );
}
