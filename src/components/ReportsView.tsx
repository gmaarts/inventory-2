import { useMemo, useState } from 'react';
import { useDisplayPrefs } from '../contexts/DisplayPrefsContext';
import {
  Search,
  Download,
  Printer,
  RotateCcw,
  Undo2,
  Truck,
  FileMinus,
} from 'lucide-react';
import type {
  BusinessDocument,
  CatalogItem,
  MpesaPublicConfig,
  MpesaTransaction,
  RegisterShift,
  Sale,
  StoreSettings,
} from '../types';
import {
  downloadCsv,
  formatDateTime,
  formatMoney,
  formatShortDate,
  formatWarrantyExpiry,
  getPaymentMethods,
} from '../utils/format';
import type { PrintablePayload } from './PrintableDocumentModal';

type ReportSubTab = 'sales' | 'tax_mpesa' | 'shifts' | 'inventory';

interface ReportsViewProps {
  sales: Sale[];
  shifts: RegisterShift[];
  catalog: CatalogItem[];
  mpesaTransactions: MpesaTransaction[];
  documents: BusinessDocument[];
  settings: StoreSettings;
  mpesaConfig: MpesaPublicConfig | null;
  onVoidSale: (saleId: number) => Promise<void>;
  onReverseMpesa: (payload: {
    mpesaReceiptNo: string;
    amountCents: number;
    remarks: string;
    saleId: number;
    voidSaleAlso: boolean;
  }) => Promise<string>;
  onGenerateDeliveryNoteFromSale: (saleId: number) => Promise<BusinessDocument>;
  onGenerateCreditNoteFromSale: (saleId: number, reason: string) => Promise<BusinessDocument>;
  onPrint: (payload: PrintablePayload) => void;
}

