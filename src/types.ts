export type TabKey =
  | 'pos'
  | 'service'
  | 'inventory'
  | 'customers'
  | 'documents'
  | 'analytics'
  | 'reports'
  | 'settings';

export interface UserProfile {
  id: number;
  uid: string;
  email: string;
  name: string;
  roleTitle: string;
  phone: string;
  avatarUrl: string;
  hasPassword: boolean;
  createdAt: string;
}

export interface StoreSettings {
  id: number;
  userId: number;
  storeName: string;
  tagline: string;
  branchLocation: string;
  streetAddress: string;
  storePhone: string;
  storeEmail: string;
  website: string;
  taxId: string;
  registrationNo: string;
  vatNumber: string;
  logoUrl: string;
  showLogo: boolean;
  logoDocs: string;
  receiptFooter: string;
  currencyCode: string;
  currencySymbol: string;
  locale: string;
  currencyDecimals: number;
  taxLabel: string;
  taxMode: 'inclusive' | 'exclusive' | string;
  defaultTaxRate: number;
  paymentMethods: string;
  mobileMoneyName: string;
  mobileMoneyAccount: string;
  bankName: string;
  bankAccountName: string;
  bankAccountNumber: string;
  bankBranch: string;
  defaultWarrantyDays: number;
  skuPrefix: string;
  quoteValidityDays: number;
  invoiceDueDays: number;
  invoiceTerms: string;
  quoteTerms: string;
  deliveryTerms: string;
  requireOpenShift: boolean;
  allowNegativeStock: boolean;
  defaultLowStockThreshold: number;
  autoOpenReceiptModal: boolean;
  showSignAndStamp: boolean;
  signStampDocs: string;
  stampLabel: string;
  signatoryTitle: string;
  stampStyle: 'blank_box' | 'digital_seal' | string;
  stampSettingsJson: string;
  regionPresetsJson: string;
  barcodeSettingsJson: string;
}

export type BarcodeFormat = 'CODE128' | 'EAN13' | 'EAN8' | 'UPC' | 'QR';
export type BarcodeLabelSize =
  | '50x25'
  | '40x30'
  | '58x40'
  | '70x35'
  | 'a4_3x10'
  | 'a4_3x8'
  | 'a4_3x7'
  | 'a4_4x11'
  | 'letter_3x10'
  | 'a4_24'
  | 'custom';
export type BarcodePaperType = 'thermal_roll' | 'a4' | 'letter';
export type BarcodeSheetOrientation = 'portrait' | 'landscape';
export type ReceiptCodeType = 'barcode' | 'qr' | 'both';
export type ReceiptQrPayloadMode = 'doc_no' | 'summary' | 'json';

export interface BarcodeSettings {
  enabled: boolean;
  defaultFormat: BarcodeFormat;
  internalPrefix: string;
  autoGenerateOnCreate: boolean;
  scannerEnabled: boolean;
  scannerDebounceMs: number;
  preferPhoneCamera: boolean;
  autoStartCameraOnMobile: boolean;
  continuousPosScan: boolean;
  beepOnScan: boolean;
  vibrateOnScan: boolean;
  autoLookupOnScan: boolean;

  // Label sticker & sheet grid settings
  labelSize: BarcodeLabelSize;
  labelPaper: BarcodePaperType;
  labelOrientation: BarcodeSheetOrientation;
  labelCols: number;
  labelRows: number;
  labelWidthMm: number;
  labelHeightMm: number;
  labelGapXMm: number;
  labelGapYMm: number;
  labelMarginXMm: number;
  labelMarginYMm: number;
  labelShowBorders: boolean;
  labelShowStoreName: boolean;
  labelShowPrice: boolean;
  labelShowSku: boolean;
  labelShowQr: boolean;
  labelShowWarranty: boolean;
  labelTypography?: {
    fontFamily: 'sans' | 'display' | 'mono';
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
  };

