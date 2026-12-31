import crypto from 'node:crypto';
import { and, desc, eq, gte, inArray, isNull, lt, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  businessDocumentItems,
  businessDocuments,
  catalogItems,
  customers,
  heldCarts,
  mpesaConfigs,
  mpesaTransactions,
  passwordResetTokens,
  registerShifts,
  saleItems,
  sales,
  serviceTickets,
  smsCampaigns,
  smtpConfigs,
  storeSettings,
  users,
} from './schema.ts';
import { maskSecretValue, validateCallbackBaseUrl } from '../lib/mpesa.ts';
import {
  generateOtpCode,
  hashOtpCode,
  hashPassword,
  maskEmail,
  maskPhone,
  validateEmailAddress,
  validateSmtpHost,
  validateSmtpPort,
  verifyOtpCodeHash,
} from '../lib/auth-security.ts';
import { sanitizeBarcodeSettingsJson } from '../lib/barcode.ts';
import { sanitizeDigitalSealSettingsJson } from '../lib/seal.ts';

export class DomainError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export async function getOrCreateUser(uid: string, email: string, name?: string) {
  try {
    const result = await db
      .insert(users)
      .values({ uid, email, name: name ?? null })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email,
          name: sql`COALESCE(NULLIF(${users.name}, ''), ${name ?? null})`,
        },
      })
      .returning();
    return result[0];
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function updateUserProfile(
  userId: number,
  input: {
    name?: string;
    roleTitle?: string;
    phone?: string;
    avatarUrl?: string;
  },
) {
  try {
    const patch: Record<string, unknown> = {};
    if (input.name !== undefined) {
      const cleanName = input.name.trim().slice(0, 80);
      if (!cleanName) {
        throw new DomainError('Display name is required.');
      }
      patch.name = cleanName;
    }
    if (input.roleTitle !== undefined) {
      patch.roleTitle = input.roleTitle.trim().slice(0, 60) || 'Store Manager';
    }
    if (input.phone !== undefined) {
      patch.phone = input.phone.trim().slice(0, 32);
    }
    if (input.avatarUrl !== undefined) {
      patch.avatarUrl = sanitizeLogoUrl(input.avatarUrl);
    }
    if (Object.keys(patch).length === 0) {
      const [existing] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
      return existing;
    }
    const [updated] = await db
      .update(users)
      .set(patch)
      .where(eq(users.id, userId))
      .returning();
    return updated;
  } catch (error) {
    if (error instanceof DomainError) throw error;
    console.error('updateUserProfile failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function getOrCreateStoreSettings(userId: number) {
  try {
    const existing = await db
      .select()
      .from(storeSettings)
      .where(eq(storeSettings.userId, userId))
      .limit(1);

    if (existing.length > 0) return existing[0];

    const [created] = await db
      .insert(storeSettings)
      .values({ userId })
      .onConflictDoUpdate({
        target: storeSettings.userId,
        set: { updatedAt: new Date() },
      })
      .returning();
    return created;
  } catch (error) {
    console.error('getOrCreateStoreSettings failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

const ALLOWED_PRINTABLE_DOCS = new Set([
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

function sanitizeLogoUrl(raw: string): string {
  const val = raw.trim();
  if (!val) return '';
  if (val.length > 600000) {
    throw new DomainError('Store logo image is too large (max ~450KB).');
  }
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(val)) {
    return val;
  }
  if (val.startsWith('/') && !val.startsWith('//')) {
    return val;
  }
  try {
    const parsed = new URL(val);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // invalid URL
  }
  throw new DomainError(
    'Logo must be a valid https:// image URL or a PNG/JPG/WebP image upload.',
  );
}

function sanitizeDocList(raw: string): string {
  return raw
    .split(',')
    .map((d) => d.trim())
    .filter((d) => ALLOWED_PRINTABLE_DOCS.has(d))
    .join(',');
}

function sanitizeRegionPresetsJson(raw: string): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw || '[]');
  } catch {
    throw new DomainError('Invalid region presets format.');
  }
  if (!Array.isArray(parsed)) {
    throw new DomainError('Region presets must be a list.');
  }
  const seen = new Set<string>();
  const sanitized = [];
  for (const entry of parsed.slice(0, 250)) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const id = String(obj.id ?? '').trim().slice(0, 40);
    const countryName = String(obj.countryName ?? '').trim().slice(0, 80);
    if (!id || !countryName || seen.has(id)) continue;
    seen.add(id);
    const paymentMethods = String(obj.paymentMethods ?? 'Card,Cash,Bank')
      .split(',')
      .map((m) => m.trim())
      .filter(Boolean)
      .join(',')
      .slice(0, 140);
    sanitized.push({
      id,
      countryCode:
        String(obj.countryCode ?? 'XX')
          .trim()
          .toUpperCase()
          .slice(0, 6) || 'XX',
      countryName,
      currencyCode:
        String(obj.currencyCode ?? 'USD')
          .trim()
          .toUpperCase()
          .slice(0, 6) || 'USD',
      currencySymbol: String(obj.currencySymbol ?? '$').trim().slice(0, 12) || '$',
      locale: String(obj.locale ?? 'en-US').trim().slice(0, 20) || 'en-US',
      currencyDecimals: Number(obj.currencyDecimals) === 0 ? 0 : 2,
      taxLabel: String(obj.taxLabel ?? 'VAT').trim().slice(0, 24) || 'VAT',
      taxMode: obj.taxMode === 'exclusive' ? 'exclusive' : 'inclusive',
      defaultTaxRate: Math.max(0, Math.min(30, Math.round(Number(obj.defaultTaxRate ?? 0) || 0))),
      paymentMethods: paymentMethods || 'Card,Cash,Bank',
      mobileMoneyName: String(obj.mobileMoneyName ?? 'Mobile Pay').trim().slice(0, 40) || 'Mobile Pay',
      isCustom: Boolean(obj.isCustom),
    });
  }
  return JSON.stringify(sanitized);
}

export async function updateStoreSettings(
  userId: number,
  input: Partial<{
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
    taxMode: string;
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
    stampStyle: string;
    stampSettingsJson: string;
    regionPresetsJson: string;
    barcodeSettingsJson: string;
  }>,
) {
  try {
    await getOrCreateStoreSettings(userId);
    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (input.storeName !== undefined) {
      patch.storeName = input.storeName.trim() || 'G-Maarts Computer Services';
    }
    if (input.tagline !== undefined) patch.tagline = input.tagline.trim().slice(0, 140);
    if (input.branchLocation !== undefined) patch.branchLocation = input.branchLocation.trim();
    if (input.streetAddress !== undefined) patch.streetAddress = input.streetAddress.trim();
    if (input.storePhone !== undefined) patch.storePhone = input.storePhone.trim();
    if (input.storeEmail !== undefined) patch.storeEmail = input.storeEmail.trim();
    if (input.website !== undefined) patch.website = input.website.trim();
    if (input.taxId !== undefined) patch.taxId = input.taxId.trim();
    if (input.registrationNo !== undefined) patch.registrationNo = input.registrationNo.trim();
    if (input.vatNumber !== undefined) patch.vatNumber = input.vatNumber.trim();
    if (input.logoUrl !== undefined) patch.logoUrl = sanitizeLogoUrl(input.logoUrl);
    if (input.showLogo !== undefined) patch.showLogo = Boolean(input.showLogo);
    if (input.logoDocs !== undefined) patch.logoDocs = sanitizeDocList(input.logoDocs);
    if (input.receiptFooter !== undefined) patch.receiptFooter = input.receiptFooter.trim();
    if (input.currencyCode !== undefined) {
      patch.currencyCode = input.currencyCode.trim().toUpperCase() || 'KES';
    }
    if (input.currencySymbol !== undefined) {
      patch.currencySymbol = input.currencySymbol.trim() || 'KSh';
    }
    if (input.locale !== undefined) patch.locale = input.locale.trim() || 'en-KE';
    if (input.currencyDecimals !== undefined) {
      patch.currencyDecimals = Math.max(0, Math.min(2, Math.round(input.currencyDecimals)));
    }
    if (input.taxLabel !== undefined) patch.taxLabel = input.taxLabel.trim() || 'VAT';
    if (input.taxMode !== undefined) {
      patch.taxMode = input.taxMode === 'exclusive' ? 'exclusive' : 'inclusive';
    }
    if (input.defaultTaxRate !== undefined) {
      patch.defaultTaxRate = Math.max(0, Math.min(30, Math.round(input.defaultTaxRate)));
    }
    if (input.paymentMethods !== undefined) {
      const cleaned = input.paymentMethods
        .split(',')
        .map((m) => m.trim())
        .filter(Boolean)
        .join(',');
      patch.paymentMethods = cleaned || 'M-Pesa,Cash,Card';
    }
    if (input.mobileMoneyName !== undefined) {
      patch.mobileMoneyName = input.mobileMoneyName.trim();
    }
    if (input.mobileMoneyAccount !== undefined) {
      patch.mobileMoneyAccount = input.mobileMoneyAccount.trim();
    }
    if (input.bankName !== undefined) patch.bankName = input.bankName.trim();
    if (input.bankAccountName !== undefined) patch.bankAccountName = input.bankAccountName.trim();
    if (input.bankAccountNumber !== undefined) patch.bankAccountNumber = input.bankAccountNumber.trim();
    if (input.bankBranch !== undefined) patch.bankBranch = input.bankBranch.trim();
    if (input.defaultWarrantyDays !== undefined) {
      patch.defaultWarrantyDays = Math.max(0, Math.min(1825, Math.round(input.defaultWarrantyDays)));
    }
    if (input.skuPrefix !== undefined) patch.skuPrefix = input.skuPrefix.trim() || 'GM-';
    if (input.quoteValidityDays !== undefined) {
      patch.quoteValidityDays = Math.max(1, Math.min(365, Math.round(input.quoteValidityDays)));
    }
    if (input.invoiceDueDays !== undefined) {
      patch.invoiceDueDays = Math.max(0, Math.min(365, Math.round(input.invoiceDueDays)));
    }
    if (input.invoiceTerms !== undefined) patch.invoiceTerms = input.invoiceTerms.trim();
    if (input.quoteTerms !== undefined) patch.quoteTerms = input.quoteTerms.trim();
    if (input.deliveryTerms !== undefined) patch.deliveryTerms = input.deliveryTerms.trim();
    if (input.requireOpenShift !== undefined) {
      patch.requireOpenShift = Boolean(input.requireOpenShift);
    }
    if (input.allowNegativeStock !== undefined) {
      patch.allowNegativeStock = Boolean(input.allowNegativeStock);
    }
    if (input.defaultLowStockThreshold !== undefined) {
      patch.defaultLowStockThreshold = Math.max(
        0,
        Math.min(500, Math.round(input.defaultLowStockThreshold)),
      );
    }
    if (input.autoOpenReceiptModal !== undefined) {
      patch.autoOpenReceiptModal = Boolean(input.autoOpenReceiptModal);
    }
    if (input.showSignAndStamp !== undefined) {
      patch.showSignAndStamp = Boolean(input.showSignAndStamp);
    }
    if (input.signStampDocs !== undefined) {
      patch.signStampDocs = sanitizeDocList(input.signStampDocs);
    }
    if (input.stampLabel !== undefined) {
      patch.stampLabel = input.stampLabel.trim().slice(0, 48) || 'OFFICIAL STAMP';
    }
    if (input.signatoryTitle !== undefined) {
      patch.signatoryTitle = input.signatoryTitle.trim().slice(0, 48) || 'Authorized Signatory';
    }
    if (input.stampStyle !== undefined) {
      patch.stampStyle = input.stampStyle === 'digital_seal' ? 'digital_seal' : 'blank_box';
    }
    if (input.stampSettingsJson !== undefined) {
      patch.stampSettingsJson = sanitizeDigitalSealSettingsJson(input.stampSettingsJson);
    }
    if (input.regionPresetsJson !== undefined) {
      patch.regionPresetsJson = sanitizeRegionPresetsJson(input.regionPresetsJson);
    }
    if (input.barcodeSettingsJson !== undefined) {
      patch.barcodeSettingsJson = sanitizeBarcodeSettingsJson(input.barcodeSettingsJson);
    }

    const [updated] = await db
      .update(storeSettings)
      .set(patch)
      .where(eq(storeSettings.userId, userId))
      .returning();
    return updated;
  } catch (error) {
    if (error instanceof DomainError) throw error;
    console.error('updateStoreSettings failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function seedStarterStoreIfEmpty(userId: number): Promise<void> {
  try {
    await getOrCreateStoreSettings(userId);

    const existing = await db
      .select({ id: catalogItems.id })
      .from(catalogItems)
      .where(eq(catalogItems.userId, userId))
      .limit(1);

    if (existing.length > 0) return;

    await db.transaction(async (tx) => {
      const check = await tx
        .select({ id: catalogItems.id })
        .from(catalogItems)
        .where(eq(catalogItems.userId, userId))
        .limit(1);
      if (check.length > 0) return;

      const insertedItems = await tx
        .insert(catalogItems)
        .values([
          {
            userId,
            sku: 'GM-CMP-101',
            name: 'HP ProBook 450 G10 Laptop (i7 / 16GB / 512GB)',
            category: 'Computers',
            itemType: 'product',
            unitCostCents: 6400000,
            priceCents: 7850000,
            stockQty: 9,
            reorderLevel: 3,
            imageUrl: '/src/assets/images/prod_laptop_pro_1797591364188.jpg',
          },
          {
            userId,
            sku: 'GM-CMP-102',
            name: 'G-Maarts WorkStation Tower + 27" IPS Monitor',
            category: 'Computers',
            itemType: 'product',
            unitCostCents: 8900000,
            priceCents: 11500000,
            stockQty: 4,
            reorderLevel: 2,
            imageUrl: '/src/assets/images/prod_desktop_tower_1797591363867.jpg',
          },
          {
            userId,
            sku: 'GM-CMP-103',
            name: 'Lenovo ThinkCentre Mini PC (Ryzen 5 / 16GB)',
            category: 'Computers',
            itemType: 'product',
            unitCostCents: 4200000,
            priceCents: 5450000,
            stockQty: 6,
            reorderLevel: 3,
            imageUrl: '/src/assets/images/prod_desktop_tower_1797591363867.jpg',
          },
          {
            userId,
            sku: 'GM-PRT-201',
            name: 'MonoLaser P10 Wireless Duplex Office Printer',
            category: 'Printers',
            itemType: 'product',
            unitCostCents: 1850000,
            priceCents: 2450000,
            stockQty: 7,
            reorderLevel: 3,
            imageUrl: '/src/assets/images/prod_printer_laser_1797591364501.jpg',
          },
          {
            userId,
            sku: 'GM-PRT-202',
            name: 'Epson EcoTank L3250 Color Multifunction Printer',
            category: 'Printers',
            itemType: 'product',
            unitCostCents: 2400000,
            priceCents: 3150000,
            stockQty: 2,
            reorderLevel: 3,
            imageUrl: '/src/assets/images/prod_printer_laser_1797591364501.jpg',
          },
          {
            userId,
            sku: 'GM-ACC-301',
            name: 'Wireless Mechanical Keyboard & Mouse Kit',
            category: 'Accessories',
            itemType: 'product',
            unitCostCents: 450000,
            priceCents: 750000,
            stockQty: 14,
            reorderLevel: 5,
            imageUrl: '/src/assets/images/prod_accessories_kit_1797591365409.jpg',
          },
          {
            userId,
            sku: 'GM-ACC-302',
            name: '7-in-1 Aluminum USB-C Hub (HDMI 4K / RJ45)',
            category: 'Accessories',
            itemType: 'product',
            unitCostCents: 220000,
            priceCents: 380000,
            stockQty: 19,
            reorderLevel: 6,
            imageUrl: '/src/assets/images/prod_accessories_kit_1797591365409.jpg',
          },
          {
            userId,
            sku: 'GM-ACC-303',
            name: 'High-Yield Black Laser Toner Cartridge (85A)',
            category: 'Accessories',
            itemType: 'product',
            unitCostCents: 260000,
            priceCents: 450000,
            stockQty: 3,
            reorderLevel: 5,
            imageUrl: '',
          },
          {
            userId,
            sku: 'GM-ACC-304',
            name: '1TB NVMe M.2 PCIe Gen4 SSD Upgrade Module',
            category: 'Accessories',
            itemType: 'product',
            unitCostCents: 720000,
            priceCents: 1050000,
            stockQty: 11,
            reorderLevel: 4,
            imageUrl: '',
          },
          {
            userId,
            sku: 'GM-SRV-401',
            name: 'Full PC Diagnostic & Malware Cleanup',
            category: 'Services',
            itemType: 'service',
            unitCostCents: 20000,
            priceCents: 150000,
            stockQty: 999,
            reorderLevel: 0,
            imageUrl: '/src/assets/images/service_repair_bench_1797591365136.jpg',
          },
          {
            userId,
            sku: 'GM-SRV-402',
            name: 'OS Reinstall + Driver & Data Backup Service',
            category: 'Services',
            itemType: 'service',
            unitCostCents: 30000,
            priceCents: 250000,
            stockQty: 999,
            reorderLevel: 0,
            imageUrl: '/src/assets/images/service_repair_bench_1797591365136.jpg',
          },
          {
            userId,
            sku: 'GM-SRV-403',
            name: 'Laser Printer Roller & Fuser Maintenance',
            category: 'Services',
            itemType: 'service',
            unitCostCents: 60000,
            priceCents: 300000,
            stockQty: 999,
            reorderLevel: 0,
            imageUrl: '/src/assets/images/service_repair_bench_1797591365136.jpg',
          },
        ])
        .returning();

      const insertedCustomers = await tx
        .insert(customers)
        .values([
          {
            userId,
            name: 'Brian Kamau',
            phone: '+254 722 418 902',
            email: 'bkamau@savannahlegal.co.ke',
            company: 'Savannah Legal Advocates',
            notes: 'Nairobi CBD office fleet maintenance',
          },
          {
            userId,
            name: 'Faith Wanjiku',
            phone: '+254 714 883 210',
            email: 'faith@kilimanistudio.co.ke',
            company: 'Kilimani Design Studio',
            notes: 'M-Pesa Paybill & email receipt preferred',
          },
          {
            userId,
            name: 'Dr. Peter Ochieng',
            phone: '+254 733 509 114',
            email: 'pochieng@westlandsclinic.org',
            company: 'Westlands Medical Centre',
            notes: 'Monthly printer toner & servicing account',
          },
          {
            userId,
            name: 'Grace Mutua',
            phone: '+254 701 334 892',
            email: 'grace.mutua@gmail.com',
            company: '',
            notes: 'Walk-in laptop & accessories buyer',
          },
        ])
        .returning();

      const [starterShift] = await tx
        .insert(registerShifts)
        .values({
          userId,
          openedBy: 'Front Counter',
          openingFloatCents: 500000, // KSh 5,000 drawer float
          status: 'open',
          notes: 'Active daily shift',
        })
        .returning();

      const now = Date.now();
      const daysAgo = (d: number, hour = 14) => {
        const dt = new Date(now - d * 86400000);
        dt.setHours(hour, 25, 0, 0);
        return dt;
      };

      const itemBySku = new Map(insertedItems.map((i) => [i.sku, i]));
      const sampleSalesSeed = [
        {
          days: 6,
          receiptNo: 'GM-2026-0091',
          customer: insertedCustomers[0],
          paymentMethod: 'Bank',
          paymentReference: 'EFT-884120',
          lines: [
            { sku: 'GM-CMP-101', qty: 1, serialNo: 'HP-5CD3491K09', warrantyDays: 365 },
            { sku: 'GM-ACC-301', qty: 1, serialNo: '', warrantyDays: 90 },
          ],
        },
        {
          days: 5,
          receiptNo: 'GM-2026-0092',
          customer: insertedCustomers[2],
          paymentMethod: 'M-Pesa',
          paymentReference: 'UB49K12P9Q',
          lines: [
            { sku: 'GM-PRT-201', qty: 1, serialNo: 'ML-P10-77210', warrantyDays: 365 },
            { sku: 'GM-ACC-303', qty: 2, serialNo: '', warrantyDays: 30 },
            { sku: 'GM-SRV-403', qty: 1, serialNo: '', warrantyDays: 30 },
          ],
        },
        {
          days: 4,
          receiptNo: 'GM-2026-0093',
          customer: insertedCustomers[1],
          paymentMethod: 'Card',
          paymentReference: 'VISA-4419',
          lines: [
            { sku: 'GM-CMP-102', qty: 1, serialNo: 'GM-WS-2026-04', warrantyDays: 365 },
            { sku: 'GM-ACC-302', qty: 2, serialNo: '', warrantyDays: 90 },
          ],
        },
        {
          days: 3,
          receiptNo: 'GM-2026-0094',
          customer: insertedCustomers[3],
          paymentMethod: 'M-Pesa',
          paymentReference: 'UB61M88W3A',
          lines: [
            { sku: 'GM-SRV-401', qty: 1, serialNo: '', warrantyDays: 30 },
            { sku: 'GM-ACC-304', qty: 1, serialNo: 'NVME-99412', warrantyDays: 180 },
          ],
        },
        {
          days: 2,
          receiptNo: 'GM-2026-0095',
          customer: insertedCustomers[0],
          paymentMethod: 'M-Pesa',
          paymentReference: 'UB72X41J0Z',
          lines: [
            { sku: 'GM-PRT-202', qty: 1, serialNo: 'EP-L3250-9811', warrantyDays: 365 },
            { sku: 'GM-SRV-402', qty: 1, serialNo: '', warrantyDays: 30 },
          ],
        },
        {
          days: 1,
          receiptNo: 'GM-2026-0096',
          customer: insertedCustomers[1],
          paymentMethod: 'Card',
          paymentReference: 'MC-8902',
          lines: [
            { sku: 'GM-CMP-103', qty: 1, serialNo: 'LN-TC-88321', warrantyDays: 365 },
            { sku: 'GM-ACC-301', qty: 1, serialNo: '', warrantyDays: 90 },
          ],
        },
        {
          days: 0,
          receiptNo: 'GM-2026-0097',
          customer: insertedCustomers[2],
          paymentMethod: 'Cash',
          paymentReference: '',
          lines: [
            { sku: 'GM-ACC-303', qty: 2, serialNo: '', warrantyDays: 30 },
            { sku: 'GM-SRV-401', qty: 1, serialNo: '', warrantyDays: 30 },
          ],
        },
      ];

      for (const s of sampleSalesSeed) {
        let total = 0;
        let cost = 0;
        const lineRows = s.lines.map((l) => {
          const item = itemBySku.get(l.sku)!;
          const lineTotal = item.priceCents * l.qty;
          total += lineTotal;
          cost += item.unitCostCents * l.qty;
          return {
            catalogItemId: item.id,
            itemName: item.name,
            sku: item.sku,
            category: item.category,
            itemType: item.itemType,
            qty: l.qty,
            unitCostCents: item.unitCostCents,
            unitPriceCents: item.priceCents,
            lineTotalCents: lineTotal,
            serialNo: l.serialNo,
            warrantyDays: l.warrantyDays,
          };
        });

        // Inclusive 16% VAT breakdown
        const taxable = Math.round(total / 1.16);
        const tax = total - taxable;
        const profit = taxable - cost;

        const [createdSale] = await tx
          .insert(sales)
          .values({
            userId,
            shiftId: s.days === 0 ? starterShift.id : null,
            receiptNo: s.receiptNo,
            customerId: s.customer.id,
            customerName: s.customer.name,
            paymentMethod: s.paymentMethod,
            paymentReference: s.paymentReference,
            status: 'completed',
            subtotalCents: total,
            discountCents: 0,
            taxCents: tax,
            totalCents: total,
            profitCents: profit,
            notes: 'Counter transaction',
            createdAt: daysAgo(s.days, 11 + (s.days % 5)),
          })
          .returning();

        await tx
          .insert(saleItems)
          .values(lineRows.map((row) => ({ ...row, saleId: createdSale.id })));
      }

      await tx.insert(serviceTickets).values([
        {
          userId,
          ticketNo: 'SRV-4018',
          customerId: insertedCustomers[0].id,
          customerName: insertedCustomers[0].name,
          customerPhone: insertedCustomers[0].phone,
          deviceType: 'Laptop',
          deviceModel: 'Dell Latitude 5540',
          serialNo: 'DL-994821A',
          issueSummary: 'Overheating under load & thermal paste replacement',
          technician: 'David Njoroge',
          status: 'in_progress',
          priority: 'urgent',
          estimatedCents: 350000,
          finalCents: 350000,
          depositCents: 100000,
          intakeDate: daysAgo(1, 9),
          updatedAt: daysAgo(0, 10),
        },
        {
          userId,
          ticketNo: 'SRV-4019',
          customerId: insertedCustomers[2].id,
          customerName: insertedCustomers[2].name,
          customerPhone: insertedCustomers[2].phone,
          deviceType: 'Printer',
          deviceModel: 'HP LaserJet Pro M404dn',
          serialNo: 'HP-404-8812',
          issueSummary: 'Paper jam at tray 2 pickup roller & fuser calibration',
          technician: 'Mercy Akinyi',
          status: 'ready',
          priority: 'normal',
          estimatedCents: 300000,
          finalCents: 300000,
          depositCents: 0,
          intakeDate: daysAgo(2, 14),
          updatedAt: daysAgo(0, 9),
        },
        {
          userId,
          ticketNo: 'SRV-4020',
          customerId: insertedCustomers[1].id,
          customerName: insertedCustomers[1].name,
          customerPhone: insertedCustomers[1].phone,
          deviceType: 'Desktop',
          deviceModel: 'Custom Studio Workstation',
          serialNo: 'GM-WS-2219',
          issueSummary: 'NVMe SSD cloning + Windows 11 Pro clean migration',
          technician: 'David Njoroge',
          status: 'diagnosing',
          priority: 'normal',
          estimatedCents: 450000,
          finalCents: 0,
          depositCents: 150000,
          intakeDate: daysAgo(1, 16),
          updatedAt: daysAgo(0, 11),
        },
        {
          userId,
          ticketNo: 'SRV-4021',
          customerId: insertedCustomers[3].id,
          customerName: insertedCustomers[3].name,
          customerPhone: insertedCustomers[3].phone,
          deviceType: 'Laptop',
          deviceModel: 'Lenovo ThinkPad T14',
          serialNo: 'PF-33910X',
          issueSummary: 'Broken USB-C charging port & battery health check',
          technician: 'Mercy Akinyi',
          status: 'waiting_parts',
          priority: 'urgent',
          estimatedCents: 650000,
          finalCents: 0,
          depositCents: 200000,
          intakeDate: daysAgo(3, 12),
          updatedAt: daysAgo(1, 15),
        },
        {
          userId,
          ticketNo: 'SRV-4022',
          customerId: null,
          customerName: 'Samuel Kiprop',
          customerPhone: '+254 720 812 304',
          deviceType: 'Printer',
          deviceModel: 'Epson EcoTank L3250',
          serialNo: 'EP-771204',
          issueSummary: 'Printhead deep flush & cyan nozzle alignment',
          technician: 'Bench Tech 1',
          status: 'intake',
          priority: 'normal',
          estimatedCents: 200000,
          finalCents: 0,
          depositCents: 0,
          intakeDate: daysAgo(0, 10),
          updatedAt: daysAgo(0, 10),
        },
      ]);
    });
  } catch (error) {
    console.error('Starter store seed failed:', error);
    throw new Error('Failed to initialize store workspace.', { cause: error });
  }
}

export async function getCatalogItems(userId: number) {
  try {
    return await db
      .select()
      .from(catalogItems)
      .where(and(eq(catalogItems.userId, userId), eq(catalogItems.isActive, true)))
      .orderBy(catalogItems.category, catalogItems.name);
  } catch (error) {
    console.error('getCatalogItems failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

const ALLOWED_BARCODE_FORMATS = new Set(['CODE128', 'EAN13', 'EAN8', 'UPC', 'QR']);

function sanitizeProductImageUrl(raw: string): string {
  const val = raw.trim();
  if (!val) return '';
  if (val.length > 650000) {
    throw new DomainError('Product image is too large (max ~480KB compressed).');
  }
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(val)) {
    return val;
  }
  if (val.startsWith('/') && !val.startsWith('//')) {
    return val;
  }
  try {
    const parsed = new URL(val);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // invalid URL
  }
  throw new DomainError(
    'Product image must be a valid https:// URL or a PNG/JPG/WebP photo upload.',
  );
}

function sanitizeBarcodeFormat(raw?: string): string {
  const upper = (raw ?? 'CODE128').trim().toUpperCase();
  return ALLOWED_BARCODE_FORMATS.has(upper) ? upper : 'CODE128';
}

export async function createCatalogItem(
  userId: number,
  input: {
    sku: string;
    name: string;
    category: string;
    itemType: string;
    unitCostCents: number;
    priceCents: number;
    stockQty: number;
    reorderLevel: number;
    barcode?: string;
    barcodeFormat?: string;
    brand?: string;
    unit?: string;
    supplier?: string;
    locationBin?: string;
    warrantyDays?: number;
    description?: string;
    imageUrl?: string;
  },
) {
  try {
    const [created] = await db
      .insert(catalogItems)
      .values({
        userId,
        sku: input.sku.trim().slice(0, 64),
        name: input.name.trim().slice(0, 140),
        category: input.category,
        itemType: input.itemType,
        unitCostCents: Math.max(0, Math.round(input.unitCostCents)),
        priceCents: Math.max(0, Math.round(input.priceCents)),
        stockQty: input.itemType === 'service' ? 999 : Math.max(0, Math.round(input.stockQty)),
        reorderLevel: input.itemType === 'service' ? 0 : Math.max(0, Math.round(input.reorderLevel)),
        barcode: (input.barcode ?? '').trim().slice(0, 80),
        barcodeFormat: sanitizeBarcodeFormat(input.barcodeFormat),
        brand: (input.brand ?? '').trim().slice(0, 60),
        unit: (input.unit ?? 'pcs').trim().slice(0, 24) || 'pcs',
        supplier: (input.supplier ?? '').trim().slice(0, 80),
        locationBin: (input.locationBin ?? '').trim().slice(0, 40),
        warrantyDays: Math.max(0, Math.min(1825, Math.round(input.warrantyDays ?? 90))),
        description: (input.description ?? '').trim().slice(0, 600),
        imageUrl: sanitizeProductImageUrl(input.imageUrl ?? ''),
      })
      .returning();
    return created;
  } catch (error) {
    if (error instanceof DomainError) throw error;
    console.error('createCatalogItem failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function updateCatalogItem(
  userId: number,
  itemId: number,
  input: Partial<{
    sku: string;
    name: string;
    category: string;
    itemType: string;
    unitCostCents: number;
    priceCents: number;
    stockQty: number;
    reorderLevel: number;
    barcode: string;
    barcodeFormat: string;
    brand: string;
    unit: string;
    supplier: string;
    locationBin: string;
    warrantyDays: number;
    description: string;
    imageUrl: string;
  }>,
) {
  try {
    const patch: Record<string, unknown> = {};
    if (input.sku !== undefined) patch.sku = input.sku.trim().slice(0, 64);
    if (input.name !== undefined) patch.name = input.name.trim().slice(0, 140);
    if (input.category !== undefined) patch.category = input.category;
    if (input.itemType !== undefined) patch.itemType = input.itemType;
    if (input.unitCostCents !== undefined)
      patch.unitCostCents = Math.max(0, Math.round(input.unitCostCents));
    if (input.priceCents !== undefined)
      patch.priceCents = Math.max(0, Math.round(input.priceCents));
    if (input.stockQty !== undefined)
      patch.stockQty = Math.max(0, Math.round(input.stockQty));
    if (input.reorderLevel !== undefined)
      patch.reorderLevel = Math.max(0, Math.round(input.reorderLevel));
    if (input.barcode !== undefined) patch.barcode = input.barcode.trim().slice(0, 80);
    if (input.barcodeFormat !== undefined)
      patch.barcodeFormat = sanitizeBarcodeFormat(input.barcodeFormat);
    if (input.brand !== undefined) patch.brand = input.brand.trim().slice(0, 60);
    if (input.unit !== undefined) patch.unit = input.unit.trim().slice(0, 24) || 'pcs';
    if (input.supplier !== undefined) patch.supplier = input.supplier.trim().slice(0, 80);
    if (input.locationBin !== undefined) patch.locationBin = input.locationBin.trim().slice(0, 40);
    if (input.warrantyDays !== undefined)
      patch.warrantyDays = Math.max(0, Math.min(1825, Math.round(input.warrantyDays)));
    if (input.description !== undefined) patch.description = input.description.trim().slice(0, 600);
    if (input.imageUrl !== undefined) patch.imageUrl = sanitizeProductImageUrl(input.imageUrl);

    const [updated] = await db
      .update(catalogItems)
      .set(patch)
      .where(and(eq(catalogItems.id, itemId), eq(catalogItems.userId, userId)))
      .returning();

    if (!updated) throw new DomainError('Item not found.', 404);
    return updated;
  } catch (error) {
    if (error instanceof DomainError) throw error;
    console.error('updateCatalogItem failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function bulkImportCatalogItems(
  userId: number,
  rows: Array<{
    sku: string;
    name: string;
    category?: string;
    itemType?: string;
    unitCostCents?: number;
    priceCents: number;
    stockQty?: number;
    reorderLevel?: number;
    barcode?: string;
    barcodeFormat?: string;
    brand?: string;
    unit?: string;
    supplier?: string;
    locationBin?: string;
    warrantyDays?: number;
    description?: string;
    imageUrl?: string;
  }>,
) {
  let createdCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;

  const existing = await getCatalogItems(userId);
  const bySku = new Map<string, (typeof existing)[number]>();
  for (const item of existing) {
    bySku.set(item.sku.toLowerCase(), item);
  }

  for (const row of rows.slice(0, 200)) {
    const sku = String(row.sku ?? '').trim();
    const name = String(row.name ?? '').trim();
    if (!sku || !name) {
      skippedCount += 1;
      continue;
    }
    const category = ['Computers', 'Printers', 'Accessories', 'Services'].includes(
      String(row.category ?? ''),
    )
      ? String(row.category)
      : 'Accessories';
    const itemType = String(row.itemType ?? '').toLowerCase() === 'service' ? 'service' : 'product';
    let safeImage = '';
    try {
      safeImage = sanitizeProductImageUrl(String(row.imageUrl ?? ''));
    } catch {
      safeImage = '';
    }

    const match = bySku.get(sku.toLowerCase());
    if (match) {
      await updateCatalogItem(userId, match.id, {
        name,
        category,
        itemType,
        unitCostCents: Number(row.unitCostCents ?? match.unitCostCents),
        priceCents: Number(row.priceCents ?? match.priceCents),
        stockQty: Number(row.stockQty ?? match.stockQty),
        reorderLevel: Number(row.reorderLevel ?? match.reorderLevel),
        barcode: row.barcode !== undefined ? String(row.barcode) : match.barcode,
        barcodeFormat:
          row.barcodeFormat !== undefined ? String(row.barcodeFormat) : match.barcodeFormat,
        brand: row.brand !== undefined ? String(row.brand) : match.brand,
        unit: row.unit !== undefined ? String(row.unit) : match.unit,
        supplier: row.supplier !== undefined ? String(row.supplier) : match.supplier,
        locationBin: row.locationBin !== undefined ? String(row.locationBin) : match.locationBin,
        warrantyDays:
          row.warrantyDays !== undefined ? Number(row.warrantyDays) : match.warrantyDays,
        description: row.description !== undefined ? String(row.description) : match.description,
        imageUrl: safeImage || match.imageUrl,
      });
      updatedCount += 1;
    } else {
      const created = await createCatalogItem(userId, {
        sku,
        name,
        category,
        itemType,
        unitCostCents: Number(row.unitCostCents ?? 0),
        priceCents: Number(row.priceCents ?? 0),
        stockQty: Number(row.stockQty ?? 0),
        reorderLevel: Number(row.reorderLevel ?? 5),
        barcode: String(row.barcode ?? ''),
        barcodeFormat: String(row.barcodeFormat ?? 'CODE128'),
        brand: String(row.brand ?? ''),
        unit: String(row.unit ?? 'pcs'),
        supplier: String(row.supplier ?? ''),
        locationBin: String(row.locationBin ?? ''),
        warrantyDays: Number(row.warrantyDays ?? 90),
        description: String(row.description ?? ''),
        imageUrl: safeImage,
      });
      bySku.set(sku.toLowerCase(), created);
      createdCount += 1;
    }
  }

  return { createdCount, updatedCount, skippedCount };
}

export async function archiveCatalogItem(userId: number, itemId: number) {
  try {
    const [updated] = await db
      .update(catalogItems)
      .set({ isActive: false })
      .where(and(eq(catalogItems.id, itemId), eq(catalogItems.userId, userId)))
      .returning();
    if (!updated) throw new DomainError('Item not found.', 404);
    return updated;
  } catch (error) {
    if (error instanceof DomainError) throw error;
    console.error('archiveCatalogItem failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function getCustomers(userId: number) {
  try {
    return await db
      .select()
      .from(customers)
      .where(eq(customers.userId, userId))
      .orderBy(customers.name);
  } catch (error) {
    console.error('getCustomers failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function createCustomer(
  userId: number,
  input: { name: string; phone?: string; email?: string; company?: string; notes?: string },
) {
  try {
    const [created] = await db
      .insert(customers)
      .values({
        userId,
        name: input.name.trim(),
        phone: (input.phone ?? '').trim(),
        email: (input.email ?? '').trim(),
        company: (input.company ?? '').trim(),
        notes: (input.notes ?? '').trim(),
      })
      .returning();
    return created;
  } catch (error) {
    console.error('createCustomer failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function updateCustomer(
  userId: number,
  customerId: number,
  input: Partial<{ name: string; phone: string; email: string; company: string; notes: string }>,
) {
  try {
    const patch: Record<string, unknown> = {};
    if (input.name !== undefined) patch.name = input.name.trim();
    if (input.phone !== undefined) patch.phone = input.phone.trim();
    if (input.email !== undefined) patch.email = input.email.trim();
    if (input.company !== undefined) patch.company = input.company.trim();
    if (input.notes !== undefined) patch.notes = input.notes.trim();

    const [updated] = await db
      .update(customers)
      .set(patch)
      .where(and(eq(customers.id, customerId), eq(customers.userId, userId)))
      .returning();

    if (!updated) throw new DomainError('Customer not found.', 404);
    return updated;
  } catch (error) {
    if (error instanceof DomainError) throw error;
    console.error('updateCustomer failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

function normalizePhoneTail(raw?: string): string {
  const digits = (raw ?? '').replace(/[^\d]/g, '');
  if (digits.length >= 9) return digits.slice(-9);
  return digits;
}

function isGenericCustomerName(name: string): boolean {
  const clean = name.trim().toLowerCase();
  return (
    !clean ||
    clean === 'walk-in customer' ||
    clean === 'walk-in' ||
    clean === 'walkin' ||
    clean === 'customer' ||
    clean === 'guest' ||
    clean === 'unknown'
  );
}

function isPlaceholderMpesaName(name: string): boolean {
  return /^m-?pesa\s+\d/i.test(name.trim());
}

export async function upsertCustomerAuto(
  userId: number,
  input: {
    customerId?: number | null;
    name?: string;
    phone?: string;
    email?: string;
    company?: string;
    notes?: string;
    sourceTag?: string;
  },
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  txDb: any = db,
): Promise<{ customerId: number | null; customerName: string; customer: typeof customers.$inferSelect | null }> {
  const cleanName = (input.name ?? '').trim();
  const cleanPhone = (input.phone ?? '').trim();
  const cleanEmail = (input.email ?? '').trim();
  const cleanCompany = (input.company ?? '').trim();
  const phoneTail = normalizePhoneTail(cleanPhone);

  const hasMeaningfulName = !isGenericCustomerName(cleanName);
  const hasPhone = phoneTail.length >= 9;
  const hasEmail = cleanEmail.includes('@');

  // Helper to enrich an existing customer record with any newly learned details
  const enrichExisting = async (existing: typeof customers.$inferSelect) => {
    const patch: Record<string, unknown> = {};
    if (
      hasMeaningfulName &&
      !isPlaceholderMpesaName(cleanName) &&
      (isGenericCustomerName(existing.name) || isPlaceholderMpesaName(existing.name))
    ) {
      patch.name = cleanName;
    }
    if (cleanPhone && !existing.phone.trim()) {
      patch.phone = cleanPhone;
    }
    if (cleanEmail && !existing.email.trim()) {
      patch.email = cleanEmail;
    }
    if (cleanCompany && !existing.company.trim()) {
      patch.company = cleanCompany;
    }
    if (Object.keys(patch).length > 0) {
      const [updated] = await txDb
        .update(customers)
        .set(patch)
        .where(and(eq(customers.id, existing.id), eq(customers.userId, userId)))
        .returning();
      return updated ?? existing;
    }
    return existing;
  };

  // 1. Explicit customerId provided
  if (input.customerId && Number.isInteger(input.customerId) && input.customerId > 0) {
    const [existing] = await txDb
      .select()
      .from(customers)
      .where(and(eq(customers.id, input.customerId), eq(customers.userId, userId)))
      .limit(1);
    if (existing) {
      const enriched = await enrichExisting(existing);
      return {
        customerId: enriched.id,
        customerName: enriched.name,
        customer: enriched,
      };
    }
  }

  // Nothing worth saving/matching
  if (!hasMeaningfulName && !hasPhone && !hasEmail) {
    return { customerId: null, customerName: cleanName || 'Walk-in Customer', customer: null };
  }

  // 2. Match existing customers for this store
  const allCusts: Array<typeof customers.$inferSelect> = await txDb
    .select()
    .from(customers)
    .where(eq(customers.userId, userId));

  let matched: typeof customers.$inferSelect | undefined;
  if (hasPhone) {
    matched = allCusts.find((c) => normalizePhoneTail(c.phone) === phoneTail);
  }
  if (!matched && hasEmail) {
    const emailLower = cleanEmail.toLowerCase();
    matched = allCusts.find((c) => c.email.trim().toLowerCase() === emailLower);
  }
  if (!matched && hasMeaningfulName && !isPlaceholderMpesaName(cleanName)) {
    const nameLower = cleanName.toLowerCase();
    matched = allCusts.find((c) => c.name.trim().toLowerCase() === nameLower);
  }

  if (matched) {
    const enriched = await enrichExisting(matched);
    return {
      customerId: enriched.id,
      customerName: enriched.name,
      customer: enriched,
    };
  }

  // 3. Auto-create new customer record
  const displayName = hasMeaningfulName
    ? cleanName
    : hasPhone
      ? `M-Pesa ${cleanPhone}`
      : cleanEmail.split('@')[0];

  const sourceNote = input.sourceTag
    ? `Auto-saved from ${input.sourceTag}`
    : 'Auto-saved customer record';

  const [created] = await txDb
    .insert(customers)
    .values({
      userId,
      name: displayName,
      phone: cleanPhone,
      email: cleanEmail,
      company: cleanCompany,
      notes: (input.notes ?? '').trim() || sourceNote,
    })
    .returning();

  return {
    customerId: created.id,
    customerName: created.name,
    customer: created,
  };
}

// Held Carts
export async function getHeldCarts(userId: number) {
  try {
    return await db
      .select()
      .from(heldCarts)
      .where(eq(heldCarts.userId, userId))
      .orderBy(desc(heldCarts.createdAt));
  } catch (error) {
    console.error('getHeldCarts failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function createHeldCart(
  userId: number,
  input: {
    label: string;
    customerId?: number | null;
    customerName?: string;
    linesJson: string;
    notes?: string;
  },
) {
  try {
    const [created] = await db
      .insert(heldCarts)
      .values({
        userId,
        label: input.label.trim() || 'Parked Sale',
        customerId: input.customerId ?? null,
        customerName: (input.customerName ?? 'Walk-in Customer').trim() || 'Walk-in Customer',
        linesJson: input.linesJson,
        notes: (input.notes ?? '').trim(),
      })
      .returning();
    return created;
  } catch (error) {
    console.error('createHeldCart failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function deleteHeldCart(userId: number, heldId: number) {
  try {
    await db
      .delete(heldCarts)
      .where(and(eq(heldCarts.id, heldId), eq(heldCarts.userId, userId)));
  } catch (error) {
    console.error('deleteHeldCart failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

// Register Shifts & Z-Reports
export async function getRegisterShifts(userId: number) {
  try {
    const shifts = await db
      .select()
      .from(registerShifts)
      .where(eq(registerShifts.userId, userId))
      .orderBy(desc(registerShifts.openedAt))
      .limit(20);

    const openShift = shifts.find((s) => s.status === 'open');
    let openSummary: { cashSalesCents: number; nonCashSalesCents: number; txCount: number } = {
      cashSalesCents: 0,
      nonCashSalesCents: 0,
      txCount: 0,
    };

    if (openShift) {
      const shiftSales = await db
        .select()
        .from(sales)
        .where(
          and(
            eq(sales.userId, userId),
            eq(sales.shiftId, openShift.id),
            eq(sales.status, 'completed'),
          ),
        );

      for (const s of shiftSales) {
        openSummary.txCount += 1;
        if (s.paymentMethod === 'Split' && s.paymentSplits) {
          try {
            const splits = JSON.parse(s.paymentSplits) as Array<{
              method: string;
              amountCents: number;
            }>;
            for (const sp of splits) {
              if (sp.method.toLowerCase() === 'cash') {
                openSummary.cashSalesCents += sp.amountCents;
              } else {
                openSummary.nonCashSalesCents += sp.amountCents;
              }
            }
          } catch {
            openSummary.nonCashSalesCents += s.totalCents;
          }
        } else if (s.paymentMethod.toLowerCase() === 'cash') {
          openSummary.cashSalesCents += s.totalCents;
        } else {
          openSummary.nonCashSalesCents += s.totalCents;
        }
      }
    }

    return { shifts, openSummary };
  } catch (error) {
    console.error('getRegisterShifts failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function openRegisterShift(
  userId: number,
  input: { openedBy?: string; openingFloatCents: number; notes?: string },
) {
  try {
    const existingOpen = await db
      .select()
      .from(registerShifts)
      .where(and(eq(registerShifts.userId, userId), eq(registerShifts.status, 'open')))
      .limit(1);

    if (existingOpen.length > 0) {
      throw new DomainError('A register shift is already open. Close it first.');
    }

    const [created] = await db
      .insert(registerShifts)
      .values({
        userId,
        openedBy: (input.openedBy ?? 'Counter Staff').trim() || 'Counter Staff',
        openingFloatCents: Math.max(0, Math.round(input.openingFloatCents)),
        status: 'open',
        notes: (input.notes ?? '').trim(),
      })
      .returning();
    return created;
  } catch (error) {
    if (error instanceof DomainError) throw error;
    console.error('openRegisterShift failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function closeRegisterShift(
  userId: number,
  shiftId: number,
  input: { countedCashCents: number; notes?: string },
) {
  try {
    const [shift] = await db
      .select()
      .from(registerShifts)
      .where(and(eq(registerShifts.id, shiftId), eq(registerShifts.userId, userId)))
      .limit(1);

    if (!shift) throw new DomainError('Register shift not found.', 404);
    if (shift.status === 'closed') throw new DomainError('Shift is already closed.');

    const shiftSales = await db
      .select()
      .from(sales)
      .where(
        and(
          eq(sales.userId, userId),
          eq(sales.shiftId, shift.id),
          eq(sales.status, 'completed'),
        ),
      );

    let cashSalesCents = 0;
    let totalSalesCents = 0;
    for (const s of shiftSales) {
      totalSalesCents += s.totalCents;
      if (s.paymentMethod === 'Split' && s.paymentSplits) {
        try {
          const splits = JSON.parse(s.paymentSplits) as Array<{
            method: string;
            amountCents: number;
          }>;
          for (const sp of splits) {
            if (sp.method.toLowerCase() === 'cash') {
              cashSalesCents += sp.amountCents;
            }
          }
        } catch {
          // ignore malformed split json
        }
      } else if (s.paymentMethod.toLowerCase() === 'cash') {
        cashSalesCents += s.totalCents;
      }
    }

    const expectedCashCents = shift.openingFloatCents + cashSalesCents;
    const countedCashCents = Math.max(0, Math.round(input.countedCashCents));
    const varianceCents = countedCashCents - expectedCashCents;

    const [closed] = await db
      .update(registerShifts)
      .set({
        expectedCashCents,
        countedCashCents,
        varianceCents,
        totalSalesCents,
        status: 'closed',
        notes: input.notes ? input.notes.trim() : shift.notes,
        closedAt: new Date(),
      })
      .where(eq(registerShifts.id, shift.id))
      .returning();

    return closed;
  } catch (error) {
    if (error instanceof DomainError) throw error;
    console.error('closeRegisterShift failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function getSalesWithItems(userId: number, limit = 100) {
  try {
    const saleRows = await db
      .select()
      .from(sales)
      .where(eq(sales.userId, userId))
      .orderBy(desc(sales.createdAt))
      .limit(limit);

    if (saleRows.length === 0) return [];

    const saleIds = saleRows.map((s) => s.id);
    const itemsRows = await db
      .select()
      .from(saleItems)
      .where(sql`${saleItems.saleId} = ANY(${sql.raw(`ARRAY[${saleIds.join(',')}]::int[]`)})`);

    const bySale = new Map<number, typeof itemsRows>();
    for (const item of itemsRows) {
      const list = bySale.get(item.saleId) ?? [];
      list.push(item);
      bySale.set(item.saleId, list);
    }

    return saleRows.map((s) => ({
      ...s,
      items: bySale.get(s.id) ?? [],
    }));
  } catch (error) {
    console.error('getSalesWithItems failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function createSaleCheckout(
  userId: number,
  input: {
    customerId?: number | null;
    customerName?: string;
    customerPhone?: string;
    paymentMethod: string;
    paymentReference?: string;
    paymentSplits?: Array<{ method: string; amountCents: number }>;
    discountCents?: number;
    taxRatePercent?: number;
    notes?: string;
    ticketId?: number | null;
    lines: Array<{
      catalogItemId?: number | null;
      customName?: string;
      customPriceCents?: number;
      serialNo?: string;
      warrantyDays?: number;
      qty: number;
    }>;
  },
) {
  try {
    if (!input.lines || input.lines.length === 0) {
      throw new DomainError('Cart is empty.');
    }

    const settings = await getOrCreateStoreSettings(userId);

    return await db.transaction(async (tx) => {
      const [activeShift] = await tx
        .select()
        .from(registerShifts)
        .where(and(eq(registerShifts.userId, userId), eq(registerShifts.status, 'open')))
        .limit(1);

      if (settings.requireOpenShift && !activeShift) {
        throw new DomainError(
          'An open register shift is required by store settings. Open a shift before checkout.',
        );
      }

      let subtotalCents = 0;
      let totalCostCents = 0;
      const preparedItems: Array<{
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
      }> = [];

      for (const line of input.lines) {
        const qty = Math.max(1, Math.round(line.qty));
        const serialNo = (line.serialNo ?? '').trim();
        const warrantyDays = Math.max(0, Math.round(line.warrantyDays ?? 0));

        if (line.catalogItemId) {
          const [item] = await tx
            .select()
            .from(catalogItems)
            .where(and(eq(catalogItems.id, line.catalogItemId), eq(catalogItems.userId, userId)))
            .limit(1);

          if (!item) {
            throw new DomainError('Catalog item not found.');
          }

          if (item.itemType === 'product') {
            if (!settings.allowNegativeStock && item.stockQty < qty) {
              throw new DomainError(
                `Insufficient stock for "${item.name}" (${item.stockQty} remaining).`,
              );
            }
            await tx
              .update(catalogItems)
              .set({ stockQty: item.stockQty - qty })
              .where(eq(catalogItems.id, item.id));
          }

          const lineTotal = item.priceCents * qty;
          subtotalCents += lineTotal;
          totalCostCents += item.unitCostCents * qty;
          preparedItems.push({
            catalogItemId: item.id,
            itemName: item.name,
            sku: item.sku,
            category: item.category,
            itemType: item.itemType,
            qty,
            unitCostCents: item.unitCostCents,
            unitPriceCents: item.priceCents,
            lineTotalCents: lineTotal,
            serialNo,
            warrantyDays,
          });
        } else if (line.customName && line.customPriceCents !== undefined) {
          const unitPrice = Math.max(0, Math.round(line.customPriceCents));
          const lineTotal = unitPrice * qty;
          subtotalCents += lineTotal;
          preparedItems.push({
            catalogItemId: null,
            itemName: line.customName.trim(),
            sku: `${settings.skuPrefix}SRV`,
            category: 'Services',
            itemType: 'service',
            qty,
            unitCostCents: 0,
            unitPriceCents: unitPrice,
            lineTotalCents: lineTotal,
            serialNo,
            warrantyDays,
          });
        } else {
          throw new DomainError('Invalid line item in checkout.');
        }
      }

      const discountCents = Math.min(
        subtotalCents,
        Math.max(0, Math.round(input.discountCents ?? 0)),
      );
      const netAfterDiscount = Math.max(0, subtotalCents - discountCents);
      const taxRate = Math.max(0, Math.min(30, input.taxRatePercent ?? settings.defaultTaxRate));

      let taxCents = 0;
      let totalCents = netAfterDiscount;
      let taxableBase = netAfterDiscount;

      if (settings.taxMode === 'inclusive') {
        totalCents = netAfterDiscount;
        taxableBase = Math.round(totalCents / (1 + taxRate / 100));
        taxCents = totalCents - taxableBase;
      } else {
        taxableBase = netAfterDiscount;
        taxCents = Math.round((taxableBase * taxRate) / 100);
        totalCents = taxableBase + taxCents;
      }

      const profitCents = taxableBase - totalCostCents;

      let splitsJson = '';
      if (input.paymentMethod === 'Split' && Array.isArray(input.paymentSplits)) {
        const cleanSplits = input.paymentSplits
          .filter((s) => s.amountCents > 0)
          .map((s) => ({ method: s.method, amountCents: Math.round(s.amountCents) }));
        const splitSum = cleanSplits.reduce((sum, s) => sum + s.amountCents, 0);
        if (splitSum !== totalCents) {
          throw new DomainError('Split payment amounts must equal the total due.');
        }
        splitsJson = JSON.stringify(cleanSplits);
      }

      const receiptNo = `${settings.skuPrefix}${new Date().getFullYear()}-${String(
        Math.floor(1000 + Math.random() * 9000),
      )}`;

      const autoCust = await upsertCustomerAuto(
        userId,
        {
          customerId: input.customerId ?? null,
          name: input.customerName,
          phone: input.customerPhone,
          sourceTag: input.paymentMethod === 'M-Pesa' ? 'M-Pesa POS Checkout' : 'POS Checkout',
        },
        tx,
      );

      const [sale] = await tx
        .insert(sales)
        .values({
          userId,
          shiftId: activeShift?.id ?? null,
          receiptNo,
          customerId: autoCust.customerId,
          customerName: autoCust.customerName,
          paymentMethod: input.paymentMethod || 'M-Pesa',
          paymentReference: (input.paymentReference ?? '').trim(),
          paymentSplits: splitsJson,
          status: 'completed',
          subtotalCents,
          discountCents,
          taxCents,
          totalCents,
          profitCents,
          notes: (input.notes ?? '').trim(),
        })
        .returning();

      const insertedLines = await tx
        .insert(saleItems)
        .values(preparedItems.map((p) => ({ ...p, saleId: sale.id })))
        .returning();

      if (input.ticketId) {
        await tx
          .update(serviceTickets)
          .set({
            status: 'completed',
            paidSaleId: sale.id,
            finalCents: totalCents,
            updatedAt: new Date(),
          })
          .where(and(eq(serviceTickets.id, input.ticketId), eq(serviceTickets.userId, userId)));
      }

      return { ...sale, items: insertedLines };
    });
  } catch (error) {
    if (error instanceof DomainError) throw error;
    console.error('createSaleCheckout failed:', error);
    throw new Error('Checkout failed. Please try again later.', { cause: error });
  }
}

export async function voidSale(userId: number, saleId: number) {
  try {
    return await db.transaction(async (tx) => {
      const [sale] = await tx
        .select()
        .from(sales)
        .where(and(eq(sales.id, saleId), eq(sales.userId, userId)))
        .limit(1);

      if (!sale) throw new DomainError('Receipt not found.', 404);
      if (sale.status === 'voided') throw new DomainError('Receipt is already voided.');

      const items = await tx
        .select()
        .from(saleItems)
        .where(eq(saleItems.saleId, sale.id));

      for (const item of items) {
        if (item.catalogItemId && item.itemType === 'product') {
          await tx
            .update(catalogItems)
            .set({
              stockQty: sql`${catalogItems.stockQty} + ${item.qty}`,
            })
            .where(
              and(eq(catalogItems.id, item.catalogItemId), eq(catalogItems.userId, userId)),
            );
        }
      }

      const [updated] = await tx
        .update(sales)
        .set({ status: 'voided' })
        .where(eq(sales.id, sale.id))
        .returning();

      return updated;
    });
  } catch (error) {
    if (error instanceof DomainError) throw error;
    console.error('voidSale failed:', error);
    throw new Error('Failed to void receipt.', { cause: error });
  }
}

export async function getServiceTickets(userId: number) {
  try {
    return await db
      .select()
      .from(serviceTickets)
      .where(eq(serviceTickets.userId, userId))
      .orderBy(desc(serviceTickets.updatedAt));
  } catch (error) {
    console.error('getServiceTickets failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function createServiceTicket(
  userId: number,
  input: {
    customerId?: number | null;
    customerName: string;
    customerPhone?: string;
    deviceType: string;
    deviceModel: string;
    serialNo?: string;
    issueSummary: string;
    technician?: string;
    priority?: string;
    estimatedCents?: number;
    depositCents?: number;
  },
) {
  try {
    const ticketNo = `SRV-${String(Math.floor(4100 + Math.random() * 5800))}`;
    const autoCust = await upsertCustomerAuto(userId, {
      customerId: input.customerId ?? null,
      name: input.customerName,
      phone: input.customerPhone,
      sourceTag: 'Service Intake',
    });
    const [created] = await db
      .insert(serviceTickets)
      .values({
        userId,
        ticketNo,
        customerId: autoCust.customerId,
        customerName: autoCust.customerName || input.customerName.trim(),
        customerPhone: (input.customerPhone ?? '').trim(),
        deviceType: input.deviceType,
        deviceModel: input.deviceModel.trim(),
        serialNo: (input.serialNo ?? '').trim(),
        issueSummary: input.issueSummary.trim(),
        technician: (input.technician ?? 'Bench Tech 1').trim(),
        status: 'intake',
        priority: input.priority === 'urgent' ? 'urgent' : 'normal',
        estimatedCents: Math.max(0, Math.round(input.estimatedCents ?? 0)),
        finalCents: Math.max(0, Math.round(input.estimatedCents ?? 0)),
        depositCents: Math.max(0, Math.round(input.depositCents ?? 0)),
      })
      .returning();
    return created;
  } catch (error) {
    console.error('createServiceTicket failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function updateServiceTicket(
  userId: number,
  ticketId: number,
  input: Partial<{
    status: string;
    technician: string;
    priority: string;
    estimatedCents: number;
    finalCents: number;
    depositCents: number;
    issueSummary: string;
  }>,
) {
  try {
    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (input.status !== undefined) patch.status = input.status;
    if (input.technician !== undefined) patch.technician = input.technician.trim();
    if (input.priority !== undefined) patch.priority = input.priority;
    if (input.estimatedCents !== undefined)
      patch.estimatedCents = Math.max(0, Math.round(input.estimatedCents));
    if (input.finalCents !== undefined)
      patch.finalCents = Math.max(0, Math.round(input.finalCents));
    if (input.depositCents !== undefined)
      patch.depositCents = Math.max(0, Math.round(input.depositCents));
    if (input.issueSummary !== undefined) patch.issueSummary = input.issueSummary.trim();

    const [updated] = await db
      .update(serviceTickets)
      .set(patch)
      .where(and(eq(serviceTickets.id, ticketId), eq(serviceTickets.userId, userId)))
      .returning();
    if (!updated) throw new DomainError('Service ticket not found.', 404);
    return updated;
  } catch (error) {
    if (error instanceof DomainError) throw error;
    console.error('updateServiceTicket failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function addPartToTicket(
  userId: number,
  ticketId: number,
  input: { catalogItemId: number; qty: number },
) {
  try {
    const qty = Math.max(1, Math.round(input.qty));
    return await db.transaction(async (tx) => {
      const [ticket] = await tx
        .select()
        .from(serviceTickets)
        .where(and(eq(serviceTickets.id, ticketId), eq(serviceTickets.userId, userId)))
        .limit(1);

      if (!ticket) throw new DomainError('Service ticket not found.', 404);

      const [item] = await tx
        .select()
        .from(catalogItems)
        .where(and(eq(catalogItems.id, input.catalogItemId), eq(catalogItems.userId, userId)))
        .limit(1);

      if (!item) throw new DomainError('Part not found in inventory.', 404);

      if (item.itemType === 'product') {
        if (item.stockQty < qty) {
          throw new DomainError(`Insufficient stock for "${item.name}".`);
        }
        await tx
          .update(catalogItems)
          .set({ stockQty: item.stockQty - qty })
          .where(eq(catalogItems.id, item.id));
      }

      let currentParts: Array<{
        catalogItemId: number;
        sku: string;
        name: string;
        qty: number;
        priceCents: number;
      }> = [];
      if (ticket.partsUsed) {
        try {
          currentParts = JSON.parse(ticket.partsUsed);
        } catch {
          currentParts = [];
        }
      }

      currentParts.push({
        catalogItemId: item.id,
        sku: item.sku,
        name: item.name,
        qty,
        priceCents: item.priceCents,
      });

      const addedCents = item.priceCents * qty;
      const baseCharge = ticket.finalCents > 0 ? ticket.finalCents : ticket.estimatedCents;

      const [updated] = await tx
        .update(serviceTickets)
        .set({
          partsUsed: JSON.stringify(currentParts),
          finalCents: baseCharge + addedCents,
          updatedAt: new Date(),
        })
        .where(eq(serviceTickets.id, ticket.id))
        .returning();

      return updated;
    });
  } catch (error) {
    if (error instanceof DomainError) throw error;
    console.error('addPartToTicket failed:', error);
    throw new Error('Failed to attach part to ticket.', { cause: error });
  }
}

export async function getDashboardAnalytics(userId: number, days = 7) {
  try {
    const safeDays = [1, 7, 30, 90].includes(days) ? days : 7;
    const nowMs = Date.now();
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const since =
      safeDays === 1 ? startOfToday : new Date(nowMs - (safeDays - 1) * 86400000);
    if (safeDays !== 1) since.setHours(0, 0, 0, 0);

    const windowMs = Math.max(86400000, nowMs - since.getTime());
    const prevSince = new Date(since.getTime() - windowMs);

    const [
      periodSalesAll,
      prevCompletedSales,
      inventory,
      tickets,
      docs,
      recentMpesa,
    ] = await Promise.all([
      db
        .select()
        .from(sales)
        .where(and(eq(sales.userId, userId), gte(sales.createdAt, since)))
        .orderBy(desc(sales.createdAt)),
      db
        .select()
        .from(sales)
        .where(
          and(
            eq(sales.userId, userId),
            eq(sales.status, 'completed'),
            gte(sales.createdAt, prevSince),
            lt(sales.createdAt, since),
          ),
        ),
      getCatalogItems(userId),
      getServiceTickets(userId),
      db
        .select()
        .from(businessDocuments)
        .where(eq(businessDocuments.userId, userId)),
      db
        .select()
        .from(mpesaTransactions)
        .where(and(eq(mpesaTransactions.userId, userId), gte(mpesaTransactions.createdAt, since))),
    ]);

    const recentSales = periodSalesAll.filter((s) => s.status === 'completed');
    const voidedSales = periodSalesAll.filter((s) => s.status === 'voided');

    const allSaleIds = recentSales.map((s) => s.id);
    const recentItems =
      allSaleIds.length > 0
        ? await db
            .select()
            .from(saleItems)
            .where(inArray(saleItems.saleId, allSaleIds))
        : [];

    const dailyMap = new Map<
      string,
      { date: string; revenueCents: number; profitCents: number; taxCents: number; orders: number }
    >();
    const bucketCount = safeDays;
    for (let i = bucketCount - 1; i >= 0; i--) {
      const dt = new Date(nowMs - i * 86400000);
      const key = dt.toISOString().slice(0, 10);
      dailyMap.set(key, { date: key, revenueCents: 0, profitCents: 0, taxCents: 0, orders: 0 });
    }

    let totalRevenueCents = 0;
    let totalProfitCents = 0;
    let totalTaxCents = 0;
    let totalDiscountCents = 0;
    const paymentTotals = new Map<string, { totalCents: number; count: number }>();

    for (const s of recentSales) {
      totalRevenueCents += s.totalCents;
      totalProfitCents += s.profitCents;
      totalTaxCents += s.taxCents;
      totalDiscountCents += s.discountCents;

      if (s.paymentMethod === 'Split' && s.paymentSplits) {
        try {
          const splits = JSON.parse(s.paymentSplits) as Array<{
            method: string;
            amountCents: number;
          }>;
          for (const sp of splits) {
            const cur = paymentTotals.get(sp.method) ?? { totalCents: 0, count: 0 };
            cur.totalCents += sp.amountCents;
            cur.count += 1;
            paymentTotals.set(sp.method, cur);
          }
        } catch {
          const cur = paymentTotals.get('Split') ?? { totalCents: 0, count: 0 };
          cur.totalCents += s.totalCents;
          cur.count += 1;
          paymentTotals.set('Split', cur);
        }
      } else {
        const cur = paymentTotals.get(s.paymentMethod) ?? { totalCents: 0, count: 0 };
        cur.totalCents += s.totalCents;
        cur.count += 1;
        paymentTotals.set(s.paymentMethod, cur);
      }

      const key = new Date(s.createdAt).toISOString().slice(0, 10);
      const bucket = dailyMap.get(key);
      if (bucket) {
        bucket.revenueCents += s.totalCents;
        bucket.profitCents += s.profitCents;
        bucket.taxCents += s.taxCents;
        bucket.orders += 1;
      }
    }

    const prevRevenueCents = prevCompletedSales.reduce((a, s) => a + s.totalCents, 0);
    const prevProfitCents = prevCompletedSales.reduce((a, s) => a + s.profitCents, 0);
    const prevOrderCount = prevCompletedSales.length;

    const categoryMap = new Map<
      string,
      { revenueCents: number; profitCents: number; qty: number }
    >();
    const topItemMap = new Map<
      string,
      { name: string; sku: string; qty: number; revenueCents: number; profitCents: number }
    >();
    for (const item of recentItems) {
      const lineProfit = item.lineTotalCents - item.unitCostCents * item.qty;
      const catCur = categoryMap.get(item.category) ?? { revenueCents: 0, profitCents: 0, qty: 0 };
      catCur.revenueCents += item.lineTotalCents;
      catCur.profitCents += lineProfit;
      catCur.qty += item.qty;
      categoryMap.set(item.category, catCur);

      const existing = topItemMap.get(item.sku) ?? {
        name: item.itemName,
        sku: item.sku,
        qty: 0,
        revenueCents: 0,
        profitCents: 0,
      };
      existing.qty += item.qty;
      existing.revenueCents += item.lineTotalCents;
      existing.profitCents += lineProfit;
      topItemMap.set(item.sku, existing);
    }

    const productItems = inventory.filter((i) => i.itemType === 'product');
    const lowStockItems = productItems.filter((i) => i.stockQty <= i.reorderLevel);
    const inventoryCostCents = productItems.reduce((a, i) => a + i.unitCostCents * i.stockQty, 0);
    const inventoryRetailCents = productItems.reduce((a, i) => a + i.priceCents * i.stockQty, 0);
    const totalUnitsInStock = productItems.reduce((a, i) => a + i.stockQty, 0);

    const activeTickets = tickets.filter((t) => t.status !== 'completed');
    const readyTickets = tickets.filter((t) => t.status === 'ready');

    const unpaidInvoices = docs.filter(
      (d) =>
        d.docType === 'invoice' &&
        d.status !== 'paid' &&
        d.status !== 'cancelled' &&
        d.totalCents > d.paidCents,
    );
    const unpaidInvoicesBalanceCents = unpaidInvoices.reduce(
      (a, d) => a + Math.max(0, d.totalCents - d.paidCents),
      0,
    );
    const openQuotes = docs.filter(
      (d) => d.docType === 'quotation' && ['draft', 'sent', 'accepted'].includes(d.status),
    );
    const openQuotesValueCents = openQuotes.reduce((a, d) => a + d.totalCents, 0);

    const mpesaCompleted = recentMpesa.filter(
      (m) => m.status === 'completed' && m.txType !== 'reversal',
    );
    const mpesaReversed = recentMpesa.filter(
      (m) => m.status === 'reversed' || m.txType === 'reversal',
    );

    return {
      totalRevenueCents,
      totalProfitCents,
      totalTaxCents,
      totalDiscountCents,
      orderCount: recentSales.length,
      avgTicketCents: recentSales.length > 0 ? Math.round(totalRevenueCents / recentSales.length) : 0,
      voidedCount: voidedSales.length,
      voidedCents: voidedSales.reduce((a, s) => a + s.totalCents, 0),
      prevRevenueCents,
      prevProfitCents,
      prevOrderCount,
      lowStockCount: lowStockItems.length,
      inventoryCostCents,
      inventoryRetailCents,
      totalUnitsInStock,
      activeTicketCount: activeTickets.length,
      readyTicketCount: readyTickets.length,
      unpaidInvoicesCount: unpaidInvoices.length,
      unpaidInvoicesBalanceCents,
      openQuotesCount: openQuotes.length,
      openQuotesValueCents,
      mpesaCompletedCount: mpesaCompleted.length,
      mpesaCompletedCents: mpesaCompleted.reduce((a, m) => a + m.amountCents, 0),
      mpesaReversedCount: mpesaReversed.length,
      dailySeries: Array.from(dailyMap.values()),
      categorySplit: Array.from(categoryMap.entries()).map(([category, vals]) => ({
        category,
        revenueCents: vals.revenueCents,
        profitCents: vals.profitCents,
        qty: vals.qty,
      })),
      paymentSplit: Array.from(paymentTotals.entries()).map(([method, vals]) => ({
        method,
        totalCents: vals.totalCents,
        count: vals.count,
      })),
      topItems: Array.from(topItemMap.values())
        .sort((a, b) => b.revenueCents - a.revenueCents)
        .slice(0, 6),
      lowStockItems: lowStockItems.slice(0, 6),
    };
  } catch (error) {
    console.error('getDashboardAnalytics failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

// --- M-Pesa Daraja Configuration, Transactions & SMS Campaigns ---

export async function getOrCreateMpesaConfig(userId: number) {
  try {
    const existing = await db
      .select()
      .from(mpesaConfigs)
      .where(eq(mpesaConfigs.userId, userId))
      .limit(1);

    if (existing.length > 0) return existing[0];

    const callbackSecret = crypto.randomBytes(24).toString('hex');
    const [created] = await db
      .insert(mpesaConfigs)
      .values({ userId, callbackSecret })
      .onConflictDoUpdate({
        target: mpesaConfigs.userId,
        set: { updatedAt: new Date() },
      })
      .returning();
    return created;
  } catch (error) {
    console.error('getOrCreateMpesaConfig failed:', error);
    throw new Error('Failed to load M-Pesa configuration.', { cause: error });
  }
}

export function resolveActiveDarajaCreds(cfg: typeof mpesaConfigs.$inferSelect) {
  const isProd = cfg.environment === 'production';
  return {
    environment: isProd ? ('production' as const) : ('sandbox' as const),
    shortcode: isProd
      ? cfg.prodShortcode || process.env.MPESA_PROD_SHORTCODE || ''
      : cfg.sandboxShortcode || process.env.MPESA_SANDBOX_SHORTCODE || '174379',
    tillOrStore: isProd
      ? cfg.prodTillOrStore || cfg.prodShortcode || process.env.MPESA_PROD_TILL || ''
      : cfg.sandboxTillOrStore || cfg.sandboxShortcode || '174379',
    consumerKey: isProd
      ? cfg.prodConsumerKey || process.env.MPESA_PROD_CONSUMER_KEY || ''
      : cfg.sandboxConsumerKey || process.env.MPESA_SANDBOX_CONSUMER_KEY || '',
    consumerSecret: isProd
      ? cfg.prodConsumerSecret || process.env.MPESA_PROD_CONSUMER_SECRET || ''
      : cfg.sandboxConsumerSecret || process.env.MPESA_SANDBOX_CONSUMER_SECRET || '',
    passkey: isProd
      ? cfg.prodPasskey || process.env.MPESA_PROD_PASSKEY || ''
      : cfg.sandboxPasskey || process.env.MPESA_SANDBOX_PASSKEY || '',
    initiatorName: isProd
      ? cfg.prodInitiatorName || process.env.MPESA_PROD_INITIATOR_NAME || ''
      : cfg.sandboxInitiatorName || process.env.MPESA_SANDBOX_INITIATOR_NAME || 'testapi',
    initiatorPassword: isProd
      ? cfg.prodInitiatorPassword || process.env.MPESA_PROD_INITIATOR_PASSWORD || ''
      : cfg.sandboxInitiatorPassword || process.env.MPESA_SANDBOX_INITIATOR_PASSWORD || '',
  };
}

export function toPublicMpesaConfig(
  cfg: typeof mpesaConfigs.$inferSelect,
  appBaseUrl: string,
) {
  const effectiveBase = (cfg.customCallbackBaseUrl || appBaseUrl || '').replace(/\/+$/, '');
  return {
    id: cfg.id,
    environment: cfg.environment,
    transactionType: cfg.transactionType,
    autoDetectMode: cfg.autoDetectMode,
    autoCompleteSale: cfg.autoCompleteSale,
    autoSmsReceipt: cfg.autoSmsReceipt,
    allowReversals: cfg.allowReversals,
    customCallbackBaseUrl: cfg.customCallbackBaseUrl,
    stkCallbackUrl: `${effectiveBase}/api/mpesa/callback/${cfg.callbackSecret}`,
    c2bValidationUrl: `${effectiveBase}/api/mpesa/c2b/validate/${cfg.callbackSecret}`,
    c2bConfirmationUrl: `${effectiveBase}/api/mpesa/c2b/confirm/${cfg.callbackSecret}`,
    reversalResultUrl: `${effectiveBase}/api/mpesa/reversal/result/${cfg.callbackSecret}`,

    sandboxShortcode: cfg.sandboxShortcode,
    sandboxTillOrStore: cfg.sandboxTillOrStore,
    sandboxConsumerKeyMasked: maskSecretValue(cfg.sandboxConsumerKey),
    hasSandboxConsumerKey: Boolean(cfg.sandboxConsumerKey || process.env.MPESA_SANDBOX_CONSUMER_KEY),
    hasSandboxConsumerSecret: Boolean(
      cfg.sandboxConsumerSecret || process.env.MPESA_SANDBOX_CONSUMER_SECRET,
    ),
    hasSandboxPasskey: Boolean(cfg.sandboxPasskey || process.env.MPESA_SANDBOX_PASSKEY),
    sandboxInitiatorName: cfg.sandboxInitiatorName,
    hasSandboxInitiatorPassword: Boolean(
      cfg.sandboxInitiatorPassword || process.env.MPESA_SANDBOX_INITIATOR_PASSWORD,
    ),

    prodShortcode: cfg.prodShortcode,
    prodTillOrStore: cfg.prodTillOrStore,
    prodConsumerKeyMasked: maskSecretValue(cfg.prodConsumerKey),
    hasProdConsumerKey: Boolean(cfg.prodConsumerKey || process.env.MPESA_PROD_CONSUMER_KEY),
    hasProdConsumerSecret: Boolean(
      cfg.prodConsumerSecret || process.env.MPESA_PROD_CONSUMER_SECRET,
    ),
    hasProdPasskey: Boolean(cfg.prodPasskey || process.env.MPESA_PROD_PASSKEY),
    prodInitiatorName: cfg.prodInitiatorName,
    hasProdInitiatorPassword: Boolean(
      cfg.prodInitiatorPassword || process.env.MPESA_PROD_INITIATOR_PASSWORD,
    ),

    smsEnabled: cfg.smsEnabled,
    smsOtpEnabled: cfg.smsOtpEnabled,
    smsProvider: cfg.smsProvider,
    smsUsername: cfg.smsUsername,
    hasSmsApiKey: Boolean(cfg.smsApiKey || process.env.SMS_API_KEY),
    smsSenderId: cfg.smsSenderId,
    smsPromoTemplate: cfg.smsPromoTemplate,
    smsAutoName: cfg.smsAutoName,

    whatsappEnabled: cfg.whatsappEnabled,
    autoWhatsappReceipt: cfg.autoWhatsappReceipt,
    whatsappProvider: cfg.whatsappProvider,
    whatsappPhoneNumberId: cfg.whatsappPhoneNumberId,
    whatsappBusinessAccountId: cfg.whatsappBusinessAccountId,
    whatsappAccountSid: cfg.whatsappAccountSid,
    whatsappFromNumber: cfg.whatsappFromNumber,
    whatsappAccessTokenMasked: maskSecretValue(cfg.whatsappAccessToken),
    hasWhatsappAccessToken: Boolean(
      cfg.whatsappAccessToken || process.env.WHATSAPP_ACCESS_TOKEN,
    ),
    whatsappTemplateName: cfg.whatsappTemplateName,
    whatsappTemplateLang: cfg.whatsappTemplateLang,
    whatsappPromoTemplate: cfg.whatsappPromoTemplate,
  };
}

export async function updateMpesaConfig(
  userId: number,
  input: Partial<{
    environment: string;
    transactionType: string;
    autoDetectMode: string;
    autoCompleteSale: boolean;
    autoSmsReceipt: boolean;
    allowReversals: boolean;
    customCallbackBaseUrl: string;
    regenerateCallbackSecret: boolean;

    sandboxShortcode: string;
    sandboxTillOrStore: string;
    sandboxConsumerKey: string;
    sandboxConsumerSecret: string;
    sandboxPasskey: string;
    sandboxInitiatorName: string;
    sandboxInitiatorPassword: string;

    prodShortcode: string;
    prodTillOrStore: string;
    prodConsumerKey: string;
    prodConsumerSecret: string;
    prodPasskey: string;
    prodInitiatorName: string;
    prodInitiatorPassword: string;

    smsEnabled: boolean;
    smsOtpEnabled: boolean;
    smsProvider: string;
    smsUsername: string;
    smsApiKey: string;
    smsSenderId: string;
    smsPromoTemplate: string;
    smsAutoName: boolean;

    whatsappEnabled: boolean;
    autoWhatsappReceipt: boolean;
    whatsappProvider: string;
    whatsappPhoneNumberId: string;
    whatsappBusinessAccountId: string;
    whatsappAccountSid: string;
    whatsappFromNumber: string;
    whatsappAccessToken: string;
    whatsappTemplateName: string;
    whatsappTemplateLang: string;
    whatsappPromoTemplate: string;
  }>,
) {
  try {
    await getOrCreateMpesaConfig(userId);
    const patch: Record<string, unknown> = { updatedAt: new Date() };

    if (input.environment !== undefined) {
      patch.environment = input.environment === 'production' ? 'production' : 'sandbox';
    }
    if (input.transactionType !== undefined) {
      patch.transactionType =
        input.transactionType === 'CustomerPayBillOnline'
          ? 'CustomerPayBillOnline'
          : 'CustomerBuyGoodsOnline';
    }
    if (input.autoDetectMode !== undefined) {
      patch.autoDetectMode = ['callback_and_poll', 'callback_only', 'c2b_auto_match'].includes(
        input.autoDetectMode,
      )
        ? input.autoDetectMode
        : 'callback_and_poll';
    }
    if (input.autoCompleteSale !== undefined) {
      patch.autoCompleteSale = Boolean(input.autoCompleteSale);
    }
    if (input.autoSmsReceipt !== undefined) {
      patch.autoSmsReceipt = Boolean(input.autoSmsReceipt);
    }
    if (input.allowReversals !== undefined) {
      patch.allowReversals = Boolean(input.allowReversals);
    }
    if (input.customCallbackBaseUrl !== undefined) {
      try {
        patch.customCallbackBaseUrl = validateCallbackBaseUrl(input.customCallbackBaseUrl);
      } catch (err) {
        throw new DomainError(err instanceof Error ? err.message : 'Invalid callback URL.');
      }
    }
    if (input.regenerateCallbackSecret) {
      patch.callbackSecret = crypto.randomBytes(24).toString('hex');
    }

    // Sandbox non-secret + write-only secret fields (only overwrite secrets if non-empty)
    if (input.sandboxShortcode !== undefined) patch.sandboxShortcode = input.sandboxShortcode.trim();
    if (input.sandboxTillOrStore !== undefined)
      patch.sandboxTillOrStore = input.sandboxTillOrStore.trim();
    if (input.sandboxConsumerKey && input.sandboxConsumerKey.trim())
      patch.sandboxConsumerKey = input.sandboxConsumerKey.trim();
    if (input.sandboxConsumerSecret && input.sandboxConsumerSecret.trim())
      patch.sandboxConsumerSecret = input.sandboxConsumerSecret.trim();
    if (input.sandboxPasskey && input.sandboxPasskey.trim())
      patch.sandboxPasskey = input.sandboxPasskey.trim();
    if (input.sandboxInitiatorName !== undefined)
      patch.sandboxInitiatorName = input.sandboxInitiatorName.trim();
    if (input.sandboxInitiatorPassword && input.sandboxInitiatorPassword.trim())
      patch.sandboxInitiatorPassword = input.sandboxInitiatorPassword.trim();

    // Production non-secret + write-only secret fields
    if (input.prodShortcode !== undefined) patch.prodShortcode = input.prodShortcode.trim();
    if (input.prodTillOrStore !== undefined) patch.prodTillOrStore = input.prodTillOrStore.trim();
    if (input.prodConsumerKey && input.prodConsumerKey.trim())
      patch.prodConsumerKey = input.prodConsumerKey.trim();
    if (input.prodConsumerSecret && input.prodConsumerSecret.trim())
      patch.prodConsumerSecret = input.prodConsumerSecret.trim();
    if (input.prodPasskey && input.prodPasskey.trim())
      patch.prodPasskey = input.prodPasskey.trim();
    if (input.prodInitiatorName !== undefined)
      patch.prodInitiatorName = input.prodInitiatorName.trim();
    if (input.prodInitiatorPassword && input.prodInitiatorPassword.trim())
      patch.prodInitiatorPassword = input.prodInitiatorPassword.trim();

    // SMS Promotions & OTP recovery config
    if (input.smsEnabled !== undefined) patch.smsEnabled = Boolean(input.smsEnabled);
    if (input.smsOtpEnabled !== undefined) patch.smsOtpEnabled = Boolean(input.smsOtpEnabled);
    if (input.smsProvider !== undefined) {
      patch.smsProvider =
        input.smsProvider === 'africastalking_live'
          ? 'africastalking_live'
          : 'africastalking_sandbox';
    }
    if (input.smsUsername !== undefined) patch.smsUsername = input.smsUsername.trim();
    if (input.smsApiKey && input.smsApiKey.trim()) patch.smsApiKey = input.smsApiKey.trim();
    if (input.smsSenderId !== undefined) patch.smsSenderId = input.smsSenderId.trim();
    if (input.smsPromoTemplate !== undefined) patch.smsPromoTemplate = input.smsPromoTemplate.trim();
    if (input.smsAutoName !== undefined) patch.smsAutoName = Boolean(input.smsAutoName);

    // WhatsApp Business Promotions & Alerts config
    if (input.whatsappEnabled !== undefined) patch.whatsappEnabled = Boolean(input.whatsappEnabled);
    if (input.autoWhatsappReceipt !== undefined)
      patch.autoWhatsappReceipt = Boolean(input.autoWhatsappReceipt);
    if (input.whatsappProvider !== undefined) {
      patch.whatsappProvider = ['wa_link', 'meta_cloud', 'twilio'].includes(input.whatsappProvider)
        ? input.whatsappProvider
        : 'wa_link';
    }
    if (input.whatsappPhoneNumberId !== undefined)
      patch.whatsappPhoneNumberId = input.whatsappPhoneNumberId.trim();
    if (input.whatsappBusinessAccountId !== undefined)
      patch.whatsappBusinessAccountId = input.whatsappBusinessAccountId.trim();
    if (input.whatsappAccountSid !== undefined)
      patch.whatsappAccountSid = input.whatsappAccountSid.trim();
    if (input.whatsappFromNumber !== undefined)
      patch.whatsappFromNumber = input.whatsappFromNumber.trim();
    if (input.whatsappAccessToken && input.whatsappAccessToken.trim())
      patch.whatsappAccessToken = input.whatsappAccessToken.trim();
    if (input.whatsappTemplateName !== undefined)
      patch.whatsappTemplateName = input.whatsappTemplateName.trim();
    if (input.whatsappTemplateLang !== undefined)
      patch.whatsappTemplateLang = input.whatsappTemplateLang.trim() || 'en_US';
    if (input.whatsappPromoTemplate !== undefined)
      patch.whatsappPromoTemplate = input.whatsappPromoTemplate.trim();

    const [updated] = await db
      .update(mpesaConfigs)
      .set(patch)
      .where(eq(mpesaConfigs.userId, userId))
      .returning();

    return updated;
  } catch (error) {
    if (error instanceof DomainError) throw error;
    console.error('updateMpesaConfig failed:', error);
    throw new Error('Failed to save M-Pesa settings.', { cause: error });
  }
}

export async function findMpesaConfigByCallbackSecret(secret: string) {
  if (!secret || secret.length < 16) return null;
  const rows = await db
    .select()
    .from(mpesaConfigs)
    .where(eq(mpesaConfigs.callbackSecret, secret))
    .limit(1);
  if (rows.length === 0) return null;
  const candidate = rows[0];
  try {
    const a = Buffer.from(candidate.callbackSecret, 'utf8');
    const b = Buffer.from(secret, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  } catch {
    return null;
  }
  return candidate;
}

export async function createMpesaTransaction(input: {
  userId: number;
  saleId?: number | null;
  environment: string;
  txType: 'stk_push' | 'c2b_paybill_till' | 'reversal';
  phoneNumber: string;
  amountCents: number;
  accountRef?: string;
  checkoutRequestId?: string;
  merchantRequestId?: string;
  mpesaReceiptNo?: string;
  status: 'pending' | 'completed' | 'failed' | 'cancelled' | 'reversed';
  resultDesc?: string;
  rawPayload?: string;
}) {
  const [created] = await db
    .insert(mpesaTransactions)
    .values({
      userId: input.userId,
      saleId: input.saleId ?? null,
      environment: input.environment,
      txType: input.txType,
      phoneNumber: input.phoneNumber,
      amountCents: Math.max(0, Math.round(input.amountCents)),
      accountRef: input.accountRef ?? '',
      checkoutRequestId: input.checkoutRequestId ?? '',
      merchantRequestId: input.merchantRequestId ?? '',
      mpesaReceiptNo: input.mpesaReceiptNo ?? '',
      status: input.status,
      resultDesc: input.resultDesc ?? '',
      rawPayload: input.rawPayload ?? '',
    })
    .returning();
  return created;
}

export async function getMpesaTransactionById(userId: number, txId: number) {
  const [tx] = await db
    .select()
    .from(mpesaTransactions)
    .where(and(eq(mpesaTransactions.id, txId), eq(mpesaTransactions.userId, userId)))
    .limit(1);
  return tx ?? null;
}

export async function getMpesaTransactionByCheckoutId(userId: number, checkoutRequestId: string) {
  const [tx] = await db
    .select()
    .from(mpesaTransactions)
    .where(
      and(
        eq(mpesaTransactions.userId, userId),
        eq(mpesaTransactions.checkoutRequestId, checkoutRequestId),
      ),
    )
    .limit(1);
  return tx ?? null;
}

export async function updateMpesaTransactionById(
  txId: number,
  patch: Partial<{
    saleId: number | null;
    mpesaReceiptNo: string;
    status: string;
    resultDesc: string;
    rawPayload: string;
  }>,
) {
  const [updated] = await db
    .update(mpesaTransactions)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(mpesaTransactions.id, txId))
    .returning();
  return updated;
}

export async function getRecentMpesaTransactions(userId: number, limit = 40) {
  return db
    .select()
    .from(mpesaTransactions)
    .where(eq(mpesaTransactions.userId, userId))
    .orderBy(desc(mpesaTransactions.createdAt))
    .limit(limit);
}

export async function getUnmatchedC2BTransactions(userId: number) {
  return db
    .select()
    .from(mpesaTransactions)
    .where(
      and(
        eq(mpesaTransactions.userId, userId),
        eq(mpesaTransactions.txType, 'c2b_paybill_till'),
        eq(mpesaTransactions.status, 'completed'),
        isNull(mpesaTransactions.saleId),
      ),
    )
    .orderBy(desc(mpesaTransactions.createdAt))
    .limit(20);
}

export async function claimMpesaTransactionForSale(
  userId: number,
  mpesaReceiptOrTxId: { txId?: number; mpesaReceiptNo?: string },
  saleId: number,
) {
  if (mpesaReceiptOrTxId.txId) {
    await db
      .update(mpesaTransactions)
      .set({ saleId, updatedAt: new Date() })
      .where(and(eq(mpesaTransactions.id, mpesaReceiptOrTxId.txId), eq(mpesaTransactions.userId, userId)));
    return;
  }
  if (mpesaReceiptOrTxId.mpesaReceiptNo) {
    await db
      .update(mpesaTransactions)
      .set({ saleId, updatedAt: new Date() })
      .where(
        and(
          eq(mpesaTransactions.userId, userId),
          eq(mpesaTransactions.mpesaReceiptNo, mpesaReceiptOrTxId.mpesaReceiptNo),
        ),
      );
  }
}

export async function markMpesaReceiptReversed(userId: number, mpesaReceiptNo: string) {
  await db
    .update(mpesaTransactions)
    .set({ status: 'reversed', updatedAt: new Date() })
    .where(
      and(
        eq(mpesaTransactions.userId, userId),
        eq(mpesaTransactions.mpesaReceiptNo, mpesaReceiptNo),
      ),
    );
}

export async function getSmsCampaigns(userId: number) {
  return db
    .select()
    .from(smsCampaigns)
    .where(eq(smsCampaigns.userId, userId))
    .orderBy(desc(smsCampaigns.createdAt))
    .limit(25);
}

export async function createSmsCampaign(input: {
  userId: number;
  channel?: string;
  title: string;
  message: string;
  recipientCount: number;
  deliveredCount: number;
  provider: string;
  status: string;
}) {
  const [created] = await db
    .insert(smsCampaigns)
    .values({ ...input, channel: input.channel === 'whatsapp' ? 'whatsapp' : 'sms' })
    .returning();
  return created;
}

// --- Business Documents: Quotations, Tax Invoices, Delivery Notes, Credit Notes ---

function docPrefixForType(docType: string): string {
  switch (docType) {
    case 'quotation':
      return 'QT';
    case 'invoice':
      return 'INV';
    case 'delivery_note':
      return 'DN';
    case 'credit_note':
      return 'CN';
    default:
      return 'DOC';
  }
}

function defaultStatusForType(docType: string): string {
  switch (docType) {
    case 'quotation':
      return 'sent';
    case 'invoice':
      return 'unpaid';
    case 'delivery_note':
      return 'dispatched';
    case 'credit_note':
      return 'issued';
    default:
      return 'draft';
  }
}

function computeDocTotals(
  items: Array<{ qty: number; unitPriceCents: number }>,
  discountCents: number,
  taxRatePercent: number,
  taxMode: string,
) {
  const subtotalCents = items.reduce(
    (sum, i) => sum + Math.max(1, Math.round(i.qty)) * Math.max(0, Math.round(i.unitPriceCents)),
    0,
  );
  const clampedDiscount = Math.min(subtotalCents, Math.max(0, Math.round(discountCents || 0)));
  const netAfterDiscount = Math.max(0, subtotalCents - clampedDiscount);
  const rate = Math.max(0, Math.min(30, Number(taxRatePercent ?? 16)));

  let taxCents = 0;
  let totalCents = netAfterDiscount;
  if (taxMode === 'inclusive') {
    totalCents = netAfterDiscount;
    const base = Math.round(totalCents / (1 + rate / 100));
    taxCents = totalCents - base;
  } else {
    taxCents = Math.round((netAfterDiscount * rate) / 100);
    totalCents = netAfterDiscount + taxCents;
  }

  return { subtotalCents, discountCents: clampedDiscount, taxCents, totalCents };
}

export async function seedStarterDocumentsIfEmpty(userId: number): Promise<void> {
  const existing = await db
    .select({ id: businessDocuments.id })
    .from(businessDocuments)
    .where(eq(businessDocuments.userId, userId))
    .limit(1);

  if (existing.length > 0) return;

  const [settings, custs, items] = await Promise.all([
    getOrCreateStoreSettings(userId),
    getCustomers(userId),
    getCatalogItems(userId),
  ]);

  if (custs.length === 0 || items.length === 0) return;

  const itemBySku = new Map(items.map((i) => [i.sku, i]));
  const c0 = custs[0];
  const c2 = custs[2] ?? custs[0];
  const now = Date.now();

  const quoteItem1 = itemBySku.get('GM-CMP-103') ?? items[0];
  const quoteItem2 = itemBySku.get('GM-SRV-402') ?? items[items.length - 1];
  const quoteLines = [
    {
      catalogItemId: quoteItem1.id,
      itemName: quoteItem1.name,
      sku: quoteItem1.sku,
      description: 'Supply & bench burn-in test',
      qty: 2,
      unitPriceCents: quoteItem1.priceCents,
      lineTotalCents: quoteItem1.priceCents * 2,
      serialNo: '',
      warrantyDays: 365,
    },
    {
      catalogItemId: quoteItem2.id,
      itemName: quoteItem2.name,
      sku: quoteItem2.sku,
      description: 'Workstation domain setup & data migration',
      qty: 2,
      unitPriceCents: quoteItem2.priceCents,
      lineTotalCents: quoteItem2.priceCents * 2,
      serialNo: '',
      warrantyDays: 30,
    },
  ];
  const qtTotals = computeDocTotals(quoteLines, 0, settings.defaultTaxRate, settings.taxMode);

  const [qt] = await db
    .insert(businessDocuments)
    .values({
      userId,
      docType: 'quotation',
      docNo: `QT-${new Date().getFullYear()}-0101`,
      status: 'sent',
      customerId: c0.id,
      customerName: c0.name,
      customerPhone: c0.phone,
      customerEmail: c0.email,
      customerCompany: c0.company,
      customerTaxId: 'P051289401L',
      referenceNo: 'RFQ-SL-2026-09',
      issueDate: new Date(now - 2 * 86400000),
      dueDate: new Date(now + 12 * 86400000),
      taxRatePercent: settings.defaultTaxRate,
      taxMode: settings.taxMode,
      ...qtTotals,
      notes: 'Includes Nairobi CBD delivery and on-site workstation setup.',
      terms: 'Quotation valid for 14 days. 50% deposit upon LPO confirmation.',
    })
    .returning();
  await db
    .insert(businessDocumentItems)
    .values(quoteLines.map((l) => ({ ...l, documentId: qt.id })));

  const invItem1 = itemBySku.get('GM-PRT-202') ?? items[0];
  const invItem2 = itemBySku.get('GM-ACC-303') ?? items[1] ?? items[0];
  const invLines = [
    {
      catalogItemId: invItem1.id,
      itemName: invItem1.name,
      sku: invItem1.sku,
      description: 'Clinic reception printer',
      qty: 1,
      unitPriceCents: invItem1.priceCents,
      lineTotalCents: invItem1.priceCents,
      serialNo: 'EP-L3250-9811',
      warrantyDays: 365,
    },
    {
      catalogItemId: invItem2.id,
      itemName: invItem2.name,
      sku: invItem2.sku,
      description: 'Spare high-yield toner cartridges',
      qty: 3,
      unitPriceCents: invItem2.priceCents,
      lineTotalCents: invItem2.priceCents * 3,
      serialNo: '',
      warrantyDays: 30,
    },
  ];
  const invTotals = computeDocTotals(invLines, 0, settings.defaultTaxRate, settings.taxMode);

  const [inv] = await db
    .insert(businessDocuments)
    .values({
      userId,
      docType: 'invoice',
      docNo: `INV-${new Date().getFullYear()}-0201`,
      status: 'partial',
      customerId: c2.id,
      customerName: c2.name,
      customerPhone: c2.phone,
      customerEmail: c2.email,
      customerCompany: c2.company,
      customerTaxId: 'P051773120W',
      referenceNo: 'LPO-WMC-442',
      issueDate: new Date(now - 3 * 86400000),
      dueDate: new Date(now + 11 * 86400000),
      taxRatePercent: settings.defaultTaxRate,
      taxMode: settings.taxMode,
      ...invTotals,
      paidCents: 2000000,
      paymentMethod: 'M-Pesa',
      paymentReference: 'UB61PART9K',
      notes: 'Balance payable via M-Pesa Till or Bank EFT.',
      terms: 'Payment due within 14 days of invoice date.',
    })
    .returning();
  await db
    .insert(businessDocumentItems)
    .values(invLines.map((l) => ({ ...l, documentId: inv.id })));

  const dnItem = itemBySku.get('GM-CMP-101') ?? items[0];
  const dnLines = [
    {
      catalogItemId: dnItem.id,
      itemName: dnItem.name,
      sku: dnItem.sku,
      description: 'Pre-configured with Office & Security suite',
      qty: 1,
      unitPriceCents: dnItem.priceCents,
      lineTotalCents: dnItem.priceCents,
      serialNo: 'HP-5CD3491K09',
      warrantyDays: 365,
    },
  ];
  const dnTotals = computeDocTotals(dnLines, 0, settings.defaultTaxRate, settings.taxMode);

  const [dn] = await db
    .insert(businessDocuments)
    .values({
      userId,
      docType: 'delivery_note',
      docNo: `DN-${new Date().getFullYear()}-0301`,
      status: 'delivered',
      customerId: c0.id,
      customerName: c0.name,
      customerPhone: c0.phone,
      customerEmail: c0.email,
      customerCompany: c0.company,
      referenceNo: 'GM-2026-0091',
      issueDate: new Date(now - 1 * 86400000),
      taxRatePercent: settings.defaultTaxRate,
      taxMode: settings.taxMode,
      ...dnTotals,
      notes: 'Delivered to Savannah Legal Advocates, Upper Hill 4th Floor.',
      terms: 'Goods inspected and received in good working condition.',
    })
    .returning();
  await db
    .insert(businessDocumentItems)
    .values(dnLines.map((l) => ({ ...l, documentId: dn.id })));
}

export async function getBusinessDocuments(userId: number) {
  try {
    await seedStarterDocumentsIfEmpty(userId);
    const rows = await db
      .select()
      .from(businessDocuments)
      .where(eq(businessDocuments.userId, userId))
      .orderBy(desc(businessDocuments.createdAt));

    if (rows.length === 0) return [];
    const docIds = rows.map((r) => r.id);
    const allItems = await db
      .select()
      .from(businessDocumentItems)
      .where(inArray(businessDocumentItems.documentId, docIds));

    const byDoc = new Map<number, typeof allItems>();
    for (const item of allItems) {
      const list = byDoc.get(item.documentId) ?? [];
      list.push(item);
      byDoc.set(item.documentId, list);
    }

    return rows.map((r) => ({ ...r, items: byDoc.get(r.id) ?? [] }));
  } catch (error) {
    console.error('getBusinessDocuments failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export interface DocumentLineInput {
  catalogItemId?: number | null;
  itemName: string;
  sku?: string;
  description?: string;
  qty: number;
  unitPriceCents: number;
  serialNo?: string;
  warrantyDays?: number;
}

export async function createBusinessDocument(
  userId: number,
  input: {
    docType: string;
    status?: string;
    customerId?: number | null;
    customerName: string;
    customerPhone?: string;
    customerEmail?: string;
    customerCompany?: string;
    customerTaxId?: string;
    relatedSaleId?: number | null;
    parentDocId?: number | null;
    referenceNo?: string;
    dueDate?: string | null;
    discountCents?: number;
    taxRatePercent?: number;
    paidCents?: number;
    paymentMethod?: string;
    paymentReference?: string;
    notes?: string;
    terms?: string;
    items: DocumentLineInput[];
  },
) {
  try {
    if (!['quotation', 'invoice', 'delivery_note', 'credit_note'].includes(input.docType)) {
      throw new DomainError('Unsupported document type.');
    }
    if (!Array.isArray(input.items) || input.items.length === 0) {
      throw new DomainError('Add at least one line item to the document.');
    }

    const settings = await getOrCreateStoreSettings(userId);
    const taxRatePercent =
      input.taxRatePercent !== undefined
        ? Math.max(0, Math.min(30, Number(input.taxRatePercent)))
        : settings.defaultTaxRate;

    const cleanItems = input.items.map((l) => {
      const qty = Math.max(1, Math.round(Number(l.qty) || 1));
      const unitPriceCents = Math.max(0, Math.round(Number(l.unitPriceCents) || 0));
      return {
        catalogItemId: l.catalogItemId ?? null,
        itemName: String(l.itemName || '').trim() || 'Hardware / Service',
        sku: String(l.sku ?? '').trim(),
        description: String(l.description ?? '').trim(),
        qty,
        unitPriceCents,
        lineTotalCents: qty * unitPriceCents,
        serialNo: String(l.serialNo ?? '').trim(),
        warrantyDays: Math.max(0, Math.round(Number(l.warrantyDays ?? 0))),
      };
    });

    const totals = computeDocTotals(
      cleanItems,
      Number(input.discountCents ?? 0),
      taxRatePercent,
      settings.taxMode,
    );

    const paidCents = Math.min(
      totals.totalCents,
      Math.max(0, Math.round(Number(input.paidCents ?? 0))),
    );
    let status = (input.status ?? '').trim() || defaultStatusForType(input.docType);
    if (input.docType === 'invoice' && !input.status) {
      status = paidCents >= totals.totalCents && totals.totalCents > 0
        ? 'paid'
        : paidCents > 0
          ? 'partial'
          : 'unpaid';
    }

    const prefix = docPrefixForType(input.docType);
    const docNo = `${prefix}-${new Date().getFullYear()}-${String(
      Math.floor(1000 + Math.random() * 8999),
    )}`;

    const defaultTerms =
      input.docType === 'quotation'
        ? settings.quoteTerms
        : input.docType === 'invoice'
          ? settings.invoiceTerms
          : input.docType === 'delivery_note'
            ? settings.deliveryTerms
            : '';

    const defaultDue =
      input.dueDate !== undefined
        ? input.dueDate
          ? new Date(input.dueDate)
          : null
        : input.docType === 'quotation'
          ? new Date(Date.now() + settings.quoteValidityDays * 86400000)
          : input.docType === 'invoice'
            ? new Date(Date.now() + settings.invoiceDueDays * 86400000)
            : null;

    return await db.transaction(async (tx) => {
      const autoCust = await upsertCustomerAuto(
        userId,
        {
          customerId: input.customerId ?? null,
          name: input.customerName,
          phone: input.customerPhone,
          email: input.customerEmail,
          company: input.customerCompany,
          sourceTag: `Document (${input.docType})`,
        },
        tx,
      );

      const [created] = await tx
        .insert(businessDocuments)
        .values({
          userId,
          docType: input.docType,
          docNo,
          status,
          customerId: autoCust.customerId,
          customerName: autoCust.customerName || (input.customerName || 'Walk-in Customer').trim(),
          customerPhone: (input.customerPhone ?? '').trim(),
          customerEmail: (input.customerEmail ?? '').trim(),
          customerCompany: (input.customerCompany ?? '').trim(),
          customerTaxId: (input.customerTaxId ?? '').trim(),
          relatedSaleId: input.relatedSaleId ?? null,
          parentDocId: input.parentDocId ?? null,
          referenceNo: (input.referenceNo ?? '').trim(),
          dueDate: defaultDue,
          taxRatePercent,
          taxMode: settings.taxMode,
          ...totals,
          paidCents,
          paymentMethod: (input.paymentMethod ?? '').trim(),
          paymentReference: (input.paymentReference ?? '').trim(),
          notes: (input.notes ?? '').trim(),
          terms: (input.terms ?? '').trim() || defaultTerms,
        })
        .returning();

      const insertedItems = await tx
        .insert(businessDocumentItems)
        .values(cleanItems.map((i) => ({ ...i, documentId: created.id })))
        .returning();

      return { ...created, items: insertedItems };
    });
  } catch (error) {
    if (error instanceof DomainError) throw error;
    console.error('createBusinessDocument failed:', error);
    throw new Error('Failed to create business document.', { cause: error });
  }
}

export async function updateBusinessDocument(
  userId: number,
  docId: number,
  input: Partial<{
    status: string;
    customerId: number | null;
    customerName: string;
    customerPhone: string;
    customerEmail: string;
    customerCompany: string;
    customerTaxId: string;
    referenceNo: string;
    dueDate: string | null;
    discountCents: number;
    taxRatePercent: number;
    notes: string;
    terms: string;
    items: DocumentLineInput[];
  }>,
) {
  try {
    return await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(businessDocuments)
        .where(and(eq(businessDocuments.id, docId), eq(businessDocuments.userId, userId)))
        .limit(1);

      if (!existing) throw new DomainError('Document not found.', 404);

      const patch: Record<string, unknown> = { updatedAt: new Date() };
      if (input.status !== undefined) patch.status = input.status;
      if (input.customerId !== undefined) patch.customerId = input.customerId;
      if (input.customerName !== undefined) patch.customerName = input.customerName.trim();
      if (input.customerPhone !== undefined) patch.customerPhone = input.customerPhone.trim();
      if (input.customerEmail !== undefined) patch.customerEmail = input.customerEmail.trim();
      if (input.customerCompany !== undefined) patch.customerCompany = input.customerCompany.trim();
      if (input.customerTaxId !== undefined) patch.customerTaxId = input.customerTaxId.trim();
      if (input.referenceNo !== undefined) patch.referenceNo = input.referenceNo.trim();
      if (input.dueDate !== undefined) patch.dueDate = input.dueDate ? new Date(input.dueDate) : null;
      if (input.notes !== undefined) patch.notes = input.notes.trim();
      if (input.terms !== undefined) patch.terms = input.terms.trim();

      let finalItems = await tx
        .select()
        .from(businessDocumentItems)
        .where(eq(businessDocumentItems.documentId, docId));

      if (Array.isArray(input.items) && input.items.length > 0) {
        const cleanItems = input.items.map((l) => {
          const qty = Math.max(1, Math.round(Number(l.qty) || 1));
          const unitPriceCents = Math.max(0, Math.round(Number(l.unitPriceCents) || 0));
          return {
            documentId: docId,
            catalogItemId: l.catalogItemId ?? null,
            itemName: String(l.itemName || '').trim() || 'Hardware / Service',
            sku: String(l.sku ?? '').trim(),
            description: String(l.description ?? '').trim(),
            qty,
            unitPriceCents,
            lineTotalCents: qty * unitPriceCents,
            serialNo: String(l.serialNo ?? '').trim(),
            warrantyDays: Math.max(0, Math.round(Number(l.warrantyDays ?? 0))),
          };
        });
        await tx.delete(businessDocumentItems).where(eq(businessDocumentItems.documentId, docId));
        finalItems = await tx.insert(businessDocumentItems).values(cleanItems).returning();

        const taxRate =
          input.taxRatePercent !== undefined
            ? Math.max(0, Math.min(30, Number(input.taxRatePercent)))
            : existing.taxRatePercent;
        const discount =
          input.discountCents !== undefined ? Number(input.discountCents) : existing.discountCents;
        const totals = computeDocTotals(cleanItems, discount, taxRate, existing.taxMode);
        patch.taxRatePercent = taxRate;
        patch.subtotalCents = totals.subtotalCents;
        patch.discountCents = totals.discountCents;
        patch.taxCents = totals.taxCents;
        patch.totalCents = totals.totalCents;
      }

      const [updated] = await tx
        .update(businessDocuments)
        .set(patch)
        .where(eq(businessDocuments.id, docId))
        .returning();

      return { ...updated, items: finalItems };
    });
  } catch (error) {
    if (error instanceof DomainError) throw error;
    console.error('updateBusinessDocument failed:', error);
    throw new Error('Failed to update document.', { cause: error });
  }
}

export async function recordInvoicePayment(
  userId: number,
  docId: number,
  input: { amountCents: number; paymentMethod: string; paymentReference?: string },
) {
  try {
    const amount = Math.max(100, Math.round(Number(input.amountCents) || 0));
    const [existing] = await db
      .select()
      .from(businessDocuments)
      .where(and(eq(businessDocuments.id, docId), eq(businessDocuments.userId, userId)))
      .limit(1);

    if (!existing) throw new DomainError('Invoice not found.', 404);
    if (existing.docType !== 'invoice') throw new DomainError('Payments can only be recorded on invoices.');

    const nextPaid = Math.min(existing.totalCents, existing.paidCents + amount);
    const nextStatus = nextPaid >= existing.totalCents ? 'paid' : 'partial';

    const [updated] = await db
      .update(businessDocuments)
      .set({
        paidCents: nextPaid,
        status: nextStatus,
        paymentMethod: (input.paymentMethod || 'M-Pesa').trim(),
        paymentReference: (input.paymentReference ?? '').trim(),
        updatedAt: new Date(),
      })
      .where(eq(businessDocuments.id, docId))
      .returning();

    const items = await db
      .select()
      .from(businessDocumentItems)
      .where(eq(businessDocumentItems.documentId, docId));

    return { ...updated, items };
  } catch (error) {
    if (error instanceof DomainError) throw error;
    console.error('recordInvoicePayment failed:', error);
    throw new Error('Failed to record invoice payment.', { cause: error });
  }
}

export async function convertQuotationToInvoice(userId: number, quoteId: number) {
  try {
    const [quote] = await db
      .select()
      .from(businessDocuments)
      .where(and(eq(businessDocuments.id, quoteId), eq(businessDocuments.userId, userId)))
      .limit(1);

    if (!quote) throw new DomainError('Quotation not found.', 404);
    if (quote.docType !== 'quotation') throw new DomainError('Only quotations can be converted.');

    const items = await db
      .select()
      .from(businessDocumentItems)
      .where(eq(businessDocumentItems.documentId, quote.id));

    const due = new Date(Date.now() + 14 * 86400000).toISOString();
    const invoice = await createBusinessDocument(userId, {
      docType: 'invoice',
      status: 'unpaid',
      customerId: quote.customerId,
      customerName: quote.customerName,
      customerPhone: quote.customerPhone,
      customerEmail: quote.customerEmail,
      customerCompany: quote.customerCompany,
      customerTaxId: quote.customerTaxId,
      parentDocId: quote.id,
      referenceNo: quote.referenceNo || quote.docNo,
      dueDate: due,
      discountCents: quote.discountCents,
      taxRatePercent: quote.taxRatePercent,
      notes: quote.notes || `Converted from Quotation ${quote.docNo}`,
      terms: 'Payment due within 14 days via M-Pesa Till / Bank EFT.',
      items: items.map((i) => ({
        catalogItemId: i.catalogItemId,
        itemName: i.itemName,
        sku: i.sku,
        description: i.description,
        qty: i.qty,
        unitPriceCents: i.unitPriceCents,
        serialNo: i.serialNo,
        warrantyDays: i.warrantyDays,
      })),
    });

    await db
      .update(businessDocuments)
      .set({ status: 'converted', updatedAt: new Date() })
      .where(eq(businessDocuments.id, quote.id));

    return invoice;
  } catch (error) {
    if (error instanceof DomainError) throw error;
    console.error('convertQuotationToInvoice failed:', error);
    throw new Error('Failed to convert quotation to invoice.', { cause: error });
  }
}

export async function createDeliveryNoteFromSource(
  userId: number,
  input: { saleId?: number; documentId?: number; notes?: string },
) {
  try {
    if (input.saleId) {
      const [sale] = await db
        .select()
        .from(sales)
        .where(and(eq(sales.id, input.saleId), eq(sales.userId, userId)))
        .limit(1);
      if (!sale) throw new DomainError('Sale receipt not found.', 404);
      const items = await db.select().from(saleItems).where(eq(saleItems.saleId, sale.id));
      const cust = sale.customerId
        ? (
            await db
              .select()
              .from(customers)
              .where(eq(customers.id, sale.customerId))
              .limit(1)
          )[0]
        : null;

      return createBusinessDocument(userId, {
        docType: 'delivery_note',
        status: 'dispatched',
        customerId: sale.customerId,
        customerName: sale.customerName,
        customerPhone: cust?.phone ?? '',
        customerEmail: cust?.email ?? '',
        customerCompany: cust?.company ?? '',
        relatedSaleId: sale.id,
        referenceNo: sale.receiptNo,
        notes: input.notes || `Dispatch for Receipt ${sale.receiptNo}`,
        terms: 'Please inspect all hardware and serial numbers upon delivery.',
        items: items.map((i) => ({
          catalogItemId: i.catalogItemId,
          itemName: i.itemName,
          sku: i.sku,
          qty: i.qty,
          unitPriceCents: i.unitPriceCents,
          serialNo: i.serialNo,
          warrantyDays: i.warrantyDays,
        })),
      });
    }

    if (input.documentId) {
      const [doc] = await db
        .select()
        .from(businessDocuments)
        .where(and(eq(businessDocuments.id, input.documentId), eq(businessDocuments.userId, userId)))
        .limit(1);
      if (!doc) throw new DomainError('Source document not found.', 404);
      const items = await db
        .select()
        .from(businessDocumentItems)
        .where(eq(businessDocumentItems.documentId, doc.id));

      return createBusinessDocument(userId, {
        docType: 'delivery_note',
        status: 'dispatched',
        customerId: doc.customerId,
        customerName: doc.customerName,
        customerPhone: doc.customerPhone,
        customerEmail: doc.customerEmail,
        customerCompany: doc.customerCompany,
        customerTaxId: doc.customerTaxId,
        parentDocId: doc.id,
        referenceNo: doc.docNo,
        notes: input.notes || `Dispatch for ${doc.docNo}`,
        terms: 'Please inspect all hardware and serial numbers upon delivery.',
        items: items.map((i) => ({
          catalogItemId: i.catalogItemId,
          itemName: i.itemName,
          sku: i.sku,
          description: i.description,
          qty: i.qty,
          unitPriceCents: i.unitPriceCents,
          serialNo: i.serialNo,
          warrantyDays: i.warrantyDays,
        })),
      });
    }

    throw new DomainError('Specify a sale receipt or invoice to generate a delivery note.');
  } catch (error) {
    if (error instanceof DomainError) throw error;
    console.error('createDeliveryNoteFromSource failed:', error);
    throw new Error('Failed to create delivery note.', { cause: error });
  }
}

export async function createCreditNoteFromSource(
  userId: number,
  input: { saleId?: number; documentId?: number; reason?: string },
) {
  try {
    if (input.saleId) {
      const [sale] = await db
        .select()
        .from(sales)
        .where(and(eq(sales.id, input.saleId), eq(sales.userId, userId)))
        .limit(1);
      if (!sale) throw new DomainError('Sale receipt not found.', 404);
      const items = await db.select().from(saleItems).where(eq(saleItems.saleId, sale.id));
      return createBusinessDocument(userId, {
        docType: 'credit_note',
        status: 'issued',
        customerId: sale.customerId,
        customerName: sale.customerName,
        relatedSaleId: sale.id,
        referenceNo: sale.receiptNo,
        discountCents: sale.discountCents,
        notes: input.reason || `Credit Note against Receipt ${sale.receiptNo}`,
        terms: 'Refund / credit adjustment issued in accordance with store return policy.',
        items: items.map((i) => ({
          catalogItemId: i.catalogItemId,
          itemName: i.itemName,
          sku: i.sku,
          qty: i.qty,
          unitPriceCents: i.unitPriceCents,
          serialNo: i.serialNo,
          warrantyDays: i.warrantyDays,
        })),
      });
    }

    if (input.documentId) {
      const [doc] = await db
        .select()
        .from(businessDocuments)
        .where(and(eq(businessDocuments.id, input.documentId), eq(businessDocuments.userId, userId)))
        .limit(1);
      if (!doc) throw new DomainError('Source document not found.', 404);
      const items = await db
        .select()
        .from(businessDocumentItems)
        .where(eq(businessDocumentItems.documentId, doc.id));

      return createBusinessDocument(userId, {
        docType: 'credit_note',
        status: 'issued',
        customerId: doc.customerId,
        customerName: doc.customerName,
        customerPhone: doc.customerPhone,
        customerEmail: doc.customerEmail,
        customerCompany: doc.customerCompany,
        customerTaxId: doc.customerTaxId,
        parentDocId: doc.id,
        referenceNo: doc.docNo,
        discountCents: doc.discountCents,
        taxRatePercent: doc.taxRatePercent,
        notes: input.reason || `Credit Note against ${doc.docNo}`,
        terms: 'Credit applied to customer account or refunded.',
        items: items.map((i) => ({
          catalogItemId: i.catalogItemId,
          itemName: i.itemName,
          sku: i.sku,
          description: i.description,
          qty: i.qty,
          unitPriceCents: i.unitPriceCents,
          serialNo: i.serialNo,
          warrantyDays: i.warrantyDays,
        })),
      });
    }

    throw new DomainError('Specify a sale receipt or invoice to issue a credit note.');
  } catch (error) {
    if (error instanceof DomainError) throw error;
    console.error('createCreditNoteFromSource failed:', error);
    throw new Error('Failed to issue credit note.', { cause: error });
  }
}

export async function deleteBusinessDocument(userId: number, docId: number) {
  await db
    .delete(businessDocuments)
    .where(and(eq(businessDocuments.id, docId), eq(businessDocuments.userId, userId)));
}

// --- SMTP Configuration, Password Auth & Recovery OTP ---

export async function getOrCreateSmtpConfig(userId: number) {
  try {
    const existing = await db
      .select()
      .from(smtpConfigs)
      .where(eq(smtpConfigs.userId, userId))
      .limit(1);
    if (existing.length > 0) return existing[0];

    const [created] = await db
      .insert(smtpConfigs)
      .values({ userId })
      .onConflictDoUpdate({
        target: smtpConfigs.userId,
        set: { updatedAt: new Date() },
      })
      .returning();
    return created;
  } catch (error) {
    console.error('getOrCreateSmtpConfig failed:', error);
    throw new Error('Failed to load SMTP configuration.', { cause: error });
  }
}

export function toPublicSmtpConfig(cfg: typeof smtpConfigs.$inferSelect) {
  return {
    id: cfg.id,
    enabled: cfg.enabled,
    otpEnabled: cfg.otpEnabled,
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    username: cfg.username,
    hasPassword: Boolean(cfg.password || process.env.SMTP_PASS),
    fromEmail: cfg.fromEmail,
    fromName: cfg.fromName,
  };
}

export function resolveActiveSmtpCreds(cfg: typeof smtpConfigs.$inferSelect | null | undefined) {
  const envEnabled = Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
  const useDb = Boolean(cfg && cfg.enabled && cfg.host && cfg.username);
  if (useDb && cfg) {
    return {
      enabled: true,
      otpEnabled: cfg.otpEnabled,
      host: cfg.host,
      port: cfg.port,
      secure: cfg.secure,
      username: cfg.username,
      password: cfg.password || process.env.SMTP_PASS || '',
      fromEmail: cfg.fromEmail || cfg.username,
      fromName: cfg.fromName || 'G-Maarts POS',
    };
  }
  if (envEnabled) {
    const port = Number(process.env.SMTP_PORT || 587);
    return {
      enabled: true,
      otpEnabled: true,
      host: process.env.SMTP_HOST!.trim(),
      port: Number.isFinite(port) ? port : 587,
      secure: process.env.SMTP_SECURE === 'true' || port === 465,
      username: process.env.SMTP_USER!.trim(),
      password: process.env.SMTP_PASS!,
      fromEmail: (process.env.SMTP_FROM_EMAIL || process.env.SMTP_USER!).trim(),
      fromName: (process.env.SMTP_FROM_NAME || 'G-Maarts POS').trim(),
    };
  }
  return {
    enabled: false,
    otpEnabled: false,
    host: '',
    port: 587,
    secure: false,
    username: '',
    password: '',
    fromEmail: '',
    fromName: 'G-Maarts POS',
  };
}

export function resolveActiveSmsCreds(cfg: typeof mpesaConfigs.$inferSelect | null | undefined) {
  const useDb = Boolean(cfg && cfg.smsApiKey);
  const apiKey = (useDb ? cfg!.smsApiKey : process.env.SMS_API_KEY) || '';
  const username = (cfg?.smsUsername || process.env.SMS_USERNAME || '').trim();
  const provider = cfg?.smsProvider || (username === 'sandbox' ? 'africastalking_sandbox' : 'africastalking_live');
  const senderId = (cfg?.smsSenderId || process.env.SMS_SENDER_ID || '').trim();
  const enabled = Boolean(apiKey && username && (cfg ? cfg.smsEnabled || cfg.smsOtpEnabled : true));
  return {
    enabled,
    otpEnabled: Boolean(apiKey && username && (cfg ? cfg.smsOtpEnabled : true)),
    provider,
    username,
    apiKey,
    senderId,
  };
}

export async function updateSmtpConfig(
  userId: number,
  input: Partial<{
    enabled: boolean;
    otpEnabled: boolean;
    host: string;
    port: number;
    secure: boolean;
    username: string;
    password: string;
    fromEmail: string;
    fromName: string;
  }>,
) {
  try {
    await getOrCreateSmtpConfig(userId);
    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (input.enabled !== undefined) patch.enabled = Boolean(input.enabled);
    if (input.otpEnabled !== undefined) patch.otpEnabled = Boolean(input.otpEnabled);
    if (input.host !== undefined) {
      try {
        patch.host = validateSmtpHost(input.host);
      } catch (err) {
        throw new DomainError(err instanceof Error ? err.message : 'Invalid SMTP host.');
      }
    }
    if (input.port !== undefined) {
      try {
        patch.port = validateSmtpPort(input.port);
      } catch (err) {
        throw new DomainError(err instanceof Error ? err.message : 'Invalid SMTP port.');
      }
    }
    if (input.secure !== undefined) patch.secure = Boolean(input.secure);
    if (input.username !== undefined) patch.username = input.username.trim().slice(0, 160);
    if (input.password && input.password.trim()) patch.password = input.password.trim();
    if (input.fromEmail !== undefined) {
      try {
        patch.fromEmail = validateEmailAddress(input.fromEmail);
      } catch (err) {
        throw new DomainError(err instanceof Error ? err.message : 'Invalid sender email.');
      }
    }
    if (input.fromName !== undefined) {
      patch.fromName = input.fromName.replace(/[\r\n"<>]/g, '').trim().slice(0, 80);
    }

    const [updated] = await db
      .update(smtpConfigs)
      .set(patch)
      .where(eq(smtpConfigs.userId, userId))
      .returning();
    return updated;
  } catch (error) {
    if (error instanceof DomainError) throw error;
    console.error('updateSmtpConfig failed:', error);
    throw new Error('Failed to save SMTP configuration.', { cause: error });
  }
}

export async function findUserByIdentifier(identifier: string) {
  const clean = identifier.trim();
  if (!clean) return null;
  const lower = clean.toLowerCase();
  if (clean.includes('@')) {
    const rows = await db
      .select()
      .from(users)
      .where(sql`LOWER(${users.email}) = ${lower}`)
      .limit(1);
    return rows[0] ?? null;
  }

  // Normalize phone digits for lookup
  const digits = clean.replace(/[^\d]/g, '');
  if (digits.length < 7) return null;
  const tail = digits.slice(-9);
  const rows = await db
    .select()
    .from(users)
    .where(sql`REGEXP_REPLACE(${users.phone}, '[^0-9]', '', 'g') LIKE ${'%' + tail}`)
    .limit(1);
  return rows[0] ?? null;
}

export async function registerPasswordAccount(input: {
  name: string;
  email: string;
  phone: string;
  password: string;
}) {
  const cleanEmail = validateEmailAddress(input.email);
  const cleanName = input.name.trim().slice(0, 80);
  const cleanPhone = input.phone.trim().slice(0, 32);
  if (!cleanEmail) throw new DomainError('A valid email address is required.');
  if (!cleanName) throw new DomainError('Full name is required.');
  if (!input.password || input.password.length < 8) {
    throw new DomainError('Password must be at least 8 characters long.');
  }

  const existing = await findUserByIdentifier(cleanEmail);
  if (existing) {
    throw new DomainError(
      'An account with this email already exists. Sign in or use Forgot Password to set/reset your password.',
      409,
    );
  }

  const passwordHash = await hashPassword(input.password);
  const uid = `local_${crypto.randomBytes(12).toString('hex')}`;
  const [created] = await db
    .insert(users)
    .values({
      uid,
      email: cleanEmail,
      name: cleanName,
      phone: cleanPhone,
      roleTitle: 'Store Manager',
      passwordHash,
      tokenVersion: 0,
    })
    .returning();
  return created;
}

export async function setUserPassword(userId: number, newPassword: string) {
  if (!newPassword || newPassword.length < 8) {
    throw new DomainError('Password must be at least 8 characters long.');
  }
  const passwordHash = await hashPassword(newPassword);
  const [updated] = await db
    .update(users)
    .set({
      passwordHash,
      tokenVersion: sql`${users.tokenVersion} + 1`,
    })
    .where(eq(users.id, userId))
    .returning();
  return updated;
}

export async function bumpUserTokenVersion(userId: number) {
  await db
    .update(users)
    .set({ tokenVersion: sql`${users.tokenVersion} + 1` })
    .where(eq(users.id, userId));
}

export async function createPasswordResetOtp(params: {
  userId: number;
  channel: 'smtp' | 'sms';
  destination: string;
}) {
  // 60-second cooldown per user
  const recent = await db
    .select({ id: passwordResetTokens.id, createdAt: passwordResetTokens.createdAt })
    .from(passwordResetTokens)
    .where(
      and(
        eq(passwordResetTokens.userId, params.userId),
        gte(passwordResetTokens.createdAt, new Date(Date.now() - 60_000)),
      ),
    )
    .orderBy(desc(passwordResetTokens.createdAt))
    .limit(1);

  if (recent.length > 0) {
    throw new DomainError('A verification code was sent recently. Please wait 60 seconds and try again.', 429);
  }

  // Invalidate any previous unused tokens for this user
  await db
    .update(passwordResetTokens)
    .set({ usedAt: new Date() })
    .where(
      and(
        eq(passwordResetTokens.userId, params.userId),
        isNull(passwordResetTokens.usedAt),
      ),
    );

  const code = generateOtpCode();
  const codeHash = hashOtpCode(params.userId, code);
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes
  const destinationMasked =
    params.channel === 'smtp' ? maskEmail(params.destination) : maskPhone(params.destination);

  const [row] = await db
    .insert(passwordResetTokens)
    .values({
      userId: params.userId,
      channel: params.channel,
      destinationMasked,
      codeHash,
      attempts: 0,
      expiresAt,
    })
    .returning();

  return { row, code, destinationMasked };
}

export async function verifyAndConsumeResetOtp(params: {
  userId: number;
  code: string;
  newPassword: string;
}) {
  const cleanCode = params.code.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleanCode)) {
    throw new DomainError('Enter the 6-digit verification code.');
  }
  if (!params.newPassword || params.newPassword.length < 8) {
    throw new DomainError('New password must be at least 8 characters long.');
  }

  const [latest] = await db
    .select()
    .from(passwordResetTokens)
    .where(
      and(
        eq(passwordResetTokens.userId, params.userId),
        isNull(passwordResetTokens.usedAt),
      ),
    )
    .orderBy(desc(passwordResetTokens.createdAt))
    .limit(1);

  if (!latest) {
    throw new DomainError('No active verification code found. Please request a new code.');
  }
  if (new Date(latest.expiresAt).getTime() < Date.now()) {
    await db
      .update(passwordResetTokens)
      .set({ usedAt: new Date() })
      .where(eq(passwordResetTokens.id, latest.id));
    throw new DomainError('This verification code has expired. Please request a new one.');
  }
  if (latest.attempts >= 5) {
    await db
      .update(passwordResetTokens)
      .set({ usedAt: new Date() })
      .where(eq(passwordResetTokens.id, latest.id));
    throw new DomainError('Too many invalid attempts. Please request a new verification code.', 429);
  }

  const matched = verifyOtpCodeHash(params.userId, cleanCode, latest.codeHash);
  if (!matched) {
    await db
      .update(passwordResetTokens)
      .set({ attempts: sql`${passwordResetTokens.attempts} + 1` })
      .where(eq(passwordResetTokens.id, latest.id));
    throw new DomainError('Invalid verification code. Please check and try again.');
  }

  // Atomically mark used and update password hash + bump tokenVersion
  await db
    .update(passwordResetTokens)
    .set({ usedAt: new Date() })
    .where(eq(passwordResetTokens.id, latest.id));

  return setUserPassword(params.userId, params.newPassword);
}

