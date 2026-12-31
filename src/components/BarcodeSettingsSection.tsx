import { useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Grid3X3,
  Keyboard,
  Printer,
  Receipt,
  ScanBarcode,
  Smartphone,
  Volume2,
} from 'lucide-react';
import type {
  BarcodeFormat,
  BarcodeLabelSize,
  BarcodePaperType,
  BarcodeSettings,
  BarcodeSheetOrientation,
  PrintableDocKey,
  ReceiptCodeType,
  ReceiptQrPayloadMode,
  StoreSettings,
} from '../types';
import {
  BARCODE_FORMATS,
  LABEL_SIZE_OPTIONS,
  buildReceiptQrPayload,
  feedbackOnScan,
  generateBarcodeValue,
  getLabelPreset,
  isMobileDevice,
} from '../lib/barcode';
import { formatMoney } from '../utils/format';
import { BarcodeGraphic } from './BarcodeGraphic';
import { BarcodeScannerModal } from './BarcodeScannerModal';

interface BarcodeSettingsSectionProps {
  value: BarcodeSettings;
  settings: StoreSettings;
  onChange: (next: BarcodeSettings) => void;
}

const RECEIPT_DOC_OPTIONS: Array<{ key: PrintableDocKey; label: string; group: 'thermal' | 'a4' }> = [
  { key: 'thermal_receipt', label: '80mm Thermal Receipt', group: 'thermal' },
  { key: 'z_report', label: 'Shift Z-Report (Thermal)', group: 'thermal' },
  { key: 'a4_receipt', label: 'A4 Tax Receipt', group: 'a4' },
  { key: 'invoice', label: 'Tax Invoice', group: 'a4' },
  { key: 'quotation', label: 'Quotation / Proforma', group: 'a4' },
  { key: 'delivery_note', label: 'Delivery Note', group: 'a4' },
  { key: 'credit_note', label: 'Credit Note', group: 'a4' },
  { key: 'job_card', label: 'Service Job Card', group: 'a4' },
  { key: 'summary_report', label: 'Summary / Valuation Report', group: 'a4' },
];