  // Thermal receipts & printable documents barcode / QR settings
  receiptShowCode: boolean;
  receiptCodeType: ReceiptCodeType;
  receiptCodeDocs: string;
  receiptQrPayload: ReceiptQrPayloadMode;
  receiptCodeLabel: string;
}

export interface RegionPreset {
  id: string;
  countryCode: string;
  countryName: string;
  currencyCode: string;
  currencySymbol: string;
  locale: string;
  currencyDecimals: number;
  taxLabel: string;
  taxMode: 'inclusive' | 'exclusive';
  defaultTaxRate: number;
  paymentMethods: string;
  mobileMoneyName: string;
  isCustom?: boolean;
  isEdited?: boolean;
}

export type PrintableDocKey =
  | 'thermal_receipt'
  | 'a4_receipt'
  | 'invoice'
  | 'quotation'
  | 'delivery_note'
  | 'credit_note'
  | 'job_card'
  | 'z_report'
  | 'summary_report';

export type ItemCategory = 'Computers' | 'Printers' | 'Accessories' | 'Services';
export type ItemType = 'product' | 'service';

export interface CatalogItem {
  id: number;
  userId: number;
  sku: string;
  name: string;
  category: ItemCategory | string;
  itemType: ItemType | string;
  unitCostCents: number;
  priceCents: number;
  stockQty: number;
  reorderLevel: number;
  barcode: string;
  barcodeFormat: BarcodeFormat | string;
  brand: string;
  unit: string;
  supplier: string;
  locationBin: string;
  warrantyDays: number;
  description: string;
  imageUrl: string;
  isActive: boolean;
  createdAt: string;
}

export interface Customer {
  id: number;
  userId: number;
  name: string;
  phone: string;
  email: string;
  company: string;
  notes: string;
  createdAt: string;
}

export interface SaleItem {
  id: number;
  saleId: number;
  catalogItemId: number | null;
  itemName: string;
  sku: string;
  category: string;
  itemType: string;
  qty: number;
  unitCostCents: number;
  unitPriceCents: number;
  lineTotalCents: number;
  serialNo: string;
  warrantyDays: number;
}

export interface Sale {
  id: number;
  userId: number;
  shiftId: number | null;
  receiptNo: string;
  customerId: number | null;
  customerName: string;
  paymentMethod: string;
  paymentReference: string;
  paymentSplits: string;
  status: 'completed' | 'voided' | string;
  subtotalCents: number;
  discountCents: number;
  taxCents: number;
  totalCents: number;
  profitCents: number;
  notes: string;
  createdAt: string;
  items: SaleItem[];
}

export type TicketStatus =
  | 'intake'
  | 'diagnosing'
  | 'in_progress'
  | 'waiting_parts'
  | 'ready'
  | 'completed';

export interface ServiceTicket {
  id: number;
  userId: number;
  ticketNo: string;
  customerId: number | null;
  customerName: string;
  customerPhone: string;
  deviceType: string;
  deviceModel: string;
  serialNo: string;
  issueSummary: string;
  technician: string;
  status: TicketStatus | string;
  priority: 'normal' | 'urgent' | string;
  estimatedCents: number;
  finalCents: number;
  depositCents: number;
  partsUsed: string;
  paidSaleId: number | null;
  intakeDate: string;
  updatedAt: string;
}

export interface HeldCart {
  id: number;
  userId: number;
  label: string;
  customerId: number | null;
  customerName: string;
  linesJson: string;
  notes: string;
  createdAt: string;
}

export interface RegisterShift {
  id: number;
  userId: number;
  openedBy: string;
  openingFloatCents: number;
  expectedCashCents: number;
  countedCashCents: number;
  varianceCents: number;
  totalSalesCents: number;
  status: 'open' | 'closed' | string;
  notes: string;
  openedAt: string;
  closedAt: string | null;
}

export interface OpenShiftSummary {
  cashSalesCents: number;
  nonCashSalesCents: number;
  txCount: number;
}

