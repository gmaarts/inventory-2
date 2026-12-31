import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BookmarkCheck,
  Check,
  Download,
  Grid3X3,
  LayoutGrid,
  Loader2,
  Minus,
  Package,
  Plus,
  Printer,
  RotateCcw,
  SlidersHorizontal,
  Tag,
  Type,
  X,
} from 'lucide-react';
import type {
  BarcodeLabelSize,
  BarcodePaperType,
  BarcodeSettings,
  BarcodeSheetOrientation,
  CatalogItem,
  StoreSettings,
} from '../types';
import { LABEL_SIZE_OPTIONS, getLabelPreset } from '../lib/barcode';
import {
  FONT_FAMILY_BARCODE_CSS,
  FONT_FAMILY_CSS,
  TYPOGRAPHY_PRESETS,
  clearSavedLabelTypography,
  getAutoLabelTypography,
  loadSavedLabelTypography,
  saveLabelTypography,
  type LabelElementKey,
  type LabelTypography,
} from '../lib/labelTypography';
import { formatMoney } from '../utils/format';
import { exportLabelsPdf } from '../lib/labelPdf';
import { BarcodeGraphic } from './BarcodeGraphic';
import { LabelFontDesignerPanel } from './LabelFontDesignerPanel';

interface BarcodeLabelModalProps {
  items: CatalogItem[];
  settings: StoreSettings;
  barcodeSettings: BarcodeSettings;
  onSaveDefaults?: (next: BarcodeSettings) => Promise<void>;
  onClose: () => void;
}

interface LabelCell {
  key: string;
  item: CatalogItem | null;
}

function getPageDimensionsMm(
  paper: BarcodePaperType,
  orientation: BarcodeSheetOrientation,
  labelWidthMm: number,
  labelHeightMm: number,
): { pageW: number; pageH: number; cssSize: string } {
  if (paper === 'thermal_roll') {
    const w = orientation === 'landscape' ? Math.max(labelWidthMm, labelHeightMm) : labelWidthMm;
    const h = orientation === 'landscape' ? Math.min(labelWidthMm, labelHeightMm) : labelHeightMm;
    return { pageW: w, pageH: h, cssSize: `${w}mm ${h}mm` };
  }
  const baseW = paper === 'letter' ? 215.9 : 210;
  const baseH = paper === 'letter' ? 279.4 : 297;
  if (orientation === 'landscape') {
    return { pageW: baseH, pageH: baseW, cssSize: `${baseH}mm ${baseW}mm` };
  }
  return { pageW: baseW, pageH: baseH, cssSize: `${baseW}mm ${baseH}mm` };
}

