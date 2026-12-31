import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Globe,
  Store,
  CreditCard,
  Smartphone,
  MessageSquare,
  MessageCircle,
  ExternalLink,
  Copy,
  RefreshCw,
  ShieldCheck,
  Stamp,
  Webhook,
  SlidersHorizontal,
  Image as ImageIcon,
  Upload,
  Trash2,
  Coins,
  Plus,
  Pencil,
  Search,
  RotateCcw,
  X,
  Mail,
  Send,
  ScanBarcode,
  Monitor,
  PanelBottom,
} from 'lucide-react';
import { useDisplayPrefs } from '../contexts/DisplayPrefsContext';
import type {
  BarcodeSettings,
  MpesaConfigUpdatePayload,
  MpesaPublicConfig,
  PrintableDocKey,
  RegionPreset,
  SmtpConfigUpdatePayload,
  SmtpPublicConfig,
  StoreSettings,
} from '../types';
import { parseBarcodeSettings } from '../lib/barcode';
import { type DigitalSealSettings, parseDigitalSealSettings } from '../lib/seal';
import { BarcodeSettingsSection } from './BarcodeSettingsSection';
import { DigitalSealCustomizer } from './DigitalSealCustomizer';
import { DigitalSealGraphic } from './DigitalSealGraphic';
import { DEFAULT_SETTINGS, formatMoney } from '../utils/format';
import {
  BUILTIN_REGION_PRESETS,
  PINNED_REGION_IDS,
  mergeRegionPresets,
  parseCustomRegionPresets,
} from '../data/regionPresets';

interface SettingsViewProps {
  settings: StoreSettings;
  mpesaConfig: MpesaPublicConfig | null;
  smtpConfig: SmtpPublicConfig | null;
  userEmail: string;
  userPhone: string;
  onSaveSettings: (payload: Partial<StoreSettings>) => Promise<void>;
  onSaveMpesaConfig: (payload: MpesaConfigUpdatePayload) => Promise<void>;
  onSaveSmtpConfig: (payload: SmtpConfigUpdatePayload) => Promise<void>;
  onTestSmtp: (toEmail: string) => Promise<string>;
  onTestSmsOtp: (phone: string) => Promise<string>;
  onTestWhatsapp: (phone: string) => Promise<{ message: string; url?: string }>;
  onTestDaraja: (environment: 'sandbox' | 'production') => Promise<string>;
  onRegisterC2B: () => Promise<string>;
}

type SettingsSectionId =
  | 'business'
  | 'branding'
  | 'regional'
  | 'pos_rules'
  | 'barcodes'
  | 'printables'
  | 'mpesa'
  | 'autodetect'
  | 'sms'
  | 'whatsapp'
  | 'smtp';

interface SettingsGroup {
  groupLabel: string;
  items: Array<{
    id: SettingsSectionId;
    label: string;
    subtitle: string;
    icon: typeof Store;
    target: 'store' | 'mpesa' | 'smtp';
  }>;
}

const SETTINGS_GROUPS: SettingsGroup[] = [
  {
    groupLabel: 'General & Store',
    items: [
      {
        id: 'business',
        label: 'Business & Address',
        subtitle: 'Company identity, street address, contacts, registration & tax IDs',
        icon: Store,
        target: 'store',
      },
      {
        id: 'branding',
        label: 'Store Logo & Display',
        subtitle: 'Upload store logo and choose which printed documents display it',
        icon: ImageIcon,
        target: 'store',
      },
      {
        id: 'regional',
        label: 'Currency & Tax Rules',
        subtitle: 'Region presets, currency format, tax rate & inclusive/exclusive mode',
        icon: Coins,
        target: 'store',
      },
    ],
  },
  {
    groupLabel: 'POS & Catalog',
    items: [
      {
        id: 'pos_rules',
        label: 'POS, Shifts & Banking',
        subtitle: 'Tenders, Till/Paybill, bank settlement, shift & stock controls',
        icon: CreditCard,
        target: 'store',
      },
      {
        id: 'barcodes',
        label: 'Barcodes & Scanners',
        subtitle: 'Barcode formats, phone camera scan, USB readers & label stickers',
        icon: ScanBarcode,
        target: 'store',
      },
    ],
  },
  {
    groupLabel: 'Documents & Printing',
    items: [
      {
        id: 'printables',
        label: 'Printables, Terms & Stamp',
        subtitle: 'Signature & stamp placement, document validity & default terms',
        icon: Stamp,
        target: 'store',
      },
    ],
  },
  {
    groupLabel: 'M-Pesa & Messaging',
    items: [
      {
        id: 'mpesa',
        label: 'M-Pesa Daraja API',
        subtitle: 'Sandbox & Production STK Push, Shortcodes & Reversal credentials',
        icon: Smartphone,
        target: 'mpesa',
      },
      {
        id: 'autodetect',
        label: 'Auto-Detect & Webhooks',
        subtitle: 'STK polling, C2B Till auto-matching & Daraja callback endpoints',
        icon: Webhook,
        target: 'mpesa',
      },
      {
        id: 'sms',
        label: 'SMS & OTP Gateway',
        subtitle: 'Africa’s Talking promos, receipts & password reset SMS OTP',
        icon: MessageSquare,
        target: 'mpesa',
      },
      {
        id: 'whatsapp',
        label: 'WhatsApp Promos & API',
        subtitle: 'Click-to-chat promos, Meta Cloud API or Twilio WhatsApp setup',
        icon: MessageCircle,
        target: 'mpesa',
      },
      {
        id: 'smtp',
        label: 'Email / SMTP & Recovery',
        subtitle: 'SMTP server for password reset codes & account recovery emails',
        icon: Mail,
        target: 'smtp',
      },
    ],
  },
];

const SMTP_PRESETS = [
  { label: 'Gmail', host: 'smtp.gmail.com', port: 587, secure: false },
  { label: 'Outlook / 365', host: 'smtp.office365.com', port: 587, secure: false },
  { label: 'Zoho Mail', host: 'smtp.zoho.com', port: 465, secure: true },
  { label: 'Brevo', host: 'smtp-relay.brevo.com', port: 587, secure: false },
  { label: 'Mailgun', host: 'smtp.mailgun.org', port: 587, secure: false },
] as const;

const PRINTABLE_DOC_OPTIONS: Array<{
  key: PrintableDocKey;
  label: string;
  format: string;
}> = [
  { key: 'a4_receipt', label: 'A4 Official Tax Receipt', format: 'A4' },
  { key: 'invoice', label: 'Tax Invoice', format: 'A4' },
  { key: 'quotation', label: 'Quotation / Proforma', format: 'A4' },
  { key: 'delivery_note', label: 'Delivery Note', format: 'A4' },
  { key: 'credit_note', label: 'Credit Note', format: 'A4' },
  { key: 'job_card', label: 'Service & Repair Job Card', format: 'A4' },
  { key: 'summary_report', label: 'Sales, Tax & Stock Reports', format: 'A4' },
  { key: 'thermal_receipt', label: '80mm Thermal POS Receipt', format: '80mm' },
  { key: 'z_report', label: 'Register Shift Z-Report', format: '80mm' },
];

const ALL_A4_DOCS: PrintableDocKey[] = [
  'a4_receipt',
  'invoice',
  'quotation',
  'delivery_note',
  'credit_note',
  'job_card',
  'summary_report',
];

const MOST_DOCS_FOR_LOGO: PrintableDocKey[] = [
  'thermal_receipt',
  'a4_receipt',
  'invoice',
  'quotation',
  'delivery_note',
  'credit_note',
  'job_card',
  'summary_report',
];

function parseDocList(raw: string | undefined, fallback: string): string[] {
  return (raw ?? fallback)
    .split(',')
    .map((d) => d.trim())
    .filter(Boolean);
}

