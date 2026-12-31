import { Check, Copy, Minus, Plus, RotateCcw, Type } from 'lucide-react';
import type { BarcodeSettings, CatalogItem, StoreSettings } from '../types';
import {
  FONT_FAMILY_BARCODE_CSS,
  FONT_FAMILY_CSS,
  TYPOGRAPHY_PRESETS,
  type LabelElementKey,
  type LabelFontFamily,
  type LabelTypography,
} from '../lib/labelTypography';
import { formatMoney } from '../utils/format';
import { BarcodeGraphic } from './BarcodeGraphic';

interface LabelFontDesignerPanelProps {
  items: CatalogItem[];
  settings: StoreSettings;
  barcodeSettings: BarcodeSettings;
  targetItemId: number | 'all';
  onChangeTarget: (next: number | 'all') => void;
  activeTypo: LabelTypography;
  hasItemOverride: boolean;
  overridesCount: number;
  widthMm: number;
  heightMm: number;
  showStoreName: boolean;
  showPrice: boolean;
  showSku: boolean;
  showQr: boolean;
  showWarranty: boolean;
  showBorders: boolean;
  activeElement: LabelElementKey | null;
  onSelectElement: (el: LabelElementKey | null) => void;
  onPatchTypo: (partial: Partial<LabelTypography>) => void;
  onApplyPreset: (presetKey: (typeof TYPOGRAPHY_PRESETS)[number]['key']) => void;
  onResetAuto: () => void;
  onCopyToAll: () => void;
  onClearOverride: () => void;
  savedNotice: boolean;
}

function StepControl({
  value,
  min,
  max,
  step = 0.5,
  suffix = 'px',
  onChange,
}: {
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  onChange: (next: number) => void;
}) {
  const clampNext = (n: number) => Math.max(min, Math.min(max, Math.round(n * 2) / 2));
  return (
    <div className="inline-flex items-center gap-0.5 bg-slate-50 border border-slate-200 rounded px-0.5 h-6">
      <button
        type="button"
        onClick={() => onChange(clampNext(value - step))}
        aria-label="Decrease"
        className="w-4 h-4 rounded hover:bg-slate-200/70 flex items-center justify-center text-slate-600 cursor-pointer"
      >
        <Minus className="w-2.5 h-2.5" />
      </button>
      <span className="min-w-[34px] text-center font-mono tabular-nums text-[10px] text-slate-800">
        {value}
        {suffix}
      </span>
      <button
        type="button"
        onClick={() => onChange(clampNext(value + step))}
        aria-label="Increase"
        className="w-4 h-4 rounded hover:bg-slate-200/70 flex items-center justify-center text-slate-600 cursor-pointer"
      >
        <Plus className="w-2.5 h-2.5" />
      </button>
    </div>
  );
}

function MiniToggle({
  active,
  title,
  onClick,
  children,
}: {
  active: boolean;
  title: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className={`h-6 px-1.5 rounded border text-[10px] font-semibold cursor-pointer ${
        active
          ? 'bg-blue-600 border-blue-600 text-white'
          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
      }`}
    >
      {children}
    </button>
  );
}

