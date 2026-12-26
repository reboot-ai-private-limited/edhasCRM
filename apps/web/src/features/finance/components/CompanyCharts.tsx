'use client';

import type { ReactNode } from 'react';
import { COST_KINDS, COST_LABELS, type CompanyReportDto, type CostKind } from '@edhas/contracts';
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { istDate } from '@/lib/dates';
import { formatMoney } from '@/lib/format';

// Fixed order, one colour per kind of cost whatever is shown; checked for colour-blind separation.
const GOODS = '#257de0';
const COLOR: Record<CostKind, string> = { SALARY: '#f47230', INCENTIVE: '#d03b6f', TADA: '#00b894', GIFT: '#f2a600', SERVICE: '#ee7fac', SAMPLE: '#008a17', OTHER: '#6a4ce2' };
const PROFIT = '#52514e';

export const monthName = (m: string) => new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', month: 'short', year: '2-digit' }).format(new Date(`${m}-01T00:00:00Z`));
const short = (paise: number) => new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 }).format(paise / 100);
const value = (v: number) => formatMoney(v);

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <figure className="break-inside-avoid rounded-lg border border-border bg-surface p-5">
      <figcaption className="mb-3 text-sm font-medium text-text">{title}</figcaption>
      {children}
    </figure>
  );
}

const Key = ({ items }: { items: Array<[string, string]> }) => (
  <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-muted">
    {items.map(([label, color]) => (
      <li key={label} className="flex items-center gap-1">
        <span className="size-2 rounded-sm" style={{ background: color }} /> {label}
      </li>
    ))}
  </ul>
);

export function CompanyCharts({ report }: { report: CompanyReportDto }) {
  const slices = [{ name: 'Goods sold', value: report.totals.goodsPaise, color: GOODS }, ...COST_KINDS.map((k) => ({ name: COST_LABELS[k], value: report.totals.costs[k], color: COLOR[k] }))].filter((s) => s.value > 0);
  const total = slices.reduce((n, s) => n + s.value, 0);
  // A month still to come has no net profit yet, rather than a zero.
  const now = istDate().slice(0, 7);
  const months = report.months.map((m) => ({ month: monthName(m.month), ...m.costs, profit: m.grossPaise, net: m.month > now ? null : m.netPaise }));
  const axis = { tick: { fontSize: 11 }, tickLine: false, axisLine: false };

  return (
    <div className="mb-6 grid gap-4 lg:grid-cols-2">
      <Panel title="Where the money went">
        {total === 0 ? (
          <p className="text-sm text-text-subtle">No costs in these months.</p>
        ) : (
          <div className="flex flex-wrap items-center gap-6">
            <div className="size-52 shrink-0" role="img" aria-label="Share of each cost; the figures are listed beside it">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={slices} dataKey="value" innerRadius="60%" outerRadius="100%" stroke="#fff" strokeWidth={2} isAnimationActive={false}>
                    {slices.map((s) => <Cell key={s.name} fill={s.color} />)}
                  </Pie>
                  <Tooltip formatter={value} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <ul className="min-w-56 flex-1 space-y-1 text-sm">
              {slices.map((s) => (
                <li key={s.name} className="flex items-center gap-2">
                  <span className="size-2.5 rounded-sm" style={{ background: s.color }} />
                  <span className="text-text-muted">{s.name}</span>
                  <span className="ml-auto tabular-nums">{formatMoney(s.value)}</span>
                  <span className="w-10 text-right tabular-nums text-text-subtle">{Math.round((s.value / total) * 100)}%</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Panel>
      <Panel title="Profit or loss by month">
        <div className="h-52">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={months}>
              <CartesianGrid vertical={false} stroke="var(--color-border)" />
              <XAxis dataKey="month" {...axis} />
              <YAxis tickFormatter={short} width={52} {...axis} />
              <ReferenceLine y={0} stroke="var(--color-border-strong)" />
              <Tooltip formatter={value} />
              <Line dataKey="net" name="Profit or loss" stroke={GOODS} strokeWidth={2} dot={{ r: 4 }} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </Panel>
      <div className="lg:col-span-2">
        <Panel title="Expenses and product profit by month">
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={months} barGap={2}>
                <CartesianGrid vertical={false} stroke="var(--color-border)" />
                <XAxis dataKey="month" {...axis} />
                <YAxis tickFormatter={short} width={52} {...axis} />
                <Tooltip formatter={value} />
                {COST_KINDS.map((k) => <Bar key={k} dataKey={k} name={COST_LABELS[k]} stackId="cost" fill={COLOR[k]} stroke="#fff" strokeWidth={1} maxBarSize={24} isAnimationActive={false} />)}
                <Bar dataKey="profit" name="Product profit" fill={PROFIT} maxBarSize={24} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <Key items={[...COST_KINDS.map((k): [string, string] => [COST_LABELS[k], COLOR[k]]), ['Product profit', PROFIT]]} />
        </Panel>
      </div>
    </div>
  );
}