export function BarcodeLabelModal({
  items,
  settings,
  barcodeSettings,
  onSaveDefaults,
  onClose,
}: BarcodeLabelModalProps) {
  const [labelSize, setLabelSize] = useState<BarcodeLabelSize>(barcodeSettings.labelSize);
  const [labelPaper, setLabelPaper] = useState<BarcodePaperType>(barcodeSettings.labelPaper);
  const [labelOrientation, setLabelOrientation] = useState<BarcodeSheetOrientation>(
    barcodeSettings.labelOrientation,
  );
  const [cols, setCols] = useState<number>(barcodeSettings.labelCols);
  const [rows, setRows] = useState<number>(barcodeSettings.labelRows);
  const [widthMm, setWidthMm] = useState<number>(barcodeSettings.labelWidthMm);
  const [heightMm, setHeightMm] = useState<number>(barcodeSettings.labelHeightMm);
  const [gapXMm, setGapXMm] = useState<number>(barcodeSettings.labelGapXMm);
  const [gapYMm, setGapYMm] = useState<number>(barcodeSettings.labelGapYMm);
  const [marginXMm, setMarginXMm] = useState<number>(barcodeSettings.labelMarginXMm);
  const [marginYMm, setMarginYMm] = useState<number>(barcodeSettings.labelMarginYMm);
  const [showBorders, setShowBorders] = useState<boolean>(barcodeSettings.labelShowBorders);
  const [startSlot, setStartSlot] = useState<number>(0);
  const [showDimensions, setShowDimensions] = useState<boolean>(
    barcodeSettings.labelSize === 'custom',
  );
  const [showFontDesigner, setShowFontDesigner] = useState<boolean>(true);
  const [fontTarget, setFontTarget] = useState<number | 'all'>('all');
  const [activeFontElement, setActiveFontElement] = useState<LabelElementKey | null>('price');
  const [savedNotice, setSavedNotice] = useState<boolean>(false);
  const [savingPdf, setSavingPdf] = useState<boolean>(false);
  const [pdfError, setPdfError] = useState<string>('');
  const [savingDefault, setSavingDefault] = useState<boolean>(false);
  const [defaultSaved, setDefaultSaved] = useState<boolean>(false);

  const [showStoreName, setShowStoreName] = useState(barcodeSettings.labelShowStoreName);
  const [showPrice, setShowPrice] = useState(barcodeSettings.labelShowPrice);
  const [showSku, setShowSku] = useState(barcodeSettings.labelShowSku);
  const [showQr, setShowQr] = useState(barcodeSettings.labelShowQr);
  const [showWarranty, setShowWarranty] = useState(barcodeSettings.labelShowWarranty);

  const [baseTypo, setBaseTypo] = useState<LabelTypography>(() => {
    if (barcodeSettings.labelTypography) {
      return barcodeSettings.labelTypography;
    }
    const auto = getAutoLabelTypography(
      barcodeSettings.labelWidthMm,
      barcodeSettings.labelHeightMm,
      barcodeSettings.labelShowStoreName,
      barcodeSettings.labelShowWarranty,
    );
    return loadSavedLabelTypography(auto).typography;
  });
  const [typoOverrides, setTypoOverrides] = useState<Record<number, LabelTypography>>({});

  const [copiesById, setCopiesById] = useState<Record<number, number>>(() => {
    const initial: Record<number, number> = {};
    for (const item of items) {
      initial[item.id] = 1;
    }
    return initial;
  });

  const isThermalRoll = labelPaper === 'thermal_roll';
  const effectiveCols = isThermalRoll ? 1 : Math.max(1, Math.min(10, Math.round(cols) || 1));
  const effectiveRows = isThermalRoll ? 1 : Math.max(1, Math.min(20, Math.round(rows) || 1));
  const perSheet = effectiveCols * effectiveRows;
  const clampedStartSlot = isThermalRoll ? 0 : Math.max(0, Math.min(perSheet - 1, startSlot));

  const { pageW, pageH, cssSize } = useMemo(
    () => getPageDimensionsMm(labelPaper, labelOrientation, widthMm, heightMm),
    [labelPaper, labelOrientation, widthMm, heightMm],
  );

  // Inject exact @page CSS while this modal is open so sticker sheets print at true mm scale
  useEffect(() => {
    const styleEl = document.createElement('style');
    styleEl.setAttribute('data-barcode-label-page-style', 'true');
    styleEl.textContent = `
      @media print {
        @page {
          size: ${cssSize};
          margin: 0 !important;
        }
        html, body {
          margin: 0 !important;
          padding: 0 !important;
          background: #ffffff !important;
        }
      }
    `;
    document.head.appendChild(styleEl);
    return () => {
      styleEl.remove();
    };
  }, [cssSize]);

  // Close on Escape
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const applyPreset = (nextSize: BarcodeLabelSize) => {
    setLabelSize(nextSize);
    if (nextSize === 'custom') {
      setShowDimensions(true);
      return;
    }
    const preset = getLabelPreset(nextSize);
    setLabelPaper(preset.paper);
    setCols(preset.cols);
    setRows(preset.rows);
    setWidthMm(preset.widthMm);
    setHeightMm(preset.heightMm);
    setGapXMm(preset.gapXMm);
    setGapYMm(preset.gapYMm);
    setMarginXMm(preset.marginXMm);
    setMarginYMm(preset.marginYMm);
    setStartSlot(0);
  };

  const handleOrientationChange = (next: BarcodeSheetOrientation) => {
    if (next === labelOrientation) return;
    setLabelOrientation(next);
    if (!isThermalRoll) {
      // Swap horizontal & vertical counts when rotating sheet if user keeps default grid
      setCols(rows);
      setRows(cols);
      setStartSlot(0);
    }
  };

  const handleFillOneSheet = () => {
    if (items.length === 0) return;
    const availableSlots = Math.max(1, perSheet - clampedStartSlot);
    const next: Record<number, number> = {};
    const base = Math.floor(availableSlots / items.length);
    let rem = availableSlots % items.length;
    for (const item of items) {
      next[item.id] = base + (rem > 0 ? 1 : 0);
      if (rem > 0) rem -= 1;
    }
    setCopiesById(next);
  };

  const handleMatchStock = () => {
    const next: Record<number, number> = {};
    for (const item of items) {
      next[item.id] = Math.max(1, Math.min(200, Math.round(item.stockQty || 1)));
    }
    setCopiesById(next);
  };

  const handleResetCopies = () => {
    const next: Record<number, number> = {};
    for (const item of items) {
      next[item.id] = 1;
    }
    setCopiesById(next);
    setStartSlot(0);
  };

  const expandedLabels = useMemo(() => {
    const out: Array<{ key: string; item: CatalogItem }> = [];
    for (const item of items) {
      const qty = Math.max(0, Math.min(200, copiesById[item.id] ?? 1));
      for (let i = 0; i < qty; i++) {
        out.push({ key: `${item.id}-${i}`, item });
      }
    }
    return out;
  }, [copiesById, items]);

  const sheets = useMemo(() => {
    if (expandedLabels.length === 0) return [];
    const cells: LabelCell[] = [];
    for (let i = 0; i < clampedStartSlot; i++) {
      cells.push({ key: `skip-${i}`, item: null });
    }
    for (const lbl of expandedLabels) {
      cells.push({ key: lbl.key, item: lbl.item });
    }
    const pages: LabelCell[][] = [];
    for (let i = 0; i < cells.length; i += perSheet) {
      pages.push(cells.slice(i, i + perSheet));
    }
    return pages;
  }, [expandedLabels, clampedStartSlot, perSheet]);

  const resolveTypography = (itemId: number): LabelTypography =>
    typoOverrides[itemId] ?? baseTypo;

  const activeTypo: LabelTypography =
    fontTarget === 'all' ? baseTypo : typoOverrides[fontTarget] ?? baseTypo;

  const flashSaved = () => {
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 1400);
  };

  const handlePatchTypo = (partial: Partial<LabelTypography>) => {
    if (fontTarget === 'all') {
      setBaseTypo((prev) => {
        const next = { ...prev, ...partial };
        saveLabelTypography(next);
        return next;
      });
      flashSaved();
    } else {
      setTypoOverrides((prev) => ({
        ...prev,
        [fontTarget]: { ...(prev[fontTarget] ?? baseTypo), ...partial },
      }));
    }
  };

  const handleApplyTypographyPreset = (presetKey: (typeof TYPOGRAPHY_PRESETS)[number]['key']) => {
    const preset = TYPOGRAPHY_PRESETS.find((p) => p.key === presetKey);
    if (!preset) return;
    if (fontTarget === 'all') {
      setBaseTypo((prev) => {
        const next = preset.apply(prev);
        saveLabelTypography(next);
        return next;
      });
      flashSaved();
    } else {
      setTypoOverrides((prev) => ({
        ...prev,
        [fontTarget]: preset.apply(prev[fontTarget] ?? baseTypo),
      }));
    }
  };

  const handleResetAutoTypo = () => {
    const auto = getAutoLabelTypography(widthMm, heightMm, showStoreName, showWarranty);
    if (fontTarget === 'all') {
      setBaseTypo(auto);
      clearSavedLabelTypography();
      setTypoOverrides({});
      flashSaved();
    } else {
      setTypoOverrides((prev) => {
        const next = { ...prev };
        delete next[fontTarget];
        return next;
      });
    }
  };

  const handleCopyTypoToAll = () => {
    if (fontTarget === 'all') return;
    const chosen = typoOverrides[fontTarget] ?? baseTypo;
    setBaseTypo(chosen);
    saveLabelTypography(chosen);
    setTypoOverrides({});
    setFontTarget('all');
    flashSaved();
  };

  const handleClearItemOverride = () => {
    if (fontTarget === 'all') return;
    setTypoOverrides((prev) => {
      const next = { ...prev };
      delete next[fontTarget];
      return next;
    });
  };

  // Warn if configured grid overflows the page width/height
  const gridWidthMm = isThermalRoll
    ? widthMm
    : marginXMm * 2 + effectiveCols * widthMm + (effectiveCols - 1) * gapXMm;
  const gridHeightMm = isThermalRoll
    ? heightMm
    : marginYMm * 2 + effectiveRows * heightMm + (effectiveRows - 1) * gapYMm;
  const overflowsPage = !isThermalRoll && (gridWidthMm > pageW + 2 || gridHeightMm > pageH + 2);

  const handleFitGridToPage = () => {
    if (isThermalRoll) return;
    const usableW = Math.max(20, pageW - marginXMm * 2 - (effectiveCols - 1) * gapXMm);
    const usableH = Math.max(12, pageH - marginYMm * 2 - (effectiveRows - 1) * gapYMm);
    setWidthMm(Math.round((usableW / effectiveCols) * 10) / 10);
    setHeightMm(Math.round((usableH / effectiveRows) * 10) / 10);
  };

  const handlePrint = () => {
    setPdfError('');
    window.print();
  };

  const handleSavePdf = async () => {
    if (expandedLabels.length === 0 || savingPdf) return;
    setSavingPdf(true);
    setPdfError('');
    try {
      await exportLabelsPdf({
        sheets,
        settings,
        barcodeSettings,
        labelPaper,
        labelOrientation,
        pageW,
        pageH,
        cols: effectiveCols,
        rows: effectiveRows,
        widthMm,
        heightMm,
        gapXMm,
        gapYMm,
        marginXMm,
        marginYMm,
        showBorders,
        showStoreName,
        showPrice,
        showSku,
        showQr,
        showWarranty,
        resolveTypography,
      });
    } catch (err) {
      setPdfError(err instanceof Error ? err.message : 'Could not generate label PDF.');
    } finally {
      setSavingPdf(false);
    }
  };

  const handleSaveAsDefault = async () => {
    if (!onSaveDefaults || savingDefault) return;
    setSavingDefault(true);
    setPdfError('');
    try {
      const nextTypo =
        fontTarget === 'all' ? baseTypo : typoOverrides[fontTarget] ?? baseTypo;
      const nextBarcodeSettings: BarcodeSettings = {
        ...barcodeSettings,
        labelSize,
        labelPaper,
        labelOrientation,
        labelCols: effectiveCols,
        labelRows: effectiveRows,
        labelWidthMm: widthMm,
        labelHeightMm: heightMm,
        labelGapXMm: isThermalRoll ? 0 : gapXMm,
        labelGapYMm: isThermalRoll ? 0 : gapYMm,
        labelMarginXMm: isThermalRoll ? 0 : marginXMm,
        labelMarginYMm: isThermalRoll ? 0 : marginYMm,
        labelShowBorders: showBorders,
        labelShowStoreName: showStoreName,
        labelShowPrice: showPrice,
        labelShowSku: showSku,
        labelShowQr: showQr,
        labelShowWarranty: showWarranty,
        labelTypography: nextTypo,
      };
      await onSaveDefaults(nextBarcodeSettings);
      saveLabelTypography(nextTypo);
      setBaseTypo(nextTypo);
      setDefaultSaved(true);
      window.setTimeout(() => setDefaultSaved(false), 2500);
    } catch (err) {
      setPdfError(err instanceof Error ? err.message : 'Failed to save default label settings.');
    } finally {
      setSavingDefault(false);
    }
  };

  const modalContent = (
    <div
      data-label-print-portal="true"
      className="fixed inset-0 bg-slate-950/60 z-[70] flex items-center justify-center p-2 sm:p-4 print:static print:inset-auto print:bg-white print:p-0 print:block"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-5xl max-h-[94vh] flex flex-col overflow-hidden shadow-2xl print:max-w-none print:max-h-none print:border-0 print:shadow-none print:rounded-none print:overflow-visible">
        {/* Header (hidden when printing) */}
        <div className="px-4 py-2.5 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0 print:hidden">
          <div className="flex items-center gap-2 min-w-0">
            <Tag className="w-4 h-4 text-blue-600 shrink-0" />
            <div className="min-w-0">
              <h3 className="text-sm font-display font-semibold text-slate-900 truncate">
                Barcode Sticker &amp; Label Printer
              </h3>
              <p className="text-[11px] text-slate-500 truncate">
                {items.length} product{items.length === 1 ? '' : 's'} · {expandedLabels.length} sticker
                {expandedLabels.length === 1 ? '' : 's'} ·{' '}
                {isThermalRoll
                  ? `Thermal ${widthMm}×${heightMm} mm`
                  : `${effectiveCols}×${effectiveRows} (${perSheet}/sheet) · ${sheets.length} ${
                      sheets.length === 1 ? 'page' : 'pages'
                    } · ${labelPaper.toUpperCase()} ${labelOrientation}`}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-1.5 sm:gap-2 shrink-0">
            {onSaveDefaults && (
              <button
                type="button"
                disabled={savingDefault}
                onClick={handleSaveAsDefault}
                className={`h-8 px-2.5 sm:px-3 disabled:opacity-50 border rounded-md text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                  defaultSaved
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                    : 'bg-white hover:bg-slate-50 border-slate-300 text-slate-800'
                }`}
                title="Save this label paper, grid, orientation, toggles, and font layout as the store default"
              >
                {savingDefault ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" />
                ) : defaultSaved ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                ) : (
                  <BookmarkCheck className="w-3.5 h-3.5 text-emerald-600" />
                )}
                <span>
                  {savingDefault ? 'Saving…' : defaultSaved ? 'Saved Default' : 'Save as Default'}
                </span>
              </button>
            )}
            <button
              type="button"
              disabled={expandedLabels.length === 0 || savingPdf}
              onClick={handleSavePdf}
              className="h-8 px-2.5 sm:px-3 bg-white hover:bg-slate-50 disabled:opacity-50 border border-slate-300 text-slate-800 rounded-md text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
              title="Download exact-scale multi-page PDF file"
            >
              {savingPdf ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" />
              ) : (
                <Download className="w-3.5 h-3.5 text-blue-600" />
              )}
              <span>{savingPdf ? 'Saving…' : 'Save PDF'}</span>
            </button>
            <button
              type="button"
              disabled={expandedLabels.length === 0}
              onClick={handlePrint}
              className="h-8 px-3 sm:px-3.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-md text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print {sheets.length > 1 ? `${sheets.length} Sheets` : 'Labels'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close label printer"
              className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
        {pdfError && (
          <div className="px-4 py-1.5 bg-red-50 border-b border-red-200 text-[11px] text-red-700 shrink-0 print:hidden">
            {pdfError}
          </div>
        )}

        {/* Options Toolbar (hidden when printing) */}
        <div className="p-3 bg-slate-50 border-b border-slate-200 space-y-2.5 text-xs shrink-0 max-h-[54vh] overflow-y-auto print:hidden">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
            <div className="md:col-span-4">
              <label className="block text-[10px] font-medium uppercase tracking-wide text-slate-500 mb-1">
                Sheet / Roll Preset
              </label>
              <select
                value={labelSize}
                onChange={(e) => applyPreset(e.target.value as BarcodeLabelSize)}
                className="w-full h-8 px-2.5 bg-white border border-slate-200 rounded text-xs"
              >
                {LABEL_SIZE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-3">
              <label className="block text-[10px] font-medium uppercase tracking-wide text-slate-500 mb-1">
                Orientation
              </label>
              <div className="grid grid-cols-2 h-8 p-0.5 bg-slate-200/70 rounded border border-slate-200">
                <button
                  type="button"
                  onClick={() => handleOrientationChange('portrait')}
                  className={`rounded text-[11px] font-medium cursor-pointer ${
                    labelOrientation === 'portrait'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600'
                  }`}
                >
                  Portrait
                </button>
                <button
                  type="button"
                  onClick={() => handleOrientationChange('landscape')}
                  className={`rounded text-[11px] font-medium cursor-pointer ${
                    labelOrientation === 'landscape'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600'
                  }`}
                >
                  Landscape
                </button>
              </div>
            </div>

            {!isThermalRoll ? (
              <>
                <div className="md:col-span-3 grid grid-cols-2 gap-1.5">
                  <div>
                    <label className="block text-[10px] font-medium uppercase tracking-wide text-slate-500 mb-1">
                      Cols (Across)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={10}
                      value={cols}
                      onChange={(e) => {
                        setCols(Math.max(1, Math.min(10, Number(e.target.value) || 1)));
                        setLabelSize('custom');
                        setStartSlot(0);
                      }}
                      className="w-full h-8 px-2 bg-white border border-slate-200 rounded font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-medium uppercase tracking-wide text-slate-500 mb-1">
                      Rows (Down)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={20}
                      value={rows}
                      onChange={(e) => {
                        setRows(Math.max(1, Math.min(20, Number(e.target.value) || 1)));
                        setLabelSize('custom');
                        setStartSlot(0);
                      }}
                      className="w-full h-8 px-2 bg-white border border-slate-200 rounded font-mono text-xs"
                    />
                  </div>
                </div>
                <div className="md:col-span-2">
                  <label className="block text-[10px] font-medium uppercase tracking-wide text-slate-500 mb-1">
                    Skip Used Slots
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={Math.max(0, perSheet - 1)}
                    value={clampedStartSlot}
                    onChange={(e) =>
                      setStartSlot(Math.max(0, Math.min(perSheet - 1, Number(e.target.value) || 0)))
                    }
                    className="w-full h-8 px-2 bg-white border border-slate-200 rounded font-mono text-xs"
                  />
                </div>
              </>
            ) : (
              <div className="md:col-span-5 flex items-center justify-end">
                <span className="text-[11px] text-slate-600 px-2.5 py-1.5 bg-white border border-slate-200 rounded">
                  Thermal roll prints <strong>1 sticker per page</strong> ({widthMm}×{heightMm} mm)
                </span>
              </div>
            )}
          </div>

          {/* Overflow notice */}
          {overflowsPage && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[11px]">
              <span>
                Grid size ({gridWidthMm.toFixed(0)}×{gridHeightMm.toFixed(0)} mm) exceeds{' '}
                {labelPaper.toUpperCase()} {labelOrientation} ({pageW}×{pageH} mm).
              </span>
              <button
                type="button"
                onClick={handleFitGridToPage}
                className="px-2 py-0.5 bg-amber-600 hover:bg-amber-700 text-white rounded text-[11px] font-medium cursor-pointer"
              >
                Auto-Fit Label Size
              </button>
            </div>
          )}

          {/* Display Toggles & Action Helpers */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-200/70">
            <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5">
              {[
                { label: 'Store Name', checked: showStoreName, set: setShowStoreName },
                { label: 'Price', checked: showPrice, set: setShowPrice },
                { label: 'SKU', checked: showSku, set: setShowSku },
                { label: 'QR Code', checked: showQr, set: setShowQr },
                { label: 'Warranty', checked: showWarranty, set: setShowWarranty },
                { label: 'Cut Borders', checked: showBorders, set: setShowBorders },
              ].map((opt) => (
                <label
                  key={opt.label}
                  className="inline-flex items-center gap-1.5 text-[11px] text-slate-700 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={opt.checked}
                    onChange={(e) => opt.set(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600"
                  />
                  <span>{opt.label}</span>
                </label>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowFontDesigner((v) => !v)}
                className={`h-7 px-2 border rounded text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer ${
                  showFontDesigner
                    ? 'bg-blue-50 border-blue-300 text-blue-700'
                    : 'bg-white hover:bg-slate-100 border-slate-200 text-slate-700'
                }`}
                title="Adjust individual font sizes & styles before filling or printing"
              >
                <Type className="w-3 h-3" />
                <span>Edit Fonts</span>
              </button>
              {!isThermalRoll && (
                <button
                  type="button"
                  onClick={handleFillOneSheet}
                  className="h-7 px-2 bg-white hover:bg-slate-100 border border-slate-200 rounded text-[11px] font-medium text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                  title="Fill remaining slots on 1 sheet evenly"
                >
                  <LayoutGrid className="w-3 h-3 text-blue-600" />
                  <span>Fill 1 Sheet</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleMatchStock}
                className="h-7 px-2 bg-white hover:bg-slate-100 border border-slate-200 rounded text-[11px] font-medium text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                title="Set copies equal to each item's current stock quantity"
              >
                <Package className="w-3 h-3 text-emerald-600" />
                <span>Match Stock</span>
              </button>
              <button
                type="button"
                onClick={handleResetCopies}
                className="h-7 px-2 bg-white hover:bg-slate-100 border border-slate-200 rounded text-[11px] text-slate-600 inline-flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset</span>
              </button>
              <button
                type="button"
                onClick={() => setShowDimensions((v) => !v)}
                className={`h-7 px-2 border rounded text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer ${
                  showDimensions
                    ? 'bg-blue-50 border-blue-200 text-blue-700'
                    : 'bg-white hover:bg-slate-100 border-slate-200 text-slate-700'
                }`}
              >
                <SlidersHorizontal className="w-3 h-3" />
                <span>Dimensions</span>
              </button>
            </div>
          </div>

          {/* Interactive Single-Label Font Designer */}
          {showFontDesigner && items.length > 0 && (
            <LabelFontDesignerPanel
              items={items}
              settings={settings}
              barcodeSettings={barcodeSettings}
              targetItemId={fontTarget}
              onChangeTarget={setFontTarget}
              activeTypo={activeTypo}
              hasItemOverride={fontTarget !== 'all' && Boolean(typoOverrides[fontTarget])}
              overridesCount={Object.keys(typoOverrides).length}
              widthMm={widthMm}
              heightMm={heightMm}
              showStoreName={showStoreName}
              showPrice={showPrice}
              showSku={showSku}
              showQr={showQr}
              showWarranty={showWarranty}
              showBorders={showBorders}
              activeElement={activeFontElement}
              onSelectElement={setActiveFontElement}
              onPatchTypo={handlePatchTypo}
              onApplyPreset={handleApplyTypographyPreset}
              onResetAuto={handleResetAutoTypo}
              onCopyToAll={handleCopyTypoToAll}
              onClearOverride={handleClearItemOverride}
              savedNotice={savedNotice}
            />
          )}

          {/* Collapsible Exact Dimensions & Spacing */}
          {showDimensions && (
            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2 pt-2 border-t border-slate-200/70">
              <div>
                <label className="block text-[10px] text-slate-500 mb-0.5">Paper</label>
                <select
                  value={labelPaper}
                  onChange={(e) => {
                    const next = e.target.value as BarcodePaperType;
                    setLabelPaper(next);
                    setLabelSize('custom');
                    if (next === 'thermal_roll') {
                      setMarginXMm(0);
                      setMarginYMm(0);
                      setGapXMm(0);
                      setGapYMm(0);
                    }
                  }}
                  className="w-full h-7 px-1.5 bg-white border border-slate-200 rounded text-[11px]"
                >
                  <option value="a4">A4 (210×297)</option>
                  <option value="letter">US Letter</option>
                  <option value="thermal_roll">Thermal Roll</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] text-slate-500 mb-0.5">Label W (mm)</label>
                <input
                  type="number"
                  step="0.1"
                  min={20}
                  max={210}
                  value={widthMm}
                  onChange={(e) => {
                    setWidthMm(Math.max(20, Math.min(210, Number(e.target.value) || 50)));
                    setLabelSize('custom');
                  }}
                  className="w-full h-7 px-2 bg-white border border-slate-200 rounded font-mono text-[11px]"
                />
              </div>
              <div>
                <label className="block text-[10px] text-slate-500 mb-0.5">Label H (mm)</label>
                <input
                  type="number"
                  step="0.1"
                  min={12}
                  max={150}
                  value={heightMm}
                  onChange={(e) => {
                    setHeightMm(Math.max(12, Math.min(150, Number(e.target.value) || 25)));
                    setLabelSize('custom');
                  }}
                  className="w-full h-7 px-2 bg-white border border-slate-200 rounded font-mono text-[11px]"
                />
              </div>
              <div>
                <label className="block text-[10px] text-slate-500 mb-0.5">Gap X (mm)</label>
                <input
                  type="number"
                  step="0.1"
                  min={0}
                  max={20}
                  disabled={isThermalRoll}
                  value={gapXMm}
                  onChange={(e) => {
                    setGapXMm(Math.max(0, Math.min(20, Number(e.target.value) || 0)));
                    setLabelSize('custom');
                  }}
                  className="w-full h-7 px-2 bg-white border border-slate-200 rounded font-mono text-[11px] disabled:bg-slate-100"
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
                  value={gapYMm}
                  onChange={(e) => {
                    setGapYMm(Math.max(0, Math.min(20, Number(e.target.value) || 0)));
                    setLabelSize('custom');
                  }}
                  className="w-full h-7 px-2 bg-white border border-slate-200 rounded font-mono text-[11px] disabled:bg-slate-100"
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
                  value={marginXMm}
                  onChange={(e) => {
                    setMarginXMm(Math.max(0, Math.min(30, Number(e.target.value) || 0)));
                    setLabelSize('custom');
                  }}
                  className="w-full h-7 px-2 bg-white border border-slate-200 rounded font-mono text-[11px] disabled:bg-slate-100"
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
                  value={marginYMm}
                  onChange={(e) => {
                    setMarginYMm(Math.max(0, Math.min(30, Number(e.target.value) || 0)));
                    setLabelSize('custom');
                  }}
                  className="w-full h-7 px-2 bg-white border border-slate-200 rounded font-mono text-[11px] disabled:bg-slate-100"
                />
              </div>
            </div>
          )}

          {/* Quantity Controls per Item */}
          {items.length > 0 && (
            <div className="max-h-24 overflow-y-auto flex flex-wrap gap-1.5 pt-2 border-t border-slate-200/70">
              {items.map((item) => {
                const qty = copiesById[item.id] ?? 1;
                return (
                  <div
                    key={item.id}
                    className="flex items-center gap-1.5 px-2 py-1 bg-white border border-slate-200 rounded text-[11px]"
                  >
                    <span className="max-w-[140px] truncate font-medium text-slate-800">
                      {item.name}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setCopiesById((prev) => ({
                          ...prev,
                          [item.id]: Math.max(0, (prev[item.id] ?? 1) - 1),
                        }))
                      }
                      className="w-4 h-4 rounded border border-slate-200 flex items-center justify-center hover:bg-slate-100 cursor-pointer"
                    >
                      <Minus className="w-2.5 h-2.5" />
                    </button>
                    <input
                      type="number"
                      min={0}
                      max={200}
                      value={qty}
                      onChange={(e) =>
                        setCopiesById((prev) => ({
                          ...prev,
                          [item.id]: Math.max(0, Math.min(200, Number(e.target.value) || 0)),
                        }))
                      }
                      className="w-9 h-4 text-center font-mono tabular-nums border border-slate-200 rounded text-[11px]"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setCopiesById((prev) => ({
                          ...prev,
                          [item.id]: Math.min(200, (prev[item.id] ?? 1) + 1),
                        }))
                      }
                      className="w-4 h-4 rounded border border-slate-200 flex items-center justify-center hover:bg-slate-100 cursor-pointer"
                    >
                      <Plus className="w-2.5 h-2.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Printable Sheet Pages Preview & Exact Print Output */}
        <div className="flex-1 overflow-auto p-4 bg-slate-200/80 space-y-5 print:bg-white print:p-0 print:space-y-0 print:overflow-visible">
          {expandedLabels.length === 0 ? (
            <div className="h-40 flex items-center justify-center text-xs text-slate-600 print:hidden">
              Increase copies above to generate barcode labels.
            </div>
          ) : (
            sheets.map((pageCells, pageIdx) => (
              <div key={`sheet-${pageIdx}`} className="flex flex-col items-center print:block">
                <div className="mb-1.5 text-[10px] font-medium text-slate-600 flex items-center gap-1.5 print:hidden">
                  <Grid3X3 className="w-3 h-3" />
                  <span>
                    {isThermalRoll
                      ? `Sticker ${pageIdx + 1} of ${sheets.length}`
                      : `Sheet ${pageIdx + 1} of ${sheets.length} · ${labelPaper.toUpperCase()} ${labelOrientation} (${effectiveCols}×${effectiveRows})`}
                  </span>
                </div>

                <div
                  style={{
                    width: `${pageW}mm`,
                    minHeight: `${pageH}mm`,
                    height: isThermalRoll ? `${pageH}mm` : `${pageH}mm`,
                    padding: isThermalRoll ? 0 : `${marginYMm}mm ${marginXMm}mm`,
                    display: 'grid',
                    gridTemplateColumns: `repeat(${effectiveCols}, ${widthMm}mm)`,
                    gridAutoRows: `${heightMm}mm`,
                    columnGap: `${gapXMm}mm`,
                    rowGap: `${gapYMm}mm`,
                    alignContent: 'start',
                    justifyContent: isThermalRoll ? 'center' : 'start',
                    boxSizing: 'border-box',
                  }}
                  className={`bg-white shadow-md overflow-hidden print:shadow-none print:m-0 ${
                    pageIdx < sheets.length - 1 ? 'print:break-after-page' : ''
                  }`}
                >
                  {pageCells.map((cell) => {
                    if (!cell.item) {
                      return (
                        <div
                          key={cell.key}
                          style={{
                            width: `${widthMm}mm`,
                            height: `${heightMm}mm`,
                            boxSizing: 'border-box',
                          }}
                          className="border border-dashed border-slate-200 bg-slate-50/70 flex items-center justify-center text-[8px] text-slate-400 print:border-0 print:bg-transparent"
                        >
                          <span className="print:hidden">Used</span>
                        </div>
                      );
                    }

                    const item = cell.item;
                    const codeValue = (item.barcode || item.sku).trim();
                    const format = showQr
                      ? 'QR'
                      : item.barcodeFormat || barcodeSettings.defaultFormat;
                    const typo = resolveTypography(item.id);
                    const hasCustom = Boolean(typoOverrides[item.id]);

                    return (
                      <div
                        key={cell.key}
                        onClick={() => {
                          setShowFontDesigner(true);
                          setFontTarget(items.length > 1 ? item.id : 'all');
                        }}
                        title="Click to adjust fonts for this label"
                        style={{
                          width: `${widthMm}mm`,
                          height: `${heightMm}mm`,
                          padding: `${typo.paddingPx}px`,
                          fontFamily: FONT_FAMILY_CSS[typo.fontFamily],
                          boxSizing: 'border-box',
                        }}
                        className={`bg-white overflow-hidden flex flex-col items-center justify-between text-center break-inside-avoid cursor-pointer hover:ring-1 hover:ring-blue-400 print:cursor-default print:ring-0 ${
                          showBorders
                            ? 'border border-dashed border-slate-300 print:border-slate-400'
                            : 'border border-transparent print:border-transparent'
                        } ${hasCustom ? 'ring-1 ring-blue-300/80 print:ring-0' : ''}`}
                      >
                        <div className="w-full min-w-0 leading-none">
                          {showStoreName && (
                            <div
                              style={{
                                fontSize: `${typo.storeSizePx}px`,
                                fontWeight: typo.storeBold ? 700 : 400,
                                textTransform: typo.storeUppercase ? 'uppercase' : 'none',
                              }}
                              className="tracking-wider text-slate-500 truncate leading-tight"
                            >
                              {settings.storeName}
                            </div>
                          )}
                          <div
                            style={{
                              fontSize: `${typo.nameSizePx}px`,
                              fontWeight: typo.nameBold ? 700 : 400,
                            }}
                            className={`text-slate-900 leading-tight ${
                              typo.nameWrap ? 'line-clamp-2 break-words' : 'truncate'
                            }`}
                          >
                            {item.name}
                          </div>
                        </div>

                        <div className="flex-1 min-h-0 flex items-center justify-center w-full overflow-hidden">
                          <BarcodeGraphic
                            value={codeValue}
                            format={format}
                            height={typo.barcodeHeightPx}
                            width={widthMm >= 66 ? 1.35 : widthMm <= 48 ? 1.0 : 1.15}
                            fontSize={typo.barcodeFontSizePx}
                            qrSizePx={typo.qrSizePx}
                            fontFamily={FONT_FAMILY_BARCODE_CSS[typo.fontFamily]}
                            margin={1}
                            displayValue={!showQr}
                          />
                        </div>

                        {(showSku || showPrice) && (
                          <div className="w-full flex items-baseline justify-between gap-1 leading-none shrink-0">
                            <span
                              style={{
                                fontSize: `${typo.skuSizePx}px`,
                                fontWeight: typo.skuBold ? 700 : 400,
                              }}
                              className="font-mono text-slate-600 truncate"
                            >
                              {showSku ? item.sku : ''}
                            </span>
                            <span
                              style={{
                                fontSize: `${typo.priceSizePx}px`,
                                fontWeight: typo.priceBold ? 700 : 400,
                              }}
                              className="font-mono text-slate-900 whitespace-nowrap"
                            >
                              {showPrice ? formatMoney(item.priceCents, settings) : ''}
                            </span>
                          </div>
                        )}
                        {showWarranty && item.warrantyDays > 0 && (
                          <div
                            style={{ fontSize: `${typo.warrantySizePx}px` }}
                            className="text-slate-500 leading-none shrink-0"
                          >
                            War: {item.warrantyDays}d
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );

  return createPortal(modalContent, document.body);
}
