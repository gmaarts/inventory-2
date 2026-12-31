export type DigitalSealShape = 'rect' | 'rounded' | 'oval' | 'circle' | 'badge';
export type DigitalSealBorderStyle = 'double' | 'solid' | 'dashed' | 'bold';
export type DigitalSealDateMode = 'blank' | 'auto_doc' | 'today';
export type DigitalSealFont = 'sans' | 'serif' | 'mono';

export interface DigitalSealSettings {
  shape: DigitalSealShape;
  borderStyle: DigitalSealBorderStyle;
  inkColor: string;
  inkOpacity: number; // 0.45 - 1
  distressEffect: boolean;
  thermalMonochrome: boolean;
  rotationDeg: number; // -15 to 15
  scale: number; // 0.7 - 1.3
  fontFamily: DigitalSealFont;

  // Custom text overrides (empty falls back to Store Settings)
  headerText: string;
  subHeaderText: string;
  centerText: string;
  customFooter: string;

  // Business field toggles
  showBranch: boolean;
  showStreetAddress: boolean;
  showPhone: boolean;
  showEmail: boolean;
  showTaxId: boolean;
  taxIdLabel: string;
  showRegNo: boolean;
  showVatNo: boolean;
  showDate: boolean;
  dateMode: DigitalSealDateMode;
  showSignatureLine: boolean;
  showDocRef: boolean;
  showLogo: boolean;
  showStars: boolean;

  // Optional uploaded real stamp image (raster PNG/WebP/JPEG data URL)
  useCustomImage: boolean;
  customImageUrl: string;
}

export const INK_COLOR_SWATCHES = [
  { label: 'Classic Blue', value: '#1e3a8a' },
  { label: 'Official Crimson', value: '#991b1b' },
  { label: 'Paid Green', value: '#166534' },
  { label: 'Charcoal', value: '#1e293b' },
  { label: 'Royal Purple', value: '#581c87' },
] as const;

export const DEFAULT_DIGITAL_SEAL_SETTINGS: DigitalSealSettings = {
  shape: 'rect',
  borderStyle: 'double',
  inkColor: '#1e3a8a',
  inkOpacity: 0.92,
  distressEffect: true,
  thermalMonochrome: true,
  rotationDeg: -3,
  scale: 1,
  fontFamily: 'sans',
  headerText: '',
  subHeaderText: '',
  centerText: '',
  customFooter: '',
  showBranch: true,
  showStreetAddress: false,
  showPhone: false,
  showEmail: false,
  showTaxId: true,
  taxIdLabel: 'PIN:',
  showRegNo: false,
  showVatNo: false,
  showDate: true,
  dateMode: 'auto_doc',
  showSignatureLine: false,
  showDocRef: false,
  showLogo: false,
  showStars: true,
  useCustomImage: false,
  customImageUrl: '',
};

export interface DigitalSealPreset {
  id: string;
  name: string;
  description: string;
  patch: Partial<DigitalSealSettings>;
}

