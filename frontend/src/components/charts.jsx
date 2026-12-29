import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { inr } from '../lib/format';

function compactInr(value) {
  const rupees = Number(value || 0) / 100;
  if (rupees >= 10000000) return `₹${(rupees / 10000000).toFixed(1)}Cr`;
  if (rupees >= 100000) return `₹${(rupees / 100000).toFixed(1)}L`;
  if (rupees >= 1000) return `₹${(rupees / 1000).toFixed(1)}k`;
  return `₹${Math.round(rupees)}`;
}

function ChartTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  const point = payload[0].payload;
  return (
    <div className="rounded-xl border border-line bg-cream px-3.5 py-2.5 text-xs shadow-lift">
      <p className="font-semibold text-forest-950">{label}</p>
      <p className="mt-1 text-ink/80">Revenue: {inr(point.revenue)}</p>
      <p className="text-ink/80">Paid orders: {point.orders}</p>
    </div>
  );
}

/** Daily revenue area chart. `data` = [{ date: 'YYYY-MM-DD', revenue: paise, orders: n }] */
export default function SalesChart({ data = [], height = 260, accent = '#356853' }) {
  const rows = data.map((d) => ({ ...d, label: new Date(`${d.date}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' }) }));
  return (
    <div style={{ width: '100%', height }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id={`sales-fill-${accent.replace('#', '')}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={accent} stopOpacity={0.28} />
              <stop offset="100%" stopColor={accent} stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="#e6ddce" vertical={false} />
          <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#6e7168' }} tickLine={false} axisLine={false} minTickGap={28} />
          <YAxis tickFormatter={compactInr} tick={{ fontSize: 11, fill: '#6e7168' }} tickLine={false} axisLine={false} width={52} />
          <Tooltip content={<ChartTooltip />} cursor={{ stroke: '#c1d9ca', strokeWidth: 1 }} />
          <Area
            type="monotone"
            dataKey="revenue"
            stroke={accent}
            strokeWidth={2.2}
            fill={`url(#sales-fill-${accent.replace('#', '')})`}
            activeDot={{ r: 4, fill: accent, stroke: '#fcfaf6', strokeWidth: 2 }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