export interface AnalyticsSummary {
  totalRevenueCents: number;
  totalProfitCents: number;
  totalTaxCents: number;
  totalDiscountCents: number;
  orderCount: number;
  avgTicketCents: number;
  voidedCount: number;
  voidedCents: number;
  prevRevenueCents: number;
  prevProfitCents: number;
  prevOrderCount: number;
  lowStockCount: number;
  inventoryCostCents: number;
  inventoryRetailCents: number;
  totalUnitsInStock: number;
  activeTicketCount: number;
  readyTicketCount: number;
  unpaidInvoicesCount: number;
  unpaidInvoicesBalanceCents: number;
  openQuotesCount: number;
  openQuotesValueCents: number;
  mpesaCompletedCount: number;
  mpesaCompletedCents: number;
  mpesaReversedCount: number;
  dailySeries: Array<{
    date: string;
    revenueCents: number;
    profitCents: number;
    taxCents: number;
    orders: number;
  }>;
  categorySplit: Array<{
    category: string;
    revenueCents: number;
    profitCents: number;
    qty: number;
  }>;
  paymentSplit: Array<{
    method: string;
    totalCents: number;
    count: number;
  }>;
  topItems: Array<{
    name: string;
    sku: string;
    qty: number;
    revenueCents: number;
    profitCents: number;
  }>;
  lowStockItems: CatalogItem[];
}

export interface CartLine {
  key: string;
  catalogItemId?: number | null;
  ticketId?: number | null;
  name: string;
  sku: string;
  category: string;
  itemType: 'product' | 'service';
  unitPriceCents: number;
  unitCostCents: number;
  maxStock: number;
  qty: number;
  serialNo?: string;
  warrantyDays?: number;
}

export interface MpesaPublicConfig {
  id: number;
  environment: 'sandbox' | 'production' | string;
  transactionType: 'CustomerBuyGoodsOnline' | 'CustomerPayBillOnline' | string;
  autoDetectMode: 'callback_and_poll' | 'callback_only' | 'c2b_auto_match' | string;
  autoCompleteSale: boolean;
  autoSmsReceipt: boolean;
  allowReversals: boolean;
  customCallbackBaseUrl: string;
  stkCallbackUrl: string;
  c2bValidationUrl: string;
  c2bConfirmationUrl: string;
  reversalResultUrl: string;

  sandboxShortcode: string;
  sandboxTillOrStore: string;
  sandboxConsumerKeyMasked: string;
  hasSandboxConsumerKey: boolean;
  hasSandboxConsumerSecret: boolean;
  hasSandboxPasskey: boolean;
  sandboxInitiatorName: string;
  hasSandboxInitiatorPassword: boolean;

  prodShortcode: string;
  prodTillOrStore: string;
  prodConsumerKeyMasked: string;
  hasProdConsumerKey: boolean;
  hasProdConsumerSecret: boolean;
  hasProdPasskey: boolean;
  prodInitiatorName: string;
  hasProdInitiatorPassword: boolean;

  smsEnabled: boolean;
  smsOtpEnabled: boolean;
  smsProvider: 'africastalking_sandbox' | 'africastalking_live' | string;
  smsUsername: string;
  hasSmsApiKey: boolean;
  smsSenderId: string;
  smsPromoTemplate: string;
  smsAutoName: boolean;

  whatsappEnabled: boolean;
  autoWhatsappReceipt: boolean;
  whatsappProvider: 'wa_link' | 'meta_cloud' | 'twilio' | string;
  whatsappPhoneNumberId: string;
  whatsappBusinessAccountId: string;
  whatsappAccountSid: string;
  whatsappFromNumber: string;
  whatsappAccessTokenMasked: string;
  hasWhatsappAccessToken: boolean;
  whatsappTemplateName: string;
  whatsappTemplateLang: string;
  whatsappPromoTemplate: string;
}

