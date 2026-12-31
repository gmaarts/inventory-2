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
import { getAutoLabelTypography, sanitizeLabelTypography } from './labelTypography';

export const BARCODE_FORMATS: Array<{
  value: BarcodeFormat;
  label: string;
  hint: string;
}> = [
  { value: 'CODE128', label: 'Code 128 (Recommended)', hint: 'Alphanumeric SKU/asset tags, any length' },
  { value: 'EAN13', label: 'EAN-13 (Retail Standard)', hint: '13-digit global retail barcode (auto check digit)' },
  { value: 'EAN8', label: 'EAN-8 (Compact)', hint: '8-digit barcode for tiny cables & adapters' },
  { value: 'UPC', label: 'UPC-A (North America)', hint: '12-digit retail product barcode' },
  { value: 'QR', label: 'QR Code (2D Matrix)', hint: 'Fast phone-camera scan with SKU & price payload' },
];

export interface LabelPresetOption {
  value: BarcodeLabelSize;
  label: string;
  paper: BarcodePaperType;
  cols: number;
  rows: number;
  widthMm: number;
  heightMm: number;
  gapXMm: number;
  gapYMm: number;
  marginXMm: number;
  marginYMm: number;
  description: string;
}

export const LABEL_SIZE_OPTIONS: LabelPresetOption[] = [
  {
    value: '50x25',
    label: 'Thermal Roll 50×25 mm',
    paper: 'thermal_roll',
    cols: 1,
    rows: 1,
    widthMm: 50,
    heightMm: 25,
    gapXMm: 0,
    gapYMm: 0,
    marginXMm: 0,
    marginYMm: 0,
    description: 'Standard shelf & accessory sticker roll',
  },
  {
    value: '40x30',
    label: 'Thermal Roll 40×30 mm',
    paper: 'thermal_roll',
    cols: 1,
    rows: 1,
    widthMm: 40,
    heightMm: 30,
    gapXMm: 0,
    gapYMm: 0,
    marginXMm: 0,
    marginYMm: 0,
    description: 'Compact cable, adapter & box sticker',
  },
  {
    value: '58x40',
    label: 'Thermal Roll 58×40 mm',
    paper: 'thermal_roll',
    cols: 1,
    rows: 1,
    widthMm: 58,
    heightMm: 40,
    gapXMm: 0,
    gapYMm: 0,
    marginXMm: 0,
    marginYMm: 0,
    description: 'Medium retail & warehouse box label',
  },
  {
    value: '70x35',
    label: 'Thermal Shelf Tag 70×35 mm',
    paper: 'thermal_roll',
    cols: 1,
    rows: 1,
    widthMm: 70,
    heightMm: 35,
    gapXMm: 0,
    gapYMm: 0,
    marginXMm: 0,
    marginYMm: 0,
    description: 'Wide shelf talker with bold price',
  },
  {
    value: 'a4_3x10',
    label: 'A4 Sheet · 3×10 (30 labels)',
    paper: 'a4',
    cols: 3,
    rows: 10,
    widthMm: 63.5,
    heightMm: 25.4,
    gapXMm: 2.5,
    gapYMm: 1,
    marginXMm: 7,
    marginYMm: 13,
    description: 'Standard A4 SKU sticker sheet (63.5×25.4 mm)',
  },
  {
    value: 'a4_3x8',
    label: 'A4 Sheet · 3×8 (24 labels)',
    paper: 'a4',
    cols: 3,
    rows: 8,
    widthMm: 64,
    heightMm: 34,
    gapXMm: 2.5,
    gapYMm: 0,
    marginXMm: 6.5,
    marginYMm: 12.5,
    description: 'Medium A4 product & asset sticker sheet',
  },
  {
    value: 'a4_3x7',
    label: 'A4 Sheet · 3×7 (21 labels)',
    paper: 'a4',
    cols: 3,
    rows: 7,
    widthMm: 63.5,
    heightMm: 38.1,
    gapXMm: 2.5,
    gapYMm: 0,
    marginXMm: 7,
    marginYMm: 15,
    description: 'Tall A4 Avery L7160 compatible (21/sheet)',
  },
  {
    value: 'a4_4x11',
    label: 'A4 Sheet · 4×11 (44 labels)',
    paper: 'a4',
    cols: 4,
    rows: 11,
    widthMm: 48.5,
    heightMm: 25.4,
    gapXMm: 2,
    gapYMm: 0,
    marginXMm: 5,
    marginYMm: 8.5,
    description: 'High-density A4 mini barcode sheet (44/sheet)',
  },
  {
    value: 'letter_3x10',
    label: 'US Letter · 3×10 (Avery 5160)',
    paper: 'letter',
    cols: 3,
    rows: 10,
    widthMm: 66.7,
    heightMm: 25.4,
    gapXMm: 3.2,
    gapYMm: 0,
    marginXMm: 4.8,
    marginYMm: 12.7,
    description: 'US Letter 30-up label sheet (2⅝″×1″)',
  },
  {
    value: 'custom',
    label: 'Custom Grid (Any Cols × Rows)',
    paper: 'a4',
    cols: 3,
    rows: 10,
    widthMm: 63.5,
    heightMm: 25.4,
    gapXMm: 2,
    gapYMm: 1,
    marginXMm: 6,
    marginYMm: 10,
    description: 'Configure exact horizontal & vertical counts',
  },
];