export function BarcodeSettingsSection({
  value,
  settings,
  onChange,
}: BarcodeSettingsSectionProps) {
  const [testScanOpen, setTestScanOpen] = useState(false);
  const [lastTestCode, setLastTestCode] = useState('');
  const mobile = isMobileDevice();

  const patch = (partial: Partial<BarcodeSettings>) => {
    onChange({ ...value, ...partial });
  };

  const applyLabelPreset = (size: BarcodeLabelSize) => {
    if (size === 'custom') {
      patch({ labelSize: 'custom' });
      return;
    }
    const preset = getLabelPreset(size);
    patch({
      labelSize: preset.value,
      labelPaper: preset.paper,
      labelCols: preset.cols,
      labelRows: preset.rows,
      labelWidthMm: preset.widthMm,
      labelHeightMm: preset.heightMm,
      labelGapXMm: preset.gapXMm,
      labelGapYMm: preset.gapYMm,
      labelMarginXMm: preset.marginXMm,
      labelMarginYMm: preset.marginYMm,
    });
  };

  const activeDocSet = new Set(
    (value.receiptCodeDocs || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  );

  const toggleDocKey = (docKey: PrintableDocKey) => {
    const next = new Set(activeDocSet);
    if (next.has(docKey)) {
      next.delete(docKey);
    } else {
      next.add(docKey);
    }
    patch({ receiptCodeDocs: Array.from(next).join(',') });
  };

  const sampleCode =
    value.defaultFormat === 'EAN13'
      ? generateBarcodeValue('EAN13', { internalPrefix: value.internalPrefix })
      : value.defaultFormat === 'EAN8'
        ? '20123457'
        : value.defaultFormat === 'UPC'
          ? '020123456789'
          : `${settings.skuPrefix || 'GM-'}4082`;

  const sampleReceiptQr = buildReceiptQrPayload(
    value.receiptQrPayload,
    {
      storeName: settings.storeName,
      taxId: settings.taxId,
      docType: 'receipt',
      docNo: 'RCP-2026-0042',
      dateIso: new Date().toISOString(),
      totalFormatted: formatMoney(1250000, settings),
      customerName: 'Walk-in Customer',
      paymentRef: 'MPESA-QWE91K',
    },
    settings,
  );

  const isThermalRoll = value.labelPaper === 'thermal_roll';
  const gridCols = isThermalRoll ? 1 : Math.max(1, Math.min(10, value.labelCols || 1));
  const gridRows = isThermalRoll ? 1 : Math.max(1, Math.min(20, value.labelRows || 1));
  const totalPerSheet = gridCols * gridRows;
  const previewIsLandscape = value.labelOrientation === 'landscape';

  return (
    <div className="space-y-3 text-xs">
      {/* Enable & Format Card */}
      <div className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <ScanBarcode className="w-4 h-4 text-blue-600" />
            <div>
              <h4 className="font-semibold text-slate-900">Barcode Format &amp; Generation</h4>
              <p className="text-[11px] text-slate-500">
                Choose the default symbology used when auto-generating barcodes for new products.
              </p>
            </div>
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={value.enabled}
              onChange={(e) => patch({ enabled: e.target.checked })}
              className="rounded border-slate-300 text-blue-600"
            />
            <span>Enable Barcode Features</span>
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
          <div className="md:col-span-5">
            <label className="block text-[11px] text-slate-600 mb-1">Default Barcode Format</label>
            <select
              value={value.defaultFormat}
              onChange={(e) => patch({ defaultFormat: e.target.value as BarcodeFormat })}
              className="w-full h-8 px-2.5 bg-white border border-slate-200 rounded text-xs"
            >
              {BARCODE_FORMATS.map((f) => (
                <option key={f.value} value={f.value}>
                  {f.label}
                </option>
              ))}
            </select>
            <p className="mt-1 text-[10px] text-slate-500">
              {BARCODE_FORMATS.find((f) => f.value === value.defaultFormat)?.hint}
            </p>
          </div>

          <div className="md:col-span-3">
            <label className="block text-[11px] text-slate-600 mb-1">
              Internal EAN Prefix (3 digits)
            </label>
            <input
              type="text"
              maxLength={3}
              value={value.internalPrefix}
              onChange={(e) =>
                patch({ internalPrefix: e.target.value.replace(/\D/g, '').slice(0, 3) })
              }
              placeholder="200"
              className="w-full h-8 px-2.5 border border-slate-200 rounded font-mono"
            />
            <p className="mt-1 text-[10px] text-slate-500">GS1 in-store range: 200–299</p>
          </div>

          <div className="md:col-span-4 flex flex-col items-center justify-center p-2 bg-slate-50 border border-dashed border-slate-300 rounded-md min-h-[68px]">
            <BarcodeGraphic
              value={sampleCode}
              format={value.defaultFormat}
              height={32}
              width={1.3}
              fontSize={9}
              qrSizePx={54}
            />
          </div>
        </div>

        <div className="pt-1 flex flex-wrap gap-x-5 gap-y-2">
          <label className="inline-flex items-center gap-2 text-[11px] text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={value.autoGenerateOnCreate}
              onChange={(e) => patch({ autoGenerateOnCreate: e.target.checked })}
              className="rounded border-slate-300 text-blue-600"
            />
            <span>Auto-generate a barcode when adding a new product</span>
          </label>
          <label className="inline-flex items-center gap-2 text-[11px] text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={value.autoLookupOnScan}
              onChange={(e) => patch({ autoLookupOnScan: e.target.checked })}
              className="rounded border-slate-300 text-blue-600"
            />
            <span>Auto-open edit or add-product modal when scanning in Inventory</span>
          </label>
        </div>
      </div>

      {/* NEW: Thermal Receipts & Printable Documents Barcode / QR */}
      <div className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <Receipt className="w-4 h-4 text-blue-600" />
            <div>
              <h4 className="font-semibold text-slate-900">
                Thermal Receipts &amp; Document Barcode / QR
              </h4>
              <p className="text-[11px] text-slate-500">
                Automatically print scannable barcodes and/or verification QR codes on receipts and
                business documents.
              </p>
            </div>
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={value.receiptShowCode}
              onChange={(e) => patch({ receiptShowCode: e.target.checked })}
              className="rounded border-slate-300 text-blue-600"
            />
            <span>Show on Documents</span>
          </label>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
          <div className="lg:col-span-8 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[11px] text-slate-600 mb-1">Code Style</label>
                <select
                  value={value.receiptCodeType}
                  onChange={(e) => patch({ receiptCodeType: e.target.value as ReceiptCodeType })}
                  className="w-full h-8 px-2 bg-white border border-slate-200 rounded text-xs"
                >
                  <option value="barcode">1D Barcode Only</option>
                  <option value="qr">QR Code Only</option>
                  <option value="both">Both Barcode &amp; QR</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-slate-600 mb-1">QR Payload Content</label>
                <select
                  value={value.receiptQrPayload}
                  onChange={(e) =>
                    patch({ receiptQrPayload: e.target.value as ReceiptQrPayloadMode })
                  }
                  className="w-full h-8 px-2 bg-white border border-slate-200 rounded text-xs"
                >
                  <option value="summary">Receipt Summary (Readable)</option>
                  <option value="doc_no">Document # Only (Fast Lookup)</option>
                  <option value="json">Structured JSON (E-Receipt)</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-slate-600 mb-1">Caption Text</label>
                <input
                  type="text"
                  maxLength={60}
                  value={value.receiptCodeLabel}
                  onChange={(e) => patch({ receiptCodeLabel: e.target.value })}
                  placeholder="Scan to verify document"
                  className="w-full h-8 px-2.5 border border-slate-200 rounded text-xs"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-slate-700">
                  Documents Showing Barcode / QR
                </span>
                <div className="flex items-center gap-1.5 text-[10px]">
                  <button
                    type="button"
                    onClick={() =>
                      patch({ receiptCodeDocs: RECEIPT_DOC_OPTIONS.map((d) => d.key).join(',') })
                    }
                    className="px-1.5 py-0.5 border border-slate-200 rounded hover:bg-slate-50 cursor-pointer"
                  >
                    All
                  </button>
                  <button
                    type="button"
                    onClick={() => patch({ receiptCodeDocs: 'thermal_receipt,z_report' })}
                    className="px-1.5 py-0.5 border border-slate-200 rounded hover:bg-slate-50 cursor-pointer"
                  >
                    Thermal Only
                  </button>
                  <button
                    type="button"
                    onClick={() => patch({ receiptCodeDocs: '' })}
                    className="px-1.5 py-0.5 border border-slate-200 rounded hover:bg-slate-50 cursor-pointer"
                  >
                    None
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                {RECEIPT_DOC_OPTIONS.map((doc) => (
                  <label
                    key={doc.key}
                    className={`flex items-center gap-2 px-2 py-1.5 rounded border text-[11px] cursor-pointer ${
                      activeDocSet.has(doc.key)
                        ? 'bg-blue-50/70 border-blue-200 text-slate-900'
                        : 'bg-white border-slate-200 text-slate-600'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={activeDocSet.has(doc.key)}
                      onChange={() => toggleDocKey(doc.key)}
                      className="rounded border-slate-300 text-blue-600"
                    />
                    <span className="truncate">{doc.label}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>

          {/* Live Thermal Receipt Footer Preview */}
          <div className="lg:col-span-4 flex items-center justify-center p-2.5 bg-slate-100 rounded-md">
            <div className="w-full max-w-[200px] bg-white border border-slate-300 rounded-sm p-2.5 font-mono text-center space-y-1.5 shadow-xs">
              <div className="text-[9px] text-slate-500 border-b border-dashed border-slate-300 pb-1">
                <div className="font-bold text-slate-800 truncate">{settings.storeName}</div>
                <div>RCP-2026-0042 · {formatMoney(1250000, settings)}</div>
              </div>
              {value.receiptShowCode ? (
                <div className="flex flex-col items-center gap-1 pt-0.5">
                  {(value.receiptCodeType === 'barcode' || value.receiptCodeType === 'both') && (
                    <BarcodeGraphic
                      value="RCP-2026-0042"
                      format="CODE128"
                      height={22}
                      width={1.05}
                      fontSize={8}
                      displayValue={true}
                    />
                  )}
                  {(value.receiptCodeType === 'qr' || value.receiptCodeType === 'both') && (
                    <BarcodeGraphic
                      value={sampleReceiptQr}
                      format="QR"
                      qrSizePx={64}
                      displayValue={false}
                    />
                  )}
                  {value.receiptCodeLabel && (
                    <div className="text-[8px] text-slate-600 leading-tight">
                      {value.receiptCodeLabel}
                    </div>
                  )}
                </div>
              ) : (
                <div className="text-[9px] text-slate-400 py-3">Hidden on receipts</div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Upgraded Label Sticker & Sheet Grid Defaults */}
      <div className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <Printer className="w-4 h-4 text-slate-700" />
            <div>
              <h4 className="font-semibold text-slate-900">
                Barcode Sticker &amp; Label Sheet Layout
              </h4>
              <p className="text-[11px] text-slate-500">
                Set default sheet grid (e.g. 3×10 = 30 labels per A4/Letter sheet), orientation,
                exact dimensions, and thermal roll size.
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 text-[11px] font-mono font-semibold text-slate-700">
            <Grid3X3 className="w-3 h-3 text-blue-600" />
            {isThermalRoll
              ? `1/page · ${value.labelWidthMm}×${value.labelHeightMm} mm`
              : `${gridCols}×${gridRows} = ${totalPerSheet} / sheet`}
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
          <div className="lg:col-span-7 space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <div className="sm:col-span-6">
                <label className="block text-[11px] text-slate-600 mb-1">
                  Default Sheet / Roll Preset
                </label>
                <select
                  value={value.labelSize}
                  onChange={(e) => applyLabelPreset(e.target.value as BarcodeLabelSize)}
                  className="w-full h-8 px-2 bg-white border border-slate-200 rounded text-xs"
                >
                  {LABEL_SIZE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-3">
                <label className="block text-[11px] text-slate-600 mb-1">Paper Type</label>
                <select
                  value={value.labelPaper}
                  onChange={(e) => {
                    const next = e.target.value as BarcodePaperType;
                    patch({
                      labelPaper: next,
                      labelSize: 'custom',
                      ...(next === 'thermal_roll'
                        ? { labelCols: 1, labelRows: 1, labelGapXMm: 0, labelGapYMm: 0, labelMarginXMm: 0, labelMarginYMm: 0 }
                        : {}),
                    });
                  }}
                  className="w-full h-8 px-2 bg-white border border-slate-200 rounded text-xs"
                >
                  <option value="a4">A4 Sheet</option>
                  <option value="letter">US Letter</option>
                  <option value="thermal_roll">Thermal Roll</option>
                </select>
              </div>
              <div className="sm:col-span-3">
                <label className="block text-[11px] text-slate-600 mb-1">Orientation</label>
                <select
                  value={value.labelOrientation}
                  onChange={(e) =>
                    patch({ labelOrientation: e.target.value as BarcodeSheetOrientation })
                  }
                  className="w-full h-8 px-2 bg-white border border-slate-200 rounded text-xs"
                >
                  <option value="portrait">Portrait</option>
                  <option value="landscape">Landscape</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div>
                <label className="block text-[10px] text-slate-500 mb-0.5">
                  Horizontal (Cols)
                </label>
                <input
                  type="number"
                  min={1}
                  max={10}
                  disabled={isThermalRoll}
                  value={gridCols}
                  onChange={(e) =>
                    patch({
                      labelCols: Math.max(1, Math.min(10, Number(e.target.value) || 1)),
                      labelSize: 'custom',
                    })
                  }
                  className="w-full h-7 px-2 border border-slate-200 rounded font-mono text-xs disabled:bg-slate-100"
                />
              </div>
              <div>
                <label className="block text-[10px] text-slate-500 mb-0.5">
                  Vertical (Rows)
                </label>
                <input
                  type="number"
                  min={1}
                  max={20}
                  disabled={isThermalRoll}
                  value={gridRows}
                  onChange={(e) =>
                    patch({
                      labelRows: Math.max(1, Math.min(20, Number(e.target.value) || 1)),
                      labelSize: 'custom',
                    })
                  }
                  className="w-full h-7 px-2 border border-slate-200 rounded font-mono text-xs disabled:bg-slate-100"
                />
              </div>
              <div>
                <label className="block text-[10px] text-slate-500 mb-0.5">Label W (mm)</label>
                <input
                  type="number"
                  step="0.1"
                  min={20}
                  max={210}
                  value={value.labelWidthMm}
                  onChange={(e) =>
                    patch({
                      labelWidthMm: Math.max(20, Math.min(210, Number(e.target.value) || 50)),
                      labelSize: 'custom',
                    })
                  }
                  className="w-full h-7 px-2 border border-slate-200 rounded font-mono text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] text-slate-500 mb-0.5">Label H (mm)</label>
                <input
                  type="number"
                  step="0.1"
                  min={12}
                  max={150}
                  value={value.labelHeightMm}
                  onChange={(e) =>
                    patch({
                      labelHeightMm: Math.max(12, Math.min(150, Number(e.target.value) || 25)),
                      labelSize: 'custom',
                    })
                  }
                  className="w-full h-7 px-2 border border-slate-200 rounded font-mono text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div>
                <label className="block text-[10px] text-slate-500 mb-0.5">Gap X (mm)</label>
                <input
                  type="number"
                  step="0.1"
                  min={0}
                  max={20}
                  disabled={isThermalRoll}
                  value={value.labelGapXMm}
                  onChange={(e) =>
                    patch({
                      labelGapXMm: Math.max(0, Math.min(20, Number(e.target.value) || 0)),
                      labelSize: 'custom',
                    })
                  }
                  className="w-full h-7 px-2 border border-slate-200 rounded font-mono text-xs disabled:bg-slate-100"
                />
              </div>
              <div>
                <label className="block text-[10px] text-slate-500 mb-0.5">Gap Y (mm)</label>
                <input
                  type="number"
                  step="0.1"
                  min={0}
                  max={20}
                  disabled={isThermalRoll}
                  value={value.labelGapYMm}
                  onChange={(e) =>
                    patch({
                      labelGapYMm: Math.max(0, Math.min(20, Number(e.target.value) || 0)),
                      labelSize: 'custom',
                    })
                  }
                  className="w-full h-7 px-2 border border-slate-200 rounded font-mono text-xs disabled:bg-slate-100"
                />
              </div>
              <div>
                <label className="block text-[10px] text-slate-500 mb-0.5">Margin X (mm)</label>
                <input
                  type="number"
                  step="0.1"
                  min={0}
                  max={30}
                  disabled={isThermalRoll}
                  value={value.labelMarginXMm}
                  onChange={(e) =>
                    patch({
                      labelMarginXMm: Math.max(0, Math.min(30, Number(e.target.value) || 0)),
                      labelSize: 'custom',
                    })
                  }
                  className="w-full h-7 px-2 border border-slate-200 rounded font-mono text-xs disabled:bg-slate-100"
                />
              </div>
              <div>
                <label className="block text-[10px] text-slate-500 mb-0.5">Margin Y (mm)</label>
                <input
                  type="number"
                  step="0.1"
                  min={0}
                  max={30}
                  disabled={isThermalRoll}
                  value={value.labelMarginYMm}
                  onChange={(e) =>
                    patch({
                      labelMarginYMm: Math.max(0, Math.min(30, Number(e.target.value) || 0)),
                      labelSize: 'custom',
                    })
                  }
                  className="w-full h-7 px-2 border border-slate-200 rounded font-mono text-xs disabled:bg-slate-100"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-x-4 gap-y-1.5 pt-1">
              {[
                { key: 'labelShowStoreName' as const, label: 'Store Name' },
                { key: 'labelShowPrice' as const, label: 'Price' },
                { key: 'labelShowSku' as const, label: 'SKU' },
                { key: 'labelShowQr' as const, label: 'Print as QR Code' },
                { key: 'labelShowWarranty' as const, label: 'Warranty Days' },
                { key: 'labelShowBorders' as const, label: 'Cut Borders' },
              ].map((opt) => (
                <label
                  key={opt.key}
                  className="inline-flex items-center gap-1.5 text-[11px] text-slate-700 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={value[opt.key]}
                    onChange={(e) => patch({ [opt.key]: e.target.checked })}
                    className="rounded border-slate-300 text-blue-600"
                  />
                  <span>{opt.label}</span>
                </label>
              ))}
            </div>
          </div>

          {/* Live Sheet Grid & Single Sticker Previews */}
          <div className="lg:col-span-5 flex flex-col items-center gap-2.5 p-2.5 bg-slate-100 rounded-md">
            {/* Single sticker preview */}
            <div
              className={`bg-white rounded-sm p-2 w-full max-w-[54mm] text-center shadow-xs ${
                value.labelShowBorders
                  ? 'border border-dashed border-slate-400'
                  : 'border border-slate-200'
              }`}
            >
              {value.labelShowStoreName && (
                <div className="text-[7px] font-semibold uppercase tracking-wider text-slate-500 truncate">
                  {settings.storeName}
                </div>
              )}
              <div className="text-[9px] font-semibold text-slate-900 truncate">
                Sample Wireless Mouse
              </div>
              <div className="my-1 flex justify-center">
                <BarcodeGraphic
                  value={sampleCode}
                  format={value.labelShowQr ? 'QR' : value.defaultFormat}
                  height={24}
                  width={1.1}
                  fontSize={8}
                  qrSizePx={42}
                  displayValue={!value.labelShowQr}
                />
              </div>
              <div className="flex items-center justify-between text-[8px] font-mono">
                <span className="text-slate-600">{value.labelShowSku ? 'GM-4082' : ''}</span>
                <span className="font-bold text-slate-900">
                  {value.labelShowPrice ? formatMoney(250000, settings) : ''}
                </span>
              </div>
              {value.labelShowWarranty && (
                <div className="text-[6.5px] text-slate-500 mt-0.5">Warranty: 90 days</div>
              )}
            </div>

            {/* Miniature Sheet Grid Layout */}
            {!isThermalRoll && (
              <div className="flex flex-col items-center gap-1">
                <div
                  style={{
                    width: previewIsLandscape ? 112 : 82,
                    height: previewIsLandscape ? 82 : 112,
                    display: 'grid',
                    gridTemplateColumns: `repeat(${gridCols}, minmax(0, 1fr))`,
                    gridTemplateRows: `repeat(${gridRows}, minmax(0, 1fr))`,
                    gap: 2,
                    padding: 4,
                  }}
                  className="bg-white border border-slate-300 shadow-xs rounded-[2px]"
                  title={`${value.labelPaper.toUpperCase()} ${value.labelOrientation} · ${gridCols}×${gridRows}`}
                >
                  {Array.from({ length: totalPerSheet }).map((_, idx) => (
                    <div
                      key={idx}
                      className={`rounded-[1px] ${
                        idx < 3 ? 'bg-blue-100 border border-blue-300' : 'bg-slate-100 border border-slate-200'
                      }`}
                    />
                  ))}
                </div>
                <span className="text-[10px] font-mono text-slate-500">
                  {value.labelPaper.toUpperCase()} {value.labelOrientation} · {gridCols}×{gridRows} ({totalPerSheet})
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Phone Camera & Mobile Scanning */}
      <div className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-blue-600" />
            <div>
              <h4 className="font-semibold text-slate-900">Phone Camera &amp; Mobile Scanning</h4>
              <p className="text-[11px] text-slate-500">
                {mobile
                  ? 'Phone/tablet detected — camera scanner will use your rear camera automatically.'
                  : 'Automatically uses the rear camera whenever opened on a phone or tablet.'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => feedbackOnScan({ beepOnScan: true, vibrateOnScan: value.vibrateOnScan })}
              className="h-7 px-2.5 border border-slate-200 bg-white hover:bg-slate-50 rounded text-[11px] font-medium text-slate-700 inline-flex items-center gap-1 cursor-pointer"
            >
              <Volume2 className="w-3 h-3" />
              <span>Test Beep</span>
            </button>
            <button
              type="button"
              onClick={() => setTestScanOpen(true)}
              className="h-7 px-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
            >
              <Camera className="w-3 h-3" />
              <span>{mobile ? 'Test Phone Camera' : 'Test Scanner'}</span>
            </button>
          </div>
        </div>

        {lastTestCode && (
          <div className="px-2.5 py-1.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span>
              Test scan succeeded: <strong className="font-mono">{lastTestCode}</strong>
            </span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {[
            {
              key: 'preferPhoneCamera' as const,
              title: 'Prefer rear camera on phones',
              desc: 'Auto-selects the back-facing camera when a mobile device is detected.',
            },
            {
              key: 'autoStartCameraOnMobile' as const,
              title: 'Auto-start camera when opened on phone',
              desc: 'Opens live scanning immediately when tapping Scan in POS or Inventory.',
            },
            {
              key: 'continuousPosScan' as const,
              title: 'Continuous multi-item scan in POS',
              desc: 'Keep camera open to ring up multiple items in a row.',
            },
            {
              key: 'beepOnScan' as const,
              title: 'Audio beep feedback on scan',
              desc: 'Plays a crisp register chime when a barcode is recognized.',
            },
            {
              key: 'vibrateOnScan' as const,
              title: 'Haptic vibration on phones',
              desc: 'Short phone vibration confirmation on every successful scan.',
            },
          ].map((opt) => (
            <label
              key={opt.key}
              className="flex items-start gap-2.5 p-2.5 rounded-md border border-slate-200 hover:bg-slate-50 cursor-pointer"
            >
              <input
                type="checkbox"
                checked={value[opt.key]}
                onChange={(e) => patch({ [opt.key]: e.target.checked })}
                className="mt-0.5 rounded border-slate-300 text-blue-600"
              />
              <span>
                <span className="block font-medium text-slate-800">{opt.title}</span>
                <span className="block text-[10px] text-slate-500">{opt.desc}</span>
              </span>
            </label>
          ))}
        </div>
      </div>

      {/* USB / Bluetooth Hardware Scanner (HID) */}
      <div className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-2.5">
        <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
          <Keyboard className="w-4 h-4 text-slate-700" />
          <div>
            <h4 className="font-semibold text-slate-900">USB &amp; Bluetooth Handheld Scanners</h4>
            <p className="text-[11px] text-slate-500">
              Works with any keyboard-wedge barcode gun anywhere in POS or Inventory without clicking
              the search box.
            </p>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
          <label className="sm:col-span-7 inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={value.scannerEnabled}
              onChange={(e) => patch({ scannerEnabled: e.target.checked })}
              className="rounded border-slate-300 text-blue-600"
            />
            <span>Enable global hardware scanner detection</span>
          </label>
          <div className="sm:col-span-5">
            <label className="block text-[11px] text-slate-600 mb-0.5">
              Max Keystroke Delay (ms)
            </label>
            <input
              type="number"
              min={30}
              max={250}
              value={value.scannerDebounceMs}
              onChange={(e) =>
                patch({ scannerDebounceMs: Math.max(30, Math.min(250, Number(e.target.value) || 80)) })
              }
              className="w-full h-8 px-2.5 border border-slate-200 rounded font-mono"
            />
          </div>
        </div>
      </div>

      {testScanOpen && (
        <BarcodeScannerModal
          settings={value}
          continuous={false}
          title={mobile ? 'Test Phone Camera Scanner' : 'Test Barcode Scanner'}
          onScan={(code) => setLastTestCode(code)}
          onClose={() => setTestScanOpen(false)}
        />
      )}
    </div>
  );
}