export const DIGITAL_SEAL_PRESETS: DigitalSealPreset[] = [
  {
    id: 'official_rect',
    name: 'Official Company',
    description: 'Double-border blue stamp with Tax ID & date',
    patch: {
      shape: 'rect',
      borderStyle: 'double',
      inkColor: '#1e3a8a',
      inkOpacity: 0.92,
      rotationDeg: -3,
      distressEffect: true,
      fontFamily: 'sans',
      centerText: '',
      showBranch: true,
      showTaxId: true,
      showDate: true,
      dateMode: 'auto_doc',
      showSignatureLine: false,
      useCustomImage: false,
    },
  },
  {
    id: 'corporate_circle',
    name: 'Circular Seal',
    description: 'Traditional round seal with curved store name',
    patch: {
      shape: 'circle',
      borderStyle: 'double',
      inkColor: '#1e3a8a',
      inkOpacity: 0.9,
      rotationDeg: -4,
      distressEffect: true,
      fontFamily: 'serif',
      showStars: true,
      showBranch: true,
      showTaxId: true,
      showDate: true,
      dateMode: 'auto_doc',
      useCustomImage: false,
    },
  },
  {
    id: 'paid_green',
    name: 'PAID Stamp',
    description: 'Bold green confirmation stamp',
    patch: {
      shape: 'rounded',
      borderStyle: 'bold',
      inkColor: '#166534',
      inkOpacity: 0.88,
      rotationDeg: -7,
      distressEffect: true,
      fontFamily: 'mono',
      centerText: 'PAID',
      showBranch: false,
      showTaxId: false,
      showDate: true,
      dateMode: 'auto_doc',
      showSignatureLine: false,
      useCustomImage: false,
    },
  },
  {
    id: 'approved_badge',
    name: 'APPROVED Badge',
    description: 'Header band badge with sign & date line',
    patch: {
      shape: 'badge',
      borderStyle: 'solid',
      inkColor: '#1e3a8a',
      inkOpacity: 0.95,
      rotationDeg: 0,
      distressEffect: false,
      fontFamily: 'sans',
      centerText: 'APPROVED',
      showBranch: true,
      showTaxId: true,
      showDate: true,
      dateMode: 'blank',
      showSignatureLine: true,
      useCustomImage: false,
    },
  },
  {
    id: 'oval_dispatch',
    name: 'Oval Crimson',
    description: 'Classic oval stamp for dispatch & originals',
    patch: {
      shape: 'oval',
      borderStyle: 'double',
      inkColor: '#991b1b',
      inkOpacity: 0.9,
      rotationDeg: -3,
      distressEffect: true,
      fontFamily: 'serif',
      centerText: 'DISPATCHED',
      showStars: true,
      showBranch: true,
      showPhone: true,
      showTaxId: false,
      showDate: true,
      dateMode: 'auto_doc',
      useCustomImage: false,
    },
  },
];

const VALID_SHAPES = new Set<DigitalSealShape>(['rect', 'rounded', 'oval', 'circle', 'badge']);
const VALID_BORDERS = new Set<DigitalSealBorderStyle>(['double', 'solid', 'dashed', 'bold']);
const VALID_DATE_MODES = new Set<DigitalSealDateMode>(['blank', 'auto_doc', 'today']);
const VALID_FONTS = new Set<DigitalSealFont>(['sans', 'serif', 'mono']);
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function clamp(n: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function cleanText(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

export function sanitizeStampImageUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  // Strictly allow raster data URLs (PNG/JPEG/WebP — no SVG to prevent XSS) or safe http(s) URLs
  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) {
    // Cap ~600 KB base64 string
    return trimmed.length <= 650_000 ? trimmed : '';
  }
  if (/^https?:\/\//i.test(trimmed) && trimmed.length <= 500) {
    return trimmed;
  }
  return '';
}