export const DEFAULT_RECEIPT_CODE_DOCS =
  'thermal_receipt,a4_receipt,invoice,quotation,delivery_note,credit_note,job_card,z_report';

export const PRODUCT_UNITS = ['pcs', 'box', 'set', 'pack', 'unit', 'meter', 'kg', 'roll', 'license', 'hour', 'job'] as const;

export const DEFAULT_BARCODE_SETTINGS: BarcodeSettings = {
  enabled: true,
  defaultFormat: 'CODE128',
  internalPrefix: '200',
  autoGenerateOnCreate: true,
  scannerEnabled: true,
  scannerDebounceMs: 80,
  preferPhoneCamera: true,
  autoStartCameraOnMobile: true,
  continuousPosScan: true,
  beepOnScan: true,
  vibrateOnScan: true,
  autoLookupOnScan: true,
  labelSize: 'a4_3x10',
  labelPaper: 'a4',
  labelOrientation: 'portrait',
  labelCols: 3,
  labelRows: 10,
  labelWidthMm: 63.5,
  labelHeightMm: 25.4,
  labelGapXMm: 2.5,
  labelGapYMm: 1,
  labelMarginXMm: 7,
  labelMarginYMm: 13,
  labelShowBorders: true,
  labelShowStoreName: true,
  labelShowPrice: true,
  labelShowSku: true,
  labelShowQr: false,
  labelShowWarranty: false,
  receiptShowCode: true,
  receiptCodeType: 'both',
  receiptCodeDocs: DEFAULT_RECEIPT_CODE_DOCS,
  receiptQrPayload: 'summary',
  receiptCodeLabel: 'Scan to verify document',
};

const VALID_FORMATS = new Set<BarcodeFormat>(['CODE128', 'EAN13', 'EAN8', 'UPC', 'QR']);
const VALID_LABEL_SIZES = new Set<BarcodeLabelSize>([
  '50x25',
  '40x30',
  '58x40',
  '70x35',
  'a4_3x10',
  'a4_3x8',
  'a4_3x7',
  'a4_4x11',
  'letter_3x10',
  'a4_24',
  'custom',
]);
const VALID_PAPERS = new Set<BarcodePaperType>(['thermal_roll', 'a4', 'letter']);
const VALID_ORIENTATIONS = new Set<BarcodeSheetOrientation>(['portrait', 'landscape']);
const VALID_RECEIPT_CODE_TYPES = new Set<ReceiptCodeType>(['barcode', 'qr', 'both']);
const VALID_QR_MODES = new Set<ReceiptQrPayloadMode>(['doc_no', 'summary', 'json']);
const VALID_DOC_KEYS = new Set<string>([
  'thermal_receipt',
  'a4_receipt',
  'invoice',
  'quotation',
  'delivery_note',
  'credit_note',
  'job_card',
  'z_report',
  'summary_report',
]);

export function getLabelPreset(size: BarcodeLabelSize): LabelPresetOption {
  const normalized = size === 'a4_24' ? 'a4_3x8' : size;
  return LABEL_SIZE_OPTIONS.find((p) => p.value === normalized) ?? LABEL_SIZE_OPTIONS[4];
}

