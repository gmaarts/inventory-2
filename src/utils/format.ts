import type { StoreSettings } from '../types';

export const DEFAULT_SETTINGS: StoreSettings = {
  id: 0,
  userId: 0,
  storeName: 'G-Maarts Computer Services',
  tagline: 'Computers · Printers · Repairs & IT Solutions',
  branchLocation: 'Nairobi, Kenya',
  streetAddress: '',
  storePhone: '+254 700 000 000',
  storeEmail: 'sales@gmaarts.co.ke',
  website: '',
  taxId: 'P051948210K',
  registrationNo: '',
  vatNumber: '',
  logoUrl: '',
  showLogo: true,
  logoDocs:
    'thermal_receipt,a4_receipt,invoice,quotation,delivery_note,credit_note,job_card,summary_report',
  receiptFooter: 'Thank you for choosing G-Maarts Computer Services. Hardware warranty & service terms apply.',
  currencyCode: 'KES',
  currencySymbol: 'KSh',
  locale: 'en-KE',
  currencyDecimals: 0,
  taxLabel: 'VAT',
  taxMode: 'inclusive',
  defaultTaxRate: 16,
  paymentMethods: 'M-Pesa,Cash,Card,Bank',
  mobileMoneyName: 'M-Pesa Till',
  mobileMoneyAccount: '849210',
  bankName: '',
  bankAccountName: '',
  bankAccountNumber: '',
  bankBranch: '',
  defaultWarrantyDays: 90,
  skuPrefix: 'GM-',
  quoteValidityDays: 14,
  invoiceDueDays: 14,
  invoiceTerms:
    'Payment due within agreed terms. Goods remain property of seller until paid in full.',
  quoteTerms: 'Quotation valid for 14 days. Prices subject to stock availability.',
  deliveryTerms:
    'Please inspect all items upon delivery. Claims must be noted before signing.',
  requireOpenShift: false,
  allowNegativeStock: false,
  defaultLowStockThreshold: 5,
  autoOpenReceiptModal: true,
  showSignAndStamp: true,
  signStampDocs:
    'a4_receipt,invoice,quotation,delivery_note,credit_note,job_card,z_report,summary_report',
  stampLabel: 'OFFICIAL STAMP',
  signatoryTitle: 'Authorized Signatory',
  stampStyle: 'blank_box',
  stampSettingsJson: '{}',
  regionPresetsJson: '[]',
  barcodeSettingsJson: '{}',
};

export function isSignStampEnabledForDoc(
  settings: Pick<StoreSettings, 'showSignAndStamp' | 'signStampDocs'> | null | undefined,
  docKey: string,
): boolean {
  if (!settings || settings.showSignAndStamp === false) return false;
  const list = (settings.signStampDocs || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return list.includes(docKey);
}

export function isLogoEnabledForDoc(
  settings: Pick<StoreSettings, 'logoUrl' | 'showLogo' | 'logoDocs'> | null | undefined,
  docKey: string,
): boolean {
  if (!settings || !settings.logoUrl || settings.showLogo === false) return false;
  const list = (settings.logoDocs || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return list.includes(docKey);
}

export function formatMoney(
  minorUnits: number,
  settings?: Pick<StoreSettings, 'currencySymbol' | 'locale' | 'currencyDecimals'> | null,
): string {
  const symbol = settings?.currencySymbol ?? DEFAULT_SETTINGS.currencySymbol;
  const locale = settings?.locale ?? DEFAULT_SETTINGS.locale;
  const decimals = settings?.currencyDecimals ?? DEFAULT_SETTINGS.currencyDecimals;
  const value = (minorUnits || 0) / 100;

  try {
    const formatted = new Intl.NumberFormat(locale, {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }).format(value);
    return `${symbol} ${formatted}`;
  } catch {
    return `${symbol} ${value.toFixed(decimals)}`;
  }
}

export function computeCheckoutTotals(
  subtotalCents: number,
  discountCents: number,
  taxRatePercent: number,
  taxMode: string,
) {
  const clampedDiscount = Math.min(subtotalCents, Math.max(0, discountCents));
  const netAfterDiscount = Math.max(0, subtotalCents - clampedDiscount);
  const rate = Math.max(0, Math.min(30, taxRatePercent));

  if (taxMode === 'inclusive') {
    const totalCents = netAfterDiscount;
    const taxableBaseCents = Math.round(totalCents / (1 + rate / 100));
    const taxCents = totalCents - taxableBaseCents;
    return { taxableBaseCents, taxCents, totalCents, discountCents: clampedDiscount };
  }

  const taxableBaseCents = netAfterDiscount;
  const taxCents = Math.round((taxableBaseCents * rate) / 100);
  const totalCents = taxableBaseCents + taxCents;
  return { taxableBaseCents, taxCents, totalCents, discountCents: clampedDiscount };
}

export function getPaymentMethods(settings?: StoreSettings | null): string[] {
  const raw = settings?.paymentMethods ?? DEFAULT_SETTINGS.paymentMethods;
  const list = raw
    .split(',')
    .map((m) => m.trim())
    .filter(Boolean);
  return list.length > 0 ? list : ['M-Pesa', 'Cash', 'Card'];
}

export function formatShortDate(iso: string): string {
  const dt = new Date(iso);
  return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function formatDateTime(iso: string): string {
  const dt = new Date(iso);
  return dt.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatWarrantyExpiry(iso: string, warrantyDays: number): string {
  if (!warrantyDays || warrantyDays <= 0) return 'No warranty';
  const dt = new Date(new Date(iso).getTime() + warrantyDays * 86400000);
  return `${warrantyDays}d (until ${dt.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })})`;
}

export const TICKET_STATUS_LABELS: Record<string, string> = {
  intake: 'Intake',
  diagnosing: 'Diagnosing',
  in_progress: 'In Progress',
  waiting_parts: 'Waiting Parts',
  ready: 'Ready',
  completed: 'Completed',
};

export function getTicketStatusStyle(status: string): string {
  switch (status) {
    case 'ready':
    case 'completed':
      return 'text-emerald-700 bg-emerald-50 border-emerald-200';
    case 'waiting_parts':
      return 'text-amber-700 bg-amber-50 border-amber-200';
    case 'in_progress':
    case 'diagnosing':
      return 'text-blue-700 bg-blue-50 border-blue-200';
    default:
      return 'text-slate-700 bg-slate-100 border-slate-200';
  }
}

export function downloadCsv(filename: string, rows: Array<Array<string | number>>) {
  const escapeCell = (cell: string | number) => {
    const str = String(cell ?? '');
    if (/[",\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csv = rows.map((row) => row.map(escapeCell).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