export function LabelFontDesignerPanel({
  items,
  settings,
  barcodeSettings,
  targetItemId,
  onChangeTarget,
  activeTypo,
  hasItemOverride,
  overridesCount,
  widthMm,
  heightMm,
  showStoreName,
  showPrice,
  showSku,
  showQr,
  showWarranty,
  showBorders,
  activeElement,
  onSelectElement,
  onPatchTypo,
  onApplyPreset,
  onResetAuto,
  onCopyToAll,
  onClearOverride,
  savedNotice,
}: LabelFontDesignerPanelProps) {
  const previewItem =
    targetItemId === 'all'
      ? items[0]
      : items.find((i) => i.id === targetItemId) ?? items[0];

  const codeValue = previewItem ? (previewItem.barcode || previewItem.sku).trim() : '2001234567890';
  const format = showQr
    ? 'QR'
    : previewItem?.barcodeFormat || barcodeSettings.defaultFormat;

  const rowClass = (el: LabelElementKey) =>
    `flex flex-wrap items-center justify-between gap-2 px-2 py-1 rounded border transition-colors ${
      activeElement === el
        ? 'bg-blue-50 border-blue-300'
        : 'bg-white border-slate-200/80 hover:border-slate-300'
    }`;

  return (
    <div className="pt-2.5 border-t border-slate-200/80 space-y-2.5">
      {/* Top Bar: Scope, Font Family & Presets */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-800">
            <Type className="w-3.5 h-3.5 text-blue-600" />
            <span>Label Font Designer</span>
          </div>

          {items.length > 1 ? (
            <div className="flex items-center gap-1.5">
              <select
                value={targetItemId === 'all' ? 'all' : String(targetItemId)}
                onChange={(e) =>
                  onChangeTarget(e.target.value === 'all' ? 'all' : Number(e.target.value))
                }
                className="h-6 px-2 bg-white border border-slate-200 rounded text-[11px] max-w-[200px]"
              >
                <option value="all">
                  All Labels (Template){overridesCount > 0 ? ` · ${overridesCount} custom` : ''}
                </option>
                {items.map((it) => (
                  <option key={it.id} value={String(it.id)}>
                    Only: {it.name}
                  </option>
                ))}
              </select>
              {targetItemId !== 'all' && (
                <>
                  <button
                    type="button"
                    onClick={onCopyToAll}
                    className="h-6 px-2 bg-white hover:bg-slate-100 border border-slate-200 rounded text-[10px] font-medium text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                    title="Copy this label's font style to every label"
                  >
                    <Copy className="w-2.5 h-2.5" />
                    <span>Apply to All</span>
                  </button>
                  {hasItemOverride && (
                    <button
                      type="button"
                      onClick={onClearOverride}
                      className="h-6 px-2 bg-white hover:bg-slate-100 border border-slate-200 rounded text-[10px] text-slate-600 cursor-pointer"
                    >
                      Use Template
                    </button>
                  )}
                </>
              )}
            </div>
          ) : (
            previewItem && (
              <span className="text-[11px] text-slate-500 truncate max-w-[220px]">
                {previewItem.name}
              </span>
            )
          )}

          {savedNotice && (
            <span className="inline-flex items-center gap-1 text-[10px] text-emerald-700 font-medium">
              <Check className="w-3 h-3" />
              Saved
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {TYPOGRAPHY_PRESETS.map((p) => (
            <button
              key={p.key}
              type="button"
              onClick={() => onApplyPreset(p.key)}
              className="h-6 px-2 bg-white hover:bg-blue-50 hover:border-blue-200 hover:text-blue-700 border border-slate-200 rounded text-[10px] font-medium text-slate-700 cursor-pointer"
            >
              {p.label}
            </button>
          ))}
          <button
            type="button"
            onClick={onResetAuto}
            className="h-6 px-2 bg-white hover:bg-slate-100 border border-slate-200 rounded text-[10px] text-slate-600 inline-flex items-center gap-1 cursor-pointer"
            title="Reset fonts automatically for this label size"
          >
            <RotateCcw className="w-2.5 h-2.5" />
            <span>Auto</span>
          </button>
        </div>
      </div>

      {/* Main Split: Zoomed Single-Label Preview + Independent Font Rows */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch">
        {/* Live Zoomed Single-Label Preview */}
        <div className="lg:col-span-4 bg-slate-200/70 border border-slate-200 rounded-lg p-3 flex flex-col items-center justify-center gap-2 min-h-[146px]">
          <div className="text-[10px] text-slate-600 font-medium">
            Click any line on the label to highlight its control
          </div>
          {previewItem && (
            <div
              style={{
                width: `${widthMm}mm`,
                height: `${heightMm}mm`,
                padding: `${activeTypo.paddingPx}px`,
                fontFamily: FONT_FAMILY_CSS[activeTypo.fontFamily],
                transform: widthMm <= 55 ? 'scale(1.32)' : 'scale(1.12)',
                transformOrigin: 'center center',
                boxSizing: 'border-box',
              }}
              className={`bg-white shadow-sm overflow-hidden flex flex-col items-center justify-between text-center my-3 ${
                showBorders
                  ? 'border border-dashed border-slate-400'
                  : 'border border-slate-200'
              }`}
            >
              <div className="w-full min-w-0 leading-none">
                {showStoreName && (
                  <button
                    type="button"
                    onClick={() => onSelectElement('store')}
                    style={{
                      fontSize: `${activeTypo.storeSizePx}px`,
                      fontWeight: activeTypo.storeBold ? 700 : 400,
                      textTransform: activeTypo.storeUppercase ? 'uppercase' : 'none',
                    }}
                    className={`w-full block text-center tracking-wider text-slate-500 truncate leading-tight rounded cursor-pointer ${
                      activeElement === 'store' ? 'ring-1 ring-blue-500 bg-blue-50/70' : ''
                    }`}
                  >
                    {settings.storeName}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onSelectElement('name')}
                  style={{
                    fontSize: `${activeTypo.nameSizePx}px`,
                    fontWeight: activeTypo.nameBold ? 700 : 400,
                  }}
                  className={`w-full block text-center text-slate-900 leading-tight rounded cursor-pointer ${
                    activeTypo.nameWrap ? 'line-clamp-2 break-words' : 'truncate'
                  } ${activeElement === 'name' ? 'ring-1 ring-blue-500 bg-blue-50/70' : ''}`}
                >
                  {previewItem.name}
                </button>
              </div>

              <div
                onClick={() => onSelectElement('barcode')}
                className={`flex-1 min-h-0 flex items-center justify-center w-full overflow-hidden rounded cursor-pointer ${
                  activeElement === 'barcode' ? 'ring-1 ring-blue-500 bg-blue-50/50' : ''
                }`}
              >
                <BarcodeGraphic
                  value={codeValue}
                  format={format}
                  height={activeTypo.barcodeHeightPx}
                  width={widthMm >= 66 ? 1.35 : widthMm <= 48 ? 1.0 : 1.15}
                  fontSize={activeTypo.barcodeFontSizePx}
                  qrSizePx={activeTypo.qrSizePx}
                  fontFamily={FONT_FAMILY_BARCODE_CSS[activeTypo.fontFamily]}
                  margin={1}
                  displayValue={!showQr}
                />
              </div>

              {(showSku || showPrice) && (
                <div className="w-full flex items-baseline justify-between gap-1 leading-none shrink-0">
                  <button
                    type="button"
                    onClick={() => onSelectElement('sku')}
                    style={{
                      fontSize: `${activeTypo.skuSizePx}px`,
                      fontWeight: activeTypo.skuBold ? 700 : 400,
                    }}
                    className={`font-mono text-slate-600 truncate rounded cursor-pointer ${
                      activeElement === 'sku' ? 'ring-1 ring-blue-500 bg-blue-50/70' : ''
                    }`}
                  >
                    {showSku ? previewItem.sku : ''}
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectElement('price')}
                    style={{
                      fontSize: `${activeTypo.priceSizePx}px`,
                      fontWeight: activeTypo.priceBold ? 700 : 400,
                    }}
                    className={`font-mono text-slate-900 whitespace-nowrap rounded cursor-pointer ${
                      activeElement === 'price' ? 'ring-1 ring-blue-500 bg-blue-50/70' : ''
                    }`}
                  >
                    {showPrice ? formatMoney(previewItem.priceCents, settings) : ''}
                  </button>
                </div>
              )}

              {showWarranty && previewItem.warrantyDays > 0 && (
                <button
                  type="button"
                  onClick={() => onSelectElement('warranty')}
                  style={{ fontSize: `${activeTypo.warrantySizePx}px` }}
                  className={`text-slate-500 leading-none shrink-0 rounded cursor-pointer ${
                    activeElement === 'warranty' ? 'ring-1 ring-blue-500 bg-blue-50/70' : ''
                  }`}
                >
                  War: {previewItem.warrantyDays}d
                </button>
              )}
            </div>
          )}
          <div className="text-[10px] font-mono text-slate-500">
            Actual print size: {widthMm}×{heightMm} mm (zoomed for editing)
          </div>
        </div>

        {/* Independent Per-Element Controls */}
        <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-1.5 content-start">
          {/* Global Font Family */}
          <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 px-2 py-1 rounded bg-white border border-slate-200/80">
            <span className="text-[11px] font-medium text-slate-700">Font Family &amp; Padding</span>
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'sans', label: 'Sans' },
                  { id: 'display', label: 'Rounded' },
                  { id: 'mono', label: 'Mono' },
                ] as Array<{ id: LabelFontFamily; label: string }>
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => onPatchTypo({ fontFamily: f.id })}
                  className={`h-6 px-2 rounded border text-[10px] font-medium cursor-pointer ${
                    activeTypo.fontFamily === f.id
                      ? 'bg-slate-900 border-slate-900 text-white'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {f.label}
                </button>
              ))}
              <span className="text-[10px] text-slate-400 pl-1">Pad</span>
              <StepControl
                value={activeTypo.paddingPx}
                min={1}
                max={10}
                step={0.5}
                onChange={(v) => onPatchTypo({ paddingPx: v })}
              />
            </div>
          </div>

          {/* Store Name */}
          <div className={rowClass('store')} onClick={() => onSelectElement('store')}>
            <span className={`text-[11px] font-medium ${showStoreName ? 'text-slate-800' : 'text-slate-400'}`}>
              Store Name
            </span>
            <div className="flex items-center gap-1">
              <StepControl
                value={activeTypo.storeSizePx}
                min={4.5}
                max={14}
                onChange={(v) => onPatchTypo({ storeSizePx: v })}
              />
              <MiniToggle
                active={activeTypo.storeBold}
                title="Bold store name"
                onClick={() => onPatchTypo({ storeBold: !activeTypo.storeBold })}
              >
                B
              </MiniToggle>
              <MiniToggle
                active={activeTypo.storeUppercase}
                title="Uppercase store name"
                onClick={() => onPatchTypo({ storeUppercase: !activeTypo.storeUppercase })}
              >
                AA
              </MiniToggle>
            </div>
          </div>

          {/* Product Name */}
          <div className={rowClass('name')} onClick={() => onSelectElement('name')}>
            <span className="text-[11px] font-medium text-slate-800">Product Name</span>
            <div className="flex items-center gap-1">
              <StepControl
                value={activeTypo.nameSizePx}
                min={5.5}
                max={16}
                onChange={(v) => onPatchTypo({ nameSizePx: v })}
              />
              <MiniToggle
                active={activeTypo.nameBold}
                title="Bold product name"
                onClick={() => onPatchTypo({ nameBold: !activeTypo.nameBold })}
              >
                B
              </MiniToggle>
              <MiniToggle
                active={activeTypo.nameWrap}
                title="Allow 2 lines for long product names"
                onClick={() => onPatchTypo({ nameWrap: !activeTypo.nameWrap })}
              >
                2L
              </MiniToggle>
            </div>
          </div>

          {/* Price */}
          <div className={rowClass('price')} onClick={() => onSelectElement('price')}>
            <span className={`text-[11px] font-medium ${showPrice ? 'text-slate-800' : 'text-slate-400'}`}>
              Price
            </span>
            <div className="flex items-center gap-1">
              <StepControl
                value={activeTypo.priceSizePx}
                min={6}
                max={18}
                onChange={(v) => onPatchTypo({ priceSizePx: v })}
              />
              <MiniToggle
                active={activeTypo.priceBold}
                title="Bold price"
                onClick={() => onPatchTypo({ priceBold: !activeTypo.priceBold })}
              >
                B
              </MiniToggle>
            </div>
          </div>

          {/* SKU */}
          <div className={rowClass('sku')} onClick={() => onSelectElement('sku')}>
            <span className={`text-[11px] font-medium ${showSku ? 'text-slate-800' : 'text-slate-400'}`}>
              SKU Code
            </span>
            <div className="flex items-center gap-1">
              <StepControl
                value={activeTypo.skuSizePx}
                min={5}
                max={13}
                onChange={(v) => onPatchTypo({ skuSizePx: v })}
              />
              <MiniToggle
                active={activeTypo.skuBold}
                title="Bold SKU"
                onClick={() => onPatchTypo({ skuBold: !activeTypo.skuBold })}
              >
                B
              </MiniToggle>
            </div>
          </div>

          {/* Barcode / QR Size */}
          <div className={rowClass('barcode')} onClick={() => onSelectElement('barcode')}>
            <span className="text-[11px] font-medium text-slate-800">
              {showQr ? 'QR Size' : 'Barcode Height'}
            </span>
            <StepControl
              value={showQr ? activeTypo.qrSizePx : activeTypo.barcodeHeightPx}
              min={showQr ? 24 : 12}
              max={showQr ? 96 : 60}
              step={2}
              onChange={(v) =>
                onPatchTypo(showQr ? { qrSizePx: v } : { barcodeHeightPx: v })
              }
            />
          </div>

          {/* Barcode Digits & Warranty */}
          <div className={rowClass('barcode')} onClick={() => onSelectElement('barcode')}>
            <span className="text-[11px] font-medium text-slate-800">Code # Font</span>
            <StepControl
              value={activeTypo.barcodeFontSizePx}
              min={5.5}
              max={14}
              onChange={(v) => onPatchTypo({ barcodeFontSizePx: v })}
            />
          </div>

          <div
            className={`sm:col-span-2 ${rowClass('warranty')}`}
            onClick={() => onSelectElement('warranty')}
          >
            <span className={`text-[11px] font-medium ${showWarranty ? 'text-slate-800' : 'text-slate-400'}`}>
              Warranty Line Size
            </span>
            <div className="flex items-center gap-2">
              <span className="text-[10px] text-slate-500 hidden sm:inline">
                Tune one label here, then click Fill 1 Sheet or Match Stock
              </span>
              <StepControl
                value={activeTypo.warrantySizePx}
                min={4.5}
                max={12}
                onChange={(v) => onPatchTypo({ warrantySizePx: v })}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