function clampNum(val: unknown, fallback: number, min: number, max: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function parseBarcodeSettings(raw?: string | null): BarcodeSettings {
  if (!raw || raw === '{}') return { ...DEFAULT_BARCODE_SETTINGS };
  try {
    const obj = JSON.parse(raw) as Partial<BarcodeSettings>;
    if (!obj || typeof obj !== 'object') return { ...DEFAULT_BARCODE_SETTINGS };
    const defaultFormat = VALID_FORMATS.has(obj.defaultFormat as BarcodeFormat)
      ? (obj.defaultFormat as BarcodeFormat)
      : DEFAULT_BARCODE_SETTINGS.defaultFormat;
    const rawSize = obj.labelSize === 'a4_24' ? 'a4_3x8' : obj.labelSize;
    const labelSize = VALID_LABEL_SIZES.has(rawSize as BarcodeLabelSize)
      ? (rawSize as BarcodeLabelSize)
      : DEFAULT_BARCODE_SETTINGS.labelSize;
    const preset = getLabelPreset(labelSize);
    const labelPaper = VALID_PAPERS.has(obj.labelPaper as BarcodePaperType)
      ? (obj.labelPaper as BarcodePaperType)
      : preset.paper;
    const labelOrientation = VALID_ORIENTATIONS.has(obj.labelOrientation as BarcodeSheetOrientation)
      ? (obj.labelOrientation as BarcodeSheetOrientation)
      : DEFAULT_BARCODE_SETTINGS.labelOrientation;
    const receiptCodeType = VALID_RECEIPT_CODE_TYPES.has(obj.receiptCodeType as ReceiptCodeType)
      ? (obj.receiptCodeType as ReceiptCodeType)
      : DEFAULT_BARCODE_SETTINGS.receiptCodeType;
    const receiptQrPayload = VALID_QR_MODES.has(obj.receiptQrPayload as ReceiptQrPayloadMode)
      ? (obj.receiptQrPayload as ReceiptQrPayloadMode)
      : DEFAULT_BARCODE_SETTINGS.receiptQrPayload;
    const prefixDigits = String(obj.internalPrefix ?? '200').replace(/\D/g, '').slice(0, 3);
    const cleanedDocs =
      typeof obj.receiptCodeDocs === 'string'
        ? obj.receiptCodeDocs
            .split(',')
            .map((s) => s.trim())
            .filter((s) => VALID_DOC_KEYS.has(s))
            .join(',')
        : DEFAULT_RECEIPT_CODE_DOCS;

    return {
      enabled: obj.enabled !== false,
      defaultFormat,
      internalPrefix: prefixDigits.length === 3 ? prefixDigits : '200',
      autoGenerateOnCreate: obj.autoGenerateOnCreate !== false,
      scannerEnabled: obj.scannerEnabled !== false,
      scannerDebounceMs: Math.round(clampNum(obj.scannerDebounceMs, 80, 30, 250)),
      preferPhoneCamera: obj.preferPhoneCamera !== false,
      autoStartCameraOnMobile: obj.autoStartCameraOnMobile !== false,
      continuousPosScan: obj.continuousPosScan !== false,
      beepOnScan: obj.beepOnScan !== false,
      vibrateOnScan: obj.vibrateOnScan !== false,
      autoLookupOnScan: obj.autoLookupOnScan !== false,

      labelSize,
      labelPaper,
      labelOrientation,
      labelCols: Math.round(clampNum(obj.labelCols, preset.cols, 1, 10)),
      labelRows: Math.round(clampNum(obj.labelRows, preset.rows, 1, 20)),
      labelWidthMm: clampNum(obj.labelWidthMm, preset.widthMm, 20, 210),
      labelHeightMm: clampNum(obj.labelHeightMm, preset.heightMm, 12, 150),
      labelGapXMm: clampNum(obj.labelGapXMm, preset.gapXMm, 0, 20),
      labelGapYMm: clampNum(obj.labelGapYMm, preset.gapYMm, 0, 20),
      labelMarginXMm: clampNum(obj.labelMarginXMm, preset.marginXMm, 0, 30),
      labelMarginYMm: clampNum(obj.labelMarginYMm, preset.marginYMm, 0, 30),
      labelShowBorders: obj.labelShowBorders !== false,
      labelShowStoreName: obj.labelShowStoreName !== false,
      labelShowPrice: obj.labelShowPrice !== false,
      labelShowSku: obj.labelShowSku !== false,
      labelShowQr: Boolean(obj.labelShowQr),
      labelShowWarranty: Boolean(obj.labelShowWarranty),
      ...(obj.labelTypography && typeof obj.labelTypography === 'object'
        ? {
            labelTypography: sanitizeLabelTypography(
              obj.labelTypography,
              getAutoLabelTypography(
                clampNum(obj.labelWidthMm, preset.widthMm, 20, 210),
                clampNum(obj.labelHeightMm, preset.heightMm, 12, 150),
                obj.labelShowStoreName !== false,
                Boolean(obj.labelShowWarranty),
              ),
            ),
          }
        : {}),

      receiptShowCode: obj.receiptShowCode !== false,
      receiptCodeType,
      receiptCodeDocs: cleanedDocs,
      receiptQrPayload,
      receiptCodeLabel:
        typeof obj.receiptCodeLabel === 'string'
          ? obj.receiptCodeLabel.trim().slice(0, 60)
          : DEFAULT_BARCODE_SETTINGS.receiptCodeLabel,
    };
  } catch {
    return { ...DEFAULT_BARCODE_SETTINGS };
  }
}

export function sanitizeBarcodeSettingsJson(raw: string): string {
  const parsed = parseBarcodeSettings(raw);
  return JSON.stringify(parsed);
}

export function isBarcodeEnabledForDoc(
  barcodeSettings: BarcodeSettings | null | undefined,
  docKey: PrintableDocKey | string | null | undefined,
): boolean {
  if (!barcodeSettings || !docKey) return false;
  if (!barcodeSettings.enabled || !barcodeSettings.receiptShowCode) return false;
  const list = (barcodeSettings.receiptCodeDocs || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return list.includes(docKey);
}

export function buildReceiptQrPayload(
  mode: ReceiptQrPayloadMode,
  info: {
    storeName: string;
    taxId?: string;
    docType: string;
    docNo: string;
    dateIso: string;
    totalFormatted?: string;
    customerName?: string;
    paymentRef?: string;
  },
  _settings?: Pick<StoreSettings, 'currencyCode'>,
): string {
  if (mode === 'doc_no') {
    return info.docNo;
  }
  if (mode === 'json') {
    return JSON.stringify({
      store: info.storeName,
      pin: info.taxId || '',
      type: info.docType,
      no: info.docNo,
      date: info.dateIso.slice(0, 10),
      total: info.totalFormatted || '',
      ref: info.paymentRef || '',
    });
  }
  return [
    info.storeName,
    `${info.docType.toUpperCase()}: ${info.docNo}`,
    info.taxId ? `PIN: ${info.taxId}` : '',
    `Date: ${info.dateIso.slice(0, 10)}`,
    info.totalFormatted ? `Total: ${info.totalFormatted}` : '',
    info.customerName ? `Customer: ${info.customerName}` : '',
    info.paymentRef ? `Ref: ${info.paymentRef}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export function computeEan13CheckDigit(first12Digits: string): string {
  const clean = first12Digits.replace(/\D/g, '').padStart(12, '0').slice(0, 12);
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const digit = Number(clean[i]);
    sum += i % 2 === 0 ? digit : digit * 3;
  }
  return String((10 - (sum % 10)) % 10);
}

export function computeEan8CheckDigit(first7Digits: string): string {
  const clean = first7Digits.replace(/\D/g, '').padStart(7, '0').slice(0, 7);
  let sum = 0;
  for (let i = 0; i < 7; i++) {
    const digit = Number(clean[i]);
    sum += i % 2 === 0 ? digit * 3 : digit;
  }
  return String((10 - (sum % 10)) % 10);
}

export function computeUpcCheckDigit(first11Digits: string): string {
  const clean = first11Digits.replace(/\D/g, '').padStart(11, '0').slice(0, 11);
  let sum = 0;
  for (let i = 0; i < 11; i++) {
    const digit = Number(clean[i]);
    sum += i % 2 === 0 ? digit * 3 : digit;
  }
  return String((10 - (sum % 10)) % 10);
}

export function generateBarcodeValue(
  format: BarcodeFormat,
  options?: { internalPrefix?: string; sku?: string },
): string {
  const prefix = (options?.internalPrefix ?? '200').replace(/\D/g, '').padStart(3, '2').slice(0, 3);
  const rand = (len: number) => {
    let s = '';
    for (let i = 0; i < len; i++) {
      s += Math.floor(Math.random() * 10).toString();
    }
    return s;
  };
  if (format === 'EAN13') {
    const body12 = `${prefix}${Date.now().toString().slice(-6)}${rand(3)}`;
    return `${body12}${computeEan13CheckDigit(body12)}`;
  }
  if (format === 'EAN8') {
    const body7 = `${prefix.slice(0, 2)}${rand(5)}`;
    return `${body7}${computeEan8CheckDigit(body7)}`;
  }
  if (format === 'UPC') {
    const body11 = `0${prefix.slice(1, 3)}${Date.now().toString().slice(-5)}${rand(3)}`;
    return `${body11}${computeUpcCheckDigit(body11)}`;
  }
  const cleanSku = (options?.sku ?? '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
  if (cleanSku) return cleanSku;
  return `BC-${Date.now().toString().slice(-6)}${rand(2)}`;
}

export function normalizeBarcodeForRender(value: string, format: BarcodeFormat): {
  value: string;
  jsBarcodeFormat: 'CODE128' | 'EAN13' | 'EAN8' | 'UPC';
} {
  const trimmed = value.trim();
  if (format === 'EAN13') {
    const digits = trimmed.replace(/\D/g, '');
    if (digits.length === 13) return { value: digits, jsBarcodeFormat: 'EAN13' };
    if (digits.length === 12) {
      return { value: `${digits}${computeEan13CheckDigit(digits)}`, jsBarcodeFormat: 'EAN13' };
    }
    return { value: trimmed, jsBarcodeFormat: 'CODE128' };
  }
  if (format === 'EAN8') {
    const digits = trimmed.replace(/\D/g, '');
    if (digits.length === 8) return { value: digits, jsBarcodeFormat: 'EAN8' };
    if (digits.length === 7) {
      return { value: `${digits}${computeEan8CheckDigit(digits)}`, jsBarcodeFormat: 'EAN8' };
    }
    return { value: trimmed, jsBarcodeFormat: 'CODE128' };
  }
  if (format === 'UPC') {
    const digits = trimmed.replace(/\D/g, '');
    if (digits.length === 12) return { value: digits, jsBarcodeFormat: 'UPC' };
    if (digits.length === 11) {
      return { value: `${digits}${computeUpcCheckDigit(digits)}`, jsBarcodeFormat: 'UPC' };
    }
    return { value: trimmed, jsBarcodeFormat: 'CODE128' };
  }
  return { value: trimmed, jsBarcodeFormat: 'CODE128' };
}

export function isMobileDevice(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const uaMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua);
  const coarsePointer =
    typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  const narrowScreen = window.innerWidth <= 900 && navigator.maxTouchPoints > 0;
  return uaMobile || (coarsePointer && narrowScreen);
}

export function playScanBeep(): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1760, ctx.currentTime);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.09);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.1);
    setTimeout(() => {
      ctx.close().catch(() => undefined);
    }, 200);
  } catch {
    // audio playback blocked or unavailable
  }
}

export function triggerScanVibration(): void {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  try {
    navigator.vibrate([50]);
  } catch {
    // vibration unsupported
  }
}

export function feedbackOnScan(settings: Pick<BarcodeSettings, 'beepOnScan' | 'vibrateOnScan'>): void {
  if (settings.beepOnScan) playScanBeep();
  if (settings.vibrateOnScan) triggerScanVibration();
}

export async function compressProductImageFile(file: File): Promise<string> {
  if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type)) {
    throw new Error('Please choose a PNG, JPG, WebP, or GIF image.');
  }
  if (file.size > 6 * 1024 * 1024) {
    throw new Error('Photo must be under 6 MB.');
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read the selected image.'));
      el.src = objectUrl;
    });
    const maxDim = 480;
    const ratio = Math.min(1, maxDim / img.width, maxDim / img.height);
    const w = Math.max(1, Math.round(img.width * ratio));
    const h = Math.max(1, Math.round(img.height * ratio));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Image processing is unavailable in this browser.');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    let dataUrl = canvas.toDataURL('image/webp', 0.82);
    if (!dataUrl.startsWith('data:image/webp') || dataUrl.length > 260000) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.8);
    }
    if (dataUrl.length > 420000) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.62);
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
