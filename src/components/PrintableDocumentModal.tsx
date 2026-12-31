import { useEffect, useMemo, useState } from 'react';
import { Printer, X, FileText, Receipt } from 'lucide-react';
import type {
  BarcodeSettings,
  BusinessDocument,
  OpenShiftSummary,
  PrintableDocKey,
  RegisterShift,
  Sale,
  ServiceTicket,
  StoreSettings,
} from '../types';
import {
  formatDateTime,
  formatMoney,
  formatShortDate,
  formatWarrantyExpiry,
  isLogoEnabledForDoc,
  isSignStampEnabledForDoc,
  TICKET_STATUS_LABELS,
} from '../utils/format';
import {
  buildReceiptQrPayload,
  isBarcodeEnabledForDoc,
  parseBarcodeSettings,
} from '../lib/barcode';
import { BarcodeGraphic } from './BarcodeGraphic';
import { DigitalSealGraphic } from './DigitalSealGraphic';

export type PrintablePayload =
  | { kind: 'sale'; sale: Sale; defaultFormat?: 'thermal' | 'a4' }
  | { kind: 'document'; document: BusinessDocument }
  | { kind: 'ticket'; ticket: ServiceTicket }
  | { kind: 'z_report'; shift: RegisterShift; summary?: OpenShiftSummary }
  | {
      kind: 'summary_report';
      title: string;
      subtitle: string;
      metrics: Array<{ label: string; value: string }>;
      headers: string[];
      rows: Array<string[]>;
    };

interface PrintableDocumentModalProps {
  payload: PrintablePayload | null;
  settings: StoreSettings;
  onClose: () => void;
}

const DOC_TITLES: Record<string, string> = {
  quotation: 'QUOTATION / PROFORMA',
  invoice: 'TAX INVOICE',
  delivery_note: 'DELIVERY NOTE',
  credit_note: 'CREDIT NOTE',
};

function resolveDocKey(
  payload: PrintablePayload | null,
  saleFormat: 'thermal' | 'a4',
): PrintableDocKey | null {
  if (!payload) return null;
  if (payload.kind === 'sale') {
    return saleFormat === 'thermal' ? 'thermal_receipt' : 'a4_receipt';
  }
  if (payload.kind === 'ticket') return 'job_card';
  if (payload.kind === 'z_report') return 'z_report';
  if (payload.kind === 'summary_report') return 'summary_report';
  const dt = payload.document.docType;
  if (
    dt === 'invoice' ||
    dt === 'quotation' ||
    dt === 'delivery_note' ||
    dt === 'credit_note'
  ) {
    return dt;
  }
  return 'invoice';
}

