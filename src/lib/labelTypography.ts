export type LabelFontFamily = 'sans' | 'display' | 'mono';

export type LabelElementKey =
  | 'store'
  | 'name'
  | 'barcode'
  | 'sku'
  | 'price'
  | 'warranty';

export interface LabelTypography {
  fontFamily: LabelFontFamily;
  storeSizePx: number;
  storeBold: boolean;
  storeUppercase: boolean;
  nameSizePx: number;
  nameBold: boolean;
  nameWrap: boolean;
  barcodeHeightPx: number;
  barcodeFontSizePx: number;
  qrSizePx: number;
  skuSizePx: number;
  skuBold: boolean;
  priceSizePx: number;
  priceBold: boolean;
  warrantySizePx: number;
  paddingPx: number;
}

export const LABEL_TYPOGRAPHY_STORAGE_KEY = 'barcode-label-typography-v1';

export const FONT_FAMILY_CSS: Record<LabelFontFamily, string> = {
  sans: '"DM Sans", system-ui, -apple-system, sans-serif',
  display: '"Plus Jakarta Sans", system-ui, -apple-system, sans-serif',
  mono: '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace',
};

export const FONT_FAMILY_BARCODE_CSS: Record<LabelFontFamily, string> = {
  sans: 'sans-serif',
  display: 'sans-serif',
  mono: 'monospace',
};

function clamp(n: unknown, fallback: number, min: number, max: number): number {
  const v = Number(n);
  if (!Number.isFinite(v)) return fallback;
  return Math.max(min, Math.min(max, Math.round(v * 2) / 2));
}

export function getAutoLabelTypography(
  widthMm: number,
  heightMm: number,
  showStoreName: boolean,
  showWarranty: boolean,
): LabelTypography {
  const isCompact = heightMm <= 26 || widthMm <= 46;
  const availH = Math.max(16, Math.round(heightMm * 1.15));
  const barcodeHeightPx = Math.max(
    18,
    Math.min(44, availH - (showStoreName ? 6 : 0) - (showWarranty ? 5 : 0)),
  );
  const qrSizePx = Math.max(
    30,
    Math.min(72, Math.round(heightMm * 1.85), Math.round(widthMm * 1.4)),
  );

  return {
    fontFamily: 'sans',
    storeSizePx: isCompact ? 6 : 7,
    storeBold: true,
    storeUppercase: true,
    nameSizePx: isCompact ? 7.5 : 9,
    nameBold: true,
    nameWrap: false,
    barcodeHeightPx,
    barcodeFontSizePx: isCompact ? 7 : 8.5,
    qrSizePx,
    skuSizePx: isCompact ? 6.5 : 8,
    skuBold: false,
    priceSizePx: isCompact ? 7.5 : 9.5,
    priceBold: true,
    warrantySizePx: isCompact ? 5.5 : 6.5,
    paddingPx: isCompact ? 3 : 4,
  };
}

export type TypographyPresetKey = 'balanced' | 'big_price' | 'bold_title' | 'compact';

export const TYPOGRAPHY_PRESETS: Array<{
  key: TypographyPresetKey;
  label: string;
  apply: (base: LabelTypography) => LabelTypography;
}> = [
  {
    key: 'balanced',
    label: 'Balanced',
    apply: (base) => ({
      ...base,
      storeSizePx: 6.5,
      storeBold: true,
      storeUppercase: true,
      nameSizePx: 8.5,
      nameBold: true,
      nameWrap: false,
      skuSizePx: 7,
      skuBold: false,
      priceSizePx: 9,
      priceBold: true,
      barcodeFontSizePx: 8,
      warrantySizePx: 6,
      paddingPx: 3.5,
    }),
  },
  {
    key: 'big_price',
    label: 'Big Price',
    apply: (base) => ({
      ...base,
      storeSizePx: 5.5,
      storeBold: false,
      storeUppercase: true,
      nameSizePx: 7.5,
      nameBold: true,
      nameWrap: false,
      barcodeHeightPx: Math.max(16, base.barcodeHeightPx - 5),
      barcodeFontSizePx: 7,
      skuSizePx: 6.5,
      skuBold: false,
      priceSizePx: 12,
      priceBold: true,
      warrantySizePx: 5.5,
      paddingPx: 2.5,
    }),
  },
  {
    key: 'bold_title',
    label: 'Bold Title',
    apply: (base) => ({
      ...base,
      storeSizePx: 5.5,
      storeBold: false,
      storeUppercase: true,
      nameSizePx: 10,
      nameBold: true,
      nameWrap: true,
      barcodeHeightPx: Math.max(16, base.barcodeHeightPx - 6),
      barcodeFontSizePx: 7,
      skuSizePx: 6.5,
      skuBold: false,
      priceSizePx: 8.5,
      priceBold: true,
      warrantySizePx: 5.5,
      paddingPx: 2.5,
    }),
  },
  {
    key: 'compact',
    label: 'Compact',
    apply: (base) => ({
      ...base,
      storeSizePx: 5,
      storeBold: false,
      storeUppercase: true,
      nameSizePx: 6.5,
      nameBold: true,
      nameWrap: true,
      barcodeHeightPx: 18,
      barcodeFontSizePx: 6.5,
      qrSizePx: Math.max(28, Math.min(44, base.qrSizePx)),
      skuSizePx: 6,
      skuBold: false,
      priceSizePx: 7.5,
      priceBold: true,
      warrantySizePx: 5,
      paddingPx: 2,
    }),
  },
];