export interface SmtpPublicConfig {
  id: number;
  enabled: boolean;
  otpEnabled: boolean;
  host: string;
  port: number;
  secure: boolean;
  username: string;
  hasPassword: boolean;
  fromEmail: string;
  fromName: string;
}

export interface SmtpConfigUpdatePayload {
  enabled?: boolean;
  otpEnabled?: boolean;
  host?: string;
  port?: number;
  secure?: boolean;
  username?: string;
  password?: string;
  fromEmail?: string;
  fromName?: string;
}

export interface MpesaConfigUpdatePayload {
  environment?: string;
  transactionType?: string;
  autoDetectMode?: string;
  autoCompleteSale?: boolean;
  autoSmsReceipt?: boolean;
  allowReversals?: boolean;
  customCallbackBaseUrl?: string;
  regenerateCallbackSecret?: boolean;

  sandboxShortcode?: string;
  sandboxTillOrStore?: string;
  sandboxConsumerKey?: string;
  sandboxConsumerSecret?: string;
  sandboxPasskey?: string;
  sandboxInitiatorName?: string;
  sandboxInitiatorPassword?: string;

  prodShortcode?: string;
  prodTillOrStore?: string;
  prodConsumerKey?: string;
  prodConsumerSecret?: string;
  prodPasskey?: string;
  prodInitiatorName?: string;
  prodInitiatorPassword?: string;

  smsEnabled?: boolean;
  smsOtpEnabled?: boolean;
  smsProvider?: string;
  smsUsername?: string;
  smsApiKey?: string;
  smsSenderId?: string;
  smsPromoTemplate?: string;
  smsAutoName?: boolean;

  whatsappEnabled?: boolean;
  autoWhatsappReceipt?: boolean;
  whatsappProvider?: string;
  whatsappPhoneNumberId?: string;
  whatsappBusinessAccountId?: string;
  whatsappAccountSid?: string;
  whatsappFromNumber?: string;
  whatsappAccessToken?: string;
  whatsappTemplateName?: string;
  whatsappTemplateLang?: string;
  whatsappPromoTemplate?: string;
}

export interface MpesaTransaction {
  id: number;
  userId: number;
  saleId: number | null;
  environment: string;
  txType: 'stk_push' | 'c2b_paybill_till' | 'reversal' | string;
  phoneNumber: string;
  amountCents: number;
  accountRef: string;
  checkoutRequestId: string;
  merchantRequestId: string;
  mpesaReceiptNo: string;
  status: 'pending' | 'completed' | 'failed' | 'cancelled' | 'reversed' | string;
  resultDesc: string;
  createdAt: string;
  updatedAt: string;
}

export interface SmsCampaign {
  id: number;
  userId: number;
  channel: 'sms' | 'whatsapp' | string;
  title: string;
  message: string;
  recipientCount: number;
  deliveredCount: number;
  provider: string;
  status: string;
  createdAt: string;
}

export type DocType = 'quotation' | 'invoice' | 'delivery_note' | 'credit_note';

export interface BusinessDocumentItem {
  id: number;
  documentId: number;
  catalogItemId: number | null;
  itemName: string;
  sku: string;
  description: string;
  qty: number;
  unitPriceCents: number;
  lineTotalCents: number;
  serialNo: string;
  warrantyDays: number;
}

export interface BusinessDocument {
  id: number;
  userId: number;
  docType: DocType | string;
  docNo: string;
  status: string;
  customerId: number | null;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  customerCompany: string;
  customerTaxId: string;
  relatedSaleId: number | null;
  parentDocId: number | null;
  referenceNo: string;
  issueDate: string;
  dueDate: string | null;
  taxRatePercent: number;
  taxMode: string;
  subtotalCents: number;
  discountCents: number;
  taxCents: number;
  totalCents: number;
  paidCents: number;
  paymentMethod: string;
  paymentReference: string;
  notes: string;
  terms: string;
  createdAt: string;
  updatedAt: string;
  items: BusinessDocumentItem[];
}