export function ReportsView({
  sales,
  shifts,
  catalog,
  mpesaTransactions,
  documents,
  settings,
  mpesaConfig,
  onVoidSale,
  onReverseMpesa,
  onGenerateDeliveryNoteFromSale,
  onGenerateCreditNoteFromSale,
  onPrint,
}: ReportsViewProps) {
  const { isDesktopView } = useDisplayPrefs();
  const paymentMethods = useMemo(() => getPaymentMethods(settings), [settings]);
  const [subTab, setSubTab] = useState<ReportSubTab>('sales');
  const [search, setSearch] = useState('');
  const [methodFilter, setMethodFilter] = useState<string>('All');
  const [statusFilter, setStatusFilter] = useState<'all' | 'completed' | 'voided'>('all');
  const [dateWindow, setDateWindow] = useState<'today' | '7d' | '30d' | 'all'>('30d');
  const [selectedSaleId, setSelectedSaleId] = useState<number | null>(sales[0]?.id ?? null);
  const [confirmVoidId, setConfirmVoidId] = useState<number | null>(null);
  const [voiding, setVoiding] = useState(false);

  const [showReverseBar, setShowReverseBar] = useState(false);
  const [reverseRemarks, setReverseRemarks] = useState('Customer refund reversal');
  const [reverseVoidAlso, setReverseVoidAlso] = useState(true);
  const [reversing, setReversing] = useState(false);
  const [docBusy, setDocBusy] = useState(false);
  const [actionMsg, setActionMsg] = useState('');
  const [actionErr, setActionErr] = useState('');

  const dateCutoffMs = useMemo(() => {
    if (dateWindow === 'all') return 0;
    const now = new Date();
    if (dateWindow === 'today') {
      now.setHours(0, 0, 0, 0);
      return now.getTime();
    }
    const days = dateWindow === '7d' ? 7 : 30;
    return Date.now() - days * 86400000;
  }, [dateWindow]);

  const filteredSales = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sales.filter((s) => {
      if (dateCutoffMs > 0 && new Date(s.createdAt).getTime() < dateCutoffMs) return false;
      if (statusFilter !== 'all' && s.status !== statusFilter) return false;
      if (methodFilter !== 'All' && s.paymentMethod !== methodFilter) return false;
      if (!q) return true;
      const matchesMeta =
        s.receiptNo.toLowerCase().includes(q) ||
        s.customerName.toLowerCase().includes(q) ||
        (s.paymentReference ?? '').toLowerCase().includes(q);
      const matchesSerial = s.items.some(
        (item) =>
          (item.serialNo ?? '').toLowerCase().includes(q) ||
          item.itemName.toLowerCase().includes(q),
      );
      return matchesMeta || matchesSerial;
    });
  }, [sales, dateCutoffMs, statusFilter, methodFilter, search]);

  const activeSale = filteredSales.find((s) => s.id === selectedSaleId) ?? filteredSales[0] ?? null;

  const totals = useMemo(() => {
    return filteredSales.reduce(
      (acc, s) => {
        if (s.status !== 'voided') {
          acc.revenue += s.totalCents;
          acc.tax += s.taxCents;
          acc.discount += s.discountCents;
          acc.profit += s.profitCents;
          acc.completedCount += 1;
        } else {
          acc.voidedCount += 1;
          acc.voidedTotal += s.totalCents;
        }
        return acc;
      },
      {
        revenue: 0,
        tax: 0,
        discount: 0,
        profit: 0,
        completedCount: 0,
        voidedCount: 0,
        voidedTotal: 0,
      },
    );
  }, [filteredSales]);

  const productValuation = useMemo(() => {
    const products = catalog.filter((i) => i.itemType === 'product');
    return products.reduce(
      (acc, p) => {
        acc.units += p.stockQty;
        acc.costCents += p.unitCostCents * p.stockQty;
        acc.retailCents += p.priceCents * p.stockQty;
        if (p.stockQty <= p.reorderLevel) acc.lowStock += 1;
        return acc;
      },
      { units: 0, costCents: 0, retailCents: 0, lowStock: 0 },
    );
  }, [catalog]);

  const creditNotesTotalCents = useMemo(
    () =>
      documents
        .filter((d) => d.docType === 'credit_note')
        .reduce((a, d) => a + d.totalCents, 0),
    [documents],
  );

  const handleExportSalesCsv = () => {
    const rows: Array<Array<string | number>> = [
      [
        'Receipt No',
        'Status',
        'Date',
        'Customer',
        'Payment Method',
        'Reference',
        `Subtotal (${settings.currencyCode})`,
        `Discount (${settings.currencyCode})`,
        `${settings.taxLabel} (${settings.currencyCode})`,
        `Total (${settings.currencyCode})`,
        `Profit (${settings.currencyCode})`,
      ],
      ...filteredSales.map((s) => [
        s.receiptNo,
        s.status === 'voided' ? 'Voided' : 'Completed',
        new Date(s.createdAt).toISOString(),
        s.customerName,
        s.paymentMethod,
        s.paymentReference || '',
        (s.subtotalCents / 100).toFixed(settings.currencyDecimals),
        (s.discountCents / 100).toFixed(settings.currencyDecimals),
        (s.taxCents / 100).toFixed(settings.currencyDecimals),
        (s.totalCents / 100).toFixed(settings.currencyDecimals),
        (s.profitCents / 100).toFixed(settings.currencyDecimals),
      ]),
    ];
    downloadCsv(`gmaarts-sales-report-${new Date().toISOString().slice(0, 10)}.csv`, rows);
  };

  const handleExportShiftsCsv = () => {
    const rows: Array<Array<string | number>> = [
      [
        'Shift ID',
        'Cashier',
        'Status',
        'Opened At',
        'Closed At',
        'Opening Float',
        'Total Sales',
        'Expected Cash',
        'Counted Cash',
        'Variance',
      ],
      ...shifts.map((s) => [
        s.id,
        s.openedBy,
        s.status,
        s.openedAt,
        s.closedAt || '',
        (s.openingFloatCents / 100).toFixed(settings.currencyDecimals),
        (s.totalSalesCents / 100).toFixed(settings.currencyDecimals),
        (s.expectedCashCents / 100).toFixed(settings.currencyDecimals),
        (s.countedCashCents / 100).toFixed(settings.currencyDecimals),
        (s.varianceCents / 100).toFixed(settings.currencyDecimals),
      ]),
    ];
    downloadCsv(`gmaarts-shifts-zreports-${new Date().toISOString().slice(0, 10)}.csv`, rows);
  };

  const handleExportInventoryCsv = () => {
    const rows: Array<Array<string | number>> = [
      ['SKU', 'Item Name', 'Category', 'Type', 'Stock Qty', 'Unit Cost', 'Unit Price', 'Stock Cost Value', 'Stock Retail Value'],
      ...catalog.map((c) => [
        c.sku,
        c.name,
        c.category,
        c.itemType,
        c.itemType === 'service' ? 'N/A' : c.stockQty,
        (c.unitCostCents / 100).toFixed(settings.currencyDecimals),
        (c.priceCents / 100).toFixed(settings.currencyDecimals),
        c.itemType === 'service' ? '0' : ((c.unitCostCents * c.stockQty) / 100).toFixed(settings.currencyDecimals),
        c.itemType === 'service' ? '0' : ((c.priceCents * c.stockQty) / 100).toFixed(settings.currencyDecimals),
      ]),
    ];
    downloadCsv(`gmaarts-inventory-valuation-${new Date().toISOString().slice(0, 10)}.csv`, rows);
  };

  const canReverseActiveSale =
    Boolean(activeSale) &&
    activeSale!.status !== 'voided' &&
    Boolean(activeSale!.paymentReference) &&
    (activeSale!.paymentMethod.toLowerCase().includes('mpesa') ||
      activeSale!.paymentMethod.toLowerCase().includes('m-pesa') ||
      activeSale!.paymentMethod === 'Split') &&
    mpesaConfig?.allowReversals !== false;

  return (
    <div className="h-full flex flex-col gap-2 overflow-hidden">
      {/* Sub-navigation + Contextual Export/Print */}
      <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-0.5 p-0.5 bg-slate-200/70 rounded-md overflow-x-auto">
          {(
            [
              { key: 'sales', label: 'Sales & Receipts' },
              { key: 'tax_mpesa', label: 'Tax & M-Pesa Log' },
              { key: 'shifts', label: 'Shifts & Z-Reports' },
              { key: 'inventory', label: 'Stock Valuation' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setSubTab(tab.key)}
              className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                subTab === tab.key ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {subTab === 'sales' && (
            <>
              <div className="flex items-center gap-0.5 p-0.5 bg-slate-200/70 rounded-md text-[11px]">
                {(
                  [
                    { key: 'today', label: 'Today' },
                    { key: '7d', label: '7D' },
                    { key: '30d', label: '30D' },
                    { key: 'all', label: 'All' },
                  ] as const
                ).map((w) => (
                  <button
                    key={w.key}
                    type="button"
                    onClick={() => setDateWindow(w.key)}
                    className={`px-2 py-0.5 rounded font-medium cursor-pointer ${
                      dateWindow === w.key ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    {w.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={handleExportSalesCsv}
                className="h-8 px-2.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 rounded-md text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>CSV</span>
              </button>
            </>
          )}

          {subTab === 'tax_mpesa' && (
            <button
              type="button"
              onClick={() =>
                onPrint({
                  kind: 'summary_report',
                  title: `${settings.taxLabel} & M-PESA AUDIT REPORT`,
                  subtitle: `${dateWindow.toUpperCase()} Period`,
                  metrics: [
                    { label: 'Gross Sales', value: formatMoney(totals.revenue, settings) },
                    { label: `Output ${settings.taxLabel}`, value: formatMoney(totals.tax, settings) },
                    { label: 'Net Ex-Tax', value: formatMoney(totals.revenue - totals.tax, settings) },
                    { label: 'Credit Notes', value: formatMoney(creditNotesTotalCents, settings) },
                  ],
                  headers: ['Time', 'Type', 'Phone', 'M-Pesa Ref', 'Amount', 'Status'],
                  rows: mpesaTransactions.slice(0, 30).map((m) => [
                    formatDateTime(m.createdAt),
                    m.txType,
                    m.phoneNumber || '—',
                    m.mpesaReceiptNo || '—',
                    formatMoney(m.amountCents, settings),
                    m.status,
                  ]),
                })
              }
              className="h-8 px-3 bg-slate-900 hover:bg-slate-800 text-white rounded-md text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print Tax Summary</span>
            </button>
          )}

          {subTab === 'shifts' && (
            <button
              type="button"
              onClick={handleExportShiftsCsv}
              className="h-8 px-3 bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 rounded-md text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Shifts CSV</span>
            </button>
          )}

          {subTab === 'inventory' && (
            <>
              <button
                type="button"
                onClick={() =>
                  onPrint({
                    kind: 'summary_report',
                    title: 'INVENTORY VALUATION REPORT',
                    subtitle: `${catalog.filter((c) => c.itemType === 'product').length} SKUs`,
                    metrics: [
                      { label: 'Total Units', value: String(productValuation.units) },
                      { label: 'Cost Value', value: formatMoney(productValuation.costCents, settings) },
                      { label: 'Retail Value', value: formatMoney(productValuation.retailCents, settings) },
                      {
                        label: 'Potential Margin',
                        value: formatMoney(
                          productValuation.retailCents - productValuation.costCents,
                          settings,
                        ),
                      },
                    ],
                    headers: ['SKU', 'Item', 'Qty', 'Cost', 'Retail', 'Stock Value'],
                    rows: catalog
                      .filter((c) => c.itemType === 'product')
                      .map((c) => [
                        c.sku,
                        c.name.slice(0, 34),
                        String(c.stockQty),
                        formatMoney(c.unitCostCents, settings),
                        formatMoney(c.priceCents, settings),
                        formatMoney(c.priceCents * c.stockQty, settings),
                      ]),
                  })
                }
                className="h-8 px-3 bg-slate-900 hover:bg-slate-800 text-white rounded-md text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print Stock Sheet</span>
              </button>
              <button
                type="button"
                onClick={handleExportInventoryCsv}
                className="h-8 px-2.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 rounded-md text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>CSV</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* SUBTAB 1: SALES & RECEIPTS */}
      {subTab === 'sales' && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex flex-wrap items-center gap-1.5 flex-1">
              <div className="relative min-w-[180px] max-w-xs flex-1">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search receipt #, customer, ref, or serial #..."
                  className="w-full h-8 pl-8 pr-3 bg-white border border-slate-200 rounded-md text-xs text-slate-900 focus:outline-none focus:border-blue-600"
                />
              </div>
              <div className="flex items-center gap-0.5 p-0.5 bg-slate-200/70 rounded-md overflow-x-auto">
                {['All', ...paymentMethods, 'Split'].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMethodFilter(m)}
                    className={`px-2 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                      methodFilter === m ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
              <select
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.target.value as 'all' | 'completed' | 'voided')
                }
                aria-label="Status filter"
                className="h-8 px-2 bg-white border border-slate-200 rounded-md text-[11px] text-slate-700"
              >
                <option value="all">All Status</option>
                <option value="completed">Completed</option>
                <option value="voided">Voided</option>
              </select>
            </div>

            <div className="hidden xl:flex items-center gap-2.5 text-xs text-slate-600 font-mono tabular-nums">
              <span>{totals.completedCount} valid</span>
              <span aria-hidden="true">·</span>
              <span>Rev {formatMoney(totals.revenue, settings)}</span>
              <span aria-hidden="true">·</span>
              <span>
                {settings.taxLabel} {formatMoney(totals.tax, settings)}
              </span>
              <span aria-hidden="true">·</span>
              <span className="text-emerald-700 font-medium">
                Profit {formatMoney(totals.profit, settings)}
              </span>
            </div>
          </div>

          <div
            className={`flex-1 min-h-0 gap-1.5 sm:gap-2 ${
              isDesktopView
                ? 'grid grid-cols-12 overflow-hidden'
                : 'flex flex-col lg:grid lg:grid-cols-12 overflow-y-auto lg:overflow-hidden'
            }`}
          >
            <div
              className={`bg-white border border-slate-200 rounded-lg overflow-auto ${
                isDesktopView ? 'col-span-8 min-h-0' : 'lg:col-span-8 min-h-[250px] lg:min-h-0'
              }`}
            >
              <table className="w-full text-left border-collapse">
                <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-[11px] font-medium text-slate-500 z-10">
                  <tr>
                    <th className="py-1 px-1.5 sm:py-1.5 sm:px-2.5">Receipt #</th>
                    <th className="py-1 px-1.5 sm:py-1.5 sm:px-2.5">Date &amp; Time</th>
                    <th className="py-1 px-1.5 sm:py-1.5 sm:px-2.5">Customer</th>
                    <th className="py-1 px-1.5 sm:py-1.5 sm:px-2.5">Tender / Ref</th>
                    <th className="py-1 px-1.5 sm:py-1.5 sm:px-2.5">Status</th>
                    <th className="py-1 px-1.5 sm:py-1.5 sm:px-2.5 text-right">Profit</th>
                    <th className="py-1 px-1.5 sm:py-1.5 sm:px-2.5 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredSales.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-500">
                        No transactions match the current filter.
                      </td>
                    </tr>
                  ) : (
                    filteredSales.map((s) => {
                      const selected = activeSale?.id === s.id;
                      const isVoided = s.status === 'voided';
                      return (
                        <tr
                          key={s.id}
                          onClick={() => {
                            setSelectedSaleId(s.id);
                            setConfirmVoidId(null);
                            setShowReverseBar(false);
                            setActionMsg('');
                            setActionErr('');
                          }}
                          className={`cursor-pointer transition-colors ${
                            selected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                          } ${isVoided ? 'opacity-65' : ''}`}
                        >
                          <td className="py-1.5 px-2.5 font-mono font-medium text-slate-900 whitespace-nowrap">
                            {s.receiptNo}
                          </td>
                          <td className="py-1.5 px-2.5 text-slate-600 whitespace-nowrap font-mono text-[11px]">
                            {formatDateTime(s.createdAt)}
                          </td>
                          <td className="py-1.5 px-2.5 text-slate-800 truncate max-w-[140px]">
                            {s.customerName}
                          </td>
                          <td className="py-1.5 px-2.5 text-slate-600 whitespace-nowrap">
                            <span>{s.paymentMethod}</span>
                            {s.paymentReference && (
                              <span className="text-[10px] font-mono text-slate-400">
                                {' '}
                                · {s.paymentReference}
                              </span>
                            )}
                          </td>
                          <td className="py-1.5 px-2.5 whitespace-nowrap">
                            <span
                              className={`text-[11px] font-medium ${
                                isVoided ? 'text-red-700' : 'text-emerald-700'
                              }`}
                            >
                              {isVoided ? 'Voided' : 'Completed'}
                            </span>
                          </td>
                          <td className="py-1.5 px-2.5 text-right font-mono tabular-nums text-emerald-700 whitespace-nowrap">
                            {isVoided ? '—' : formatMoney(s.profitCents, settings)}
                          </td>
                          <td
                            className={`py-1.5 px-2.5 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                              isVoided ? 'line-through text-slate-400' : 'text-slate-900'
                            }`}
                          >
                            {formatMoney(s.totalCents, settings)}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            <div
              className={`bg-white border border-slate-200 rounded-lg flex flex-col ${
                isDesktopView ? 'col-span-4 min-h-0' : 'lg:col-span-4 min-h-[300px] lg:min-h-0'
              }`}
            >
              {!activeSale ? (
                <div className="flex-1 flex items-center justify-center text-xs text-slate-500 p-4">
                  Select a receipt from the ledger to inspect, print, or issue docs.
                </div>
              ) : (
                <>
                  <div className="px-3 py-2 border-b border-slate-100 space-y-1.5 shrink-0">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-mono text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                          <span>{activeSale.receiptNo}</span>
                          <span
                            className={`text-[10px] font-sans ${
                              activeSale.status === 'voided' ? 'text-red-700' : 'text-emerald-700'
                            }`}
                          >
                            · {activeSale.status === 'voided' ? 'Voided' : 'Completed'}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {activeSale.customerName} · {activeSale.paymentMethod}
                          {activeSale.paymentReference ? ` (${activeSale.paymentReference})` : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            onPrint({ kind: 'sale', sale: activeSale, defaultFormat: 'thermal' })
                          }
                          className="h-7 px-2 bg-slate-900 hover:bg-slate-800 text-white rounded text-[11px] font-medium flex items-center gap-1 cursor-pointer"
                        >
                          <Printer className="w-3 h-3" />
                          <span>Receipt</span>
                        </button>
                        {activeSale.status !== 'voided' && (
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmVoidId(
                                confirmVoidId === activeSale.id ? null : activeSale.id,
                              );
                              setShowReverseBar(false);
                            }}
                            className="h-7 px-2 border border-red-200 hover:bg-red-50 rounded text-[11px] font-medium text-red-700 flex items-center gap-1 cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>Void</span>
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1">
                      <button
                        type="button"
                        disabled={docBusy}
                        onClick={async () => {
                          setDocBusy(true);
                          setActionErr('');
                          try {
                            const dn = await onGenerateDeliveryNoteFromSale(activeSale.id);
                            onPrint({ kind: 'document', document: dn });
                          } catch (err) {
                            setActionErr(
                              err instanceof Error ? err.message : 'Failed to create delivery note.',
                            );
                          } finally {
                            setDocBusy(false);
                          }
                        }}
                        className="h-6 px-2 border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 rounded text-[11px] font-medium flex items-center gap-1 cursor-pointer"
                      >
                        <Truck className="w-3 h-3" />
                        <span>Delivery Note</span>
                      </button>
                      <button
                        type="button"
                        disabled={docBusy}
                        onClick={async () => {
                          setDocBusy(true);
                          setActionErr('');
                          try {
                            const cn = await onGenerateCreditNoteFromSale(
                              activeSale.id,
                              `Credit note against Receipt ${activeSale.receiptNo}`,
                            );
                            onPrint({ kind: 'document', document: cn });
                          } catch (err) {
                            setActionErr(
                              err instanceof Error ? err.message : 'Failed to issue credit note.',
                            );
                          } finally {
                            setDocBusy(false);
                          }
                        }}
                        className="h-6 px-2 border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 rounded text-[11px] font-medium flex items-center gap-1 cursor-pointer"
                      >
                        <FileMinus className="w-3 h-3" />
                        <span>Credit Note</span>
                      </button>
                      {canReverseActiveSale && (
                        <button
                          type="button"
                          onClick={() => {
                            setShowReverseBar((v) => !v);
                            setConfirmVoidId(null);
                            setActionErr('');
                          }}
                          className="h-6 px-2 border border-amber-300 bg-amber-50 hover:bg-amber-100 rounded text-[11px] font-medium text-amber-800 flex items-center gap-1 cursor-pointer"
                        >
                          <Undo2 className="w-3 h-3" />
                          <span>Reverse M-Pesa</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {actionMsg && (
                    <div className="px-3 py-1.5 bg-emerald-50 border-b border-emerald-200 text-[11px] text-emerald-800 shrink-0">
                      {actionMsg}
                    </div>
                  )}
                  {actionErr && (
                    <div className="px-3 py-1.5 bg-red-50 border-b border-red-200 text-[11px] text-red-700 shrink-0">
                      {actionErr}
                    </div>
                  )}

                  {showReverseBar && canReverseActiveSale && (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        setReversing(true);
                        setActionErr('');
                        setActionMsg('');
                        try {
                          const msg = await onReverseMpesa({
                            mpesaReceiptNo: activeSale.paymentReference,
                            amountCents: activeSale.totalCents,
                            remarks: reverseRemarks,
                            saleId: activeSale.id,
                            voidSaleAlso: reverseVoidAlso,
                          });
                          setActionMsg(msg);
                          setShowReverseBar(false);
                        } catch (err) {
                          setActionErr(err instanceof Error ? err.message : 'Reversal failed.');
                        } finally {
                          setReversing(false);
                        }
                      }}
                      className="px-3 py-2 bg-amber-50 border-b border-amber-200 space-y-1.5 text-[11px] shrink-0"
                    >
                      <div className="font-medium text-amber-900">
                        Daraja M-Pesa Reversal · Ref {activeSale.paymentReference}
                      </div>
                      <input
                        type="text"
                        required
                        value={reverseRemarks}
                        onChange={(e) => setReverseRemarks(e.target.value)}
                        placeholder="Reversal reason"
                        className="w-full h-7 px-2 bg-white border border-amber-300 rounded"
                      />
                      <div className="flex items-center justify-between gap-2">
                        <label className="inline-flex items-center gap-1 text-amber-900 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={reverseVoidAlso}
                            onChange={(e) => setReverseVoidAlso(e.target.checked)}
                          />
                          <span>Void &amp; restore stock</span>
                        </label>
                        <button
                          type="submit"
                          disabled={reversing}
                          className="h-6 px-2.5 bg-amber-700 hover:bg-amber-800 disabled:opacity-50 text-white rounded font-medium cursor-pointer"
                        >
                          {reversing ? 'Sending...' : 'Send Reversal'}
                        </button>
                      </div>
                    </form>
                  )}

                  {confirmVoidId === activeSale.id && activeSale.status !== 'voided' && (
                    <div className="px-3 py-2 bg-red-50 border-b border-red-200 flex items-center justify-between gap-2 text-[11px] shrink-0">
                      <span className="text-red-800">Void receipt &amp; restore inventory stock?</span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={voiding}
                          onClick={async () => {
                            setVoiding(true);
                            try {
                              await onVoidSale(activeSale.id);
                              setConfirmVoidId(null);
                            } finally {
                              setVoiding(false);
                            }
                          }}
                          className="h-6 px-2 bg-red-700 hover:bg-red-800 text-white rounded font-medium cursor-pointer"
                        >
                          {voiding ? 'Voiding...' : 'Confirm Void'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmVoidId(null)}
                          className="h-6 px-2 bg-white border border-red-200 text-slate-700 rounded cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-100 px-3">
                    {activeSale.items.map((item) => (
                      <div
                        key={item.id}
                        className="py-1.5 flex items-start justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-slate-900 truncate">{item.itemName}</div>
                          <div className="text-[11px] text-slate-500 font-mono">
                            {item.sku} · {item.qty} × {formatMoney(item.unitPriceCents, settings)}
                          </div>
                          {(item.serialNo || item.warrantyDays > 0) && (
                            <div className="text-[10px] text-slate-500 font-mono mt-0.5">
                              {item.serialNo ? `SN: ${item.serialNo}` : ''}
                              {item.serialNo && item.warrantyDays > 0 ? ' · ' : ''}
                              {item.warrantyDays > 0
                                ? `Warranty: ${formatWarrantyExpiry(activeSale.createdAt, item.warrantyDays)}`
                                : ''}
                            </div>
                          )}
                        </div>
                        <div className="font-mono tabular-nums font-medium text-slate-900 shrink-0">
                          {formatMoney(item.lineTotalCents, settings)}
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="p-3 bg-slate-50 border-t border-slate-200 space-y-1 text-xs shrink-0">
                    <div className="flex justify-between text-slate-600">
                      <span>Subtotal</span>
                      <span className="font-mono tabular-nums">
                        {formatMoney(activeSale.subtotalCents, settings)}
                      </span>
                    </div>
                    {activeSale.discountCents > 0 && (
                      <div className="flex justify-between text-emerald-700">
                        <span>Discount</span>
                        <span className="font-mono tabular-nums">
                          -{formatMoney(activeSale.discountCents, settings)}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between text-slate-600">
                      <span>
                        {settings.taxLabel} ({settings.taxMode === 'inclusive' ? 'Incl.' : 'Excl.'})
                      </span>
                      <span className="font-mono tabular-nums">
                        {formatMoney(activeSale.taxCents, settings)}
                      </span>
                    </div>
                    <div className="flex justify-between font-bold text-sm text-slate-900 pt-1 border-t border-slate-200">
                      <span>Total</span>
                      <span className="font-mono tabular-nums">
                        {formatMoney(activeSale.totalCents, settings)}
                      </span>
                    </div>
                    <div className="flex justify-between text-[11px] text-emerald-700 pt-0.5">
                      <span>Gross Profit</span>
                      <span className="font-mono tabular-nums">
                        {activeSale.status === 'voided'
                          ? '—'
                          : formatMoney(activeSale.profitCents, settings)}
                      </span>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </>
      )}

      {/* SUBTAB 2: TAX & M-PESA AUDIT LOG */}
      {subTab === 'tax_mpesa' && (
        <div className="flex-1 min-h-0 flex flex-col gap-2 overflow-hidden">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 shrink-0">
            <div className="bg-white border border-slate-200 rounded-lg px-3 py-2">
              <div className="text-[11px] text-slate-500">Taxable Net Sales</div>
              <div className="text-base font-display font-bold text-slate-900 font-mono tabular-nums">
                {formatMoney(totals.revenue - totals.tax, settings)}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg px-3 py-2">
              <div className="text-[11px] text-slate-500">
                Output {settings.taxLabel} ({settings.defaultTaxRate}%)
              </div>
              <div className="text-base font-display font-bold text-blue-700 font-mono tabular-nums">
                {formatMoney(totals.tax, settings)}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg px-3 py-2">
              <div className="text-[11px] text-slate-500">Voided / Cancelled Sales</div>
              <div className="text-base font-display font-bold text-red-700 font-mono tabular-nums">
                {formatMoney(totals.voidedTotal, settings)} ({totals.voidedCount})
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg px-3 py-2">
              <div className="text-[11px] text-slate-500">Credit Notes Issued</div>
              <div className="text-base font-display font-bold text-slate-900 font-mono tabular-nums">
                {formatMoney(creditNotesTotalCents, settings)}
              </div>
            </div>
          </div>

          <div className="flex-1 min-h-0 bg-white border border-slate-200 rounded-lg overflow-auto">
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-[11px] font-medium text-slate-500 z-10">
                <tr>
                  <th className="py-1.5 px-2.5">Timestamp</th>
                  <th className="py-1.5 px-2.5">Channel / Type</th>
                  <th className="py-1.5 px-2.5">Phone</th>
                  <th className="py-1.5 px-2.5">M-Pesa Receipt</th>
                  <th className="py-1.5 px-2.5">Env</th>
                  <th className="py-1.5 px-2.5">Status</th>
                  <th className="py-1.5 px-2.5">Details</th>
                  <th className="py-1.5 px-2.5 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {mpesaTransactions.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-slate-500">
                      No M-Pesa STK Push, C2B, or reversal transactions logged yet.
                    </td>
                  </tr>
                ) : (
                  mpesaTransactions.map((tx) => (
                    <tr key={tx.id} className="hover:bg-slate-50">
                      <td className="py-1.5 px-2.5 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                        {formatDateTime(tx.createdAt)}
                      </td>
                      <td className="py-1.5 px-2.5 font-mono text-[11px] text-slate-800 whitespace-nowrap">
                        {tx.txType}
                      </td>
                      <td className="py-1.5 px-2.5 font-mono text-[11px] text-slate-700 whitespace-nowrap">
                        {tx.phoneNumber || '—'}
                      </td>
                      <td className="py-1.5 px-2.5 font-mono font-medium text-slate-900 whitespace-nowrap">
                        {tx.mpesaReceiptNo || '—'}
                      </td>
                      <td className="py-1.5 px-2.5 text-[11px] text-slate-500 uppercase whitespace-nowrap">
                        {tx.environment}
                      </td>
                      <td className="py-1.5 px-2.5 whitespace-nowrap">
                        <span
                          className={`text-[11px] font-medium capitalize ${
                            tx.status === 'completed'
                              ? 'text-emerald-700'
                              : tx.status === 'reversed'
                                ? 'text-amber-700'
                                : tx.status === 'pending'
                                  ? 'text-blue-700'
                                  : 'text-red-700'
                          }`}
                        >
                          {tx.status}
                        </span>
                      </td>
                      <td className="py-1.5 px-2.5 text-[11px] text-slate-500 truncate max-w-[220px]">
                        {tx.resultDesc || '—'}
                      </td>
                      <td className="py-1.5 px-2.5 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                        {formatMoney(tx.amountCents, settings)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SUBTAB 3: SHIFTS & Z-REPORTS */}
      {subTab === 'shifts' && (
        <div className="flex-1 min-h-0 bg-white border border-slate-200 rounded-lg overflow-auto">
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-[11px] font-medium text-slate-500 z-10">
              <tr>
                <th className="py-1.5 px-2.5">Shift</th>
                <th className="py-1.5 px-2.5">Cashier</th>
                <th className="py-1.5 px-2.5">Opened</th>
                <th className="py-1.5 px-2.5">Closed</th>
                <th className="py-1.5 px-2.5">Status</th>
                <th className="py-1.5 px-2.5 text-right">Float</th>
                <th className="py-1.5 px-2.5 text-right">Sales</th>
                <th className="py-1.5 px-2.5 text-right">Expected</th>
                <th className="py-1.5 px-2.5 text-right">Counted</th>
                <th className="py-1.5 px-2.5 text-right">Variance</th>
                <th className="py-1.5 px-2.5 text-right">Z-Report</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {shifts.length === 0 ? (
                <tr>
                  <td colSpan={11} className="py-8 text-center text-slate-500">
                    No register shifts recorded yet.
                  </td>
                </tr>
              ) : (
                shifts.map((sh) => (
                  <tr key={sh.id} className="hover:bg-slate-50">
                    <td className="py-1.5 px-2.5 font-mono text-slate-700">#{sh.id}</td>
                    <td className="py-1.5 px-2.5 font-medium text-slate-900">{sh.openedBy}</td>
                    <td className="py-1.5 px-2.5 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                      {formatDateTime(sh.openedAt)}
                    </td>
                    <td className="py-1.5 px-2.5 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                      {sh.closedAt ? formatDateTime(sh.closedAt) : 'Active'}
                    </td>
                    <td className="py-1.5 px-2.5 capitalize">
                      <span
                        className={`text-[11px] font-medium ${
                          sh.status === 'open' ? 'text-blue-700' : 'text-emerald-700'
                        }`}
                      >
                        {sh.status}
                      </span>
                    </td>
                    <td className="py-1.5 px-2.5 text-right font-mono tabular-nums">
                      {formatMoney(sh.openingFloatCents, settings)}
                    </td>
                    <td className="py-1.5 px-2.5 text-right font-mono tabular-nums font-medium">
                      {formatMoney(sh.totalSalesCents, settings)}
                    </td>
                    <td className="py-1.5 px-2.5 text-right font-mono tabular-nums">
                      {formatMoney(sh.expectedCashCents, settings)}
                    </td>
                    <td className="py-1.5 px-2.5 text-right font-mono tabular-nums">
                      {formatMoney(sh.countedCashCents, settings)}
                    </td>
                    <td
                      className={`py-1.5 px-2.5 text-right font-mono tabular-nums font-semibold ${
                        sh.varianceCents < 0 ? 'text-red-700' : 'text-emerald-700'
                      }`}
                    >
                      {formatMoney(sh.varianceCents, settings)}
                    </td>
                    <td className="py-1.5 px-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => onPrint({ kind: 'z_report', shift: sh })}
                        className="h-6 px-2 border border-slate-200 hover:bg-slate-100 rounded text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Printer className="w-3 h-3" />
                        <span>Print</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* SUBTAB 4: INVENTORY VALUATION */}
      {subTab === 'inventory' && (
        <div className="flex-1 min-h-0 flex flex-col gap-2 overflow-hidden">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 shrink-0">
            <div className="bg-white border border-slate-200 rounded-lg px-3 py-2">
              <div className="text-[11px] text-slate-500">Units on Hand</div>
              <div className="text-base font-display font-bold text-slate-900 font-mono tabular-nums">
                {productValuation.units} units
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg px-3 py-2">
              <div className="text-[11px] text-slate-500">Total Cost Value</div>
              <div className="text-base font-display font-bold text-slate-900 font-mono tabular-nums">
                {formatMoney(productValuation.costCents, settings)}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg px-3 py-2">
              <div className="text-[11px] text-slate-500">Total Retail Value</div>
              <div className="text-base font-display font-bold text-blue-700 font-mono tabular-nums">
                {formatMoney(productValuation.retailCents, settings)}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg px-3 py-2">
              <div className="text-[11px] text-slate-500">Unrealized Margin</div>
              <div className="text-base font-display font-bold text-emerald-700 font-mono tabular-nums">
                {formatMoney(productValuation.retailCents - productValuation.costCents, settings)}
              </div>
            </div>
          </div>

          <div className="flex-1 min-h-0 bg-white border border-slate-200 rounded-lg overflow-auto">
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-[11px] font-medium text-slate-500 z-10">
                <tr>
                  <th className="py-1.5 px-2.5">SKU</th>
                  <th className="py-1.5 px-2.5">Item Name</th>
                  <th className="py-1.5 px-2.5">Category</th>
                  <th className="py-1.5 px-2.5 text-right">Qty</th>
                  <th className="py-1.5 px-2.5 text-right">Unit Cost</th>
                  <th className="py-1.5 px-2.5 text-right">Unit Price</th>
                  <th className="py-1.5 px-2.5 text-right">Cost Value</th>
                  <th className="py-1.5 px-2.5 text-right">Retail Value</th>
                  <th className="py-1.5 px-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {catalog
                  .filter((c) => c.itemType === 'product')
                  .map((c) => {
                    const low = c.stockQty <= c.reorderLevel;
                    return (
                      <tr key={c.id} className="hover:bg-slate-50">
                        <td className="py-1.5 px-2.5 font-mono text-slate-600">{c.sku}</td>
                        <td className="py-1.5 px-2.5 font-medium text-slate-900">{c.name}</td>
                        <td className="py-1.5 px-2.5 text-slate-600">{c.category}</td>
                        <td className="py-1.5 px-2.5 text-right font-mono tabular-nums">
                          {c.stockQty}
                        </td>
                        <td className="py-1.5 px-2.5 text-right font-mono tabular-nums text-slate-600">
                          {formatMoney(c.unitCostCents, settings)}
                        </td>
                        <td className="py-1.5 px-2.5 text-right font-mono tabular-nums">
                          {formatMoney(c.priceCents, settings)}
                        </td>
                        <td className="py-1.5 px-2.5 text-right font-mono tabular-nums text-slate-600">
                          {formatMoney(c.unitCostCents * c.stockQty, settings)}
                        </td>
                        <td className="py-1.5 px-2.5 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {formatMoney(c.priceCents * c.stockQty, settings)}
                        </td>
                        <td className="py-1.5 px-2.5">
                          <span
                            className={`text-[11px] font-medium ${
                              c.stockQty <= 0
                                ? 'text-red-700'
                                : low
                                  ? 'text-amber-700'
                                  : 'text-emerald-700'
                            }`}
                          >
                            {c.stockQty <= 0 ? 'Out of Stock' : low ? 'Low Stock' : 'Healthy'}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