export function PrintableDocumentModal({
  payload,
  settings,
  onClose,
}: PrintableDocumentModalProps) {
  const [saleFormat, setSaleFormat] = useState<'thermal' | 'a4'>(
    payload?.kind === 'sale' ? payload.defaultFormat ?? 'thermal' : 'a4',
  );
  const barcodeSettings = useMemo(
    () => parseBarcodeSettings(settings.barcodeSettingsJson),
    [settings.barcodeSettingsJson],
  );
  const currentDocKey = resolveDocKey(payload, saleFormat);
  const [includeSignStamp, setIncludeSignStamp] = useState<boolean>(() =>
    currentDocKey ? isSignStampEnabledForDoc(settings, currentDocKey) : true,
  );
  const [includeLogo, setIncludeLogo] = useState<boolean>(() =>
    currentDocKey ? isLogoEnabledForDoc(settings, currentDocKey) : false,
  );
  const [includeBarcode, setIncludeBarcode] = useState<boolean>(() =>
    currentDocKey ? isBarcodeEnabledForDoc(barcodeSettings, currentDocKey) : false,
  );

  useEffect(() => {
    if (payload?.kind === 'sale') {
      const fmt = payload.defaultFormat ?? 'thermal';
      setSaleFormat(fmt);
      const dk = fmt === 'thermal' ? 'thermal_receipt' : 'a4_receipt';
      setIncludeSignStamp(isSignStampEnabledForDoc(settings, dk));
      setIncludeLogo(isLogoEnabledForDoc(settings, dk));
      setIncludeBarcode(isBarcodeEnabledForDoc(barcodeSettings, dk));
    } else if (payload) {
      const dk = resolveDocKey(payload, 'a4');
      setIncludeSignStamp(dk ? isSignStampEnabledForDoc(settings, dk) : true);
      setIncludeLogo(dk ? isLogoEnabledForDoc(settings, dk) : false);
      setIncludeBarcode(dk ? isBarcodeEnabledForDoc(barcodeSettings, dk) : false);
    }
  }, [payload, settings, barcodeSettings]);

  if (!payload) return null;

  const isThermal =
    (payload.kind === 'sale' && saleFormat === 'thermal') || payload.kind === 'z_report';

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="fixed inset-0 bg-slate-950/60 z-50 flex flex-col items-center justify-start overflow-y-auto p-4 print:static print:bg-white print:p-0 print:overflow-visible">
      {/* Toolbar (hidden on print) */}
      <div className="w-full max-w-3xl mb-3 bg-white border border-slate-200 rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2 print:hidden shrink-0">
        <div className="flex items-center gap-2 text-xs font-medium text-slate-800">
          {payload.kind === 'sale' && (
            <div className="flex items-center gap-0.5 p-0.5 bg-slate-100 rounded border border-slate-200">
              <button
                type="button"
                onClick={() => {
                  setSaleFormat('thermal');
                  setIncludeSignStamp(isSignStampEnabledForDoc(settings, 'thermal_receipt'));
                  setIncludeLogo(isLogoEnabledForDoc(settings, 'thermal_receipt'));
                  setIncludeBarcode(isBarcodeEnabledForDoc(barcodeSettings, 'thermal_receipt'));
                }}
                className={`px-2 py-1 rounded text-[11px] font-medium flex items-center gap-1 cursor-pointer ${
                  saleFormat === 'thermal' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                <Receipt className="w-3 h-3" />
                <span>80mm Thermal</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSaleFormat('a4');
                  setIncludeSignStamp(isSignStampEnabledForDoc(settings, 'a4_receipt'));
                  setIncludeLogo(isLogoEnabledForDoc(settings, 'a4_receipt'));
                  setIncludeBarcode(isBarcodeEnabledForDoc(barcodeSettings, 'a4_receipt'));
                }}
                className={`px-2 py-1 rounded text-[11px] font-medium flex items-center gap-1 cursor-pointer ${
                  saleFormat === 'a4' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                <FileText className="w-3 h-3" />
                <span>A4 Tax Receipt</span>
              </button>
            </div>
          )}
          {payload.kind === 'document' && (
            <span>
              {DOC_TITLES[payload.document.docType] ?? 'DOCUMENT'} ·{' '}
              <span className="font-mono">{payload.document.docNo}</span>
            </span>
          )}
          {payload.kind === 'ticket' && (
            <span>
              Service Job Card · <span className="font-mono">{payload.ticket.ticketNo}</span>
            </span>
          )}
          {payload.kind === 'z_report' && <span>Register Shift Z-Report</span>}
          {payload.kind === 'summary_report' && <span>{payload.title}</span>}
        </div>

        <div className="flex items-center gap-2">
          {settings.logoUrl && (
            <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-700 cursor-pointer select-none px-1.5 py-1 rounded hover:bg-slate-50">
              <input
                type="checkbox"
                checked={includeLogo}
                onChange={(e) => setIncludeLogo(e.target.checked)}
              />
              <span>Logo</span>
            </label>
          )}
          {barcodeSettings.enabled && (
            <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-700 cursor-pointer select-none px-1.5 py-1 rounded hover:bg-slate-50">
              <input
                type="checkbox"
                checked={includeBarcode}
                onChange={(e) => setIncludeBarcode(e.target.checked)}
              />
              <span>Code</span>
            </label>
          )}
          <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-700 cursor-pointer select-none px-1.5 py-1 rounded hover:bg-slate-50">
            <input
              type="checkbox"
              checked={includeSignStamp}
              onChange={(e) => setIncludeSignStamp(e.target.checked)}
            />
            <span>Sign &amp; Stamp</span>
          </label>
          <button
            type="button"
            onClick={handlePrint}
            className="h-7 px-3 bg-blue-600 hover:bg-blue-700 text-white rounded text-xs font-medium flex items-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print / Save PDF</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="h-7 px-2 border border-slate-200 hover:bg-slate-50 text-slate-600 rounded text-xs flex items-center gap-1 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            <span>Close</span>
          </button>
        </div>
      </div>

      {/* Printable Document Canvas */}
      <div
        id="printable-sheet"
        className={`bg-white border border-slate-200 shadow-sm text-slate-900 ${
          isThermal
            ? 'thermal-80mm w-[320px] p-4 font-mono text-[11px]'
            : 'w-full max-w-3xl p-7 text-xs'
        }`}
      >
        {/* 1. THERMAL 80MM RECEIPT */}
        {payload.kind === 'sale' && saleFormat === 'thermal' && (
          <div className="space-y-2">
            <div className="text-center border-b border-dashed border-slate-300 pb-2">
              {includeLogo && settings.logoUrl && (
                <img
                  src={settings.logoUrl}
                  alt={settings.storeName}
                  referrerPolicy="no-referrer"
                  className="mx-auto h-10 max-w-[160px] object-contain mb-1"
                />
              )}
              <div className="font-bold text-sm">{settings.storeName}</div>
              {settings.tagline && (
                <div className="text-[9px] text-slate-500">{settings.tagline}</div>
              )}
              <div className="text-[10px] text-slate-600">
                {[settings.streetAddress, settings.branchLocation].filter(Boolean).join(', ')}
              </div>
              <div className="text-[10px] text-slate-600">
                Tel: {settings.storePhone} {settings.storeEmail ? `· ${settings.storeEmail}` : ''}
              </div>
              {(settings.taxId || settings.vatNumber) && (
                <div className="text-[10px] font-semibold mt-0.5">
                  {[
                    settings.taxId ? `PIN: ${settings.taxId}` : '',
                    settings.vatNumber ? `VAT/CU: ${settings.vatNumber}` : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
              )}
              <div className="mt-1.5 font-bold tracking-wide">
                {payload.sale.status === 'voided' ? 'VOIDED TAX RECEIPT' : 'OFFICIAL TAX RECEIPT'}
              </div>
            </div>

            <div className="text-[10px] space-y-0.5 border-b border-dashed border-slate-300 pb-2">
              <div className="flex justify-between">
                <span>Receipt #:</span>
                <span className="font-semibold">{payload.sale.receiptNo}</span>
              </div>
              <div className="flex justify-between">
                <span>Date:</span>
                <span>{formatDateTime(payload.sale.createdAt)}</span>
              </div>
              <div className="flex justify-between">
                <span>Customer:</span>
                <span className="truncate max-w-[175px]">{payload.sale.customerName}</span>
              </div>
              <div className="flex justify-between">
                <span>Payment:</span>
                <span>
                  {payload.sale.paymentMethod}
                  {payload.sale.paymentReference ? ` (${payload.sale.paymentReference})` : ''}
                </span>
              </div>
            </div>

            <div className="space-y-1.5 border-b border-dashed border-slate-300 pb-2">
              <div className="flex justify-between text-[10px] font-bold text-slate-600">
                <span>ITEM</span>
                <span>TOTAL</span>
              </div>
              {payload.sale.items.map((item) => (
                <div key={item.id}>
                  <div className="flex justify-between gap-2">
                    <span className="font-medium">{item.itemName}</span>
                    <span className="tabular-nums shrink-0">
                      {formatMoney(item.lineTotalCents, settings)}
                    </span>
                  </div>
                  <div className="text-[10px] text-slate-600">
                    {item.qty} × {formatMoney(item.unitPriceCents, settings)}
                    {item.serialNo ? ` · SN:${item.serialNo}` : ''}
                    {item.warrantyDays > 0 ? ` · ${item.warrantyDays}d War.` : ''}
                  </div>
                </div>
              ))}
            </div>

            <div className="space-y-0.5 border-b border-dashed border-slate-300 pb-2 tabular-nums">
              <div className="flex justify-between text-slate-600">
                <span>Subtotal</span>
                <span>{formatMoney(payload.sale.subtotalCents, settings)}</span>
              </div>
              {payload.sale.discountCents > 0 && (
                <div className="flex justify-between">
                  <span>Discount</span>
                  <span>-{formatMoney(payload.sale.discountCents, settings)}</span>
                </div>
              )}
              <div className="flex justify-between text-slate-600">
                <span>
                  {settings.taxLabel} ({settings.taxMode === 'inclusive' ? 'Incl.' : 'Excl.'})
                </span>
                <span>{formatMoney(payload.sale.taxCents, settings)}</span>
              </div>
              <div className="flex justify-between font-bold text-xs pt-1 border-t border-slate-200">
                <span>TOTAL PAID</span>
                <span>{formatMoney(payload.sale.totalCents, settings)}</span>
              </div>
              {payload.sale.paymentMethod === 'Split' && payload.sale.paymentSplits && (
                <div className="pt-1 text-[10px] text-slate-600">
                  {(
                    JSON.parse(payload.sale.paymentSplits) as Array<{
                      method: string;
                      amountCents: number;
                    }>
                  ).map((sp, i) => (
                    <div key={i} className="flex justify-between">
                      <span>{sp.method}</span>
                      <span>{formatMoney(sp.amountCents, settings)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {settings.mobileMoneyAccount && (
              <div className="text-center text-[10px] text-slate-600">
                {settings.mobileMoneyName}: {settings.mobileMoneyAccount}
              </div>
            )}
            <div className="text-center text-[10px] text-slate-600 pt-1">
              {settings.receiptFooter}
            </div>
            {includeSignStamp && (
              <ThermalSignAndStampBlock
                settings={settings}
                roleLabel={settings.signatoryTitle}
                docDate={payload.sale.createdAt}
                docRef={payload.sale.receiptNo}
              />
            )}
            {includeBarcode && barcodeSettings.enabled && (
              <DocBarcodeBlock
                mode="thermal"
                settings={settings}
                barcodeSettings={barcodeSettings}
                docType="receipt"
                docNo={payload.sale.receiptNo}
                dateIso={payload.sale.createdAt}
                totalFormatted={formatMoney(payload.sale.totalCents, settings)}
                customerName={payload.sale.customerName}
                paymentRef={payload.sale.paymentReference || payload.sale.paymentMethod}
              />
            )}
          </div>
        )}

        {/* 2. A4 FORMAL TAX RECEIPT OR BUSINESS DOCUMENT (QUOTE / INVOICE / DELIVERY NOTE / CREDIT NOTE) */}
        {((payload.kind === 'sale' && saleFormat === 'a4') || payload.kind === 'document') && (
          <A4CommercialDoc
            settings={settings}
            barcodeSettings={barcodeSettings}
            includeLogo={includeLogo}
            includeSignStamp={includeSignStamp}
            includeBarcode={includeBarcode && barcodeSettings.enabled}
            doc={
              payload.kind === 'document'
                ? payload.document
                : {
                    id: payload.sale.id,
                    userId: payload.sale.userId,
                    docType: 'receipt',
                    docNo: payload.sale.receiptNo,
                    status: payload.sale.status,
                    customerId: payload.sale.customerId,
                    customerName: payload.sale.customerName,
                    customerPhone: '',
                    customerEmail: '',
                    customerCompany: '',
                    customerTaxId: '',
                    relatedSaleId: payload.sale.id,
                    parentDocId: null,
                    referenceNo: payload.sale.paymentReference,
                    issueDate: payload.sale.createdAt,
                    dueDate: null,
                    taxRatePercent: settings.defaultTaxRate,
                    taxMode: settings.taxMode,
                    subtotalCents: payload.sale.subtotalCents,
                    discountCents: payload.sale.discountCents,
                    taxCents: payload.sale.taxCents,
                    totalCents: payload.sale.totalCents,
                    paidCents: payload.sale.totalCents,
                    paymentMethod: payload.sale.paymentMethod,
                    paymentReference: payload.sale.paymentReference,
                    notes: payload.sale.notes,
                    terms: settings.receiptFooter,
                    createdAt: payload.sale.createdAt,
                    updatedAt: payload.sale.createdAt,
                    items: payload.sale.items.map((it) => ({
                      id: it.id,
                      documentId: payload.sale.id,
                      catalogItemId: it.catalogItemId,
                      itemName: it.itemName,
                      sku: it.sku,
                      description: '',
                      qty: it.qty,
                      unitPriceCents: it.unitPriceCents,
                      lineTotalCents: it.lineTotalCents,
                      serialNo: it.serialNo,
                      warrantyDays: it.warrantyDays,
                    })),
                  }
            }
          />
        )}

        {/* 3. SERVICE REPAIR JOB CARD */}
        {payload.kind === 'ticket' && (
          <div className="space-y-4">
            <DocLetterhead
              settings={settings}
              includeLogo={includeLogo}
              title="SERVICE & REPAIR JOB CARD"
              docNo={payload.ticket.ticketNo}
              dateStr={formatDateTime(payload.ticket.intakeDate)}
              statusLabel={TICKET_STATUS_LABELS[payload.ticket.status] ?? payload.ticket.status}
            />

            <div className="grid grid-cols-2 gap-4 border border-slate-200 rounded p-3 bg-slate-50/50">
              <div className="space-y-1">
                <div className="text-[10px] font-semibold text-slate-500">CUSTOMER DETAILS</div>
                <div className="font-semibold text-slate-900">{payload.ticket.customerName}</div>
                <div className="text-slate-600 font-mono">
                  {payload.ticket.customerPhone || 'No phone provided'}
                </div>
              </div>
              <div className="space-y-1">
                <div className="text-[10px] font-semibold text-slate-500">DEVICE &amp; BENCH</div>
                <div className="font-semibold text-slate-900">
                  {payload.ticket.deviceType} · {payload.ticket.deviceModel}
                </div>
                <div className="text-slate-600 font-mono">
                  Serial #: {payload.ticket.serialNo || 'N/A'} · Tech: {payload.ticket.technician}
                </div>
              </div>
            </div>

            <div className="border border-slate-200 rounded p-3">
              <div className="text-[10px] font-semibold text-slate-500 mb-1">
                REPORTED ISSUE / DIAGNOSTIC NOTES
              </div>
              <div className="text-slate-800">{payload.ticket.issueSummary}</div>
            </div>

            {(() => {
              let parts: Array<{ sku: string; name: string; qty: number; priceCents: number }> = [];
              try {
                if (payload.ticket.partsUsed) parts = JSON.parse(payload.ticket.partsUsed);
              } catch {
                parts = [];
              }
              return parts.length > 0 ? (
                <table className="w-full border-collapse border border-slate-200">
                  <thead className="bg-slate-50 text-[11px] text-slate-600">
                    <tr>
                      <th className="py-1.5 px-2.5 text-left border-b border-slate-200">Part / SKU</th>
                      <th className="py-1.5 px-2.5 text-right border-b border-slate-200">Qty</th>
                      <th className="py-1.5 px-2.5 text-right border-b border-slate-200">Unit Price</th>
                      <th className="py-1.5 px-2.5 text-right border-b border-slate-200">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {parts.map((p, idx) => (
                      <tr key={idx}>
                        <td className="py-1.5 px-2.5">
                          <span className="font-medium">{p.name}</span>{' '}
                          <span className="font-mono text-[10px] text-slate-500">({p.sku})</span>
                        </td>
                        <td className="py-1.5 px-2.5 text-right font-mono tabular-nums">{p.qty}</td>
                        <td className="py-1.5 px-2.5 text-right font-mono tabular-nums">
                          {formatMoney(p.priceCents, settings)}
                        </td>
                        <td className="py-1.5 px-2.5 text-right font-mono tabular-nums font-medium">
                          {formatMoney(p.priceCents * p.qty, settings)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : null;
            })()}

            <div className="flex justify-end">
              <div className="w-64 space-y-1 border border-slate-200 rounded p-3 bg-slate-50 font-mono tabular-nums">
                <div className="flex justify-between">
                  <span className="text-slate-600">Estimated Fee</span>
                  <span>{formatMoney(payload.ticket.estimatedCents, settings)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Final / Total Fee</span>
                  <span>
                    {formatMoney(
                      payload.ticket.finalCents > 0
                        ? payload.ticket.finalCents
                        : payload.ticket.estimatedCents,
                      settings,
                    )}
                  </span>
                </div>
                <div className="flex justify-between text-emerald-700">
                  <span>Deposit Paid</span>
                  <span>-{formatMoney(payload.ticket.depositCents, settings)}</span>
                </div>
                <div className="flex justify-between font-bold text-sm pt-1 border-t border-slate-200">
                  <span>Balance Due</span>
                  <span>
                    {formatMoney(
                      Math.max(
                        0,
                        (payload.ticket.finalCents > 0
                          ? payload.ticket.finalCents
                          : payload.ticket.estimatedCents) - payload.ticket.depositCents,
                      ),
                      settings,
                    )}
                  </span>
                </div>
              </div>
            </div>

            {includeSignStamp && (
              <SignAndStampBlock
                settings={settings}
                leftLabel="Technician Sign-Off & QC"
                rightLabel="Customer Collection / Authorization"
                docDate={payload.ticket.intakeDate}
                docRef={payload.ticket.ticketNo}
              />
            )}
            {includeBarcode && barcodeSettings.enabled && (
              <DocBarcodeBlock
                mode="a4"
                settings={settings}
                barcodeSettings={barcodeSettings}
                docType="job_card"
                docNo={payload.ticket.ticketNo}
                dateIso={payload.ticket.intakeDate}
                totalFormatted={formatMoney(
                  payload.ticket.finalCents > 0
                    ? payload.ticket.finalCents
                    : payload.ticket.estimatedCents,
                  settings,
                )}
                customerName={payload.ticket.customerName}
                paymentRef={payload.ticket.deviceModel}
              />
            )}
          </div>
        )}

        {/* 4. REGISTER SHIFT Z-REPORT */}
        {payload.kind === 'z_report' && (
          <div className="space-y-2">
            <div className="text-center border-b border-dashed border-slate-300 pb-2">
              {includeLogo && settings.logoUrl && (
                <img
                  src={settings.logoUrl}
                  alt={settings.storeName}
                  referrerPolicy="no-referrer"
                  className="mx-auto h-9 max-w-[140px] object-contain mb-1"
                />
              )}
              <div className="font-bold text-sm">{settings.storeName}</div>
              <div className="text-[10px] text-slate-600">{settings.branchLocation}</div>
              <div className="mt-1 font-bold">SHIFT Z-REPORT / CLOSEOUT</div>
            </div>
            <div className="space-y-1 border-b border-dashed border-slate-300 pb-2 text-[10px]">
              <div className="flex justify-between">
                <span>Shift ID:</span>
                <span>#{payload.shift.id}</span>
              </div>
              <div className="flex justify-between">
                <span>Cashier:</span>
                <span>{payload.shift.openedBy}</span>
              </div>
              <div className="flex justify-between">
                <span>Opened:</span>
                <span>{formatDateTime(payload.shift.openedAt)}</span>
              </div>
              <div className="flex justify-between">
                <span>Closed:</span>
                <span>
                  {payload.shift.closedAt ? formatDateTime(payload.shift.closedAt) : 'Active Shift'}
                </span>
              </div>
            </div>
            <div className="space-y-1 tabular-nums border-b border-dashed border-slate-300 pb-2">
              <div className="flex justify-between">
                <span>Opening Float</span>
                <span>{formatMoney(payload.shift.openingFloatCents, settings)}</span>
              </div>
              {payload.summary && (
                <>
                  <div className="flex justify-between">
                    <span>Cash Sales</span>
                    <span>{formatMoney(payload.summary.cashSalesCents, settings)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Non-Cash (M-Pesa/Card)</span>
                    <span>{formatMoney(payload.summary.nonCashSalesCents, settings)}</span>
                  </div>
                </>
              )}
              <div className="flex justify-between font-semibold">
                <span>Total Shift Sales</span>
                <span>{formatMoney(payload.shift.totalSalesCents, settings)}</span>
              </div>
              <div className="flex justify-between">
                <span>Expected Drawer Cash</span>
                <span>{formatMoney(payload.shift.expectedCashCents, settings)}</span>
              </div>
              <div className="flex justify-between">
                <span>Counted Cash</span>
                <span>{formatMoney(payload.shift.countedCashCents, settings)}</span>
              </div>
              <div className="flex justify-between font-bold pt-1 border-t border-slate-200">
                <span>Variance (Over/Short)</span>
                <span>{formatMoney(payload.shift.varianceCents, settings)}</span>
              </div>
            </div>
            {payload.shift.notes && (
              <div className="text-[10px] text-slate-600">Notes: {payload.shift.notes}</div>
            )}
            {includeSignStamp && (
              <ThermalSignAndStampBlock
                settings={settings}
                roleLabel="Supervisor / Cashier"
                docDate={payload.shift.closedAt || payload.shift.openedAt}
                docRef={`Z-SHIFT-${payload.shift.id}`}
              />
            )}
            {includeBarcode && barcodeSettings.enabled && (
              <DocBarcodeBlock
                mode="thermal"
                settings={settings}
                barcodeSettings={barcodeSettings}
                docType="z_report"
                docNo={`Z-SHIFT-${payload.shift.id}`}
                dateIso={payload.shift.closedAt || payload.shift.openedAt}
                totalFormatted={formatMoney(payload.shift.totalSalesCents, settings)}
                customerName={payload.shift.openedBy}
              />
            )}
          </div>
        )}

        {/* 5. A4 SUMMARY / TAX / VALUATION REPORT */}
        {payload.kind === 'summary_report' && (
          <div className="space-y-4">
            <DocLetterhead
              settings={settings}
              includeLogo={includeLogo}
              title={payload.title}
              docNo={formatShortDate(new Date().toISOString())}
              dateStr={formatDateTime(new Date().toISOString())}
              statusLabel={payload.subtitle}
            />
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {payload.metrics.map((m) => (
                <div key={m.label} className="border border-slate-200 rounded p-2.5 bg-slate-50">
                  <div className="text-[10px] text-slate-500">{m.label}</div>
                  <div className="text-sm font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                    {m.value}
                  </div>
                </div>
              ))}
            </div>
            <table className="w-full border-collapse border border-slate-200 text-[11px]">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  {payload.headers.map((h) => (
                    <th key={h} className="py-1.5 px-2 text-left border-b border-slate-200">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {payload.rows.map((row, idx) => (
                  <tr key={idx}>
                    {row.map((cell, ci) => (
                      <td key={ci} className="py-1.5 px-2 font-mono tabular-nums">
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {includeSignStamp && (
              <SignAndStampBlock
                settings={settings}
                leftLabel={`Prepared By (${settings.signatoryTitle || 'Authorized Signatory'})`}
                rightLabel="Reviewed / Approved By"
                docDate={new Date().toISOString()}
                docRef={`RPT-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`}
              />
            )}
            {includeBarcode && barcodeSettings.enabled && (
              <DocBarcodeBlock
                mode="a4"
                settings={settings}
                barcodeSettings={barcodeSettings}
                docType="report"
                docNo={`RPT-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`}
                dateIso={new Date().toISOString()}
                customerName={payload.title}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function DocLetterhead({
  settings,
  includeLogo,
  title,
  docNo,
  dateStr,
  statusLabel,
}: {
  settings: StoreSettings;
  includeLogo: boolean;
  title: string;
  docNo: string;
  dateStr: string;
  statusLabel: string;
}) {
  return (
    <div className="flex items-start justify-between gap-4 border-b-2 border-slate-900 pb-3">
      <div className="flex items-start gap-3 min-w-0">
        {includeLogo && settings.logoUrl && (
          <img
            src={settings.logoUrl}
            alt={settings.storeName}
            referrerPolicy="no-referrer"
            className="h-14 max-w-[120px] object-contain shrink-0"
          />
        )}
        <div className="min-w-0">
          <div className="font-display font-bold text-lg text-slate-900 leading-tight">
            {settings.storeName}
          </div>
          {settings.tagline && (
            <div className="text-[11px] text-slate-600">{settings.tagline}</div>
          )}
          <div className="text-[11px] text-slate-600">
            {[settings.streetAddress, settings.branchLocation, settings.storePhone]
              .filter(Boolean)
              .join(' · ')}
          </div>
          <div className="text-[11px] text-slate-600">
            {[
              settings.storeEmail,
              settings.website,
              settings.taxId ? `Tax ID / PIN: ${settings.taxId}` : '',
              settings.registrationNo ? `Reg: ${settings.registrationNo}` : '',
              settings.vatNumber ? `VAT/CU: ${settings.vatNumber}` : '',
            ]
              .filter(Boolean)
              .join(' · ')}
          </div>
        </div>
      </div>
      <div className="text-right shrink-0">
        <div className="font-display font-bold text-base tracking-wide text-slate-900">{title}</div>
        <div className="font-mono font-semibold text-xs text-slate-800">{docNo}</div>
        <div className="text-[11px] text-slate-500">{dateStr}</div>
        <div className="text-[10px] font-semibold uppercase text-blue-700 mt-0.5">
          {statusLabel}
        </div>
      </div>
    </div>
  );
}

function A4CommercialDoc({
  settings,
  barcodeSettings,
  doc,
  includeLogo,
  includeSignStamp,
  includeBarcode,
}: {
  settings: StoreSettings;
  barcodeSettings: BarcodeSettings;
  doc: BusinessDocument;
  includeLogo: boolean;
  includeSignStamp: boolean;
  includeBarcode: boolean;
}) {
  const title =
    doc.docType === 'receipt'
      ? doc.status === 'voided'
        ? 'VOIDED TAX RECEIPT'
        : 'OFFICIAL TAX RECEIPT'
      : DOC_TITLES[doc.docType] ?? 'COMMERCIAL DOCUMENT';

  const isDeliveryNote = doc.docType === 'delivery_note';
  const isCreditNote = doc.docType === 'credit_note';
  const isInvoice = doc.docType === 'invoice';
  const balanceDueCents = Math.max(0, doc.totalCents - doc.paidCents);
  const resolvedTerms =
    doc.terms ||
    (doc.docType === 'quotation'
      ? settings.quoteTerms
      : doc.docType === 'invoice'
        ? settings.invoiceTerms
        : doc.docType === 'delivery_note'
          ? settings.deliveryTerms
          : '');
  const hasBank = Boolean(settings.bankName && settings.bankAccountNumber);

  return (
    <div className="space-y-4">
      <DocLetterhead
        settings={settings}
        includeLogo={includeLogo}
        title={title}
        docNo={doc.docNo}
        dateStr={`Issued: ${formatShortDate(doc.issueDate)}${
          doc.dueDate
            ? ` · ${doc.docType === 'quotation' ? 'Valid Until' : 'Due'}: ${formatShortDate(doc.dueDate)}`
            : ''
        }`}
        statusLabel={doc.status}
      />

      {/* Bill To / Ref Metadata */}
      <div className="grid grid-cols-2 gap-4 border border-slate-200 rounded p-3 bg-slate-50/50">
        <div className="space-y-0.5">
          <div className="text-[10px] font-semibold text-slate-500">
            {isDeliveryNote ? 'DELIVER TO' : 'BILL TO / CUSTOMER'}
          </div>
          <div className="font-semibold text-slate-900 text-sm">{doc.customerName}</div>
          {doc.customerCompany && <div className="text-slate-700">{doc.customerCompany}</div>}
          {(doc.customerPhone || doc.customerEmail) && (
            <div className="text-slate-600 font-mono text-[11px]">
              {[doc.customerPhone, doc.customerEmail].filter(Boolean).join(' · ')}
            </div>
          )}
          {doc.customerTaxId && (
            <div className="text-slate-600 font-mono text-[11px]">
              Client Tax ID / PIN: {doc.customerTaxId}
            </div>
          )}
        </div>
        <div className="space-y-0.5 text-right">
          <div className="text-[10px] font-semibold text-slate-500">REFERENCE &amp; PAYMENT</div>
          {doc.referenceNo && (
            <div className="font-mono text-slate-800">Ref / LPO: {doc.referenceNo}</div>
          )}
          {doc.paymentMethod && (
            <div className="text-slate-700">
              Method: {doc.paymentMethod}
              {doc.paymentReference ? ` (${doc.paymentReference})` : ''}
            </div>
          )}
          {settings.mobileMoneyAccount && !isDeliveryNote && !isCreditNote && (
            <div className="font-mono text-[11px] text-emerald-800">
              {settings.mobileMoneyName}: {settings.mobileMoneyAccount}
            </div>
          )}
        </div>
      </div>

      {/* Line Items Table */}
      <table className="w-full border-collapse border border-slate-200">
        <thead className="bg-slate-50 text-[11px] text-slate-600">
          <tr>
            <th className="py-1.5 px-2.5 text-left border-b border-slate-200">#</th>
            <th className="py-1.5 px-2.5 text-left border-b border-slate-200">Item &amp; Description</th>
            <th className="py-1.5 px-2.5 text-right border-b border-slate-200">Qty</th>
            {!isDeliveryNote && (
              <>
                <th className="py-1.5 px-2.5 text-right border-b border-slate-200">Unit Price</th>
                <th className="py-1.5 px-2.5 text-right border-b border-slate-200">Line Total</th>
              </>
            )}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {doc.items.map((item, idx) => (
            <tr key={item.id ?? idx}>
              <td className="py-2 px-2.5 font-mono text-slate-500 align-top">{idx + 1}</td>
              <td className="py-2 px-2.5">
                <div className="font-medium text-slate-900">{item.itemName}</div>
                <div className="text-[10px] font-mono text-slate-500">
                  {[
                    item.sku,
                    item.serialNo ? `SN: ${item.serialNo}` : '',
                    item.warrantyDays > 0
                      ? `Warranty: ${formatWarrantyExpiry(doc.issueDate, item.warrantyDays)}`
                      : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
                {item.description && (
                  <div className="text-[11px] text-slate-600 mt-0.5">{item.description}</div>
                )}
              </td>
              <td className="py-2 px-2.5 text-right font-mono tabular-nums align-top">{item.qty}</td>
              {!isDeliveryNote && (
                <>
                  <td className="py-2 px-2.5 text-right font-mono tabular-nums align-top">
                    {formatMoney(item.unitPriceCents, settings)}
                  </td>
                  <td className="py-2 px-2.5 text-right font-mono tabular-nums font-semibold align-top">
                    {isCreditNote ? '-' : ''}
                    {formatMoney(item.lineTotalCents, settings)}
                  </td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>

      {/* Totals & Notes */}
      <div className="grid grid-cols-12 gap-4 pt-1">
        <div className="col-span-7 space-y-2 text-[11px] text-slate-600">
          {doc.notes && (
            <div>
              <div className="font-semibold text-slate-800">Notes</div>
              <div>{doc.notes}</div>
            </div>
          )}
          {resolvedTerms && (
            <div>
              <div className="font-semibold text-slate-800">Terms &amp; Conditions</div>
              <div>{resolvedTerms}</div>
            </div>
          )}
          {hasBank && !isDeliveryNote && !isCreditNote && (
            <div className="border border-slate-200 rounded p-2 bg-slate-50/70">
              <div className="font-semibold text-slate-800">Bank Settlement Details</div>
              <div className="font-mono text-[10px] text-slate-700">
                {[
                  settings.bankName,
                  settings.bankBranch ? `Branch: ${settings.bankBranch}` : '',
                  settings.bankAccountName ? `A/C Name: ${settings.bankAccountName}` : '',
                  `A/C #: ${settings.bankAccountNumber}`,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
            </div>
          )}
        </div>

        {!isDeliveryNote && (
          <div className="col-span-5 border border-slate-200 rounded p-3 bg-slate-50 space-y-1 font-mono tabular-nums">
            <div className="flex justify-between text-slate-600">
              <span>Subtotal</span>
              <span>{formatMoney(doc.subtotalCents, settings)}</span>
            </div>
            {doc.discountCents > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>Discount</span>
                <span>-{formatMoney(doc.discountCents, settings)}</span>
              </div>
            )}
            <div className="flex justify-between text-slate-600">
              <span>
                {settings.taxLabel} ({doc.taxRatePercent}%{' '}
                {doc.taxMode === 'inclusive' ? 'Incl.' : 'Excl.'})
              </span>
              <span>{formatMoney(doc.taxCents, settings)}</span>
            </div>
            <div className="flex justify-between font-bold text-sm text-slate-900 pt-1 border-t border-slate-200">
              <span>{isCreditNote ? 'Total Credit' : 'Grand Total'}</span>
              <span>
                {isCreditNote ? '-' : ''}
                {formatMoney(doc.totalCents, settings)}
              </span>
            </div>
            {isInvoice && (
              <>
                <div className="flex justify-between text-emerald-700">
                  <span>Amount Paid</span>
                  <span>{formatMoney(doc.paidCents, settings)}</span>
                </div>
                <div className="flex justify-between font-bold text-slate-900 pt-1 border-t border-slate-200">
                  <span>Balance Due</span>
                  <span>{formatMoney(balanceDueCents, settings)}</span>
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* Configurable Signature & Official Stamp Block */}
      {includeSignStamp && (
        <SignAndStampBlock
          settings={settings}
          docDate={doc.issueDate}
          docRef={doc.docNo}
          leftLabel={
            isDeliveryNote
              ? 'Dispatched By (Store Staff)'
              : isCreditNote
                ? `Approved By (${settings.signatoryTitle || 'Authorized Signatory'})`
                : `Prepared / Issued By (${settings.signatoryTitle || 'Authorized Signatory'})`
          }
          rightLabel={
            isDeliveryNote
              ? 'Received in Good Order (Name, ID & Sign)'
              : doc.docType === 'quotation'
                ? 'Client Acceptance (Sign, LPO # & Date)'
                : 'Customer / Receiver Acknowledgment'
          }
        />
      )}

      {includeBarcode && (
        <DocBarcodeBlock
          mode="a4"
          settings={settings}
          barcodeSettings={barcodeSettings}
          docType={doc.docType}
          docNo={doc.docNo}
          dateIso={doc.issueDate}
          totalFormatted={isDeliveryNote ? undefined : formatMoney(doc.totalCents, settings)}
          customerName={doc.customerName}
          paymentRef={doc.paymentReference || doc.referenceNo}
        />
      )}
    </div>
  );
}

function SignAndStampBlock({
  settings,
  leftLabel,
  rightLabel,
  docDate,
  docRef,
}: {
  settings: StoreSettings;
  leftLabel: string;
  rightLabel: string;
  docDate?: string | null;
  docRef?: string | null;
}) {
  const stampCaption = settings.stampLabel || 'OFFICIAL STAMP';
  const isSeal = settings.stampStyle === 'digital_seal';

  return (
    <div className="grid grid-cols-12 gap-5 pt-5 mt-3 border-t border-slate-200 text-[11px] text-slate-600 items-center break-inside-avoid">
      <div className="col-span-4">
        <div className="border-b border-slate-400 h-10 mb-1" />
        <div className="font-medium text-slate-800">{leftLabel}</div>
        <div className="text-[10px] text-slate-400">Name, Signature &amp; Date</div>
      </div>
      <div className="col-span-4">
        <div className="border-b border-slate-400 h-10 mb-1" />
        <div className="font-medium text-slate-800">{rightLabel}</div>
        <div className="text-[10px] text-slate-400">Name, Signature &amp; Date</div>
      </div>
      <div className="col-span-4 flex justify-center py-1">
        {isSeal ? (
          <DigitalSealGraphic settings={settings} docDate={docDate} docRef={docRef} />
        ) : (
          <div className="w-full max-w-[185px] min-h-[78px] border border-dashed border-slate-400 rounded p-2 flex flex-col items-center justify-between text-center">
            <span className="text-[9px] font-semibold uppercase tracking-wider text-slate-500">
              {stampCaption}
            </span>
            <span className="text-[9px] font-mono text-slate-400">Date: ____/____/20__</span>
          </div>
        )}
      </div>
    </div>
  );
}

function ThermalSignAndStampBlock({
  settings,
  roleLabel,
  docDate,
  docRef,
}: {
  settings: StoreSettings;
  roleLabel: string;
  docDate?: string | null;
  docRef?: string | null;
}) {
  const stampCaption = settings.stampLabel || 'OFFICIAL STAMP';
  const isSeal = settings.stampStyle === 'digital_seal';

  return (
    <div className="pt-3 mt-2 border-t border-dashed border-slate-300 space-y-2.5 text-[10px] text-slate-700 break-inside-avoid">
      <div>
        <div className="border-b border-slate-400 h-6 mb-0.5" />
        <div className="flex justify-between">
          <span>{roleLabel || 'Authorized Signatory'}</span>
          <span>Date: __/__/__</span>
        </div>
      </div>
      <div>
        <div className="border-b border-slate-400 h-6 mb-0.5" />
        <div>Customer / Receiver Sign</div>
      </div>
      {isSeal ? (
        <div className="flex justify-center py-1">
          <DigitalSealGraphic settings={settings} docDate={docDate} docRef={docRef} thermal />
        </div>
      ) : (
        <div className="border border-dashed border-slate-400 h-14 p-1.5 flex flex-col items-center justify-between text-center text-[9px] text-slate-500">
          <span className="uppercase tracking-wider font-semibold">{stampCaption}</span>
          <span>[ Stamp Here ]</span>
        </div>
      )}
    </div>
  );
}

function DocBarcodeBlock({
  mode,
  settings,
  barcodeSettings,
  docType,
  docNo,
  dateIso,
  totalFormatted,
  customerName,
  paymentRef,
}: {
  mode: 'thermal' | 'a4';
  settings: StoreSettings;
  barcodeSettings: BarcodeSettings;
  docType: string;
  docNo: string;
  dateIso: string;
  totalFormatted?: string;
  customerName?: string;
  paymentRef?: string;
}) {
  const codeType = barcodeSettings.receiptCodeType;
  const show1D = codeType === 'barcode' || codeType === 'both';
  const showQr = codeType === 'qr' || codeType === 'both';
  const qrPayload = buildReceiptQrPayload(
    barcodeSettings.receiptQrPayload,
    {
      storeName: settings.storeName,
      taxId: settings.taxId,
      docType,
      docNo,
      dateIso,
      totalFormatted,
      customerName,
      paymentRef,
    },
    settings,
  );
  const caption = barcodeSettings.receiptCodeLabel || 'Scan to verify document';

  if (mode === 'thermal') {
    return (
      <div className="pt-2.5 mt-2 border-t border-dashed border-slate-300 flex flex-col items-center gap-1.5 text-center break-inside-avoid">
        {show1D && (
          <BarcodeGraphic
            value={docNo}
            format="CODE128"
            height={30}
            width={1.25}
            fontSize={9}
            displayValue={true}
          />
        )}
        {showQr && (
          <BarcodeGraphic
            value={qrPayload}
            format="QR"
            qrSizePx={84}
            displayValue={false}
          />
        )}
        {caption && (
          <div className="text-[9px] font-mono text-slate-600 leading-tight">{caption}</div>
        )}
      </div>
    );
  }

  return (
    <div className="pt-3 mt-2 border-t border-slate-200 flex items-center justify-between gap-4 break-inside-avoid">
      <div className="space-y-0.5 min-w-0">
        {caption && (
          <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-600">
            {caption}
          </div>
        )}
        <div className="text-[10px] font-mono text-slate-500 truncate">
          Ref: {docNo} · {dateIso.slice(0, 10)}
          {totalFormatted ? ` · ${totalFormatted}` : ''}
        </div>
      </div>
      <div className="flex items-center gap-3 shrink-0">
        {show1D && (
          <BarcodeGraphic
            value={docNo}
            format="CODE128"
            height={34}
            width={1.3}
            fontSize={9}
            displayValue={true}
          />
        )}
        {showQr && (
          <BarcodeGraphic
            value={qrPayload}
            format="QR"
            qrSizePx={68}
            displayValue={false}
          />
        )}
      </div>
    </div>
  );
}
