import { relations } from 'drizzle-orm';
import {
  boolean,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  name: text('name'),
  roleTitle: text('role_title').default('Store Manager').notNull(),
  phone: text('phone').default('').notNull(),
  avatarUrl: text('avatar_url').default('').notNull(),
  passwordHash: text('password_hash').default('').notNull(),
  tokenVersion: integer('token_version').default(0).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const customers = pgTable('customers', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  phone: text('phone').default('').notNull(),
  email: text('email').default('').notNull(),
  company: text('company').default('').notNull(),
  notes: text('notes').default('').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const catalogItems = pgTable('catalog_items', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  sku: text('sku').notNull(),
  name: text('name').notNull(),
  category: text('category').notNull(), // Computers | Printers | Accessories | Services
  itemType: text('item_type').notNull(), // product | service
  unitCostCents: integer('unit_cost_cents').default(0).notNull(),
  priceCents: integer('price_cents').notNull(),
  stockQty: integer('stock_qty').default(0).notNull(),
  reorderLevel: integer('reorder_level').default(5).notNull(),
  barcode: text('barcode').default('').notNull(),
  barcodeFormat: text('barcode_format').default('CODE128').notNull(), // CODE128 | EAN13 | EAN8 | UPC | QR
  brand: text('brand').default('').notNull(),
  unit: text('unit').default('pcs').notNull(), // pcs | box | set | pack | meter | kg | hour | job
  supplier: text('supplier').default('').notNull(),
  locationBin: text('location_bin').default('').notNull(),
  warrantyDays: integer('warranty_days').default(90).notNull(),
  description: text('description').default('').notNull(),
  imageUrl: text('image_url').default('').notNull(),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const registerShifts = pgTable('register_shifts', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  openedBy: text('opened_by').default('Counter Staff').notNull(),
  openingFloatCents: integer('opening_float_cents').default(0).notNull(),
  expectedCashCents: integer('expected_cash_cents').default(0).notNull(),
  countedCashCents: integer('counted_cash_cents').default(0).notNull(),
  varianceCents: integer('variance_cents').default(0).notNull(),
  totalSalesCents: integer('total_sales_cents').default(0).notNull(),
  status: text('status').default('open').notNull(), // open | closed
  notes: text('notes').default('').notNull(),
  openedAt: timestamp('opened_at').defaultNow().notNull(),
  closedAt: timestamp('closed_at'),
});

export const sales = pgTable('sales', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  shiftId: integer('shift_id').references(() => registerShifts.id, {
    onDelete: 'set null',
  }),
  receiptNo: text('receipt_no').notNull(),
  customerId: integer('customer_id').references(() => customers.id, {
    onDelete: 'set null',
  }),
  customerName: text('customer_name').default('Walk-in Customer').notNull(),
  paymentMethod: text('payment_method').notNull(), // M-Pesa | Cash | Card | Bank | Split
  paymentReference: text('payment_reference').default('').notNull(),
  paymentSplits: text('payment_splits').default('').notNull(), // JSON array of {method, amountCents}
  status: text('status').default('completed').notNull(), // completed | voided
  subtotalCents: integer('subtotal_cents').notNull(),
  discountCents: integer('discount_cents').default(0).notNull(),
  taxCents: integer('tax_cents').default(0).notNull(),
  totalCents: integer('total_cents').notNull(),
  profitCents: integer('profit_cents').default(0).notNull(),
  notes: text('notes').default('').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const saleItems = pgTable('sale_items', {
  id: serial('id').primaryKey(),
  saleId: integer('sale_id')
    .references(() => sales.id, { onDelete: 'cascade' })
    .notNull(),
  catalogItemId: integer('catalog_item_id').references(() => catalogItems.id, {
    onDelete: 'set null',
  }),
  itemName: text('item_name').notNull(),
  sku: text('sku').notNull(),
  category: text('category').notNull(),
  itemType: text('item_type').notNull(),
  qty: integer('qty').notNull(),
  unitCostCents: integer('unit_cost_cents').default(0).notNull(),
  unitPriceCents: integer('unit_price_cents').notNull(),
  lineTotalCents: integer('line_total_cents').notNull(),
  serialNo: text('serial_no').default('').notNull(),
  warrantyDays: integer('warranty_days').default(0).notNull(),
});

export const serviceTickets = pgTable('service_tickets', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  ticketNo: text('ticket_no').notNull(),
  customerId: integer('customer_id').references(() => customers.id, {
    onDelete: 'set null',
  }),
  customerName: text('customer_name').notNull(),
  customerPhone: text('customer_phone').default('').notNull(),
  deviceType: text('device_type').notNull(), // Laptop | Desktop | Printer | Network | Other
  deviceModel: text('device_model').notNull(),
  serialNo: text('serial_no').default('').notNull(),
  issueSummary: text('issue_summary').notNull(),
  technician: text('technician').default('Bench Tech 1').notNull(),
  status: text('status').default('intake').notNull(), // intake | diagnosing | in_progress | waiting_parts | ready | completed
  priority: text('priority').default('normal').notNull(), // normal | urgent
  estimatedCents: integer('estimated_cents').default(0).notNull(),
  finalCents: integer('final_cents').default(0).notNull(),
  depositCents: integer('deposit_cents').default(0).notNull(),
  partsUsed: text('parts_used').default('').notNull(), // JSON array of {catalogItemId, sku, name, qty, priceCents}
  paidSaleId: integer('paid_sale_id').references(() => sales.id, {
    onDelete: 'set null',
  }),
  intakeDate: timestamp('intake_date').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const heldCarts = pgTable('held_carts', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  label: text('label').notNull(),
  customerId: integer('customer_id').references(() => customers.id, {
    onDelete: 'set null',
  }),
  customerName: text('customer_name').default('Walk-in Customer').notNull(),
  linesJson: text('lines_json').notNull(),
  notes: text('notes').default('').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const storeSettings = pgTable('store_settings', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  storeName: text('store_name').default('G-Maarts Computer Services').notNull(),
  tagline: text('tagline').default('Computers · Printers · Repairs & IT Solutions').notNull(),
  branchLocation: text('branch_location').default('Nairobi, Kenya').notNull(),
  streetAddress: text('street_address').default('').notNull(),
  storePhone: text('store_phone').default('+254 700 000 000').notNull(),
  storeEmail: text('store_email').default('sales@gmaarts.co.ke').notNull(),
  website: text('website').default('').notNull(),
  taxId: text('tax_id').default('P051948210K').notNull(),
  registrationNo: text('registration_no').default('').notNull(),
  vatNumber: text('vat_number').default('').notNull(),
  logoUrl: text('logo_url').default('').notNull(),
  showLogo: boolean('show_logo').default(true).notNull(),
  logoDocs: text('logo_docs')
    .default('thermal_receipt,a4_receipt,invoice,quotation,delivery_note,credit_note,job_card,summary_report')
    .notNull(),
  receiptFooter: text('receipt_footer')
    .default('Thank you for choosing G-Maarts Computer Services. Hardware warranty & service terms apply.')
    .notNull(),
  currencyCode: text('currency_code').default('KES').notNull(),
  currencySymbol: text('currency_symbol').default('KSh').notNull(),
  locale: text('locale').default('en-KE').notNull(),
  currencyDecimals: integer('currency_decimals').default(0).notNull(),
  taxLabel: text('tax_label').default('VAT').notNull(),
  taxMode: text('tax_mode').default('inclusive').notNull(), // inclusive | exclusive
  defaultTaxRate: integer('default_tax_rate').default(16).notNull(),
  paymentMethods: text('payment_methods').default('M-Pesa,Cash,Card,Bank').notNull(),
  mobileMoneyName: text('mobile_money_name').default('M-Pesa Till').notNull(),
  mobileMoneyAccount: text('mobile_money_account').default('849210').notNull(),
  bankName: text('bank_name').default('').notNull(),
  bankAccountName: text('bank_account_name').default('').notNull(),
  bankAccountNumber: text('bank_account_number').default('').notNull(),
  bankBranch: text('bank_branch').default('').notNull(),
  defaultWarrantyDays: integer('default_warranty_days').default(90).notNull(),
  skuPrefix: text('sku_prefix').default('GM-').notNull(),
  quoteValidityDays: integer('quote_validity_days').default(14).notNull(),
  invoiceDueDays: integer('invoice_due_days').default(14).notNull(),
  invoiceTerms: text('invoice_terms')
    .default('Payment due within agreed terms. Goods remain property of seller until paid in full.')
    .notNull(),
  quoteTerms: text('quote_terms')
    .default('Quotation valid for 14 days. Prices subject to stock availability.')
    .notNull(),
  deliveryTerms: text('delivery_terms')
    .default('Please inspect all items upon delivery. Claims must be noted before signing.')
    .notNull(),
  requireOpenShift: boolean('require_open_shift').default(false).notNull(),
  allowNegativeStock: boolean('allow_negative_stock').default(false).notNull(),
  defaultLowStockThreshold: integer('default_low_stock_threshold').default(5).notNull(),
  autoOpenReceiptModal: boolean('auto_open_receipt_modal').default(true).notNull(),
  showSignAndStamp: boolean('show_sign_and_stamp').default(true).notNull(),
  signStampDocs: text('sign_stamp_docs')
    .default('a4_receipt,invoice,quotation,delivery_note,credit_note,job_card,z_report,summary_report')
    .notNull(),
  stampLabel: text('stamp_label').default('OFFICIAL STAMP').notNull(),
  signatoryTitle: text('signatory_title').default('Authorized Signatory').notNull(),
  stampStyle: text('stamp_style').default('blank_box').notNull(), // blank_box | digital_seal
  stampSettingsJson: text('stamp_settings_json').default('{}').notNull(),
  regionPresetsJson: text('region_presets_json').default('[]').notNull(),
  barcodeSettingsJson: text('barcode_settings_json').default('{}').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const mpesaConfigs = pgTable('mpesa_configs', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  environment: text('environment').default('sandbox').notNull(), // sandbox | production
  transactionType: text('transaction_type').default('CustomerBuyGoodsOnline').notNull(), // CustomerBuyGoodsOnline | CustomerPayBillOnline
  autoDetectMode: text('auto_detect_mode').default('callback_and_poll').notNull(), // callback_and_poll | callback_only | c2b_auto_match
  autoCompleteSale: boolean('auto_complete_sale').default(true).notNull(),
  autoSmsReceipt: boolean('auto_sms_receipt').default(false).notNull(),
  allowReversals: boolean('allow_reversals').default(true).notNull(),
  callbackSecret: text('callback_secret').notNull(),
  customCallbackBaseUrl: text('custom_callback_base_url').default('').notNull(),

  // Sandbox Daraja Credentials
  sandboxShortcode: text('sandbox_shortcode').default('174379').notNull(),
  sandboxTillOrStore: text('sandbox_till_or_store').default('174379').notNull(),
  sandboxConsumerKey: text('sandbox_consumer_key').default('').notNull(),
  sandboxConsumerSecret: text('sandbox_consumer_secret').default('').notNull(),
  sandboxPasskey: text('sandbox_passkey').default('').notNull(),
  sandboxInitiatorName: text('sandbox_initiator_name').default('testapi').notNull(),
  sandboxInitiatorPassword: text('sandbox_initiator_password').default('').notNull(),

  // Production Daraja Credentials
  prodShortcode: text('prod_shortcode').default('').notNull(),
  prodTillOrStore: text('prod_till_or_store').default('').notNull(),
  prodConsumerKey: text('prod_consumer_key').default('').notNull(),
  prodConsumerSecret: text('prod_consumer_secret').default('').notNull(),
  prodPasskey: text('prod_passkey').default('').notNull(),
  prodInitiatorName: text('prod_initiator_name').default('').notNull(),
  prodInitiatorPassword: text('prod_initiator_password').default('').notNull(),

  // SMS Promotions, Receipt Alerts & Password Recovery OTP
  smsEnabled: boolean('sms_enabled').default(false).notNull(),
  smsOtpEnabled: boolean('sms_otp_enabled').default(false).notNull(),
  smsProvider: text('sms_provider').default('africastalking_sandbox').notNull(), // africastalking_sandbox | africastalking_live
  smsUsername: text('sms_username').default('sandbox').notNull(),
  smsApiKey: text('sms_api_key').default('').notNull(),
  smsSenderId: text('sms_sender_id').default('GMAARTS').notNull(),
  smsPromoTemplate: text('sms_promo_template')
    .default('Hello {name}, enjoy special hardware & servicing deals this week at {store}! Call {phone}.')
    .notNull(),
  smsAutoName: boolean('sms_auto_name').default(true).notNull(),

  // WhatsApp Business Promotions & Receipt Alerts
  whatsappEnabled: boolean('whatsapp_enabled').default(false).notNull(),
  autoWhatsappReceipt: boolean('auto_whatsapp_receipt').default(false).notNull(),
  whatsappProvider: text('whatsapp_provider').default('wa_link').notNull(), // wa_link | meta_cloud | twilio
  whatsappPhoneNumberId: text('whatsapp_phone_number_id').default('').notNull(),
  whatsappBusinessAccountId: text('whatsapp_business_account_id').default('').notNull(),
  whatsappAccountSid: text('whatsapp_account_sid').default('').notNull(),
  whatsappFromNumber: text('whatsapp_from_number').default('').notNull(),
  whatsappAccessToken: text('whatsapp_access_token').default('').notNull(),
  whatsappTemplateName: text('whatsapp_template_name').default('').notNull(),
  whatsappTemplateLang: text('whatsapp_template_lang').default('en_US').notNull(),
  whatsappPromoTemplate: text('whatsapp_promo_template')
    .default('Hello {first_name}, enjoy special deals this week at {store}! Reply here or call {phone} to order.')
    .notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const smtpConfigs = pgTable('smtp_configs', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  enabled: boolean('enabled').default(false).notNull(),
  otpEnabled: boolean('otp_enabled').default(true).notNull(),
  host: text('host').default('').notNull(),
  port: integer('port').default(587).notNull(),
  secure: boolean('secure').default(false).notNull(), // true for SSL/TLS (465), false for STARTTLS (587)
  username: text('username').default('').notNull(),
  password: text('password').default('').notNull(),
  fromEmail: text('from_email').default('').notNull(),
  fromName: text('from_name').default('').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const passwordResetTokens = pgTable('password_reset_tokens', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  channel: text('channel').notNull(), // smtp | sms
  destinationMasked: text('destination_masked').default('').notNull(),
  codeHash: text('code_hash').notNull(),
  attempts: integer('attempts').default(0).notNull(),
  expiresAt: timestamp('expires_at').notNull(),
  usedAt: timestamp('used_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const mpesaTransactions = pgTable('mpesa_transactions', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  saleId: integer('sale_id').references(() => sales.id, { onDelete: 'set null' }),
  environment: text('environment').default('sandbox').notNull(),
  txType: text('tx_type').default('stk_push').notNull(), // stk_push | c2b_paybill_till | reversal
  phoneNumber: text('phone_number').default('').notNull(),
  amountCents: integer('amount_cents').notNull(),
  accountRef: text('account_ref').default('').notNull(),
  checkoutRequestId: text('checkout_request_id').default('').notNull(),
  merchantRequestId: text('merchant_request_id').default('').notNull(),
  mpesaReceiptNo: text('mpesa_receipt_no').default('').notNull(),
  status: text('status').default('pending').notNull(), // pending | completed | failed | cancelled | reversed
  resultDesc: text('result_desc').default('').notNull(),
  rawPayload: text('raw_payload').default('').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const smsCampaigns = pgTable('sms_campaigns', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  channel: text('channel').default('sms').notNull(), // sms | whatsapp
  title: text('title').notNull(),
  message: text('message').notNull(),
  recipientCount: integer('recipient_count').default(0).notNull(),
  deliveredCount: integer('delivered_count').default(0).notNull(),
  provider: text('provider').default('africastalking_sandbox').notNull(),
  status: text('status').default('sent').notNull(), // sent | partial | failed
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const businessDocuments = pgTable('business_documents', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  docType: text('doc_type').notNull(), // quotation | invoice | delivery_note | credit_note
  docNo: text('doc_no').notNull(),
  status: text('status').default('draft').notNull(),
  customerId: integer('customer_id').references(() => customers.id, {
    onDelete: 'set null',
  }),
  customerName: text('customer_name').default('Walk-in Customer').notNull(),
  customerPhone: text('customer_phone').default('').notNull(),
  customerEmail: text('customer_email').default('').notNull(),
  customerCompany: text('customer_company').default('').notNull(),
  customerTaxId: text('customer_tax_id').default('').notNull(),
  relatedSaleId: integer('related_sale_id').references(() => sales.id, {
    onDelete: 'set null',
  }),
  parentDocId: integer('parent_doc_id'),
  referenceNo: text('reference_no').default('').notNull(),
  issueDate: timestamp('issue_date').defaultNow().notNull(),
  dueDate: timestamp('due_date'),
  taxRatePercent: integer('tax_rate_percent').default(16).notNull(),
  taxMode: text('tax_mode').default('inclusive').notNull(),
  subtotalCents: integer('subtotal_cents').default(0).notNull(),
  discountCents: integer('discount_cents').default(0).notNull(),
  taxCents: integer('tax_cents').default(0).notNull(),
  totalCents: integer('total_cents').default(0).notNull(),
  paidCents: integer('paid_cents').default(0).notNull(),
  paymentMethod: text('payment_method').default('').notNull(),
  paymentReference: text('payment_reference').default('').notNull(),
  notes: text('notes').default('').notNull(),
  terms: text('terms').default('').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const businessDocumentItems = pgTable('business_document_items', {
  id: serial('id').primaryKey(),
  documentId: integer('document_id')
    .references(() => businessDocuments.id, { onDelete: 'cascade' })
    .notNull(),
  catalogItemId: integer('catalog_item_id').references(() => catalogItems.id, {
    onDelete: 'set null',
  }),
  itemName: text('item_name').notNull(),
  sku: text('sku').default('').notNull(),
  description: text('description').default('').notNull(),
  qty: integer('qty').default(1).notNull(),
  unitPriceCents: integer('unit_price_cents').default(0).notNull(),
  lineTotalCents: integer('line_total_cents').default(0).notNull(),
  serialNo: text('serial_no').default('').notNull(),
  warrantyDays: integer('warranty_days').default(0).notNull(),
});

export const usersRelations = relations(users, ({ many, one }) => ({
  customers: many(customers),
  catalogItems: many(catalogItems),
  sales: many(sales),
  serviceTickets: many(serviceTickets),
  heldCarts: many(heldCarts),
  shifts: many(registerShifts),
  mpesaTransactions: many(mpesaTransactions),
  smsCampaigns: many(smsCampaigns),
  businessDocuments: many(businessDocuments),
  settings: one(storeSettings),
  mpesaConfig: one(mpesaConfigs),
  smtpConfig: one(smtpConfigs),
  passwordResetTokens: many(passwordResetTokens),
}));

export const salesRelations = relations(sales, ({ one, many }) => ({
  user: one(users, { fields: [sales.userId], references: [users.id] }),
  customer: one(customers, { fields: [sales.customerId], references: [customers.id] }),
  shift: one(registerShifts, { fields: [sales.shiftId], references: [registerShifts.id] }),
  items: many(saleItems),
}));

export const saleItemsRelations = relations(saleItems, ({ one }) => ({
  sale: one(sales, { fields: [saleItems.saleId], references: [sales.id] }),
  catalogItem: one(catalogItems, {
    fields: [saleItems.catalogItemId],
    references: [catalogItems.id],
  }),
}));

export const serviceTicketsRelations = relations(serviceTickets, ({ one }) => ({
  user: one(users, { fields: [serviceTickets.userId], references: [users.id] }),
  customer: one(customers, {
    fields: [serviceTickets.customerId],
    references: [customers.id],
  }),
}));

export const businessDocumentsRelations = relations(businessDocuments, ({ one, many }) => ({
  user: one(users, { fields: [businessDocuments.userId], references: [users.id] }),
  customer: one(customers, {
    fields: [businessDocuments.customerId],
    references: [customers.id],
  }),
  items: many(businessDocumentItems),
}));

export const businessDocumentItemsRelations = relations(businessDocumentItems, ({ one }) => ({
  document: one(businessDocuments, {
    fields: [businessDocumentItems.documentId],
    references: [businessDocuments.id],
  }),
}));