export function sanitizeDigitalSealSettings(raw: unknown): DigitalSealSettings {
  const input =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const d = DEFAULT_DIGITAL_SEAL_SETTINGS;

  const shape = VALID_SHAPES.has(input.shape as DigitalSealShape)
    ? (input.shape as DigitalSealShape)
    : d.shape;
  const borderStyle = VALID_BORDERS.has(input.borderStyle as DigitalSealBorderStyle)
    ? (input.borderStyle as DigitalSealBorderStyle)
    : d.borderStyle;
  const dateMode = VALID_DATE_MODES.has(input.dateMode as DigitalSealDateMode)
    ? (input.dateMode as DigitalSealDateMode)
    : d.dateMode;
  const fontFamily = VALID_FONTS.has(input.fontFamily as DigitalSealFont)
    ? (input.fontFamily as DigitalSealFont)
    : d.fontFamily;
  const inkColor =
    typeof input.inkColor === 'string' && HEX_COLOR_RE.test(input.inkColor.trim())
      ? input.inkColor.trim().toLowerCase()
      : d.inkColor;

  const customImageUrl = sanitizeStampImageUrl(input.customImageUrl);

  return {
    shape,
    borderStyle,
    inkColor,
    inkOpacity: Number(clamp(Number(input.inkOpacity), 0.45, 1, d.inkOpacity).toFixed(2)),
    distressEffect:
      typeof input.distressEffect === 'boolean' ? input.distressEffect : d.distressEffect,
    thermalMonochrome:
      typeof input.thermalMonochrome === 'boolean'
        ? input.thermalMonochrome
        : d.thermalMonochrome,
    rotationDeg: Math.round(clamp(Number(input.rotationDeg), -15, 15, d.rotationDeg)),
    scale: Number(clamp(Number(input.scale), 0.7, 1.3, d.scale).toFixed(2)),
    fontFamily,
    headerText: cleanText(input.headerText, 64),
    subHeaderText: cleanText(input.subHeaderText, 64),
    centerText: cleanText(input.centerText, 36),
    customFooter: cleanText(input.customFooter, 64),
    showBranch: typeof input.showBranch === 'boolean' ? input.showBranch : d.showBranch,
    showStreetAddress:
      typeof input.showStreetAddress === 'boolean'
        ? input.showStreetAddress
        : d.showStreetAddress,
    showPhone: typeof input.showPhone === 'boolean' ? input.showPhone : d.showPhone,
    showEmail: typeof input.showEmail === 'boolean' ? input.showEmail : d.showEmail,
    showTaxId: typeof input.showTaxId === 'boolean' ? input.showTaxId : d.showTaxId,
    taxIdLabel: cleanText(input.taxIdLabel, 14) || d.taxIdLabel,
    showRegNo: typeof input.showRegNo === 'boolean' ? input.showRegNo : d.showRegNo,
    showVatNo: typeof input.showVatNo === 'boolean' ? input.showVatNo : d.showVatNo,
    showDate: typeof input.showDate === 'boolean' ? input.showDate : d.showDate,
    dateMode,
    showSignatureLine:
      typeof input.showSignatureLine === 'boolean'
        ? input.showSignatureLine
        : d.showSignatureLine,
    showDocRef: typeof input.showDocRef === 'boolean' ? input.showDocRef : d.showDocRef,
    showLogo: typeof input.showLogo === 'boolean' ? input.showLogo : d.showLogo,
    showStars: typeof input.showStars === 'boolean' ? input.showStars : d.showStars,
    useCustomImage: Boolean(input.useCustomImage) && Boolean(customImageUrl),
    customImageUrl,
  };
}

export function parseDigitalSealSettings(json: string | null | undefined): DigitalSealSettings {
  if (!json || typeof json !== 'string') return { ...DEFAULT_DIGITAL_SEAL_SETTINGS };
  try {
    const parsed = JSON.parse(json);
    return sanitizeDigitalSealSettings(parsed);
  } catch {
    return { ...DEFAULT_DIGITAL_SEAL_SETTINGS };
  }
}

export function sanitizeDigitalSealSettingsJson(json: string | null | undefined): string {
  return JSON.stringify(parseDigitalSealSettings(json));
}

export function resolveSealDateText(
  dateMode: DigitalSealDateMode,
  docDateIso?: string | null,
): string {
  if (dateMode === 'blank') return '____ / ____ / 20__';
  const source =
    dateMode === 'auto_doc' && docDateIso ? new Date(docDateIso) : new Date();
  if (Number.isNaN(source.getTime())) {
    const now = new Date();
    return formatStampDate(now);
  }
  return formatStampDate(source);
}

function formatStampDate(d: Date): string {
  const months = [
    'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN',
    'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC',
  ];
  const day = String(d.getDate()).padStart(2, '0');
  return `${day} ${months[d.getMonth()]} ${d.getFullYear()}`;
}
