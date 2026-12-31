import { jsPDF } from 'jspdf';
import JsBarcode from 'jsbarcode';
import QRCode from 'qrcode';
import type {
  BarcodeFormat,
  BarcodePaperType,
  BarcodeSettings,
  BarcodeSheetOrientation,
  CatalogItem,
  StoreSettings,
} from '../types';
import { normalizeBarcodeForRender } from './barcode';
import type { LabelTypography } from './labelTypography';
import { formatMoney } from '../utils/format';

export interface LabelPdfCell {
  item: CatalogItem | null;
}

export interface ExportLabelsPdfOptions {
  sheets: LabelPdfCell[][];
  settings: StoreSettings;
  barcodeSettings: BarcodeSettings;
  labelPaper: BarcodePaperType;
  labelOrientation: BarcodeSheetOrientation;
  pageW: number;
  pageH: number;
  cols: number;
  rows: number;
  widthMm: number;
  heightMm: number;
  gapXMm: number;
  gapYMm: number;
  marginXMm: number;
  marginYMm: number;
  showBorders: boolean;
  showStoreName: boolean;
  showPrice: boolean;
  showSku: boolean;
  showQr: boolean;
  showWarranty: boolean;
  resolveTypography: (itemId: number) => LabelTypography;
}

const PX_TO_MM = 25.4 / 96;
const PX_TO_PT = 0.75;

function pdfFontName(family: LabelTypography['fontFamily']): 'helvetica' | 'courier' {
  return family === 'mono' ? 'courier' : 'helvetica';
}

function fitTextSingleLine(pdf: jsPDF, text: string, maxWidthMm: number): string {
  const clean = text.trim();
  if (!clean) return '';
  if (pdf.getTextWidth(clean) <= maxWidthMm) return clean;
  let lo = 0;
  let hi = clean.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (pdf.getTextWidth(`${clean.slice(0, mid)}…`) <= maxWidthMm) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return lo > 1 ? `${clean.slice(0, lo)}…` : clean.slice(0, 1);
}

function renderBarcodeCanvasDataUrl(
  value: string,
  format: BarcodeFormat | string,
  typo: LabelTypography,
  displayValue: boolean,
): { dataUrl: string; aspect: number } | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const canvas = document.createElement('canvas');
  const font = typo.fontFamily === 'mono' ? 'monospace' : 'sans-serif';
  const normalized = String(format || 'CODE128').toUpperCase() as BarcodeFormat;

  const optsBase = {
    height: Math.max(24, typo.barcodeHeightPx * 2.5),
    width: 3,
    fontSize: Math.max(14, typo.barcodeFontSizePx * 2.4),
    displayValue,
    margin: 4,
    textMargin: 2,
    background: '#ffffff',
    lineColor: '#0f172a',
    font,
  };

  try {
    const { value: finalVal, jsBarcodeFormat } = normalizeBarcodeForRender(trimmed, normalized);
    JsBarcode(canvas, finalVal, { ...optsBase, format: jsBarcodeFormat });
  } catch {
    try {
      JsBarcode(canvas, trimmed, { ...optsBase, format: 'CODE128' });
    } catch {
      return null;
    }
  }

  if (canvas.width <= 0 || canvas.height <= 0) return null;
  return {
    dataUrl: canvas.toDataURL('image/png'),
    aspect: canvas.width / canvas.height,
  };
}

