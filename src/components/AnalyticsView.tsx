import { useState } from 'react';
import { useDisplayPrefs } from '../contexts/DisplayPrefsContext';
import { ArrowUpRight, AlertTriangle, Wrench, FileText } from 'lucide-react';
import type { AnalyticsSummary, ServiceTicket, StoreSettings, TabKey } from '../types';
import { formatMoney, formatShortDate, getPaymentMethods, TICKET_STATUS_LABELS } from '../utils/format';

interface AnalyticsViewProps {
  analytics: AnalyticsSummary | null;
  tickets: ServiceTicket[];
  settings: StoreSettings;
  rangeDays: 1 | 7 | 30 | 90;
  onRangeChange: (days: 1 | 7 | 30 | 90) => void;
  onNavigate: (tab: TabKey) => void;
}

function calcDeltaPct(current: number, prev: number): { label: string; positive: boolean } | null {
  if (prev <= 0) return null;
  const pct = Math.round(((current - prev) / prev) * 100);
  return {
    label: `${pct >= 0 ? '+' : ''}${pct}% vs prior`,
    positive: pct >= 0,
  };
}

export function AnalyticsView({
  analytics,
  tickets,
  settings,
  rangeDays,
  onRangeChange,
  onNavigate,
}: AnalyticsViewProps) {
  const { isDesktopView } = useDisplayPrefs();
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [chartMetric, setChartMetric] = useState<'financial' | 'orders'>('financial');

  if (!analytics) {
    return (
      <div className="h-full grid grid-cols-2 lg:grid-cols-4 gap-1.5 sm:gap-2 content-start">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-18 sm:h-20 bg-white border border-slate-200 rounded-lg animate-pulse" />
        ))}
      </div>
    );
  }

  const maxDailyFinancial = Math.max(
    1000,
    ...analytics.dailySeries.map((d) => Math.max(d.revenueCents, d.profitCents)),
  );
  const maxDailyOrders = Math.max(1, ...analytics.dailySeries.map((d) => d.orders));
  const totalCategoryRevenue = Math.max(
    1,
    analytics.categorySplit.reduce((acc, c) => acc + c.revenueCents, 0),
  );
  const marginPct =
    analytics.totalRevenueCents > 0
      ? Math.round((analytics.totalProfitCents / analytics.totalRevenueCents) * 100)
      : 0;

  const revDelta = calcDeltaPct(analytics.totalRevenueCents, analytics.prevRevenueCents);
  const urgentTickets = tickets.filter((t) => t.status !== 'completed').slice(0, 3);
  const paymentMethods = getPaymentMethods(settings).slice(0, 4);

  const categoryColors: Record<string, string> = {
    Computers: 'bg-blue-600',
    Printers: 'bg-slate-700',
    Accessories: 'bg-emerald-600',
    Services: 'bg-amber-600',
  };

  const rangeLabel =
    rangeDays === 1 ? 'Today' : rangeDays === 7 ? '7-Day' : rangeDays === 30 ? '30-Day' : '90-Day';

  return (
    <div
      className={`h-full flex flex-col gap-1.5 sm:gap-2 ${
        isDesktopView ? 'overflow-hidden' : 'overflow-y-auto lg:overflow-hidden'
      }`}
    >
      {/* Row 1: 4-Column Executive KPI Strip */}
      <div
        className={`grid gap-1.5 sm:gap-2 shrink-0 ${
          isDesktopView ? 'grid-cols-4' : 'grid-cols-2 lg:grid-cols-4'
        }`}
      >
        <div className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 sm:px-3 sm:py-2 min-w-0">
          <div className="flex items-center justify-between gap-1 text-[10px] sm:text-[11px] text-slate-500">
            <span className="truncate">{rangeLabel} Revenue</span>
            <span className="font-mono tabular-nums shrink-0">{analytics.orderCount} sales</span>
          </div>
          <div className="mt-0.5 text-base sm:text-lg font-display font-bold text-slate-900 tabular-nums truncate">
            {formatMoney(analytics.totalRevenueCents, settings)}
          </div>
          <div className="text-[10px] sm:text-[11px] flex items-center justify-between gap-1 tabular-nums">
            <span className="text-slate-500 truncate">
              Avg {formatMoney(analytics.avgTicketCents, settings)}
            </span>
            {revDelta && (
              <span className={`shrink-0 ${revDelta.positive ? 'text-emerald-700' : 'text-red-700'}`}>
                {revDelta.label}
              </span>
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 sm:px-3 sm:py-2 min-w-0">
          <div className="flex items-center justify-between gap-1 text-[10px] sm:text-[11px] text-slate-500">
            <span className="truncate">Profit &amp; {settings.taxLabel}</span>
            <span className="font-mono tabular-nums text-emerald-700 shrink-0">{marginPct}%</span>
          </div>
          <div className="mt-0.5 text-base sm:text-lg font-display font-bold text-slate-900 tabular-nums truncate">
            {formatMoney(analytics.totalProfitCents, settings)}
          </div>
          <div className="text-[10px] sm:text-[11px] text-slate-500 font-mono tabular-nums flex items-center justify-between gap-1">
            <span className="truncate">Tax: {formatMoney(analytics.totalTaxCents, settings)}</span>
            {analytics.voidedCount > 0 && (
              <span className="text-red-600 shrink-0">{analytics.voidedCount}v</span>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('documents')}
          className="bg-white border border-slate-200 hover:border-slate-300 rounded-lg px-2.5 py-1.5 sm:px-3 sm:py-2 text-left transition-colors cursor-pointer min-w-0"
        >
          <div className="flex items-center justify-between gap-1 text-[10px] sm:text-[11px] text-slate-500">
            <span className="truncate">Invoices &amp; Quotes</span>
            <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          </div>
          <div className="mt-0.5 text-base sm:text-lg font-display font-bold text-slate-900 tabular-nums truncate">
            {formatMoney(analytics.unpaidInvoicesBalanceCents, settings)}
          </div>
          <div className="text-[10px] sm:text-[11px] text-slate-500 tabular-nums flex items-center justify-between gap-1">
            <span className="truncate">{analytics.unpaidInvoicesCount} unpaid</span>
            <span className="text-blue-700 shrink-0">{analytics.openQuotesCount} quotes</span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('inventory')}
          className="bg-white border border-slate-200 hover:border-slate-300 rounded-lg px-2.5 py-1.5 sm:px-3 sm:py-2 text-left transition-colors cursor-pointer min-w-0"
        >
          <div className="flex items-center justify-between gap-1 text-[10px] sm:text-[11px] text-slate-500">
            <span className="truncate">Stock Value</span>
            <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          </div>
          <div className="mt-0.5 text-base sm:text-lg font-display font-bold text-slate-900 tabular-nums truncate">
            {formatMoney(analytics.inventoryRetailCents, settings)}
          </div>
          <div className="text-[10px] sm:text-[11px] tabular-nums flex items-center justify-between gap-1">
            <span className="text-slate-500 truncate">{analytics.totalUnitsInStock} units</span>
            <span className={`shrink-0 ${analytics.lowStockCount > 0 ? 'text-amber-700 font-medium' : 'text-emerald-700'}`}>
              {analytics.lowStockCount > 0 ? `${analytics.lowStockCount} low` : 'Nominal'}
            </span>
          </div>
        </button>
      </div>

      {/* Row 2: Revenue/Profit Chart + Department & Tender Mix */}
      <div
        className={`grid gap-2 flex-1 min-h-0 ${
          isDesktopView ? 'grid-cols-12' : 'grid-cols-1 lg:grid-cols-12'
        }`}
      >
        <div
          className={`bg-white border border-slate-200 rounded-lg p-3 flex flex-col min-h-[150px] ${
            isDesktopView ? 'col-span-7' : 'lg:col-span-7 min-h-[190px]'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div>
              <h2 className="text-xs font-display font-semibold text-slate-900">
                {chartMetric === 'financial'
                  ? `Revenue vs. Profit (${settings.currencyCode})`
                  : 'Daily Order Volume'}
              </h2>
              <p className="text-[11px] text-slate-500">
                Hover bars for daily revenue, profit, tax &amp; order count
              </p>
            </div>
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-md">
                <button
                  type="button"
                  onClick={() => setChartMetric('financial')}
                  className={`px-2 py-0.5 text-[11px] font-medium rounded cursor-pointer ${
                    chartMetric === 'financial' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Rev/Profit
                </button>
                <button
                  type="button"
                  onClick={() => setChartMetric('orders')}
                  className={`px-2 py-0.5 text-[11px] font-medium rounded cursor-pointer ${
                    chartMetric === 'orders' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Orders
                </button>
              </div>
              <div className="flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-md">
                {(
                  [
                    { d: 1, label: '1D' },
                    { d: 7, label: '7D' },
                    { d: 30, label: '30D' },
                    { d: 90, label: '90D' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.d}
                    type="button"
                    onClick={() => onRangeChange(opt.d)}
                    className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                      rangeDays === opt.d ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="mt-1.5 flex-1 min-h-0 flex flex-col justify-end relative">
            {hoveredIdx !== null && analytics.dailySeries[hoveredIdx] && (
              <div className="absolute top-0 right-0 bg-slate-900 text-white px-2.5 py-1 rounded text-[11px] font-mono tabular-nums z-10 pointer-events-none">
                {formatShortDate(analytics.dailySeries[hoveredIdx].date)} · Rev{' '}
                {formatMoney(analytics.dailySeries[hoveredIdx].revenueCents, settings)} · Profit{' '}
                {formatMoney(analytics.dailySeries[hoveredIdx].profitCents, settings)} ·{' '}
                {analytics.dailySeries[hoveredIdx].orders} sales
              </div>
            )}
            <div className="h-full flex items-end gap-1 pt-5 pb-0.5">
              {analytics.dailySeries.map((day, idx) => {
                const revH = Math.max(4, Math.round((day.revenueCents / maxDailyFinancial) * 100));
                const profH = Math.max(2, Math.round((day.profitCents / maxDailyFinancial) * 100));
                const ordH = Math.max(4, Math.round((day.orders / maxDailyOrders) * 100));
                const step = rangeDays === 90 ? 15 : rangeDays === 30 ? 5 : 1;
                const showLabel =
                  idx % step === 0 || idx === analytics.dailySeries.length - 1;
                return (
                  <div
                    key={day.date}
                    onMouseEnter={() => setHoveredIdx(idx)}
                    onMouseLeave={() => setHoveredIdx(null)}
                    className="flex-1 h-full flex flex-col justify-end items-center group cursor-pointer"
                  >
                    <div className="w-full flex-1 flex items-end justify-center gap-0.5 px-0.5">
                      {chartMetric === 'financial' ? (
                        <>
                          <div
                            style={{ height: `${revH}%` }}
                            className="flex-1 max-w-[16px] bg-blue-600 group-hover:bg-blue-700 rounded-t-xs transition-all"
                          />
                          <div
                            style={{ height: `${profH}%` }}
                            className="flex-1 max-w-[12px] bg-emerald-500 group-hover:bg-emerald-600 rounded-t-xs transition-all"
                          />
                        </>
                      ) : (
                        <div
                          style={{ height: `${ordH}%` }}
                          className="flex-1 max-w-[18px] bg-slate-800 group-hover:bg-blue-600 rounded-t-xs transition-all"
                        />
                      )}
                    </div>
                    <span className="mt-1 text-[10px] text-slate-400 font-mono tabular-nums h-3 leading-none whitespace-nowrap">
                      {showLabel ? formatShortDate(day.date) : ''}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <div
          className={`bg-white border border-slate-200 rounded-lg p-3 flex flex-col justify-between gap-2 ${
            isDesktopView ? 'col-span-5' : 'lg:col-span-5'
          }`}
        >
          <div>
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-display font-semibold text-slate-900">
                Department Performance
              </h2>
              <span className="text-[11px] font-mono text-slate-500">
                Cost Stock: {formatMoney(analytics.inventoryCostCents, settings)}
              </span>
            </div>
            <div className="mt-2 space-y-1.5">
              {analytics.categorySplit.length === 0 ? (
                <div className="text-xs text-slate-500 py-2">No sales recorded in this period.</div>
              ) : (
                analytics.categorySplit.map((cat) => {
                  const pct = Math.round((cat.revenueCents / totalCategoryRevenue) * 100);
                  const barClass = categoryColors[cat.category] ?? 'bg-slate-500';
                  return (
                    <div key={cat.category} className="space-y-0.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-medium text-slate-700">
                          {cat.category}{' '}
                          <span className="text-slate-400 font-mono">({cat.qty} qty)</span>
                        </span>
                        <span className="font-mono tabular-nums text-slate-600">
                          {formatMoney(cat.revenueCents, settings)} · {pct}%
                        </span>
                      </div>
                      <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                        <div className={`h-full ${barClass}`} style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          <div className="border-t border-slate-100 pt-2">
            <div className="flex items-center justify-between mb-1">
              <span className="text-[11px] font-medium text-slate-700">Tender Mix</span>
              <span className="text-[10px] font-mono text-slate-500">
                M-Pesa API: {analytics.mpesaCompletedCount} ok · {analytics.mpesaReversedCount} rev
              </span>
            </div>
            <div
              className="grid gap-1.5"
              style={{
                gridTemplateColumns: `repeat(${Math.min(4, paymentMethods.length)}, minmax(0, 1fr))`,
              }}
            >
              {paymentMethods.map((method) => {
                const found = analytics.paymentSplit.find((p) => p.method === method);
                return (
                  <div
                    key={method}
                    className="bg-slate-50 border border-slate-200/80 rounded px-2 py-1"
                  >
                    <div className="text-[10px] text-slate-500 truncate">
                      {method} {found?.count ? `(${found.count})` : ''}
                    </div>
                    <div className="text-[11px] font-mono font-semibold text-slate-900 tabular-nums truncate">
                      {formatMoney(found?.totalCents ?? 0, settings)}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Row 3: Compact Bottom Lists */}
      <div
        className={`grid gap-2 shrink-0 ${
          isDesktopView ? 'grid-cols-12' : 'grid-cols-1 lg:grid-cols-12'
        }`}
      >
        <div
          className={`bg-white border border-slate-200 rounded-lg overflow-hidden ${
            isDesktopView ? 'col-span-6' : 'lg:col-span-6'
          }`}
        >
          <div className="px-3 py-1.5 border-b border-slate-100 flex items-center justify-between">
            <h3 className="text-xs font-display font-semibold text-slate-900">
              Top Hardware &amp; Services
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="text-[11px] text-blue-600 hover:underline cursor-pointer"
            >
              Open Reports
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {analytics.topItems.slice(0, 3).map((item) => (
              <div
                key={item.sku}
                className="px-3 py-1.5 flex items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0 truncate">
                  <span className="font-medium text-slate-800">{item.name}</span>
                  <span className="text-[11px] text-slate-500 font-mono"> · {item.qty} sold</span>
                </div>
                <div className="font-mono tabular-nums shrink-0 text-right">
                  <span className="font-semibold text-slate-900">
                    {formatMoney(item.revenueCents, settings)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div
          className={`bg-white border border-slate-200 rounded-lg overflow-hidden ${
            isDesktopView ? 'col-span-6' : 'lg:col-span-6'
          }`}
        >
          <div className="px-3 py-1.5 border-b border-slate-100 flex items-center justify-between">
            <h3 className="text-xs font-display font-semibold text-slate-900">
              Operations Watchlist
            </h3>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate('documents')}
                className="text-[11px] text-blue-600 hover:underline cursor-pointer flex items-center gap-0.5"
              >
                <FileText className="w-3 h-3" />
                <span>Quotes &amp; Invoices</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('service')}
                className="text-[11px] text-blue-600 hover:underline cursor-pointer"
              >
                Service Bench
              </button>
            </div>
          </div>
          <div className="divide-y divide-slate-100">
            {analytics.lowStockItems.slice(0, 1).map((item) => (
              <div
                key={`stock-${item.id}`}
                className="px-3 py-1.5 flex items-center justify-between gap-2 text-xs"
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  <div className="truncate font-medium text-slate-800">{item.name}</div>
                </div>
                <span className="font-mono text-amber-700 tabular-nums shrink-0">
                  {item.stockQty} left
                </span>
              </div>
            ))}
            {urgentTickets.slice(0, 2).map((t) => (
              <div
                key={`ticket-${t.id}`}
                className="px-3 py-1.5 flex items-center justify-between gap-2 text-xs"
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <Wrench className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                  <div className="truncate text-slate-800">
                    <span className="font-mono font-medium">{t.ticketNo}</span> · {t.deviceModel}
                  </div>
                </div>
                <span className="text-[11px] text-slate-600 shrink-0">
                  {TICKET_STATUS_LABELS[t.status] ?? t.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