const VALID_FAMILIES = new Set<LabelFontFamily>(['sans', 'display', 'mono']);

export function sanitizeLabelTypography(
  raw: Partial<LabelTypography> | null | undefined,
  fallback: LabelTypography,
): LabelTypography {
  if (!raw || typeof raw !== 'object') return fallback;
  const fontFamily = VALID_FAMILIES.has(raw.fontFamily as LabelFontFamily)
    ? (raw.fontFamily as LabelFontFamily)
    : fallback.fontFamily;

  return {
    fontFamily,
    storeSizePx: clamp(raw.storeSizePx, fallback.storeSizePx, 4.5, 14),
    storeBold: typeof raw.storeBold === 'boolean' ? raw.storeBold : fallback.storeBold,
    storeUppercase:
      typeof raw.storeUppercase === 'boolean' ? raw.storeUppercase : fallback.storeUppercase,
    nameSizePx: clamp(raw.nameSizePx, fallback.nameSizePx, 5.5, 16),
    nameBold: typeof raw.nameBold === 'boolean' ? raw.nameBold : fallback.nameBold,
    nameWrap: typeof raw.nameWrap === 'boolean' ? raw.nameWrap : fallback.nameWrap,
    barcodeHeightPx: Math.round(clamp(raw.barcodeHeightPx, fallback.barcodeHeightPx, 12, 60)),
    barcodeFontSizePx: clamp(raw.barcodeFontSizePx, fallback.barcodeFontSizePx, 5.5, 14),
    qrSizePx: Math.round(clamp(raw.qrSizePx, fallback.qrSizePx, 24, 96)),
    skuSizePx: clamp(raw.skuSizePx, fallback.skuSizePx, 5, 13),
    skuBold: typeof raw.skuBold === 'boolean' ? raw.skuBold : fallback.skuBold,
    priceSizePx: clamp(raw.priceSizePx, fallback.priceSizePx, 6, 18),
    priceBold: typeof raw.priceBold === 'boolean' ? raw.priceBold : fallback.priceBold,
    warrantySizePx: clamp(raw.warrantySizePx, fallback.warrantySizePx, 4.5, 12),
    paddingPx: clamp(raw.paddingPx, fallback.paddingPx, 1, 10),
  };
}

export function loadSavedLabelTypography(fallback: LabelTypography): {
  typography: LabelTypography;
  hasSaved: boolean;
} {
  if (typeof window === 'undefined') return { typography: fallback, hasSaved: false };
  try {
    const raw = window.localStorage.getItem(LABEL_TYPOGRAPHY_STORAGE_KEY);
    if (!raw) return { typography: fallback, hasSaved: false };
    const parsed = JSON.parse(raw) as Partial<LabelTypography>;
    return {
      typography: sanitizeLabelTypography(parsed, fallback),
      hasSaved: true,
    };
  } catch {
    return { typography: fallback, hasSaved: false };
  }
}

export function saveLabelTypography(typo: LabelTypography): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LABEL_TYPOGRAPHY_STORAGE_KEY, JSON.stringify(typo));
  } catch {
    // ignore storage quota errors
  }
}

export function clearSavedLabelTypography(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(LABEL_TYPOGRAPHY_STORAGE_KEY);
  } catch {
    // ignore
  }
}