async function resizeLogoFileToDataUrl(file: File): Promise<string> {
  if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type)) {
    throw new Error('Please upload a PNG, JPG, WebP, or GIF logo image.');
  }
  if (file.size > 3 * 1024 * 1024) {
    throw new Error('Image file must be under 3 MB.');
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read uploaded image.'));
      el.src = objectUrl;
    });
    const maxW = 320;
    const maxH = 140;
    const ratio = Math.min(1, maxW / img.width, maxH / img.height);
    const w = Math.max(1, Math.round(img.width * ratio));
    const h = Math.max(1, Math.round(img.height * ratio));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas image processing unavailable.');
    ctx.drawImage(img, 0, 0, w, h);
    let dataUrl = canvas.toDataURL('image/png');
    if (dataUrl.length > 220000) {
      const webpUrl = canvas.toDataURL('image/webp', 0.86);
      if (webpUrl.startsWith('data:image/webp') && webpUrl.length < dataUrl.length) {
        dataUrl = webpUrl;
      } else {
        dataUrl = canvas.toDataURL('image/jpeg', 0.86);
      }
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function SettingsView({
  settings,
  mpesaConfig,
  smtpConfig,
  userEmail,
  userPhone,
  onSaveSettings,
  onSaveMpesaConfig,
  onSaveSmtpConfig,
  onTestSmtp,
  onTestSmsOtp,
  onTestWhatsapp,
  onTestDaraja,
  onRegisterC2B,
}: SettingsViewProps) {
  const { prefs, isDesktopView, updatePrefs } = useDisplayPrefs();
  const [section, setSection] = useState<SettingsSectionId>('business');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Business & Address
  const [storeName, setStoreName] = useState(settings.storeName);
  const [tagline, setTagline] = useState(settings.tagline);
  const [branchLocation, setBranchLocation] = useState(settings.branchLocation);
  const [streetAddress, setStreetAddress] = useState(settings.streetAddress);
  const [storePhone, setStorePhone] = useState(settings.storePhone);
  const [storeEmail, setStoreEmail] = useState(settings.storeEmail);
  const [website, setWebsite] = useState(settings.website);
  const [taxId, setTaxId] = useState(settings.taxId);
  const [registrationNo, setRegistrationNo] = useState(settings.registrationNo);
  const [vatNumber, setVatNumber] = useState(settings.vatNumber);

  // Logo & Display
  const [logoUrl, setLogoUrl] = useState(settings.logoUrl);
  const [showLogo, setShowLogo] = useState<boolean>(settings.showLogo ?? true);
  const [logoDocs, setLogoDocs] = useState<string[]>(() =>
    parseDocList(settings.logoDocs, DEFAULT_SETTINGS.logoDocs),
  );

  // Currency & Tax
  const [currencyCode, setCurrencyCode] = useState(settings.currencyCode);
  const [currencySymbol, setCurrencySymbol] = useState(settings.currencySymbol);
  const [locale, setLocale] = useState(settings.locale);
  const [currencyDecimals, setCurrencyDecimals] = useState(String(settings.currencyDecimals));
  const [taxLabel, setTaxLabel] = useState(settings.taxLabel);
  const [taxMode, setTaxMode] = useState(settings.taxMode);
  const [defaultTaxRate, setDefaultTaxRate] = useState(String(settings.defaultTaxRate));

  // POS, Shifts, Stock & Banking
  const [paymentMethods, setPaymentMethods] = useState(settings.paymentMethods);
  const [mobileMoneyName, setMobileMoneyName] = useState(settings.mobileMoneyName);
  const [mobileMoneyAccount, setMobileMoneyAccount] = useState(settings.mobileMoneyAccount);
  const [bankName, setBankName] = useState(settings.bankName);
  const [bankAccountName, setBankAccountName] = useState(settings.bankAccountName);
  const [bankAccountNumber, setBankAccountNumber] = useState(settings.bankAccountNumber);
  const [bankBranch, setBankBranch] = useState(settings.bankBranch);
  const [defaultWarrantyDays, setDefaultWarrantyDays] = useState(String(settings.defaultWarrantyDays));
  const [skuPrefix, setSkuPrefix] = useState(settings.skuPrefix);
  const [requireOpenShift, setRequireOpenShift] = useState(Boolean(settings.requireOpenShift));
  const [allowNegativeStock, setAllowNegativeStock] = useState(Boolean(settings.allowNegativeStock));
  const [defaultLowStockThreshold, setDefaultLowStockThreshold] = useState(
    String(settings.defaultLowStockThreshold ?? 5),
  );
  const [autoOpenReceiptModal, setAutoOpenReceiptModal] = useState(
    settings.autoOpenReceiptModal ?? true,
  );

  // Printables, Terms, Signature & Stamp
  const [receiptFooter, setReceiptFooter] = useState(settings.receiptFooter);
  const [quoteValidityDays, setQuoteValidityDays] = useState(
    String(settings.quoteValidityDays ?? 14),
  );
  const [invoiceDueDays, setInvoiceDueDays] = useState(String(settings.invoiceDueDays ?? 14));
  const [invoiceTerms, setInvoiceTerms] = useState(settings.invoiceTerms);
  const [quoteTerms, setQuoteTerms] = useState(settings.quoteTerms);
  const [deliveryTerms, setDeliveryTerms] = useState(settings.deliveryTerms);
  const [showSignAndStamp, setShowSignAndStamp] = useState<boolean>(
    settings.showSignAndStamp ?? true,
  );
  const [selectedDocs, setSelectedDocs] = useState<string[]>(() =>
    parseDocList(settings.signStampDocs, DEFAULT_SETTINGS.signStampDocs),
  );
  const [stampLabel, setStampLabel] = useState(settings.stampLabel || 'OFFICIAL STAMP');
  const [signatoryTitle, setSignatoryTitle] = useState(
    settings.signatoryTitle || 'Authorized Signatory',
  );
  const [stampStyle, setStampStyle] = useState<'blank_box' | 'digital_seal'>(
    settings.stampStyle === 'digital_seal' ? 'digital_seal' : 'blank_box',
  );
  const [sealSettings, setSealSettings] = useState<DigitalSealSettings>(() =>
    parseDigitalSealSettings(settings.stampSettingsJson),
  );
  const [sealPreviewMode, setSealPreviewMode] = useState<'a4' | 'thermal'>('a4');

  // M-Pesa Daraja Sandbox & Production
  const [environment, setEnvironment] = useState<'sandbox' | 'production'>('sandbox');
  const [transactionType, setTransactionType] = useState('CustomerBuyGoodsOnline');
  const [autoDetectMode, setAutoDetectMode] = useState('callback_and_poll');
  const [autoCompleteSale, setAutoCompleteSale] = useState(true);
  const [autoSmsReceipt, setAutoSmsReceipt] = useState(false);
  const [allowReversals, setAllowReversals] = useState(true);
  const [customCallbackBaseUrl, setCustomCallbackBaseUrl] = useState('');

  const [sandboxShortcode, setSandboxShortcode] = useState('174379');
  const [sandboxTillOrStore, setSandboxTillOrStore] = useState('174379');
  const [sandboxConsumerKey, setSandboxConsumerKey] = useState('');
  const [sandboxConsumerSecret, setSandboxConsumerSecret] = useState('');
  const [sandboxPasskey, setSandboxPasskey] = useState('');
  const [sandboxInitiatorName, setSandboxInitiatorName] = useState('testapi');
  const [sandboxInitiatorPassword, setSandboxInitiatorPassword] = useState('');

  const [prodShortcode, setProdShortcode] = useState('');
  const [prodTillOrStore, setProdTillOrStore] = useState('');
  const [prodConsumerKey, setProdConsumerKey] = useState('');
  const [prodConsumerSecret, setProdConsumerSecret] = useState('');
  const [prodPasskey, setProdPasskey] = useState('');
  const [prodInitiatorName, setProdInitiatorName] = useState('');
  const [prodInitiatorPassword, setProdInitiatorPassword] = useState('');

  // SMS Promotions & Password Recovery OTP
  const [smsEnabled, setSmsEnabled] = useState(false);
  const [smsOtpEnabled, setSmsOtpEnabled] = useState(false);
  const [smsProvider, setSmsProvider] = useState('africastalking_sandbox');
  const [smsUsername, setSmsUsername] = useState('sandbox');
  const [smsApiKey, setSmsApiKey] = useState('');
  const [smsSenderId, setSmsSenderId] = useState('GMAARTS');
  const [smsPromoTemplate, setSmsPromoTemplate] = useState('');
  const [smsAutoName, setSmsAutoName] = useState(true);
  const [testSmsPhone, setTestSmsPhone] = useState(userPhone || '');
  const [testingSmsOtp, setTestingSmsOtp] = useState(false);

  // WhatsApp Promos & API
  const [whatsappEnabled, setWhatsappEnabled] = useState(true);
  const [autoWhatsappReceipt, setAutoWhatsappReceipt] = useState(false);
  const [whatsappProvider, setWhatsappProvider] = useState('wa_link');
  const [whatsappPhoneNumberId, setWhatsappPhoneNumberId] = useState('');
  const [whatsappBusinessAccountId, setWhatsappBusinessAccountId] = useState('');
  const [whatsappAccountSid, setWhatsappAccountSid] = useState('');
  const [whatsappFromNumber, setWhatsappFromNumber] = useState('');
  const [whatsappAccessToken, setWhatsappAccessToken] = useState('');
  const [whatsappTemplateName, setWhatsappTemplateName] = useState('');
  const [whatsappTemplateLang, setWhatsappTemplateLang] = useState('en_US');
  const [whatsappPromoTemplate, setWhatsappPromoTemplate] = useState('');
  const [testWaPhone, setTestWaPhone] = useState(userPhone || '');
  const [testingWa, setTestingWa] = useState(false);
  const [testWaUrl, setTestWaUrl] = useState('');

  // Email / SMTP & Recovery
  const [smtpEnabled, setSmtpEnabled] = useState(false);
  const [smtpOtpEnabled, setSmtpOtpEnabled] = useState(true);
  const [smtpHost, setSmtpHost] = useState('');
  const [smtpPort, setSmtpPort] = useState('587');
  const [smtpSecure, setSmtpSecure] = useState(false);
  const [smtpUsername, setSmtpUsername] = useState('');
  const [smtpPassword, setSmtpPassword] = useState('');
  const [smtpFromEmail, setSmtpFromEmail] = useState('');
  const [smtpFromName, setSmtpFromName] = useState(settings.storeName || '');
  const [testSmtpEmail, setTestSmtpEmail] = useState(userEmail || '');
  const [testingSmtp, setTestingSmtp] = useState(false);

  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [copiedUrl, setCopiedUrl] = useState('');

  // World Region Presets + Custom/Edited Presets
  const [customPresets, setCustomPresets] = useState<RegionPreset[]>(() =>
    parseCustomRegionPresets(settings.regionPresetsJson),
  );
  const [barcodeSettings, setBarcodeSettings] = useState<BarcodeSettings>(() =>
    parseBarcodeSettings(settings.barcodeSettingsJson),
  );
  const [selectedPresetId, setSelectedPresetId] = useState<string>('KE');
  const [presetSearch, setPresetSearch] = useState('');
  const [showAllPresetsModal, setShowAllPresetsModal] = useState(false);
  const [editingPreset, setEditingPreset] = useState<RegionPreset | null>(null);
  const [presetIsNew, setPresetIsNew] = useState(false);
  const [applyAfterPresetSave, setApplyAfterPresetSave] = useState(true);
  const [savingPreset, setSavingPreset] = useState(false);

  useEffect(() => {
    setStoreName(settings.storeName);
    setTagline(settings.tagline ?? '');
    setBranchLocation(settings.branchLocation);
    setStreetAddress(settings.streetAddress ?? '');
    setStorePhone(settings.storePhone);
    setStoreEmail(settings.storeEmail);
    setWebsite(settings.website ?? '');
    setTaxId(settings.taxId);
    setRegistrationNo(settings.registrationNo ?? '');
    setVatNumber(settings.vatNumber ?? '');
    setLogoUrl(settings.logoUrl ?? '');
    setShowLogo(settings.showLogo ?? true);
    setLogoDocs(parseDocList(settings.logoDocs, DEFAULT_SETTINGS.logoDocs));
    setReceiptFooter(settings.receiptFooter);
    setCurrencyCode(settings.currencyCode);
    setCurrencySymbol(settings.currencySymbol);
    setLocale(settings.locale);
    setCurrencyDecimals(String(settings.currencyDecimals));
    setTaxLabel(settings.taxLabel);
    setTaxMode(settings.taxMode);
    setDefaultTaxRate(String(settings.defaultTaxRate));
    setPaymentMethods(settings.paymentMethods);
    setMobileMoneyName(settings.mobileMoneyName);
    setMobileMoneyAccount(settings.mobileMoneyAccount);
    setBankName(settings.bankName ?? '');
    setBankAccountName(settings.bankAccountName ?? '');
    setBankAccountNumber(settings.bankAccountNumber ?? '');
    setBankBranch(settings.bankBranch ?? '');
    setDefaultWarrantyDays(String(settings.defaultWarrantyDays));
    setSkuPrefix(settings.skuPrefix);
    setQuoteValidityDays(String(settings.quoteValidityDays ?? 14));
    setInvoiceDueDays(String(settings.invoiceDueDays ?? 14));
    setInvoiceTerms(settings.invoiceTerms ?? DEFAULT_SETTINGS.invoiceTerms);
    setQuoteTerms(settings.quoteTerms ?? DEFAULT_SETTINGS.quoteTerms);
    setDeliveryTerms(settings.deliveryTerms ?? DEFAULT_SETTINGS.deliveryTerms);
    setRequireOpenShift(Boolean(settings.requireOpenShift));
    setAllowNegativeStock(Boolean(settings.allowNegativeStock));
    setDefaultLowStockThreshold(String(settings.defaultLowStockThreshold ?? 5));
    setAutoOpenReceiptModal(settings.autoOpenReceiptModal ?? true);
    setShowSignAndStamp(settings.showSignAndStamp ?? true);
    setSelectedDocs(parseDocList(settings.signStampDocs, DEFAULT_SETTINGS.signStampDocs));
    setStampLabel(settings.stampLabel || 'OFFICIAL STAMP');
    setSignatoryTitle(settings.signatoryTitle || 'Authorized Signatory');
    setStampStyle(settings.stampStyle === 'digital_seal' ? 'digital_seal' : 'blank_box');
    setSealSettings(parseDigitalSealSettings(settings.stampSettingsJson));
    setCustomPresets(parseCustomRegionPresets(settings.regionPresetsJson));
    setBarcodeSettings(parseBarcodeSettings(settings.barcodeSettingsJson));
  }, [settings]);

  useEffect(() => {
    if (!mpesaConfig) return;
    setEnvironment(mpesaConfig.environment === 'production' ? 'production' : 'sandbox');
    setTransactionType(mpesaConfig.transactionType);
    setAutoDetectMode(mpesaConfig.autoDetectMode);
    setAutoCompleteSale(mpesaConfig.autoCompleteSale);
    setAutoSmsReceipt(mpesaConfig.autoSmsReceipt);
    setAllowReversals(mpesaConfig.allowReversals);
    setCustomCallbackBaseUrl(mpesaConfig.customCallbackBaseUrl);
    setSandboxShortcode(mpesaConfig.sandboxShortcode);
    setSandboxTillOrStore(mpesaConfig.sandboxTillOrStore);
    setSandboxInitiatorName(mpesaConfig.sandboxInitiatorName);
    setProdShortcode(mpesaConfig.prodShortcode);
    setProdTillOrStore(mpesaConfig.prodTillOrStore);
    setProdInitiatorName(mpesaConfig.prodInitiatorName);
    setSmsEnabled(mpesaConfig.smsEnabled);
    setSmsOtpEnabled(Boolean(mpesaConfig.smsOtpEnabled));
    setSmsProvider(mpesaConfig.smsProvider);
    setSmsUsername(mpesaConfig.smsUsername);
    setSmsSenderId(mpesaConfig.smsSenderId);
    setSmsPromoTemplate(mpesaConfig.smsPromoTemplate);
    setSmsAutoName(mpesaConfig.smsAutoName !== false);
    setWhatsappEnabled(mpesaConfig.whatsappEnabled !== false);
    setAutoWhatsappReceipt(Boolean(mpesaConfig.autoWhatsappReceipt));
    setWhatsappProvider(mpesaConfig.whatsappProvider || 'wa_link');
    setWhatsappPhoneNumberId(mpesaConfig.whatsappPhoneNumberId || '');
    setWhatsappBusinessAccountId(mpesaConfig.whatsappBusinessAccountId || '');
    setWhatsappAccountSid(mpesaConfig.whatsappAccountSid || '');
    setWhatsappFromNumber(mpesaConfig.whatsappFromNumber || '');
    setWhatsappTemplateName(mpesaConfig.whatsappTemplateName || '');
    setWhatsappTemplateLang(mpesaConfig.whatsappTemplateLang || 'en_US');
    setWhatsappPromoTemplate(mpesaConfig.whatsappPromoTemplate || '');
  }, [mpesaConfig]);

  useEffect(() => {
    if (!smtpConfig) return;
    setSmtpEnabled(Boolean(smtpConfig.enabled));
    setSmtpOtpEnabled(Boolean(smtpConfig.otpEnabled));
    setSmtpHost(smtpConfig.host);
    setSmtpPort(String(smtpConfig.port || 587));
    setSmtpSecure(Boolean(smtpConfig.secure));
    setSmtpUsername(smtpConfig.username);
    setSmtpFromEmail(smtpConfig.fromEmail);
    setSmtpFromName(smtpConfig.fromName);
  }, [smtpConfig]);

  useEffect(() => {
    if (!testSmtpEmail && userEmail) setTestSmtpEmail(userEmail);
  }, [userEmail, testSmtpEmail]);

  useEffect(() => {
    if (!testSmsPhone && userPhone) setTestSmsPhone(userPhone);
    if (!testWaPhone && userPhone) setTestWaPhone(userPhone);
  }, [userPhone, testSmsPhone, testWaPhone]);

  const activeMeta = SETTINGS_GROUPS.flatMap((g) => g.items).find((i) => i.id === section)!;

  const serializedCustomPresets = JSON.stringify(customPresets);
  const { presets: allRegionPresets } = mergeRegionPresets(serializedCustomPresets);
  const pinnedPresets = allRegionPresets.filter(
    (p) => p.isCustom || p.isEdited || PINNED_REGION_IDS.includes(p.id),
  );
  const matchedCurrentPreset =
    allRegionPresets.find((p) => p.id === selectedPresetId) ??
    allRegionPresets.find((p) => p.currencyCode === currencyCode && p.locale === locale) ??
    allRegionPresets.find((p) => p.currencyCode === currencyCode) ??
    allRegionPresets[0];

  const applyPreset = (preset: RegionPreset) => {
    setSelectedPresetId(preset.id);
    setCurrencyCode(preset.currencyCode);
    setCurrencySymbol(preset.currencySymbol);
    setLocale(preset.locale);
    setCurrencyDecimals(String(preset.currencyDecimals));
    setTaxLabel(preset.taxLabel);
    setTaxMode(preset.taxMode);
    setDefaultTaxRate(String(preset.defaultTaxRate));
    setPaymentMethods(preset.paymentMethods);
    setMobileMoneyName(preset.mobileMoneyName);
    showTempNotice(`Applied ${preset.countryName} (${preset.currencyCode}) — click Save Settings to store`);
  };

  const openNewPresetEditor = () => {
    setPresetIsNew(true);
    setApplyAfterPresetSave(true);
    setEditingPreset({
      id: `custom_${Date.now()}`,
      countryCode: 'XX',
      countryName: '',
      currencyCode,
      currencySymbol,
      locale,
      currencyDecimals: Number(currencyDecimals) === 0 ? 0 : 2,
      taxLabel,
      taxMode: taxMode === 'exclusive' ? 'exclusive' : 'inclusive',
      defaultTaxRate: Number(defaultTaxRate) || 0,
      paymentMethods,
      mobileMoneyName,
      isCustom: true,
    });
  };

  const openEditPresetEditor = (preset: RegionPreset) => {
    setPresetIsNew(false);
    setApplyAfterPresetSave(true);
    setEditingPreset({ ...preset });
  };

  const persistCustomPresetsList = async (
    nextList: RegionPreset[],
    alsoApplyPreset?: RegionPreset,
  ) => {
    setSavingPreset(true);
    setError('');
    try {
      const nextJson = JSON.stringify(nextList);
      setCustomPresets(nextList);
      const patch: Partial<StoreSettings> = { regionPresetsJson: nextJson };
      if (alsoApplyPreset) {
        setSelectedPresetId(alsoApplyPreset.id);
        setCurrencyCode(alsoApplyPreset.currencyCode);
        setCurrencySymbol(alsoApplyPreset.currencySymbol);
        setLocale(alsoApplyPreset.locale);
        setCurrencyDecimals(String(alsoApplyPreset.currencyDecimals));
        setTaxLabel(alsoApplyPreset.taxLabel);
        setTaxMode(alsoApplyPreset.taxMode);
        setDefaultTaxRate(String(alsoApplyPreset.defaultTaxRate));
        setPaymentMethods(alsoApplyPreset.paymentMethods);
        setMobileMoneyName(alsoApplyPreset.mobileMoneyName);
        Object.assign(patch, {
          currencyCode: alsoApplyPreset.currencyCode,
          currencySymbol: alsoApplyPreset.currencySymbol,
          locale: alsoApplyPreset.locale,
          currencyDecimals: alsoApplyPreset.currencyDecimals,
          taxLabel: alsoApplyPreset.taxLabel,
          taxMode: alsoApplyPreset.taxMode,
          defaultTaxRate: alsoApplyPreset.defaultTaxRate,
          paymentMethods: alsoApplyPreset.paymentMethods,
          mobileMoneyName: alsoApplyPreset.mobileMoneyName,
        });
      }
      await onSaveSettings(patch);
      showTempNotice(
        alsoApplyPreset
          ? `Saved & applied ${alsoApplyPreset.countryName} preset`
          : 'Region presets updated',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save region preset.');
    } finally {
      setSavingPreset(false);
    }
  };

  const handleSavePresetModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPreset) return;
    if (!editingPreset.countryName.trim() || !editingPreset.currencyCode.trim()) {
      setError('Country name and currency code are required.');
      return;
    }
    const isBuiltin = BUILTIN_REGION_PRESETS.some((b) => b.id === editingPreset.id);
    const cleaned: RegionPreset = {
      ...editingPreset,
      countryCode: editingPreset.countryCode.trim().toUpperCase() || 'XX',
      countryName: editingPreset.countryName.trim(),
      currencyCode: editingPreset.currencyCode.trim().toUpperCase() || 'USD',
      currencySymbol: editingPreset.currencySymbol.trim() || '$',
      locale: editingPreset.locale.trim() || 'en-US',
      currencyDecimals: Number(editingPreset.currencyDecimals) === 0 ? 0 : 2,
      taxLabel: editingPreset.taxLabel.trim() || 'VAT',
      taxMode: editingPreset.taxMode === 'exclusive' ? 'exclusive' : 'inclusive',
      defaultTaxRate: Math.max(0, Math.min(30, Math.round(Number(editingPreset.defaultTaxRate) || 0))),
      paymentMethods: editingPreset.paymentMethods.trim() || 'Card,Cash,Bank',
      mobileMoneyName: editingPreset.mobileMoneyName.trim() || 'Mobile Pay',
      isCustom: presetIsNew || !isBuiltin,
    };
    const filtered = customPresets.filter((p) => p.id !== cleaned.id);
    const nextList = [...filtered, cleaned];
    await persistCustomPresetsList(nextList, applyAfterPresetSave ? cleaned : undefined);
    setEditingPreset(null);
  };

  const handleDeleteOrResetPreset = async (preset: RegionPreset) => {
    const nextList = customPresets.filter((p) => p.id !== preset.id);
    await persistCustomPresetsList(nextList);
  };

  const toggleSignDoc = (docKey: PrintableDocKey) => {
    setSelectedDocs((prev) =>
      prev.includes(docKey) ? prev.filter((k) => k !== docKey) : [...prev, docKey],
    );
  };

  const toggleLogoDoc = (docKey: PrintableDocKey) => {
    setLogoDocs((prev) =>
      prev.includes(docKey) ? prev.filter((k) => k !== docKey) : [...prev, docKey],
    );
  };

  const showTempNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(''), 3500);
  };

  const handleLogoFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    try {
      const dataUrl = await resizeLogoFileToDataUrl(file);
      setLogoUrl(dataUrl);
      setShowLogo(true);
      if (logoDocs.length === 0) {
        setLogoDocs(MOST_DOCS_FOR_LOGO);
      }
      showTempNotice('Logo loaded — click Save Settings to apply');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load logo image.');
    } finally {
      e.target.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      if (activeMeta.target === 'store') {
        await onSaveSettings({
          storeName,
          tagline,
          branchLocation,
          streetAddress,
          storePhone,
          storeEmail,
          website,
          taxId,
          registrationNo,
          vatNumber,
          logoUrl,
          showLogo,
          logoDocs: logoDocs.join(','),
          receiptFooter,
          currencyCode,
          currencySymbol,
          locale,
          currencyDecimals: Number(currencyDecimals),
          taxLabel,
          taxMode,
          defaultTaxRate: Number(defaultTaxRate),
          paymentMethods,
          mobileMoneyName,
          mobileMoneyAccount,
          bankName,
          bankAccountName,
          bankAccountNumber,
          bankBranch,
          defaultWarrantyDays: Number(defaultWarrantyDays),
          skuPrefix,
          quoteValidityDays: Number(quoteValidityDays) || 14,
          invoiceDueDays: Number(invoiceDueDays) || 14,
          invoiceTerms,
          quoteTerms,
          deliveryTerms,
          requireOpenShift,
          allowNegativeStock,
          defaultLowStockThreshold: Number(defaultLowStockThreshold) || 0,
          autoOpenReceiptModal,
          showSignAndStamp,
          signStampDocs: selectedDocs.join(','),
          stampLabel,
          signatoryTitle,
          stampStyle,
          stampSettingsJson: JSON.stringify(sealSettings),
          regionPresetsJson: JSON.stringify(customPresets),
          barcodeSettingsJson: JSON.stringify(barcodeSettings),
        });
      } else if (activeMeta.target === 'smtp') {
        await onSaveSmtpConfig({
          enabled: smtpEnabled,
          otpEnabled: smtpOtpEnabled,
          host: smtpHost,
          port: Number(smtpPort) || 587,
          secure: smtpSecure,
          username: smtpUsername,
          password: smtpPassword || undefined,
          fromEmail: smtpFromEmail,
          fromName: smtpFromName,
        });
        setSmtpPassword('');
      } else {
        await onSaveMpesaConfig({
          environment,
          transactionType,
          autoDetectMode,
          autoCompleteSale,
          autoSmsReceipt,
          allowReversals,
          customCallbackBaseUrl,
          sandboxShortcode,
          sandboxTillOrStore,
          sandboxConsumerKey: sandboxConsumerKey || undefined,
          sandboxConsumerSecret: sandboxConsumerSecret || undefined,
          sandboxPasskey: sandboxPasskey || undefined,
          sandboxInitiatorName,
          sandboxInitiatorPassword: sandboxInitiatorPassword || undefined,
          prodShortcode,
          prodTillOrStore,
          prodConsumerKey: prodConsumerKey || undefined,
          prodConsumerSecret: prodConsumerSecret || undefined,
          prodPasskey: prodPasskey || undefined,
          prodInitiatorName,
          prodInitiatorPassword: prodInitiatorPassword || undefined,
          smsEnabled,
          smsOtpEnabled,
          smsProvider,
          smsUsername,
          smsApiKey: smsApiKey || undefined,
          smsSenderId,
          smsPromoTemplate,
          smsAutoName,
          whatsappEnabled,
          autoWhatsappReceipt,
          whatsappProvider,
          whatsappPhoneNumberId,
          whatsappBusinessAccountId,
          whatsappAccountSid,
          whatsappFromNumber,
          whatsappAccessToken: whatsappAccessToken || undefined,
          whatsappTemplateName,
          whatsappTemplateLang,
          whatsappPromoTemplate,
        });
        setSandboxConsumerKey('');
        setSandboxConsumerSecret('');
        setSandboxPasskey('');
        setSandboxInitiatorPassword('');
        setProdConsumerKey('');
        setProdConsumerSecret('');
        setProdPasskey('');
        setProdInitiatorPassword('');
        setSmsApiKey('');
        setWhatsappAccessToken('');
      }
      showTempNotice('Settings saved');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save settings.');
    } finally {
      setSaving(false);
    }
  };

  const copyUrl = (label: string, value: string) => {
    navigator.clipboard?.writeText(value);
    setCopiedUrl(label);
    setTimeout(() => setCopiedUrl(''), 2000);
  };

  const previewSample = formatMoney(7850000, {
    currencySymbol,
    locale,
    currencyDecimals: Number(currencyDecimals) || 0,
  });

  return (
    <>
    <form
      onSubmit={handleSubmit}
      className={`h-full flex gap-1.5 sm:gap-2 overflow-hidden ${
        isDesktopView ? 'flex-row' : 'flex-col lg:flex-row'
      }`}
    >
      {/* Left Modular Settings Navigation Rail */}
      <aside
        className={`shrink-0 bg-white border border-slate-200 rounded-lg flex flex-col overflow-hidden ${
          isDesktopView ? 'w-44 xl:w-52' : 'lg:w-52'
        }`}
      >
        <div
          className={`px-3 py-2 border-b border-slate-100 items-center gap-1.5 shrink-0 ${
            isDesktopView ? 'flex' : 'hidden lg:flex'
          }`}
        >
          <SlidersHorizontal className="w-3.5 h-3.5 text-slate-600" />
          <span className="text-xs font-display font-semibold text-slate-900">
            System Settings
          </span>
        </div>

        <nav
          className={`gap-1 min-h-0 ${
            isDesktopView
              ? 'flex flex-col p-1.5 overflow-y-auto flex-1'
              : 'flex lg:flex-col p-1 lg:p-1.5 overflow-x-auto no-scrollbar lg:overflow-y-auto lg:flex-1'
          }`}
        >
          {SETTINGS_GROUPS.map((group) => (
            <div
              key={group.groupLabel}
              className={`gap-0.5 shrink-0 ${
                isDesktopView ? 'flex flex-col mb-2' : 'flex lg:flex-col lg:mb-2'
              }`}
            >
              <div
                className={`px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400 ${
                  isDesktopView ? 'block' : 'hidden lg:block'
                }`}
              >
                {group.groupLabel}
              </div>
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = section === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSection(item.id);
                      setError('');
                    }}
                    className={`rounded-md font-medium flex items-center transition-colors cursor-pointer whitespace-nowrap shrink-0 text-left ${
                      isDesktopView
                        ? 'h-8 px-2.5 text-xs gap-2'
                        : 'h-7 lg:h-8 px-2 lg:px-2.5 text-[11px] lg:text-xs gap-1.5 lg:gap-2'
                    } ${
                      active
                        ? 'bg-blue-50 text-blue-700 border border-blue-200/80'
                        : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 border border-transparent'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="hidden lg:block px-3 py-2 border-t border-slate-100 bg-slate-50/70 text-[10px] text-slate-500 shrink-0">
          Modular configuration · stored per business account
        </div>
      </aside>

      {/* Right Settings Content Workspace */}
      <div className="flex-1 min-w-0 min-h-0 bg-white border border-slate-200 rounded-lg flex flex-col overflow-hidden">
        {/* Sticky Section Header */}
        <div className="px-2.5 sm:px-3.5 py-1.5 sm:py-2 border-b border-slate-200 bg-slate-50/60 flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <h2 className="text-xs font-display font-semibold text-slate-900 truncate">
              {activeMeta.label}
            </h2>
            <p className="hidden sm:block text-[11px] text-slate-500 truncate">
              {activeMeta.subtitle}
            </p>
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {notice && (
              <span className="text-[11px] sm:text-xs text-emerald-700 font-medium flex items-center gap-1">
                <Check className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{notice}</span>
              </span>
            )}
            <button
              type="submit"
              disabled={saving}
              className="h-7 sm:h-8 px-3 sm:px-4 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-md text-[11px] sm:text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              {saving ? 'Saving...' : 'Save'}
              <span className="hidden sm:inline">{saving ? '' : ' Settings'}</span>
            </button>
          </div>
        </div>

        {error && (
          <div className="mx-2.5 sm:mx-3.5 mt-2 px-3 py-1.5 bg-red-50 border border-red-200 rounded-md text-xs text-red-700 shrink-0">
            {error}
          </div>
        )}

        {/* Scrollable Section Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-2.5 sm:p-3.5 space-y-3 sm:space-y-4">
          {/* SECTION 1: BUSINESS PROFILE, ADDRESS & LEGAL IDS */}
          {section === 'business' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
              <div className="space-y-2.5">
                <div className="text-xs font-display font-semibold text-slate-900 pb-1 border-b border-slate-100">
                  Identity &amp; Physical Address
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="col-span-2">
                    <label className="block text-[11px] text-slate-600 mb-0.5">
                      Company / Store Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={storeName}
                      onChange={(e) => setStoreName(e.target.value)}
                      className="w-full h-7 px-2 border border-slate-200 rounded"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-[11px] text-slate-600 mb-0.5">
                      Tagline / Business Slogan
                    </label>
                    <input
                      type="text"
                      value={tagline}
                      onChange={(e) => setTagline(e.target.value)}
                      placeholder="Computers · Printers · Repairs & IT Solutions"
                      className="w-full h-7 px-2 border border-slate-200 rounded"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-0.5">Branch / City</label>
                    <input
                      type="text"
                      value={branchLocation}
                      onChange={(e) => setBranchLocation(e.target.value)}
                      className="w-full h-7 px-2 border border-slate-200 rounded"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-0.5">
                      Street / Building Address
                    </label>
                    <input
                      type="text"
                      value={streetAddress}
                      onChange={(e) => setStreetAddress(e.target.value)}
                      placeholder="e.g. Kimathi St, 2nd Floor"
                      className="w-full h-7 px-2 border border-slate-200 rounded"
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="text-xs font-display font-semibold text-slate-900 pb-1 border-b border-slate-100">
                  Contacts &amp; Tax Registration
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-0.5">Store Phone</label>
                    <input
                      type="text"
                      value={storePhone}
                      onChange={(e) => setStorePhone(e.target.value)}
                      className="w-full h-7 px-2 border border-slate-200 rounded font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-0.5">Support Email</label>
                    <input
                      type="email"
                      value={storeEmail}
                      onChange={(e) => setStoreEmail(e.target.value)}
                      className="w-full h-7 px-2 border border-slate-200 rounded"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-[11px] text-slate-600 mb-0.5">Website</label>
                    <input
                      type="text"
                      value={website}
                      onChange={(e) => setWebsite(e.target.value)}
                      placeholder="https://gmaarts.co.ke"
                      className="w-full h-7 px-2 border border-slate-200 rounded font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-0.5">
                      Tax ID / KRA PIN
                    </label>
                    <input
                      type="text"
                      value={taxId}
                      onChange={(e) => setTaxId(e.target.value)}
                      className="w-full h-7 px-2 border border-slate-200 rounded font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-0.5">
                      Company Reg. Number
                    </label>
                    <input
                      type="text"
                      value={registrationNo}
                      onChange={(e) => setRegistrationNo(e.target.value)}
                      placeholder="e.g. PVT-829103"
                      className="w-full h-7 px-2 border border-slate-200 rounded font-mono"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-[11px] text-slate-600 mb-0.5">
                      VAT / eTIMS CU Serial Number (Optional)
                    </label>
                    <input
                      type="text"
                      value={vatNumber}
                      onChange={(e) => setVatNumber(e.target.value)}
                      placeholder="Optional VAT / eTIMS CU serial shown on tax invoices"
                      className="w-full h-7 px-2 border border-slate-200 rounded font-mono"
                    />
                  </div>
                </div>
              </div>
            </div>
            </div>
          )}

          {/* SECTION 2: STORE LOGO & DOCUMENT VISIBILITY */}
          {section === 'branding' && (
            <div className="space-y-4 text-xs">
              {/* Screen Layout & Shortcuts Preferences (saved immediately per device) */}
              <div className="border border-slate-200 rounded-lg p-3 bg-slate-50/60 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-slate-200/80">
                  <div className="font-display font-semibold text-slate-900 flex items-center gap-1.5">
                    <Monitor className="w-3.5 h-3.5 text-blue-600" />
                    <span>Screen Layout &amp; Bottom Shortcuts</span>
                  </div>
                  <span className="text-[10px] text-slate-500">
                    Applies immediately on this device
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      updatePrefs({ layoutMode: 'desktop_landscape' });
                      showTempNotice('Desktop View (Landscape) enabled');
                    }}
                    className={`p-2.5 rounded-md border text-left transition-colors cursor-pointer ${
                      prefs.layoutMode === 'desktop_landscape'
                        ? 'bg-blue-50 border-blue-400 text-slate-900'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 font-medium text-xs">
                      <span className="flex items-center gap-1.5">
                        <Monitor className="w-3.5 h-3.5 text-blue-600" />
                        Desktop View (Landscape)
                      </span>
                      {prefs.layoutMode === 'desktop_landscape' && (
                        <Check className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                      )}
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500 leading-snug">
                      Keeps the full side-by-side desktop layout on all screens; prompts portrait phones to rotate sideways.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      updatePrefs({ layoutMode: 'auto' });
                      showTempNotice('Auto-Adjust (Responsive) enabled');
                    }}
                    className={`p-2.5 rounded-md border text-left transition-colors cursor-pointer ${
                      prefs.layoutMode === 'auto'
                        ? 'bg-blue-50 border-blue-400 text-slate-900'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 font-medium text-xs">
                      <span className="flex items-center gap-1.5">
                        <Smartphone className="w-3.5 h-3.5 text-blue-600" />
                        Auto-Adjust (Responsive)
                      </span>
                      {prefs.layoutMode === 'auto' && (
                        <Check className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                      )}
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500 leading-snug">
                      Automatically adapts panels, tables, and the POS split/cart view for portrait phones and narrow windows.
                    </p>
                  </button>
                </div>

                <label className="flex items-center justify-between gap-3 px-2.5 py-2 bg-white border border-slate-200 rounded-md cursor-pointer hover:bg-slate-50/70">
                  <span className="flex items-center gap-2 min-w-0">
                    <PanelBottom className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                    <span className="min-w-0">
                      <span className="block font-medium text-slate-900 text-xs">
                        Show bottom shortcuts bar
                      </span>
                      <span className="block text-[10px] text-slate-500">
                        Displays quick navigation shortcuts at the bottom (Alt+1–8 rail on desktop; dock on phones in Auto-Adjust mode)
                      </span>
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    checked={prefs.showShortcuts}
                    onChange={(e) => {
                      updatePrefs({ showShortcuts: e.target.checked });
                      showTempNotice(
                        e.target.checked ? 'Bottom shortcuts shown' : 'Bottom shortcuts hidden',
                      );
                    }}
                    className="h-4 w-4 accent-blue-600 shrink-0 cursor-pointer"
                  />
                </label>
              </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 text-xs">
              <div className="lg:col-span-7 space-y-3">
                <div className="flex items-center justify-between pb-1.5 border-b border-slate-100">
                  <label className="inline-flex items-center gap-2 font-display font-semibold text-slate-900 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showLogo}
                      onChange={(e) => setShowLogo(e.target.checked)}
                    />
                    <span>Display Store Logo on Selected Printables</span>
                  </label>
                  <span className="text-[11px] text-slate-500 font-mono">
                    {logoUrl && showLogo ? `${logoDocs.length} doc types` : 'No logo active'}
                  </span>
                </div>

                {/* Upload or URL input */}
                <div className="space-y-2 border border-slate-200 rounded-lg p-3 bg-slate-50/50">
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      onChange={handleLogoFilePick}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="h-8 px-3 bg-slate-900 hover:bg-slate-800 text-white rounded text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>Upload Logo Image</span>
                    </button>
                    {logoUrl && (
                      <button
                        type="button"
                        onClick={() => setLogoUrl('')}
                        className="h-8 px-2.5 border border-red-200 bg-white hover:bg-red-50 text-red-700 rounded text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Remove Logo</span>
                      </button>
                    )}
                    <span className="text-[11px] text-slate-500">
                      PNG, JPG, WebP · auto-resized for sharp A4 &amp; thermal printing
                    </span>
                  </div>

                  <div>
                    <label className="block text-[11px] text-slate-600 mb-0.5">
                      Or Paste Logo Image URL (HTTPS)
                    </label>
                    <input
                      type="text"
                      value={logoUrl.startsWith('data:image/') ? '' : logoUrl}
                      onChange={(e) => setLogoUrl(e.target.value)}
                      placeholder={
                        logoUrl.startsWith('data:image/')
                          ? 'Uploaded image file active (click Remove to clear or paste URL)'
                          : 'https://example.com/logo.png'
                      }
                      className="w-full h-7 px-2 bg-white border border-slate-200 rounded font-mono text-[11px]"
                    />
                  </div>
                </div>

                {/* Which documents show the logo */}
                <div className={showLogo ? '' : 'opacity-50 pointer-events-none'}>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[11px] font-medium text-slate-700">
                      Documents That Display the Store Logo:
                    </span>
                    <div className="flex items-center gap-2 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setLogoDocs(PRINTABLE_DOC_OPTIONS.map((d) => d.key))}
                        className="text-blue-600 hover:underline cursor-pointer"
                      >
                        All Docs
                      </button>
                      <button
                        type="button"
                        onClick={() => setLogoDocs(MOST_DOCS_FOR_LOGO)}
                        className="text-slate-700 hover:underline cursor-pointer"
                      >
                        Most Docs
                      </button>
                      <button
                        type="button"
                        onClick={() => setLogoDocs(ALL_A4_DOCS)}
                        className="text-slate-600 hover:underline cursor-pointer"
                      >
                        A4 Only
                      </button>
                      <button
                        type="button"
                        onClick={() => setLogoDocs([])}
                        className="text-slate-500 hover:underline cursor-pointer"
                      >
                        None
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {PRINTABLE_DOC_OPTIONS.map((doc) => {
                      const checked = logoDocs.includes(doc.key);
                      return (
                        <label
                          key={doc.key}
                          className={`flex items-center justify-between px-2.5 py-1.5 rounded border cursor-pointer transition-colors ${
                            checked
                              ? 'border-blue-200 bg-blue-50/50 text-slate-900'
                              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          <span className="flex items-center gap-2 truncate">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleLogoDoc(doc.key)}
                            />
                            <span className="truncate">{doc.label}</span>
                          </span>
                          <span className="text-[10px] font-mono text-slate-400 shrink-0 ml-1">
                            {doc.format}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Right Column: Live Letterhead Logo Preview */}
              <div className="lg:col-span-5 space-y-2">
                <div className="text-[11px] font-medium text-slate-700">
                  Live Letterhead Preview
                </div>
                <div className="border border-slate-200 rounded-lg p-3.5 bg-white space-y-3">
                  <div className="flex items-start justify-between gap-3 border-b-2 border-slate-900 pb-2.5">
                    <div className="flex items-start gap-2.5 min-w-0">
                      {logoUrl && showLogo ? (
                        <img
                          src={logoUrl}
                          alt={storeName}
                          referrerPolicy="no-referrer"
                          className="h-11 max-w-[90px] object-contain shrink-0"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded border border-dashed border-slate-300 flex items-center justify-center text-[9px] text-slate-400 shrink-0">
                          No Logo
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="font-display font-bold text-sm text-slate-900 truncate">
                          {storeName || 'Store Name'}
                        </div>
                        {tagline && (
                          <div className="text-[10px] text-slate-500 truncate">{tagline}</div>
                        )}
                        <div className="text-[10px] text-slate-600 truncate">
                          {[streetAddress, branchLocation].filter(Boolean).join(', ')}
                        </div>
                        <div className="text-[10px] text-slate-500 font-mono truncate">
                          {storePhone} {taxId ? `· PIN ${taxId}` : ''}
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-[11px] font-bold text-slate-900">TAX INVOICE</div>
                      <div className="text-[10px] font-mono text-slate-500">INV-2026-1001</div>
                    </div>
                  </div>
                  <div className="text-[11px] text-slate-500">
                    When a logo is set, it also appears in the sidebar brand slot and on every
                    selected printable document (with a per-print toggle in Print Preview).
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* SECTION 3: CURRENCY & TAX RULES */}
          {section === 'regional' && (
            <div className="space-y-4 text-xs">
              {/* World Region Presets Selector & Quick Management Bar */}
              <div className="border border-slate-200 rounded-lg p-3 bg-slate-50/60 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Globe className="w-3.5 h-3.5 text-slate-600" />
                    <span className="font-display font-semibold text-slate-900">
                      World Region Presets ({allRegionPresets.length} Countries &amp; Custom)
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEditPresetEditor(matchedCurrentPreset)}
                      className="h-7 px-2.5 border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 rounded text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Pencil className="w-3 h-3" />
                      <span>Edit {matchedCurrentPreset.countryCode}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowAllPresetsModal(true)}
                      className="h-7 px-2.5 border border-slate-200 bg-white hover:bg-slate-100 text-slate-800 rounded text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Search className="w-3 h-3" />
                      <span>Browse &amp; Edit All ({allRegionPresets.length})</span>
                    </button>
                    <button
                      type="button"
                      onClick={openNewPresetEditor}
                      className="h-7 px-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Add Country / Preset</span>
                    </button>
                  </div>
                </div>

                {/* Searchable Country Dropdown */}
                <div className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center">
                  <div className="md:col-span-5 relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={presetSearch}
                      onChange={(e) => setPresetSearch(e.target.value)}
                      placeholder="Filter countries or currencies (e.g. Kenya, JPY, EUR)..."
                      className="w-full h-8 pl-7 pr-2 bg-white border border-slate-200 rounded text-xs"
                    />
                  </div>
                  <div className="md:col-span-7 flex items-center gap-1.5">
                    <select
                      value={matchedCurrentPreset.id}
                      onChange={(e) => {
                        const found = allRegionPresets.find((p) => p.id === e.target.value);
                        if (found) applyPreset(found);
                      }}
                      className="flex-1 h-8 px-2 bg-white border border-slate-200 rounded text-xs"
                    >
                      {allRegionPresets
                        .filter((p) => {
                          const q = presetSearch.trim().toLowerCase();
                          if (!q) return true;
                          return (
                            p.countryName.toLowerCase().includes(q) ||
                            p.countryCode.toLowerCase().includes(q) ||
                            p.currencyCode.toLowerCase().includes(q) ||
                            p.taxLabel.toLowerCase().includes(q)
                          );
                        })
                        .map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.countryName} ({p.countryCode}) — {p.currencyCode} ({p.currencySymbol}) ·{' '}
                            {p.taxLabel} {p.defaultTaxRate}%
                            {p.isCustom ? ' [Custom]' : p.isEdited ? ' [Edited]' : ''}
                          </option>
                        ))}
                    </select>
                  </div>
                </div>

                {/* Pinned Quick Chips + Custom/Edited Chips */}
                <div className="flex flex-wrap items-center gap-1">
                  <span className="text-[10px] text-slate-500 mr-1">Quick Select:</span>
                  {pinnedPresets.map((p) => {
                    const isActive =
                      selectedPresetId === p.id ||
                      (currencyCode === p.currencyCode && locale === p.locale);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => applyPreset(p)}
                        className={`px-2 py-0.5 rounded border text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap inline-flex items-center gap-1 ${
                          isActive
                            ? 'bg-slate-900 border-slate-900 text-white'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <span>
                          {p.countryName} ({p.currencyCode})
                        </span>
                        {(p.isCustom || p.isEdited) && (
                          <span
                            className={`text-[9px] font-mono ${
                              isActive ? 'text-blue-200' : 'text-blue-600'
                            }`}
                          >
                            {p.isCustom ? '•Custom' : '•Edited'}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="max-w-2xl space-y-2.5">
                <div className="flex items-center justify-between pb-1 border-b border-slate-100">
                  <span className="font-display font-semibold text-slate-900">
                    Currency &amp; Tax Calculation
                  </span>
                  <span className="text-[11px] font-mono text-slate-700 tabular-nums">
                    Preview: {previewSample}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-0.5">Currency (ISO)</label>
                    <input
                      type="text"
                      required
                      value={currencyCode}
                      onChange={(e) => setCurrencyCode(e.target.value.toUpperCase())}
                      className="w-full h-7 px-2 border border-slate-200 rounded font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-0.5">
                      Display Symbol
                    </label>
                    <input
                      type="text"
                      required
                      value={currencySymbol}
                      onChange={(e) => setCurrencySymbol(e.target.value)}
                      className="w-full h-7 px-2 border border-slate-200 rounded font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-0.5">Number Locale</label>
                    <input
                      type="text"
                      value={locale}
                      onChange={(e) => setLocale(e.target.value)}
                      className="w-full h-7 px-2 border border-slate-200 rounded font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-0.5">Decimals</label>
                    <select
                      value={currencyDecimals}
                      onChange={(e) => setCurrencyDecimals(e.target.value)}
                      className="w-full h-7 px-2 border border-slate-200 rounded bg-white"
                    >
                      <option value="0">0 (e.g. KSh 78,500)</option>
                      <option value="2">2 (e.g. $ 785.00)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-0.5">
                      Tax Label &amp; Rate (%)
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={taxLabel}
                        onChange={(e) => setTaxLabel(e.target.value)}
                        className="w-20 h-7 px-2 border border-slate-200 rounded"
                      />
                      <input
                        type="number"
                        min="0"
                        max="30"
                        value={defaultTaxRate}
                        onChange={(e) => setDefaultTaxRate(e.target.value)}
                        className="flex-1 h-7 px-2 border border-slate-200 rounded font-mono tabular-nums"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-0.5">
                      Tax Pricing Mode
                    </label>
                    <select
                      value={taxMode}
                      onChange={(e) => setTaxMode(e.target.value)}
                      className="w-full h-7 px-2 border border-slate-200 rounded bg-white"
                    >
                      <option value="inclusive">Tax Inclusive (Retail)</option>
                      <option value="exclusive">Tax Exclusive (B2B)</option>
                    </select>
                  </div>
                </div>
                <div className="text-[11px] text-slate-500">
                  Inclusive mode extracts {taxLabel} from listed shelf prices; Exclusive adds{' '}
                  {taxLabel} on top at checkout and on invoices.
                </div>
              </div>
            </div>
          )}

          {/* SECTION 4: POS, SHIFTS, INVENTORY & BANKING */}
          {section === 'pos_rules' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
              <div className="space-y-3">
                <div className="space-y-2">
                  <div className="text-xs font-display font-semibold text-slate-900 pb-1 border-b border-slate-100">
                    POS Tenders &amp; Mobile Money
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="col-span-2">
                      <label className="block text-[11px] text-slate-600 mb-0.5">
                        Accepted Payment Methods (comma separated)
                      </label>
                      <input
                        type="text"
                        value={paymentMethods}
                        onChange={(e) => setPaymentMethods(e.target.value)}
                        className="w-full h-7 px-2 border border-slate-200 rounded"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-0.5">
                        Mobile Money Label
                      </label>
                      <input
                        type="text"
                        value={mobileMoneyName}
                        onChange={(e) => setMobileMoneyName(e.target.value)}
                        className="w-full h-7 px-2 border border-slate-200 rounded"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-0.5">
                        Display Till / Paybill #
                      </label>
                      <input
                        type="text"
                        value={mobileMoneyAccount}
                        onChange={(e) => setMobileMoneyAccount(e.target.value)}
                        className="w-full h-7 px-2 border border-slate-200 rounded font-mono"
                      />
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-display font-semibold text-slate-900 pb-1 border-b border-slate-100">
                    Bank Settlement Details (Printed on Invoices &amp; Quotes)
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-0.5">Bank Name</label>
                      <input
                        type="text"
                        value={bankName}
                        onChange={(e) => setBankName(e.target.value)}
                        placeholder="e.g. KCB Bank / Equity Bank"
                        className="w-full h-7 px-2 border border-slate-200 rounded"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-0.5">Branch</label>
                      <input
                        type="text"
                        value={bankBranch}
                        onChange={(e) => setBankBranch(e.target.value)}
                        placeholder="e.g. Moi Avenue"
                        className="w-full h-7 px-2 border border-slate-200 rounded"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-0.5">
                        Account Name
                      </label>
                      <input
                        type="text"
                        value={bankAccountName}
                        onChange={(e) => setBankAccountName(e.target.value)}
                        placeholder={storeName}
                        className="w-full h-7 px-2 border border-slate-200 rounded"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-0.5">
                        Account Number
                      </label>
                      <input
                        type="text"
                        value={bankAccountNumber}
                        onChange={(e) => setBankAccountNumber(e.target.value)}
                        placeholder="e.g. 1102938475"
                        className="w-full h-7 px-2 border border-slate-200 rounded font-mono"
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="space-y-3">
                <div className="text-xs font-display font-semibold text-slate-900 pb-1 border-b border-slate-100">
                  Catalog Defaults &amp; Checkout Rules
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-0.5">
                      SKU / Receipt Prefix
                    </label>
                    <input
                      type="text"
                      value={skuPrefix}
                      onChange={(e) => setSkuPrefix(e.target.value)}
                      className="w-full h-7 px-2 border border-slate-200 rounded font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-0.5">
                      Warranty (Days)
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="1825"
                      value={defaultWarrantyDays}
                      onChange={(e) => setDefaultWarrantyDays(e.target.value)}
                      className="w-full h-7 px-2 border border-slate-200 rounded font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-0.5">
                      Low Stock Alert Qty
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="500"
                      value={defaultLowStockThreshold}
                      onChange={(e) => setDefaultLowStockThreshold(e.target.value)}
                      className="w-full h-7 px-2 border border-slate-200 rounded font-mono tabular-nums"
                    />
                  </div>
                </div>

                <div className="space-y-2 pt-1">
                  <label className="flex items-start gap-2 p-2 border border-slate-200 rounded cursor-pointer hover:bg-slate-50">
                    <input
                      type="checkbox"
                      checked={requireOpenShift}
                      onChange={(e) => setRequireOpenShift(e.target.checked)}
                      className="mt-0.5"
                    />
                    <div>
                      <div className="font-medium text-slate-900">
                        Require Open Register Shift for POS Sales
                      </div>
                      <div className="text-[10px] text-slate-500">
                        Prevents counter checkout until a cashier opens a drawer shift with float.
                      </div>
                    </div>
                  </label>

                  <label className="flex items-start gap-2 p-2 border border-slate-200 rounded cursor-pointer hover:bg-slate-50">
                    <input
                      type="checkbox"
                      checked={allowNegativeStock}
                      onChange={(e) => setAllowNegativeStock(e.target.checked)}
                      className="mt-0.5"
                    />
                    <div>
                      <div className="font-medium text-slate-900">
                        Allow Selling Out-of-Stock Products (Negative Stock)
                      </div>
                      <div className="text-[10px] text-slate-500">
                        Permits ringing up physical items when on-hand quantity is 0 or lower.
                      </div>
                    </div>
                  </label>

                  <label className="flex items-start gap-2 p-2 border border-slate-200 rounded cursor-pointer hover:bg-slate-50">
                    <input
                      type="checkbox"
                      checked={autoOpenReceiptModal}
                      onChange={(e) => setAutoOpenReceiptModal(e.target.checked)}
                      className="mt-0.5"
                    />
                    <div>
                      <div className="font-medium text-slate-900">
                        Auto-Show Receipt Confirmation After Checkout
                      </div>
                      <div className="text-[10px] text-slate-500">
                        Opens the receipt print &amp; delivery-note dialog right after sale
                        completion.
                      </div>
                    </div>
                  </label>
                </div>
              </div>
            </div>
          )}

          {/* BARCODES, SCANNERS & STICKER LABELS */}
          {section === 'barcodes' && (
            <BarcodeSettingsSection
              value={barcodeSettings}
              settings={settings}
              onChange={setBarcodeSettings}
            />
          )}

          {/* SECTION 5: PRINTABLES, SIGNATURE & OFFICIAL STAMP + DOCUMENT TERMS */}
          {section === 'printables' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 text-xs">
              <div className="lg:col-span-7 space-y-3">
                <div className="flex items-center justify-between pb-1.5 border-b border-slate-100">
                  <label className="inline-flex items-center gap-2 font-display font-semibold text-slate-900 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showSignAndStamp}
                      onChange={(e) => setShowSignAndStamp(e.target.checked)}
                    />
                    <span>Show Signature &amp; Official Stamp Area on Printables</span>
                  </label>
                  <span className="text-[11px] text-slate-500 font-mono">
                    {showSignAndStamp ? `${selectedDocs.length} doc types` : 'Disabled'}
                  </span>
                </div>

                {/* Which documents get Sign & Stamp */}
                <div className={showSignAndStamp ? '' : 'opacity-50 pointer-events-none'}>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[11px] font-medium text-slate-700">
                      Apply Sign &amp; Stamp Section To:
                    </span>
                    <div className="flex items-center gap-2 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setSelectedDocs(PRINTABLE_DOC_OPTIONS.map((d) => d.key))}
                        className="text-blue-600 hover:underline cursor-pointer"
                      >
                        Select All
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedDocs(ALL_A4_DOCS)}
                        className="text-slate-600 hover:underline cursor-pointer"
                      >
                        A4 Only
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedDocs([])}
                        className="text-slate-500 hover:underline cursor-pointer"
                      >
                        Clear
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {PRINTABLE_DOC_OPTIONS.map((doc) => {
                      const checked = selectedDocs.includes(doc.key);
                      return (
                        <label
                          key={doc.key}
                          className={`flex items-center justify-between px-2.5 py-1.5 rounded border cursor-pointer transition-colors ${
                            checked
                              ? 'border-blue-200 bg-blue-50/50 text-slate-900'
                              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          <span className="flex items-center gap-2 truncate">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleSignDoc(doc.key)}
                            />
                            <span className="truncate">{doc.label}</span>
                          </span>
                          <span className="text-[10px] font-mono text-slate-400 shrink-0 ml-1">
                            {doc.format}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>

                {/* Sign & Stamp customization + Document Validity */}
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-0.5">
                      Store Signatory Title
                    </label>
                    <input
                      type="text"
                      value={signatoryTitle}
                      onChange={(e) => setSignatoryTitle(e.target.value)}
                      placeholder="Authorized Signatory"
                      className="w-full h-7 px-2 border border-slate-200 rounded"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-0.5">
                      Official Stamp Label
                    </label>
                    <input
                      type="text"
                      value={stampLabel}
                      onChange={(e) => setStampLabel(e.target.value)}
                      placeholder="OFFICIAL STAMP"
                      className="w-full h-7 px-2 border border-slate-200 rounded"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-0.5">
                      Default Quote Validity (Days)
                    </label>
                    <input
                      type="number"
                      min="1"
                      max="365"
                      value={quoteValidityDays}
                      onChange={(e) => setQuoteValidityDays(e.target.value)}
                      className="w-full h-7 px-2 border border-slate-200 rounded font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-0.5">
                      Default Invoice Net Due (Days)
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="365"
                      value={invoiceDueDays}
                      onChange={(e) => setInvoiceDueDays(e.target.value)}
                      className="w-full h-7 px-2 border border-slate-200 rounded font-mono tabular-nums"
                    />
                  </div>

                  <div className="col-span-2">
                    <label className="block text-[11px] text-slate-600 mb-1">Stamp Box Mode</label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setStampStyle('blank_box')}
                        className={`p-2 rounded border text-left cursor-pointer ${
                          stampStyle === 'blank_box'
                            ? 'border-blue-600 bg-blue-50/50 text-slate-900'
                            : 'border-slate-200 bg-white text-slate-600'
                        }`}
                      >
                        <div className="font-medium">Blank Box (Wet-Ink Stamp)</div>
                        <div className="text-[10px] text-slate-500">
                          Dedicated dashed box for physical rubber stamp
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => setStampStyle('digital_seal')}
                        className={`p-2 rounded border text-left cursor-pointer ${
                          stampStyle === 'digital_seal'
                            ? 'border-blue-600 bg-blue-50/50 text-slate-900'
                            : 'border-slate-200 bg-white text-slate-600'
                        }`}
                      >
                        <div className="font-medium">Pre-Printed Digital Seal</div>
                        <div className="text-[10px] text-slate-500">
                          Prints company seal, branch &amp; Tax PIN inside box
                        </div>
                      </button>
                    </div>
                  </div>

                  {stampStyle === 'digital_seal' && (
                    <div className="col-span-2 pt-1">
                      <DigitalSealCustomizer
                        value={sealSettings}
                        stampLabelFallback={stampLabel || 'OFFICIAL STAMP'}
                        hasStoreLogo={Boolean(logoUrl)}
                        onChange={setSealSettings}
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* Right Column: Live Sign & Stamp Footer Preview + Default Terms */}
              <div className="lg:col-span-5 flex flex-col gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[11px] font-medium text-slate-700">
                    Live Sign &amp; Stamp Preview
                  </div>
                  <div className="flex border border-slate-200 rounded overflow-hidden text-[10px]">
                    <button
                      type="button"
                      onClick={() => setSealPreviewMode('a4')}
                      className={`px-2 py-0.5 font-medium cursor-pointer ${
                        sealPreviewMode === 'a4'
                          ? 'bg-slate-900 text-white'
                          : 'bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      A4 Document
                    </button>
                    <button
                      type="button"
                      onClick={() => setSealPreviewMode('thermal')}
                      className={`px-2 py-0.5 font-medium cursor-pointer ${
                        sealPreviewMode === 'thermal'
                          ? 'bg-slate-900 text-white'
                          : 'bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      80mm Thermal
                    </button>
                  </div>
                </div>
                <div className="border border-slate-200 rounded-lg p-3 bg-white">
                  {!showSignAndStamp ? (
                    <div className="py-6 text-center text-slate-400 text-[11px]">
                      Signature &amp; stamp footer is currently disabled.
                    </div>
                  ) : sealPreviewMode === 'thermal' ? (
                    <div className="max-w-[240px] mx-auto space-y-2 text-[10px] text-slate-700">
                      <div>
                        <div className="border-b border-slate-400 h-5 mb-0.5" />
                        <div className="flex justify-between">
                          <span>{signatoryTitle || 'Authorized Signatory'}</span>
                          <span>Date: __/__/__</span>
                        </div>
                      </div>
                      <div className="pt-1 flex justify-center">
                        {stampStyle === 'digital_seal' ? (
                          <DigitalSealGraphic
                            settings={{
                              storeName,
                              tagline,
                              branchLocation,
                              streetAddress,
                              storePhone,
                              storeEmail,
                              taxId,
                              registrationNo,
                              vatNumber,
                              logoUrl,
                              stampLabel,
                              stampSettingsJson: JSON.stringify(sealSettings),
                            }}
                            sealOverride={sealSettings}
                            docDate={new Date().toISOString()}
                            docRef="RCPT-1042"
                            thermal
                          />
                        ) : (
                          <div className="w-full min-h-[56px] border border-dashed border-slate-400 rounded p-2 flex flex-col items-center justify-between text-center bg-slate-50/60">
                            <span className="text-[8px] uppercase tracking-wider text-slate-500 font-semibold">
                              {stampLabel || 'OFFICIAL STAMP'}
                            </span>
                            <span className="text-[9px] text-slate-400">[ Stamp Here ]</span>
                          </div>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-12 gap-3 items-center min-h-[120px]">
                      <div className="col-span-6 space-y-2.5 text-[10px] text-slate-600">
                        <div>
                          <div className="border-b border-slate-400 h-5 mb-0.5" />
                          <div className="font-medium text-slate-800">
                            {signatoryTitle || 'Authorized Signatory'}
                          </div>
                          <div className="text-slate-400">Name, Signature &amp; Date</div>
                        </div>
                        <div>
                          <div className="border-b border-slate-400 h-4 mb-0.5" />
                          <div className="font-medium text-slate-800">Customer / Received By</div>
                        </div>
                      </div>

                      <div className="col-span-6 flex items-center justify-center py-2">
                        {stampStyle === 'digital_seal' ? (
                          <DigitalSealGraphic
                            settings={{
                              storeName,
                              tagline,
                              branchLocation,
                              streetAddress,
                              storePhone,
                              storeEmail,
                              taxId,
                              registrationNo,
                              vatNumber,
                              logoUrl,
                              stampLabel,
                              stampSettingsJson: JSON.stringify(sealSettings),
                            }}
                            sealOverride={sealSettings}
                            docDate={new Date().toISOString()}
                            docRef="INV-2026-0042"
                          />
                        ) : (
                          <div className="w-full min-h-[78px] border border-dashed border-slate-400 rounded p-2 flex flex-col items-center justify-between text-center bg-slate-50/60">
                            <span className="text-[8px] uppercase tracking-wider text-slate-400 font-semibold">
                              {stampLabel || 'OFFICIAL STAMP'}
                            </span>
                            <span className="text-[9px] text-slate-300 font-mono">
                              [ Stamp Here ]
                            </span>
                            <span className="text-[8px] text-slate-400">Date: ____/____/20__</span>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-[11px] text-slate-600 mb-0.5">
                    POS Receipt Footer &amp; Warranty Policy
                  </label>
                  <textarea
                    rows={2}
                    value={receiptFooter}
                    onChange={(e) => setReceiptFooter(e.target.value)}
                    className="w-full p-2 border border-slate-200 rounded resize-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-0.5">
                    Default Tax Invoice Terms
                  </label>
                  <textarea
                    rows={2}
                    value={invoiceTerms}
                    onChange={(e) => setInvoiceTerms(e.target.value)}
                    className="w-full p-2 border border-slate-200 rounded resize-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-0.5">
                    Default Quotation Terms
                  </label>
                  <textarea
                    rows={2}
                    value={quoteTerms}
                    onChange={(e) => setQuoteTerms(e.target.value)}
                    className="w-full p-2 border border-slate-200 rounded resize-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-0.5">
                    Default Delivery Note Terms
                  </label>
                  <textarea
                    rows={2}
                    value={deliveryTerms}
                    onChange={(e) => setDeliveryTerms(e.target.value)}
                    className="w-full p-2 border border-slate-200 rounded resize-none"
                  />
                </div>
              </div>
            </div>
          )}

          {/* SECTION 6: M-PESA DARAJA API (SANDBOX & PRODUCTION) */}
          {section === 'mpesa' && (
            <div className="space-y-3">
              <div className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] text-slate-600 font-medium">
                      Active Environment:
                    </span>
                    <div className="flex p-0.5 bg-white rounded border border-slate-200">
                      <button
                        type="button"
                        onClick={() => setEnvironment('sandbox')}
                        className={`px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer ${
                          environment === 'sandbox' ? 'bg-amber-600 text-white' : 'text-slate-600'
                        }`}
                      >
                        Sandbox
                      </button>
                      <button
                        type="button"
                        onClick={() => setEnvironment('production')}
                        className={`px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer ${
                          environment === 'production'
                            ? 'bg-emerald-700 text-white'
                            : 'text-slate-600'
                        }`}
                      >
                        Production
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] text-slate-600 font-medium">STK Mode:</span>
                    <select
                      value={transactionType}
                      onChange={(e) => setTransactionType(e.target.value)}
                      className="h-7 px-2 border border-slate-200 rounded bg-white text-[11px]"
                    >
                      <option value="CustomerBuyGoodsOnline">
                        Buy Goods Till (CustomerBuyGoodsOnline)
                      </option>
                      <option value="CustomerPayBillOnline">
                        Paybill (CustomerPayBillOnline)
                      </option>
                    </select>
                  </div>

                  <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allowReversals}
                      onChange={(e) => setAllowReversals(e.target.checked)}
                    />
                    <span>Enable Daraja Reversals</span>
                  </label>
                </div>

                <button
                  type="button"
                  onClick={async () => {
                    setError('');
                    try {
                      const msg = await onTestDaraja(environment);
                      showTempNotice(msg);
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'OAuth test failed.');
                    }
                  }}
                  className="h-7 px-2.5 border border-slate-200 bg-white hover:bg-slate-100 text-slate-800 rounded text-[11px] font-medium flex items-center gap-1 cursor-pointer"
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
                  <span>
                    Test {environment === 'production' ? 'Production' : 'Sandbox'} OAuth
                  </span>
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="border border-slate-200 rounded-lg p-3 space-y-2">
                  <div className="flex items-center justify-between pb-1 border-b border-slate-100">
                    <h3 className="text-xs font-display font-semibold text-slate-900">
                      Daraja Sandbox Credentials
                    </h3>
                    <span className="text-[10px] font-mono text-amber-700">
                      sandbox.safaricom.co.ke
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-0.5">
                        Business Shortcode
                      </label>
                      <input
                        type="text"
                        value={sandboxShortcode}
                        onChange={(e) => setSandboxShortcode(e.target.value)}
                        className="w-full h-7 px-2 border border-slate-200 rounded font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-0.5">
                        Till / Store # (PartyB)
                      </label>
                      <input
                        type="text"
                        value={sandboxTillOrStore}
                        onChange={(e) => setSandboxTillOrStore(e.target.value)}
                        className="w-full h-7 px-2 border border-slate-200 rounded font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-0.5">
                        Consumer Key{' '}
                        {mpesaConfig?.hasSandboxConsumerKey && (
                          <span className="text-emerald-700">
                            ({mpesaConfig.sandboxConsumerKeyMasked})
                          </span>
                        )}
                      </label>
                      <input
                        type="password"
                        value={sandboxConsumerKey}
                        onChange={(e) => setSandboxConsumerKey(e.target.value)}
                        placeholder={
                          mpesaConfig?.hasSandboxConsumerKey
                            ? 'Saved · enter to replace'
                            : 'Daraja sandbox key'
                        }
                        className="w-full h-7 px-2 border border-slate-200 rounded font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-0.5">
                        Consumer Secret{' '}
                        {mpesaConfig?.hasSandboxConsumerSecret && (
                          <span className="text-emerald-700">Saved</span>
                        )}
                      </label>
                      <input
                        type="password"
                        value={sandboxConsumerSecret}
                        onChange={(e) => setSandboxConsumerSecret(e.target.value)}
                        placeholder={
                          mpesaConfig?.hasSandboxConsumerSecret
                            ? 'Saved · enter to replace'
                            : 'Daraja sandbox secret'
                        }
                        className="w-full h-7 px-2 border border-slate-200 rounded font-mono"
                      />
                    </div>
                    <div className="col-span-2">
                      <label className="block text-[11px] text-slate-600 mb-0.5">
                        Lipa Na M-Pesa Passkey{' '}
                        {mpesaConfig?.hasSandboxPasskey && (
                          <span className="text-emerald-700">Saved</span>
                        )}
                      </label>
                      <input
                        type="password"
                        value={sandboxPasskey}
                        onChange={(e) => setSandboxPasskey(e.target.value)}
                        placeholder={
                          mpesaConfig?.hasSandboxPasskey
                            ? 'Saved · enter to replace'
                            : 'Sandbox STK passkey'
                        }
                        className="w-full h-7 px-2 border border-slate-200 rounded font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-0.5">
                        Initiator Name (Reversals)
                      </label>
                      <input
                        type="text"
                        value={sandboxInitiatorName}
                        onChange={(e) => setSandboxInitiatorName(e.target.value)}
                        className="w-full h-7 px-2 border border-slate-200 rounded font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-0.5">
                        Security Credential{' '}
                        {mpesaConfig?.hasSandboxInitiatorPassword && (
                          <span className="text-emerald-700">Saved</span>
                        )}
                      </label>
                      <input
                        type="password"
                        value={sandboxInitiatorPassword}
                        onChange={(e) => setSandboxInitiatorPassword(e.target.value)}
                        placeholder={
                          mpesaConfig?.hasSandboxInitiatorPassword
                            ? 'Saved · enter to replace'
                            : 'Encrypted credential'
                        }
                        className="w-full h-7 px-2 border border-slate-200 rounded font-mono"
                      />
                    </div>
                  </div>
                  <div className="pt-1 text-[11px] text-slate-500">
                    {!mpesaConfig?.hasSandboxConsumerKey || !mpesaConfig?.hasSandboxConsumerSecret
                      ? 'Sandbox Demo Mode active until Daraja keys are provided.'
                      : 'Secrets stored server-side only; leave blank to keep existing.'}
                  </div>
                </div>

                <div className="border border-slate-200 rounded-lg p-3 space-y-2">
                  <div className="flex items-center justify-between pb-1 border-b border-slate-100">
                    <h3 className="text-xs font-display font-semibold text-slate-900">
                      Daraja Production (Live) Credentials
                    </h3>
                    <span className="text-[10px] font-mono text-emerald-700">
                      api.safaricom.co.ke
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-0.5">
                        Head Office / Paybill Shortcode
                      </label>
                      <input
                        type="text"
                        value={prodShortcode}
                        onChange={(e) => setProdShortcode(e.target.value)}
                        placeholder="e.g. 600000"
                        className="w-full h-7 px-2 border border-slate-200 rounded font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-0.5">
                        Till / Store # (PartyB)
                      </label>
                      <input
                        type="text"
                        value={prodTillOrStore}
                        onChange={(e) => setProdTillOrStore(e.target.value)}
                        placeholder="e.g. 849210"
                        className="w-full h-7 px-2 border border-slate-200 rounded font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-0.5">
                        Consumer Key{' '}
                        {mpesaConfig?.hasProdConsumerKey && (
                          <span className="text-emerald-700">
                            ({mpesaConfig.prodConsumerKeyMasked})
                          </span>
                        )}
                      </label>
                      <input
                        type="password"
                        value={prodConsumerKey}
                        onChange={(e) => setProdConsumerKey(e.target.value)}
                        placeholder={
                          mpesaConfig?.hasProdConsumerKey
                            ? 'Saved · enter to replace'
                            : 'Live consumer key'
                        }
                        className="w-full h-7 px-2 border border-slate-200 rounded font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-0.5">
                        Consumer Secret{' '}
                        {mpesaConfig?.hasProdConsumerSecret && (
                          <span className="text-emerald-700">Saved</span>
                        )}
                      </label>
                      <input
                        type="password"
                        value={prodConsumerSecret}
                        onChange={(e) => setProdConsumerSecret(e.target.value)}
                        placeholder={
                          mpesaConfig?.hasProdConsumerSecret
                            ? 'Saved · enter to replace'
                            : 'Live consumer secret'
                        }
                        className="w-full h-7 px-2 border border-slate-200 rounded font-mono"
                      />
                    </div>
                    <div className="col-span-2">
                      <label className="block text-[11px] text-slate-600 mb-0.5">
                        Lipa Na M-Pesa Passkey{' '}
                        {mpesaConfig?.hasProdPasskey && (
                          <span className="text-emerald-700">Saved</span>
                        )}
                      </label>
                      <input
                        type="password"
                        value={prodPasskey}
                        onChange={(e) => setProdPasskey(e.target.value)}
                        placeholder={
                          mpesaConfig?.hasProdPasskey ? 'Saved · enter to replace' : 'Live STK passkey'
                        }
                        className="w-full h-7 px-2 border border-slate-200 rounded font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-0.5">
                        Initiator Name (Reversals)
                      </label>
                      <input
                        type="text"
                        value={prodInitiatorName}
                        onChange={(e) => setProdInitiatorName(e.target.value)}
                        placeholder="API operator username"
                        className="w-full h-7 px-2 border border-slate-200 rounded font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-0.5">
                        Security Credential{' '}
                        {mpesaConfig?.hasProdInitiatorPassword && (
                          <span className="text-emerald-700">Saved</span>
                        )}
                      </label>
                      <input
                        type="password"
                        value={prodInitiatorPassword}
                        onChange={(e) => setProdInitiatorPassword(e.target.value)}
                        placeholder={
                          mpesaConfig?.hasProdInitiatorPassword
                            ? 'Saved · enter to replace'
                            : 'RSA-encrypted credential'
                        }
                        className="w-full h-7 px-2 border border-slate-200 rounded font-mono"
                      />
                    </div>
                  </div>
                  <div className="pt-1 text-[11px] text-slate-500">
                    For Buy Goods Till, enter Head Office Shortcode + Till #. For Paybill, use same
                    Shortcode.
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* SECTION 7: AUTO-DETECTION & WEBHOOKS */}
          {section === 'autodetect' && (
            <div className="space-y-3 text-xs max-w-3xl">
              <div className="flex items-center justify-between pb-1.5 border-b border-slate-100">
                <span className="font-display font-semibold text-slate-900">
                  M-Pesa Confirmation Listeners
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    setError('');
                    try {
                      const msg = await onRegisterC2B();
                      showTempNotice(msg);
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'C2B registration failed.');
                    }
                  }}
                  className="h-7 px-2.5 border border-slate-200 bg-slate-50 hover:bg-slate-100 rounded text-[11px] font-medium cursor-pointer"
                >
                  Register C2B URLs
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] text-slate-600 mb-0.5">
                    Auto-Detection Mode
                  </label>
                  <select
                    value={autoDetectMode}
                    onChange={(e) => setAutoDetectMode(e.target.value)}
                    className="w-full h-7 px-2 border border-slate-200 rounded bg-white"
                  >
                    <option value="callback_and_poll">Callback + Active STK Polling</option>
                    <option value="callback_only">Daraja Callback Webhook Only</option>
                    <option value="c2b_auto_match">C2B Till / Paybill Auto-Match</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-0.5">
                    Custom HTTPS Callback Host (Optional)
                  </label>
                  <input
                    type="url"
                    value={customCallbackBaseUrl}
                    onChange={(e) => setCustomCallbackBaseUrl(e.target.value)}
                    placeholder="https://pos.gmaarts.co.ke"
                    className="w-full h-7 px-2 border border-slate-200 rounded font-mono text-[11px]"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-5 pt-1 text-[11px] text-slate-700">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoCompleteSale}
                    onChange={(e) => setAutoCompleteSale(e.target.checked)}
                  />
                  <span>Auto-complete POS receipt when STK confirms</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoSmsReceipt}
                    onChange={(e) => setAutoSmsReceipt(e.target.checked)}
                  />
                  <span>Auto-SMS receipt on M-Pesa confirmation</span>
                </label>
              </div>

              {mpesaConfig && (
                <div className="pt-2 border-t border-slate-100 space-y-1.5 text-[11px]">
                  {[
                    { label: 'STK Callback URL', val: mpesaConfig.stkCallbackUrl },
                    { label: 'C2B Confirmation URL', val: mpesaConfig.c2bConfirmationUrl },
                    { label: 'C2B Validation URL', val: mpesaConfig.c2bValidationUrl },
                    { label: 'Reversal Result URL', val: mpesaConfig.reversalResultUrl },
                  ].map((row) => (
                    <div key={row.label} className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 w-36 shrink-0">{row.label}</span>
                      <input
                        type="text"
                        readOnly
                        value={row.val}
                        className="flex-1 h-6 px-2 bg-slate-50 border border-slate-200 rounded font-mono text-[10px] text-slate-700"
                      />
                      <button
                        type="button"
                        onClick={() => copyUrl(row.label, row.val)}
                        className="h-6 px-2 border border-slate-200 hover:bg-slate-100 rounded text-[10px] flex items-center gap-1 cursor-pointer shrink-0"
                      >
                        <Copy className="w-2.5 h-2.5" />
                        <span>{copiedUrl === row.label ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                  ))}
                  <div className="pt-2 flex items-center justify-between text-slate-500">
                    <span>Callbacks authenticate with your store secret token</span>
                    <button
                      type="button"
                      onClick={async () => {
                        await onSaveMpesaConfig({ regenerateCallbackSecret: true });
                        showTempNotice('Callback secret rotated');
                      }}
                      className="text-slate-700 hover:text-slate-900 font-medium inline-flex items-center gap-1 cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Rotate Secret Token</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* SECTION 8: SMS PROMOTIONS & ALERTS */}
          {section === 'sms' && (
            <div className="space-y-3 text-xs max-w-2xl">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-slate-100">
                <span className="font-display font-semibold text-slate-900">
                  SMS Gateway Credentials &amp; OTP Recovery
                </span>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={smsEnabled}
                      onChange={(e) => setSmsEnabled(e.target.checked)}
                    />
                    <span>Enable SMS Alerts &amp; Promos</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={smsOtpEnabled}
                      onChange={(e) => setSmsOtpEnabled(e.target.checked)}
                    />
                    <span>Allow SMS OTP Password Reset</span>
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] text-slate-600 mb-0.5">SMS Environment</label>
                  <select
                    value={smsProvider}
                    onChange={(e) => setSmsProvider(e.target.value)}
                    className="w-full h-7 px-2 border border-slate-200 rounded bg-white"
                  >
                    <option value="africastalking_sandbox">Africa&apos;s Talking Sandbox</option>
                    <option value="africastalking_live">Africa&apos;s Talking Production</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-0.5">Username</label>
                  <input
                    type="text"
                    value={smsUsername}
                    onChange={(e) => setSmsUsername(e.target.value)}
                    placeholder="sandbox or live username"
                    className="w-full h-7 px-2 border border-slate-200 rounded font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-0.5">
                    API Key{' '}
                    {mpesaConfig?.hasSmsApiKey && <span className="text-emerald-700">Saved</span>}
                  </label>
                  <input
                    type="password"
                    value={smsApiKey}
                    onChange={(e) => setSmsApiKey(e.target.value)}
                    placeholder={
                      mpesaConfig?.hasSmsApiKey ? 'Saved · enter to replace' : 'Gateway API key'
                    }
                    className="w-full h-7 px-2 border border-slate-200 rounded font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-0.5">
                    Sender ID (Live)
                  </label>
                  <input
                    type="text"
                    value={smsSenderId}
                    onChange={(e) => setSmsSenderId(e.target.value)}
                    placeholder="GMAARTS"
                    className="w-full h-7 px-2 border border-slate-200 rounded font-mono"
                  />
                </div>
                <div className="col-span-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-0.5">
                    <label className="text-[11px] text-slate-600">
                      Default Promotional SMS Template ({'{first_name}'}, {'{name}'}, {'{company}'},{' '}
                      {'{store}'}, {'{phone}'})
                    </label>
                    <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-blue-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={smsAutoName}
                        onChange={(e) => setSmsAutoName(e.target.checked)}
                      />
                      <span>Auto-insert customer names</span>
                    </label>
                  </div>
                  <textarea
                    rows={3}
                    value={smsPromoTemplate}
                    onChange={(e) => setSmsPromoTemplate(e.target.value)}
                    className="w-full p-2 border border-slate-200 rounded resize-none"
                  />
                </div>
              </div>

              <div className="border border-slate-200 rounded-lg p-3 bg-slate-50/70 space-y-2">
                <div className="text-[11px] font-medium text-slate-700">
                  Test SMS OTP Delivery (save settings first)
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={testSmsPhone}
                    onChange={(e) => setTestSmsPhone(e.target.value)}
                    placeholder="0712345678 or 254712345678"
                    className="flex-1 min-w-[200px] h-7 px-2 bg-white border border-slate-200 rounded font-mono text-[11px]"
                  />
                  <button
                    type="button"
                    disabled={testingSmsOtp}
                    onClick={async () => {
                      setTestingSmsOtp(true);
                      setError('');
                      try {
                        const msg = await onTestSmsOtp(testSmsPhone.trim());
                        showTempNotice(msg);
                      } catch (err) {
                        setError(err instanceof Error ? err.message : 'SMS OTP test failed.');
                      } finally {
                        setTestingSmsOtp(false);
                      }
                    }}
                    className="h-7 px-3 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white rounded text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Send className="w-3 h-3" />
                    <span>{testingSmsOtp ? 'Sending...' : 'Send Test OTP'}</span>
                  </button>
                </div>
                <div className="text-[11px] text-slate-500">
                  Users must also have their phone number saved in User Profile to receive password
                  reset OTPs by SMS.
                </div>
              </div>
            </div>
          )}

          {/* SECTION 8B: WHATSAPP PROMOS & API */}
          {section === 'whatsapp' && (
            <div className="space-y-3 text-xs max-w-2xl">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-slate-100">
                <span className="font-display font-semibold text-slate-900">
                  WhatsApp Promotions &amp; Messaging API
                </span>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={whatsappEnabled}
                      onChange={(e) => setWhatsappEnabled(e.target.checked)}
                    />
                    <span>Enable WhatsApp Promos</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoWhatsappReceipt}
                      onChange={(e) => setAutoWhatsappReceipt(e.target.checked)}
                    />
                    <span>Auto-send WhatsApp Receipt Prompt</span>
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] text-slate-600 mb-0.5">
                    WhatsApp Delivery Provider
                  </label>
                  <select
                    value={whatsappProvider}
                    onChange={(e) => {
                      setWhatsappProvider(e.target.value);
                      setTestWaUrl('');
                    }}
                    className="w-full h-7 px-2 border border-slate-200 rounded bg-white"
                  >
                    <option value="wa_link">
                      Click-to-Chat (wa.me links) — Free, no API setup needed
                    </option>
                    <option value="meta_cloud">
                      Meta WhatsApp Business Cloud API (Official automated sending)
                    </option>
                    <option value="twilio">
                      Twilio WhatsApp API (Automated sending via Twilio)
                    </option>
                  </select>
                </div>

                {whatsappProvider === 'wa_link' && (
                  <div className="sm:col-span-2 px-3 py-2 bg-emerald-50 border border-emerald-200 rounded text-[11px] text-emerald-900">
                    Ready immediately with zero API keys. When sending a WhatsApp promo to 1
                    customer, a custom group, or all customers, the app generates personalized{' '}
                    <span className="font-mono">wa.me</span> links with each customer&apos;s name
                    pre-filled.
                  </div>
                )}

                {whatsappProvider === 'meta_cloud' && (
                  <>
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-0.5">
                        Phone Number ID
                      </label>
                      <input
                        type="text"
                        value={whatsappPhoneNumberId}
                        onChange={(e) => setWhatsappPhoneNumberId(e.target.value)}
                        placeholder="e.g. 123456789012345"
                        className="w-full h-7 px-2 border border-slate-200 rounded font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-0.5">
                        WhatsApp Business Account ID (WABA)
                      </label>
                      <input
                        type="text"
                        value={whatsappBusinessAccountId}
                        onChange={(e) => setWhatsappBusinessAccountId(e.target.value)}
                        placeholder="Optional reference ID"
                        className="w-full h-7 px-2 border border-slate-200 rounded font-mono"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] text-slate-600 mb-0.5">
                        Permanent Access Token{' '}
                        {mpesaConfig?.hasWhatsappAccessToken && (
                          <span className="text-emerald-700">
                            Saved ({mpesaConfig.whatsappAccessTokenMasked})
                          </span>
                        )}
                      </label>
                      <input
                        type="password"
                        value={whatsappAccessToken}
                        onChange={(e) => setWhatsappAccessToken(e.target.value)}
                        placeholder={
                          mpesaConfig?.hasWhatsappAccessToken
                            ? 'Saved · enter new token to replace'
                            : 'Meta System User permanent token'
                        }
                        className="w-full h-7 px-2 border border-slate-200 rounded font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-0.5">
                        Approved Template Name (Optional)
                      </label>
                      <input
                        type="text"
                        value={whatsappTemplateName}
                        onChange={(e) => setWhatsappTemplateName(e.target.value)}
                        placeholder="e.g. store_promo (blank = text message)"
                        className="w-full h-7 px-2 border border-slate-200 rounded font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-0.5">
                        Template Language Code
                      </label>
                      <input
                        type="text"
                        value={whatsappTemplateLang}
                        onChange={(e) => setWhatsappTemplateLang(e.target.value)}
                        placeholder="en_US"
                        className="w-full h-7 px-2 border border-slate-200 rounded font-mono"
                      />
                    </div>
                  </>
                )}

                {whatsappProvider === 'twilio' && (
                  <>
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-0.5">
                        Twilio Account SID
                      </label>
                      <input
                        type="text"
                        value={whatsappAccountSid}
                        onChange={(e) => setWhatsappAccountSid(e.target.value)}
                        placeholder="ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
                        className="w-full h-7 px-2 border border-slate-200 rounded font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-0.5">
                        Twilio WhatsApp From Number
                      </label>
                      <input
                        type="text"
                        value={whatsappFromNumber}
                        onChange={(e) => setWhatsappFromNumber(e.target.value)}
                        placeholder="+14155238886 or whatsapp:+14155238886"
                        className="w-full h-7 px-2 border border-slate-200 rounded font-mono"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] text-slate-600 mb-0.5">
                        Twilio Auth Token{' '}
                        {mpesaConfig?.hasWhatsappAccessToken && (
                          <span className="text-emerald-700">
                            Saved ({mpesaConfig.whatsappAccessTokenMasked})
                          </span>
                        )}
                      </label>
                      <input
                        type="password"
                        value={whatsappAccessToken}
                        onChange={(e) => setWhatsappAccessToken(e.target.value)}
                        placeholder={
                          mpesaConfig?.hasWhatsappAccessToken
                            ? 'Saved · enter new token to replace'
                            : 'Twilio Auth Token'
                        }
                        className="w-full h-7 px-2 border border-slate-200 rounded font-mono"
                      />
                    </div>
                  </>
                )}

                <div className="sm:col-span-2">
                  <label className="block text-[11px] text-slate-600 mb-0.5">
                    Default WhatsApp Promo Template ({'{first_name}'}, {'{name}'}, {'{company}'},{' '}
                    {'{store}'}, {'{phone}'})
                  </label>
                  <textarea
                    rows={3}
                    value={whatsappPromoTemplate}
                    onChange={(e) => setWhatsappPromoTemplate(e.target.value)}
                    placeholder="Hi {first_name}, we have fresh stock & special offers at {store}! Reply here or call {phone}."
                    className="w-full p-2 border border-slate-200 rounded resize-none"
                  />
                </div>
              </div>

              <div className="border border-slate-200 rounded-lg p-3 bg-slate-50/70 space-y-2">
                <div className="text-[11px] font-medium text-slate-700">
                  Test WhatsApp Configuration (save settings first)
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={testWaPhone}
                    onChange={(e) => setTestWaPhone(e.target.value)}
                    placeholder="0712345678 or 254712345678"
                    className="flex-1 min-w-[200px] h-7 px-2 bg-white border border-slate-200 rounded font-mono text-[11px]"
                  />
                  <button
                    type="button"
                    disabled={testingWa}
                    onClick={async () => {
                      setTestingWa(true);
                      setError('');
                      setTestWaUrl('');
                      try {
                        const res = await onTestWhatsapp(testWaPhone.trim());
                        showTempNotice(res.message);
                        if (res.url) setTestWaUrl(res.url);
                      } catch (err) {
                        setError(err instanceof Error ? err.message : 'WhatsApp test failed.');
                      } finally {
                        setTestingWa(false);
                      }
                    }}
                    className="h-7 px-3 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Send className="w-3 h-3" />
                    <span>{testingWa ? 'Testing...' : 'Test WhatsApp'}</span>
                  </button>
                  {testWaUrl && (
                    <a
                      href={testWaUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-7 px-2.5 bg-white border border-emerald-300 hover:bg-emerald-50 text-emerald-800 rounded text-[11px] font-medium inline-flex items-center gap-1"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>Open Test Chat</span>
                    </a>
                  )}
                </div>
                <div className="text-[11px] text-slate-500">
                  Customers paying by M-Pesa, checking out at POS, or added to tickets/documents
                  are automatically saved and deduplicated so your WhatsApp &amp; SMS promo list
                  grows automatically.
                </div>
              </div>
            </div>
          )}

          {/* SECTION 9: EMAIL / SMTP & PASSWORD RECOVERY */}
          {section === 'smtp' && (
            <div className="space-y-3 text-xs max-w-2xl">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-slate-100">
                <span className="font-display font-semibold text-slate-900">
                  SMTP Email Server &amp; Password Recovery
                </span>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={smtpEnabled}
                      onChange={(e) => setSmtpEnabled(e.target.checked)}
                    />
                    <span>Enable SMTP Mail</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={smtpOtpEnabled}
                      onChange={(e) => setSmtpOtpEnabled(e.target.checked)}
                    />
                    <span>Allow Email Password Reset</span>
                  </label>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1">
                <span className="text-[11px] text-slate-500 mr-1">Quick Presets:</span>
                {SMTP_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => {
                      setSmtpHost(p.host);
                      setSmtpPort(String(p.port));
                      setSmtpSecure(p.secure);
                    }}
                    className={`px-2 py-0.5 rounded border text-[11px] cursor-pointer transition-colors ${
                      smtpHost === p.host
                        ? 'bg-slate-900 border-slate-900 text-white'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="col-span-2 sm:col-span-1">
                  <label className="block text-[11px] text-slate-600 mb-0.5">SMTP Host</label>
                  <input
                    type="text"
                    value={smtpHost}
                    onChange={(e) => setSmtpHost(e.target.value)}
                    placeholder="smtp.gmail.com"
                    className="w-full h-7 px-2 border border-slate-200 rounded font-mono"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2 col-span-2 sm:col-span-1">
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-0.5">Port</label>
                    <select
                      value={smtpPort}
                      onChange={(e) => {
                        const nextPort = e.target.value;
                        setSmtpPort(nextPort);
                        if (nextPort === '465') setSmtpSecure(true);
                        else if (nextPort === '587' || nextPort === '2525') setSmtpSecure(false);
                      }}
                      className="w-full h-7 px-2 border border-slate-200 rounded bg-white font-mono"
                    >
                      <option value="587">587 (STARTTLS)</option>
                      <option value="465">465 (SSL/TLS)</option>
                      <option value="2525">2525 (Alt TLS)</option>
                      <option value="25">25 (Plain/Relay)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-0.5">Security</label>
                    <select
                      value={smtpSecure ? 'ssl' : 'starttls'}
                      onChange={(e) => setSmtpSecure(e.target.value === 'ssl')}
                      className="w-full h-7 px-2 border border-slate-200 rounded bg-white"
                    >
                      <option value="starttls">STARTTLS</option>
                      <option value="ssl">SSL / TLS</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-0.5">SMTP Username</label>
                  <input
                    type="text"
                    value={smtpUsername}
                    onChange={(e) => setSmtpUsername(e.target.value)}
                    placeholder="you@gmail.com"
                    className="w-full h-7 px-2 border border-slate-200 rounded font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-0.5">
                    SMTP Password / App Password{' '}
                    {smtpConfig?.hasPassword && <span className="text-emerald-700">Saved</span>}
                  </label>
                  <input
                    type="password"
                    value={smtpPassword}
                    onChange={(e) => setSmtpPassword(e.target.value)}
                    placeholder={
                      smtpConfig?.hasPassword ? 'Saved · enter to replace' : 'App password or SMTP secret'
                    }
                    className="w-full h-7 px-2 border border-slate-200 rounded font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-0.5">From Email</label>
                  <input
                    type="email"
                    value={smtpFromEmail}
                    onChange={(e) => setSmtpFromEmail(e.target.value)}
                    placeholder="no-reply@yourstore.com"
                    className="w-full h-7 px-2 border border-slate-200 rounded font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-0.5">From Name</label>
                  <input
                    type="text"
                    value={smtpFromName}
                    onChange={(e) => setSmtpFromName(e.target.value)}
                    placeholder={settings.storeName}
                    className="w-full h-7 px-2 border border-slate-200 rounded"
                  />
                </div>
              </div>

              <div className="border border-slate-200 rounded-lg p-3 bg-slate-50/70 space-y-2">
                <div className="text-[11px] font-medium text-slate-700">
                  Verify SMTP Connection (save settings first)
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="email"
                    value={testSmtpEmail}
                    onChange={(e) => setTestSmtpEmail(e.target.value)}
                    placeholder="recipient@example.com"
                    className="flex-1 min-w-[200px] h-7 px-2 bg-white border border-slate-200 rounded font-mono text-[11px]"
                  />
                  <button
                    type="button"
                    disabled={testingSmtp}
                    onClick={async () => {
                      setTestingSmtp(true);
                      setError('');
                      try {
                        const msg = await onTestSmtp(testSmtpEmail.trim());
                        showTempNotice(msg);
                      } catch (err) {
                        setError(err instanceof Error ? err.message : 'SMTP test failed.');
                      } finally {
                        setTestingSmtp(false);
                      }
                    }}
                    className="h-7 px-3 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white rounded text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Send className="w-3 h-3" />
                    <span>{testingSmtp ? 'Sending...' : 'Send Test Email'}</span>
                  </button>
                </div>
                <div className="text-[11px] text-slate-500">
                  For Gmail, use a 16-character App Password (Google Account → Security → 2-Step
                  Verification → App Passwords). Stored passwords are never returned to the browser.
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </form>

    {/* Browse & Manage All World Region Presets Modal */}
    {showAllPresetsModal && (
      <div className="fixed inset-0 bg-slate-950/45 z-50 flex items-center justify-center p-4">
        <div className="bg-white border border-slate-200 rounded-xl w-full max-w-4xl max-h-[85vh] flex flex-col overflow-hidden">
          <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between gap-3 shrink-0">
            <div>
              <h3 className="text-sm font-display font-semibold text-slate-900">
                World Region &amp; Country Presets ({allRegionPresets.length})
              </h3>
              <p className="text-[11px] text-slate-500">
                Apply any country preset or edit tax rates, currency symbols, and payment methods as rules change.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={openNewPresetEditor}
                className="h-7 px-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add New Preset</span>
              </button>
              <button
                type="button"
                onClick={() => setShowAllPresetsModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="px-4 py-2 border-b border-slate-100 bg-slate-50/70 flex items-center gap-2 shrink-0">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={presetSearch}
                onChange={(e) => setPresetSearch(e.target.value)}
                placeholder="Search any country name, ISO code (e.g. KE, US, JP), currency (KES, EUR), or tax..."
                autoFocus
                className="w-full h-8 pl-8 pr-3 bg-white border border-slate-200 rounded text-xs"
              />
            </div>
            {presetSearch && (
              <button
                type="button"
                onClick={() => setPresetSearch('')}
                className="h-8 px-2.5 border border-slate-200 bg-white hover:bg-slate-100 rounded text-xs text-slate-600 cursor-pointer"
              >
                Clear
              </button>
            )}
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-slate-50 sticky top-0 z-10 border-b border-slate-200 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="py-2 px-3">Country / Region</th>
                  <th className="py-2 px-3">Currency</th>
                  <th className="py-2 px-3">Tax Default</th>
                  <th className="py-2 px-3">Tenders &amp; Mobile Money</th>
                  <th className="py-2 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {allRegionPresets
                  .filter((p) => {
                    const q = presetSearch.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      p.countryName.toLowerCase().includes(q) ||
                      p.countryCode.toLowerCase().includes(q) ||
                      p.currencyCode.toLowerCase().includes(q) ||
                      p.taxLabel.toLowerCase().includes(q) ||
                      p.paymentMethods.toLowerCase().includes(q)
                    );
                  })
                  .map((p) => {
                    const isApplied =
                      selectedPresetId === p.id ||
                      (currencyCode === p.currencyCode && locale === p.locale);
                    return (
                      <tr
                        key={p.id}
                        className={isApplied ? 'bg-blue-50/40' : 'hover:bg-slate-50/80'}
                      >
                        <td className="py-2 px-3">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold">
                              {p.countryCode}
                            </span>
                            <span className="font-medium text-slate-900">{p.countryName}</span>
                            {p.isCustom && (
                              <span className="text-[10px] text-blue-700 font-medium">Custom</span>
                            )}
                            {p.isEdited && (
                              <span className="text-[10px] text-amber-700 font-medium">Edited</span>
                            )}
                          </div>
                          <div className="text-[10px] font-mono text-slate-400 mt-0.5">
                            Locale: {p.locale}
                          </div>
                        </td>
                        <td className="py-2 px-3 font-mono tabular-nums">
                          <div className="font-semibold text-slate-900">
                            {p.currencyCode} ({p.currencySymbol})
                          </div>
                          <div className="text-[10px] text-slate-500">
                            {p.currencyDecimals} decimals
                          </div>
                        </td>
                        <td className="py-2 px-3 font-mono tabular-nums">
                          <div className="text-slate-900">
                            {p.taxLabel} {p.defaultTaxRate}%
                          </div>
                          <div className="text-[10px] text-slate-500 capitalize">{p.taxMode}</div>
                        </td>
                        <td className="py-2 px-3 max-w-[200px]">
                          <div className="text-slate-700 truncate">{p.paymentMethods}</div>
                          <div className="text-[10px] text-slate-500 truncate">
                            Wallet: {p.mobileMoneyName}
                          </div>
                        </td>
                        <td className="py-2 px-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                applyPreset(p);
                                setShowAllPresetsModal(false);
                              }}
                              className="h-6 px-2 bg-slate-900 hover:bg-slate-800 text-white rounded text-[11px] font-medium cursor-pointer"
                            >
                              Apply
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditPresetEditor(p)}
                              className="h-6 px-2 border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 rounded text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Pencil className="w-2.5 h-2.5" />
                              <span>Edit</span>
                            </button>
                            {(p.isCustom || p.isEdited) && (
                              <button
                                type="button"
                                disabled={savingPreset}
                                onClick={() => handleDeleteOrResetPreset(p)}
                                title={p.isCustom ? 'Delete custom preset' : 'Reset to built-in defaults'}
                                className="h-6 px-2 border border-red-200 bg-white hover:bg-red-50 text-red-700 rounded text-[11px] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                              >
                                {p.isCustom ? (
                                  <Trash2 className="w-2.5 h-2.5" />
                                ) : (
                                  <RotateCcw className="w-2.5 h-2.5" />
                                )}
                                <span>{p.isCustom ? 'Delete' : 'Reset'}</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    )}

    {/* Add / Edit Region Preset Modal */}
    {editingPreset && (
      <div className="fixed inset-0 bg-slate-950/50 z-[60] flex items-center justify-center p-4">
        <form
          onSubmit={handleSavePresetModal}
          className="bg-white border border-slate-200 rounded-xl w-full max-w-lg overflow-hidden"
        >
          <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between">
            <h3 className="text-sm font-display font-semibold text-slate-900">
              {presetIsNew
                ? 'Add Custom Region Preset'
                : `Edit Region Preset · ${editingPreset.countryName}`}
            </h3>
            <button
              type="button"
              onClick={() => setEditingPreset(null)}
              className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-4 grid grid-cols-2 gap-2.5 text-xs">
            <div className="col-span-2 sm:col-span-1">
              <label className="block text-[11px] text-slate-600 mb-0.5">
                Country / Region Name *
              </label>
              <input
                type="text"
                required
                value={editingPreset.countryName}
                onChange={(e) =>
                  setEditingPreset({ ...editingPreset, countryName: e.target.value })
                }
                placeholder="e.g. Kenya, Wakanda, East Africa USD"
                className="w-full h-8 px-2.5 border border-slate-200 rounded"
              />
            </div>
            <div className="col-span-2 sm:col-span-1">
              <label className="block text-[11px] text-slate-600 mb-0.5">
                Country / Region Code
              </label>
              <input
                type="text"
                maxLength={6}
                value={editingPreset.countryCode}
                onChange={(e) =>
                  setEditingPreset({
                    ...editingPreset,
                    countryCode: e.target.value.toUpperCase(),
                  })
                }
                placeholder="e.g. KE"
                className="w-full h-8 px-2.5 border border-slate-200 rounded font-mono uppercase"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-600 mb-0.5">Currency Code *</label>
              <input
                type="text"
                required
                maxLength={6}
                value={editingPreset.currencyCode}
                onChange={(e) =>
                  setEditingPreset({
                    ...editingPreset,
                    currencyCode: e.target.value.toUpperCase(),
                  })
                }
                placeholder="KES"
                className="w-full h-8 px-2.5 border border-slate-200 rounded font-mono uppercase"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-600 mb-0.5">Currency Symbol *</label>
              <input
                type="text"
                required
                value={editingPreset.currencySymbol}
                onChange={(e) =>
                  setEditingPreset({ ...editingPreset, currencySymbol: e.target.value })
                }
                placeholder="KSh"
                className="w-full h-8 px-2.5 border border-slate-200 rounded font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-600 mb-0.5">Locale</label>
              <input
                type="text"
                value={editingPreset.locale}
                onChange={(e) => setEditingPreset({ ...editingPreset, locale: e.target.value })}
                placeholder="en-KE"
                className="w-full h-8 px-2.5 border border-slate-200 rounded font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-600 mb-0.5">Decimals</label>
              <select
                value={String(editingPreset.currencyDecimals)}
                onChange={(e) =>
                  setEditingPreset({
                    ...editingPreset,
                    currencyDecimals: Number(e.target.value) === 0 ? 0 : 2,
                  })
                }
                className="w-full h-8 px-2 border border-slate-200 rounded bg-white"
              >
                <option value="0">0 (Whole units)</option>
                <option value="2">2 (Cents)</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-slate-600 mb-0.5">
                Tax Label &amp; Rate (%)
              </label>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={editingPreset.taxLabel}
                  onChange={(e) =>
                    setEditingPreset({ ...editingPreset, taxLabel: e.target.value })
                  }
                  placeholder="VAT"
                  className="w-24 h-8 px-2 border border-slate-200 rounded"
                />
                <input
                  type="number"
                  min="0"
                  max="30"
                  value={editingPreset.defaultTaxRate}
                  onChange={(e) =>
                    setEditingPreset({
                      ...editingPreset,
                      defaultTaxRate: Number(e.target.value) || 0,
                    })
                  }
                  className="flex-1 h-8 px-2 border border-slate-200 rounded font-mono tabular-nums"
                />
              </div>
            </div>
            <div>
              <label className="block text-[11px] text-slate-600 mb-0.5">Tax Pricing Mode</label>
              <select
                value={editingPreset.taxMode}
                onChange={(e) =>
                  setEditingPreset({
                    ...editingPreset,
                    taxMode: e.target.value === 'exclusive' ? 'exclusive' : 'inclusive',
                  })
                }
                className="w-full h-8 px-2 border border-slate-200 rounded bg-white"
              >
                <option value="inclusive">Tax Inclusive (Retail)</option>
                <option value="exclusive">Tax Exclusive (B2B)</option>
              </select>
            </div>
            <div className="col-span-2">
              <label className="block text-[11px] text-slate-600 mb-0.5">
                Default Payment Methods (comma separated)
              </label>
              <input
                type="text"
                value={editingPreset.paymentMethods}
                onChange={(e) =>
                  setEditingPreset({ ...editingPreset, paymentMethods: e.target.value })
                }
                placeholder="M-Pesa,Cash,Card,Bank"
                className="w-full h-8 px-2.5 border border-slate-200 rounded"
              />
            </div>
            <div className="col-span-2">
              <label className="block text-[11px] text-slate-600 mb-0.5">
                Mobile Money / Digital Wallet Label
              </label>
              <input
                type="text"
                value={editingPreset.mobileMoneyName}
                onChange={(e) =>
                  setEditingPreset({ ...editingPreset, mobileMoneyName: e.target.value })
                }
                placeholder="e.g. M-Pesa Till, UPI, Pix, PayNow"
                className="w-full h-8 px-2.5 border border-slate-200 rounded"
              />
            </div>

            <label className="col-span-2 inline-flex items-center gap-2 pt-1 text-[11px] text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={applyAfterPresetSave}
                onChange={(e) => setApplyAfterPresetSave(e.target.checked)}
              />
              <span>Apply this preset to active store currency &amp; tax settings now</span>
            </label>
          </div>

          <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-100 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditingPreset(null)}
              className="h-8 px-3 border border-slate-200 bg-white hover:bg-slate-100 rounded text-xs font-medium text-slate-700 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingPreset}
              className="h-8 px-3.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{savingPreset ? 'Saving...' : 'Save Preset'}</span>
            </button>
          </div>
        </form>
      </div>
    )}
    </>
  );
}