export async function exportLabelsPdf(opts: ExportLabelsPdfOptions): Promise<string> {
  const {
    sheets,
    settings,
    barcodeSettings,
    labelPaper,
    labelOrientation,
    pageW,
    pageH,
    cols,
    rows,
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
  } = opts;

  const pdfOrientation: 'portrait' | 'landscape' = pageW > pageH ? 'landscape' : 'portrait';
  const pdf = new jsPDF({
    orientation: pdfOrientation,
    unit: 'mm',
    format: [pageW, pageH],
    compress: true,
  });

  const isThermalRoll = labelPaper === 'thermal_roll';
  const barcodeCache = new Map<string, { dataUrl: string; aspect: number } | null>();

  const getGraphic = async (item: CatalogItem, typo: LabelTypography) => {
    const codeValue = (item.barcode || item.sku).trim();
    const format = showQr ? 'QR' : item.barcodeFormat || barcodeSettings.defaultFormat;
    const cacheKey = `${format}|${codeValue}|${typo.fontFamily}|${typo.barcodeHeightPx}|${typo.barcodeFontSizePx}|${typo.qrSizePx}|${showQr}`;
    if (barcodeCache.has(cacheKey)) return barcodeCache.get(cacheKey) ?? null;

    let result: { dataUrl: string; aspect: number } | null = null;
    if (format === 'QR') {
      try {
        const px = Math.max(180, typo.qrSizePx * 4);
        const dataUrl = await QRCode.toDataURL(codeValue, {
          width: px,
          margin: 1,
          errorCorrectionLevel: 'M',
        });
        result = { dataUrl, aspect: 1 };
      } catch {
        result = null;
      }
    } else {
      result = renderBarcodeCanvasDataUrl(codeValue, format, typo, !showQr);
    }

    barcodeCache.set(cacheKey, result);
    return result;
  };

  for (let pageIdx = 0; pageIdx < sheets.length; pageIdx++) {
    if (pageIdx > 0) {
      pdf.addPage([pageW, pageH], pdfOrientation);
    }
    const pageCells = sheets[pageIdx];

    for (let idx = 0; idx < pageCells.length; idx++) {
      const cell = pageCells[idx];
      if (!cell.item) continue;

      const item = cell.item;
      const col = isThermalRoll ? 0 : idx % cols;
      const row = isThermalRoll ? 0 : Math.floor(idx / cols);

      const x = isThermalRoll ? (pageW - widthMm) / 2 : marginXMm + col * (widthMm + gapXMm);
      const y = isThermalRoll ? (pageH - heightMm) / 2 : marginYMm + row * (heightMm + gapYMm);

      // Optional dashed cut border
      if (showBorders) {
        pdf.setDrawColor(148, 163, 184);
        pdf.setLineWidth(0.15);
        pdf.setLineDashPattern([1, 1], 0);
        pdf.rect(x, y, widthMm, heightMm);
        pdf.setLineDashPattern([], 0);
      }

      const typo = resolveTypography(item.id);
      const padMm = typo.paddingPx * PX_TO_MM;
      const innerX = x + padMm;
      const innerW = Math.max(4, widthMm - padMm * 2);
      const centerX = x + widthMm / 2;
      let cursorY = y + padMm;

      const fontName = pdfFontName(typo.fontFamily);

      // 1. Store Name
      if (showStoreName && settings.storeName) {
        const pt = typo.storeSizePx * PX_TO_PT;
        pdf.setFont(fontName, typo.storeBold ? 'bold' : 'normal');
        pdf.setFontSize(pt);
        pdf.setTextColor(100, 116, 139);
        const text = typo.storeUppercase
          ? settings.storeName.toUpperCase()
          : settings.storeName;
        const lineH = typo.storeSizePx * PX_TO_MM * 1.15;
        cursorY += lineH * 0.82;
        pdf.text(fitTextSingleLine(pdf, text, innerW), centerX, cursorY, { align: 'center' });
        cursorY += lineH * 0.25;
      }

      // 2. Product Name (1 or 2 lines)
      {
        const pt = typo.nameSizePx * PX_TO_PT;
        pdf.setFont(fontName, typo.nameBold ? 'bold' : 'normal');
        pdf.setFontSize(pt);
        pdf.setTextColor(15, 23, 42);
        const lineH = typo.nameSizePx * PX_TO_MM * 1.15;
        if (typo.nameWrap) {
          const lines = pdf.splitTextToSize(item.name, innerW) as string[];
          const shown = lines.slice(0, 2);
          if (lines.length > 2) {
            shown[1] = fitTextSingleLine(pdf, `${shown[1]}…`, innerW);
          }
          for (const ln of shown) {
            cursorY += lineH * 0.82;
            pdf.text(ln, centerX, cursorY, { align: 'center' });
            cursorY += lineH * 0.2;
          }
        } else {
          cursorY += lineH * 0.82;
          pdf.text(fitTextSingleLine(pdf, item.name, innerW), centerX, cursorY, {
            align: 'center',
          });
          cursorY += lineH * 0.22;
        }
      }

      // Reserve bottom space for SKU / Price / Warranty
      let bottomY = y + heightMm - padMm;
      if (showWarranty && item.warrantyDays > 0) {
        const wPt = typo.warrantySizePx * PX_TO_PT;
        const wLineH = typo.warrantySizePx * PX_TO_MM * 1.15;
        pdf.setFont(fontName, 'normal');
        pdf.setFontSize(wPt);
        pdf.setTextColor(100, 116, 139);
        pdf.text(`War: ${item.warrantyDays}d`, centerX, bottomY - wLineH * 0.15, {
          align: 'center',
        });
        bottomY -= wLineH;
      }

      if (showSku || showPrice) {
        const rowLineH = Math.max(typo.skuSizePx, typo.priceSizePx) * PX_TO_MM * 1.15;
        const baselineY = bottomY - rowLineH * 0.15;
        if (showSku && item.sku) {
          pdf.setFont('courier', typo.skuBold ? 'bold' : 'normal');
          pdf.setFontSize(typo.skuSizePx * PX_TO_PT);
          pdf.setTextColor(71, 85, 105);
          pdf.text(fitTextSingleLine(pdf, item.sku, innerW * 0.48), innerX, baselineY, {
            align: 'left',
          });
        }
        if (showPrice) {
          pdf.setFont('courier', typo.priceBold ? 'bold' : 'normal');
          pdf.setFontSize(typo.priceSizePx * PX_TO_PT);
          pdf.setTextColor(15, 23, 42);
          pdf.text(formatMoney(item.priceCents, settings), innerX + innerW, baselineY, {
            align: 'right',
          });
        }
        bottomY -= rowLineH;
      }

      // 3. Barcode / QR fitted cleanly into remaining middle box
      const availTop = cursorY + 0.4;
      const availBottom = bottomY - 0.4;
      const availH = Math.max(3, availBottom - availTop);
      const graphic = await getGraphic(item, typo);
      if (graphic && availH > 3) {
        let drawW = innerW;
        let drawH = drawW / graphic.aspect;
        if (showQr) {
          const targetMm = Math.min(typo.qrSizePx * PX_TO_MM, availH, innerW);
          drawW = targetMm;
          drawH = targetMm;
        } else if (drawH > availH) {
          drawH = availH;
          drawW = drawH * graphic.aspect;
        }
        const gx = centerX - drawW / 2;
        const gy = availTop + (availH - drawH) / 2;
        pdf.addImage(graphic.dataUrl, 'PNG', gx, gy, drawW, drawH);
      }
    }
  }

  const dateTag = new Date().toISOString().slice(0, 10);
  const layoutTag = isThermalRoll
    ? `${Math.round(widthMm)}x${Math.round(heightMm)}mm`
    : `${labelPaper}-${labelOrientation}-${cols}x${rows}`;
  const filename = `barcode-labels-${layoutTag}-${dateTag}.pdf`;
  pdf.save(filename);
  return filename;
}
