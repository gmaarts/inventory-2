import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import {
  addPartToTicket,
  archiveCatalogItem,
  bulkImportCatalogItems,
  claimMpesaTransactionForSale,
  closeRegisterShift,
  convertQuotationToInvoice,
  createBusinessDocument,
  createCatalogItem,
  createCreditNoteFromSource,
  createCustomer,
  createDeliveryNoteFromSource,
  createHeldCart,
  createMpesaTransaction,
  createSaleCheckout,
  createServiceTicket,
  createSmsCampaign,
  deleteBusinessDocument,
  deleteHeldCart,
  DomainError,
  findMpesaConfigByCallbackSecret,
  getBusinessDocuments,
  getCatalogItems,
  getCustomers,
  getDashboardAnalytics,
  getHeldCarts,
  getMpesaTransactionByCheckoutId,
  getMpesaTransactionById,
  getOrCreateMpesaConfig,
  getOrCreateStoreSettings,
  getOrCreateUser,
  getRecentMpesaTransactions,
  getRegisterShifts,
  getSalesWithItems,
  getServiceTickets,
  getSmsCampaigns,
  getUnmatchedC2BTransactions,
  markMpesaReceiptReversed,
  openRegisterShift,
  recordInvoicePayment,
  bumpUserTokenVersion,
  createPasswordResetOtp,
  findUserByIdentifier,
  getOrCreateSmtpConfig,
  registerPasswordAccount,
  resolveActiveDarajaCreds,
  resolveActiveSmsCreds,
  resolveActiveSmtpCreds,
  seedStarterStoreIfEmpty,
  setUserPassword,
  toPublicMpesaConfig,
  toPublicSmtpConfig,
  updateBusinessDocument,
  updateCatalogItem,
  updateCustomer,
  updateMpesaConfig,
  updateMpesaTransactionById,
  updateServiceTicket,
  updateSmtpConfig,
  updateStoreSettings,
  updateUserProfile,
  upsertCustomerAuto,
  verifyAndConsumeResetOtp,
  voidSale,
} from './src/db/store.ts';
import {
  getDarajaAccessToken,
  initiateDarajaReversal,
  initiateDarajaStkPush,
  normalizeKenyanPhone,
  queryDarajaStkStatus,
  registerDarajaC2BUrls,
  sendSmsViaGateway,
} from './src/lib/mpesa.ts';
import {
  buildWhatsAppLink,
  normalizeAnyPhoneForWhatsApp,
  personalizePromoMessage,
  sendWhatsAppViaMetaCloud,
  sendWhatsAppViaTwilio,
} from './src/lib/messaging.ts';
import {
  buildOtpEmailContent,
  checkRateLimit,
  generateOtpCode,
  sendSmtpEmail,
  signSessionToken,
  validateEmailAddress,
  verifyPassword,
} from './src/lib/auth-security.ts';
import { adminAuth } from './src/lib/firebase-admin.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json({ limit: '1mb' }));

async function resolveCurrentUser(req: AuthRequest) {
  const uid = req.user!.uid;
  const email = req.user!.email ?? '';
  const name = typeof req.user!.name === 'string' ? req.user!.name : undefined;
  const user = await getOrCreateUser(uid, email, name);
  await seedStarterStoreIfEmpty(user.id);
  return user;
}

function handleRouteError(res: express.Response, error: unknown, fallback: string) {
  if (error instanceof DomainError) {
    res.status(error.status).json({ error: error.message });
    return;
  }
  console.error(fallback, error);
  res.status(500).json({ error: fallback });
}

function resolveAppBaseUrl(req: express.Request): string {
  if (process.env.APP_URL && process.env.APP_URL.startsWith('http')) {
    return process.env.APP_URL.replace(/\/+$/, '');
  }
  const proto = (req.headers['x-forwarded-proto'] as string)?.split(',')[0]?.trim() || req.protocol || 'https';
  const host = (req.headers['x-forwarded-host'] as string)?.split(',')[0]?.trim() || req.get('host') || 'localhost:3000';
  return `${proto}://${host}`;
}

function serializeUserProfile(user: {
  id: number;
  uid: string;
  email: string;
  name: string | null;
  roleTitle?: string | null;
  phone?: string | null;
  avatarUrl?: string | null;
  passwordHash?: string | null;
  createdAt: Date;
}) {
  return {
    id: user.id,
    uid: user.uid,
    email: user.email,
    name: user.name ?? '',
    roleTitle: user.roleTitle ?? 'Store Manager',
    phone: user.phone ?? '',
    avatarUrl: user.avatarUrl ?? '',
    hasPassword: Boolean(user.passwordHash),
    createdAt: user.createdAt,
  };
}

function getClientIp(req: express.Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.ip || 'unknown';
}

// --- Password Authentication & SMTP / SMS OTP Recovery ---

app.post('/api/auth/register', async (req, res) => {
  try {
    const ip = getClientIp(req);
    if (!checkRateLimit(`reg:${ip}`, 10, 15 * 60_000)) {
      res.status(429).json({ error: 'Too many signup attempts. Please try again later.' });
      return;
    }
    const { name, email, phone, password } = req.body ?? {};
    const user = await registerPasswordAccount({
      name: String(name ?? ''),
      email: String(email ?? ''),
      phone: String(phone ?? ''),
      password: String(password ?? ''),
    });
    await seedStarterStoreIfEmpty(user.id);
    const token = signSessionToken(user);
    res.status(201).json({ token, user: serializeUserProfile(user) });
  } catch (error) {
    handleRouteError(res, error, 'Failed to create account.');
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const ip = getClientIp(req);
    if (!checkRateLimit(`login:${ip}`, 20, 15 * 60_000)) {
      res.status(429).json({ error: 'Too many sign-in attempts. Please wait a few minutes.' });
      return;
    }
    const identifier = String(req.body?.email ?? req.body?.identifier ?? '').trim();
    const password = String(req.body?.password ?? '');
    if (!identifier || !password) {
      res.status(400).json({ error: 'Enter your email (or phone) and password.' });
      return;
    }
    const user = await findUserByIdentifier(identifier);
    if (!user || !user.passwordHash) {
      res.status(401).json({
        error: 'Invalid email or password. If you usually use Google Sign-In, set a password in Profile or use Forgot Password.',
      });
      return;
    }
    const valid = await verifyPassword(password, user.passwordHash);
    if (!valid) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }
    await seedStarterStoreIfEmpty(user.id);
    const token = signSessionToken(user);
    res.json({ token, user: serializeUserProfile(user) });
  } catch (error) {
    handleRouteError(res, error, 'Sign-in failed.');
  }
});

app.post('/api/auth/recovery/send', async (req, res) => {
  try {
    const ip = getClientIp(req);
    if (!checkRateLimit(`rec_send:${ip}`, 10, 15 * 60_000)) {
      res.status(429).json({ error: 'Too many recovery requests. Please wait before trying again.' });
      return;
    }
    const identifier = String(req.body?.identifier ?? '').trim();
    const channel: 'smtp' | 'sms' = req.body?.channel === 'sms' ? 'sms' : 'smtp';
    if (!identifier) {
      res.status(400).json({ error: 'Enter your account email address or phone number.' });
      return;
    }

    const genericReply = {
      ok: true,
      channel,
      message:
        channel === 'smtp'
          ? 'If an account matches and SMTP email recovery is configured, a 6-digit code has been sent.'
          : 'If an account matches and SMS OTP recovery is configured, a 6-digit code has been sent.',
    };

    const user = await findUserByIdentifier(identifier);
    if (!user) {
      res.json(genericReply);
      return;
    }

    const [settings, rawSmtp, rawMpesa] = await Promise.all([
      getOrCreateStoreSettings(user.id),
      getOrCreateSmtpConfig(user.id),
      getOrCreateMpesaConfig(user.id),
    ]);

    if (channel === 'smtp') {
      const smtpCreds = resolveActiveSmtpCreds(rawSmtp);
      if (!smtpCreds.enabled || !smtpCreds.otpEnabled) {
        res.status(400).json({
          error: 'SMTP email recovery is not enabled in Settings → Email / SMTP yet.',
        });
        return;
      }
      if (!user.email) {
        res.json(genericReply);
        return;
      }
      const { code, destinationMasked } = await createPasswordResetOtp({
        userId: user.id,
        channel: 'smtp',
        destination: user.email,
      });
      const emailContent = buildOtpEmailContent({
        storeName: settings.storeName,
        recipientName: user.name || 'Store User',
        code,
        expiresMinutes: 10,
      });
      await sendSmtpEmail({
        host: smtpCreds.host,
        port: smtpCreds.port,
        secure: smtpCreds.secure,
        username: smtpCreds.username,
        password: smtpCreds.password,
        fromEmail: smtpCreds.fromEmail,
        fromName: smtpCreds.fromName || settings.storeName,
        toEmail: user.email,
        ...emailContent,
      });
      res.json({
        ok: true,
        channel: 'smtp',
        destinationMasked,
        message: `A 6-digit recovery code was sent to ${destinationMasked}.`,
      });
      return;
    }

    // SMS OTP channel
    const smsCreds = resolveActiveSmsCreds(rawMpesa);
    if (!smsCreds.otpEnabled) {
      res.status(400).json({
        error: 'SMS OTP recovery is not enabled in Settings → SMS Promotions yet.',
      });
      return;
    }
    if (!user.phone) {
      res.status(400).json({
        error: 'No phone number is saved on this user profile. Use SMTP email recovery or add a phone in User Profile.',
      });
      return;
    }
    let phone254 = '';
    try {
      phone254 = normalizeKenyanPhone(user.phone);
    } catch {
      const digits = user.phone.replace(/[^\d]/g, '');
      if (digits.length < 10) {
        res.status(400).json({ error: 'The phone number on file is invalid for SMS delivery.' });
        return;
      }
      phone254 = digits;
    }
    const { code, destinationMasked } = await createPasswordResetOtp({
      userId: user.id,
      channel: 'sms',
      destination: phone254,
    });
    const smsText = `${settings.storeName}: Your password reset code is ${code}. Expires in 10 minutes. Do not share this code.`;
    await sendSmsViaGateway({
      provider: smsCreds.provider,
      username: smsCreds.username,
      apiKey: smsCreds.apiKey,
      senderId: smsCreds.senderId,
      phones254: [phone254],
      message: smsText,
    });
    res.json({
      ok: true,
      channel: 'sms',
      destinationMasked,
      message: `A 6-digit OTP was sent via SMS to ${destinationMasked}.`,
    });
  } catch (error) {
    handleRouteError(res, error, 'Could not send recovery code. Check your SMTP or SMS settings.');
  }
});

app.post('/api/auth/recovery/verify-reset', async (req, res) => {
  try {
    const ip = getClientIp(req);
    if (!checkRateLimit(`rec_ver:${ip}`, 15, 15 * 60_000)) {
      res.status(429).json({ error: 'Too many attempts. Please wait a few minutes.' });
      return;
    }
    const identifier = String(req.body?.identifier ?? '').trim();
    const code = String(req.body?.code ?? '').trim();
    const newPassword = String(req.body?.newPassword ?? '');
    if (!identifier || !code || !newPassword) {
      res.status(400).json({ error: 'Enter your email/phone, 6-digit code, and new password.' });
      return;
    }
    const user = await findUserByIdentifier(identifier);
    if (!user) {
      res.status(400).json({ error: 'Invalid verification code or account.' });
      return;
    }
    const updated = await verifyAndConsumeResetOtp({
      userId: user.id,
      code,
      newPassword,
    });
    // Best-effort sync with Firebase Auth if this is a Firebase-linked user
    if (user.uid && !user.uid.startsWith('local_')) {
      await adminAuth.updateUser(user.uid, { password: newPassword }).catch(() => undefined);
    }
    const token = signSessionToken(updated);
    res.json({
      ok: true,
      token,
      user: serializeUserProfile(updated),
      message: 'Password updated successfully.',
    });
  } catch (error) {
    handleRouteError(res, error, 'Failed to verify code or reset password.');
  }
});

app.post('/api/auth/logout-all', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveCurrentUser(req);
    await bumpUserTokenVersion(user.id);
    res.json({ ok: true });
  } catch (error) {
    handleRouteError(res, error, 'Failed to revoke sessions.');
  }
});

app.get('/api/workspace', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveCurrentUser(req);
    const daysParam = Number(req.query.days);
    const days = [1, 7, 30, 90].includes(daysParam) ? daysParam : 7;
    const [
      catalog,
      customers,
      sales,
      tickets,
      analytics,
      settings,
      heldCarts,
      shiftData,
      rawMpesaCfg,
      rawSmtpCfg,
      unmatchedC2B,
      mpesaTransactions,
      smsCampaigns,
      documents,
    ] = await Promise.all([
      getCatalogItems(user.id),
      getCustomers(user.id),
      getSalesWithItems(user.id, 150),
      getServiceTickets(user.id),
      getDashboardAnalytics(user.id, days),
      getOrCreateStoreSettings(user.id),
      getHeldCarts(user.id),
      getRegisterShifts(user.id),
      getOrCreateMpesaConfig(user.id),
      getOrCreateSmtpConfig(user.id),
      getUnmatchedC2BTransactions(user.id),
      getRecentMpesaTransactions(user.id, 50),
      getSmsCampaigns(user.id),
      getBusinessDocuments(user.id),
    ]);
    res.json({
      user: serializeUserProfile(user),
      catalog,
      customers,
      sales,
      tickets,
      analytics,
      settings,
      heldCarts,
      shifts: shiftData.shifts,
      openShiftSummary: shiftData.openSummary,
      mpesaConfig: toPublicMpesaConfig(rawMpesaCfg, resolveAppBaseUrl(req)),
      smtpConfig: toPublicSmtpConfig(rawSmtpCfg),
      unmatchedC2B,
      mpesaTransactions,
      smsCampaigns,
      documents,
    });
  } catch (error) {
    handleRouteError(res, error, 'Failed to load workspace data.');
  }
});

app.put('/api/profile', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveCurrentUser(req);
    const updated = await updateUserProfile(user.id, req.body ?? {});
    res.json({ user: serializeUserProfile(updated) });
  } catch (error) {
    handleRouteError(res, error, 'Failed to save user profile.');
  }
});

app.put('/api/profile/password', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveCurrentUser(req);
    const currentPassword = String(req.body?.currentPassword ?? '');
    const newPassword = String(req.body?.newPassword ?? '');
    if (newPassword.length < 8) {
      res.status(400).json({ error: 'New password must be at least 8 characters long.' });
      return;
    }
    if (user.passwordHash) {
      const ok = await verifyPassword(currentPassword, user.passwordHash);
      if (!ok) {
        res.status(400).json({ error: 'Current password is incorrect.' });
        return;
      }
    }
    const updated = await setUserPassword(user.id, newPassword);
    if (user.uid && !user.uid.startsWith('local_')) {
      await adminAuth.updateUser(user.uid, { password: newPassword }).catch(() => undefined);
    }
    // Issue fresh token so password-session users stay signed in seamlessly
    const newToken = req.user?.authType === 'password' ? signSessionToken(updated) : undefined;
    res.json({
      ok: true,
      user: serializeUserProfile(updated),
      token: newToken,
      message: user.passwordHash
        ? 'Password changed successfully.'
        : 'Password enabled for your account.',
    });
  } catch (error) {
    handleRouteError(res, error, 'Failed to update password.');
  }
});

app.put('/api/smtp/config', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveCurrentUser(req);
    const updated = await updateSmtpConfig(user.id, req.body ?? {});
    res.json({ smtpConfig: toPublicSmtpConfig(updated) });
  } catch (error) {
    handleRouteError(res, error, 'Failed to save SMTP configuration.');
  }
});

app.post('/api/smtp/test', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveCurrentUser(req);
    const [settings, rawSmtp] = await Promise.all([
      getOrCreateStoreSettings(user.id),
      getOrCreateSmtpConfig(user.id),
    ]);
    const creds = resolveActiveSmtpCreds(rawSmtp);
    if (!creds.host || !creds.username || !creds.password) {
      res.status(400).json({
        error: 'Enter and save your SMTP Host, Username, and Password first.',
      });
      return;
    }
    const targetEmail = validateEmailAddress(String(req.body?.toEmail || user.email || ''));
    if (!targetEmail) {
      res.status(400).json({ error: 'Enter a valid recipient email for the test.' });
      return;
    }
    const content = buildOtpEmailContent({
      storeName: settings.storeName,
      recipientName: user.name || 'Manager',
      code: '000000',
      expiresMinutes: 10,
      isTest: true,
    });
    await sendSmtpEmail({
      host: creds.host,
      port: creds.port,
      secure: creds.secure,
      username: creds.username,
      password: creds.password,
      fromEmail: creds.fromEmail,
      fromName: creds.fromName || settings.storeName,
      toEmail: targetEmail,
      ...content,
    });
    res.json({ ok: true, message: `Test email sent to ${targetEmail}.` });
  } catch (error) {
    handleRouteError(res, error, 'SMTP test email failed. Verify host, port, TLS, and app password.');
  }
});

app.post('/api/sms/test-otp', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveCurrentUser(req);
    const [settings, rawMpesa] = await Promise.all([
      getOrCreateStoreSettings(user.id),
      getOrCreateMpesaConfig(user.id),
    ]);
    const creds = resolveActiveSmsCreds(rawMpesa);
    if (!creds.apiKey || !creds.username) {
      res.status(400).json({
        error: 'Enter and save your SMS Username and API Key first.',
      });
      return;
    }
    const rawPhone = String(req.body?.phone || user.phone || '').trim();
    if (!rawPhone) {
      res.status(400).json({ error: 'Enter a test phone number (or save one in User Profile).' });
      return;
    }
    const phone254 = normalizeKenyanPhone(rawPhone);
    const sampleCode = generateOtpCode();
    await sendSmsViaGateway({
      provider: creds.provider,
      username: creds.username,
      apiKey: creds.apiKey,
      senderId: creds.senderId,
      phones254: [phone254],
      message: `${settings.storeName}: Test OTP verification code is ${sampleCode}. Your SMS recovery gateway is connected.`,
    });
    res.json({ ok: true, message: `Test OTP SMS sent to +${phone254}.` });
  } catch (error) {
    handleRouteError(res, error, 'SMS OTP test failed. Check your gateway credentials and phone format.');
  }
});

app.put('/api/settings', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveCurrentUser(req);
    const settings = await updateStoreSettings(user.id, req.body ?? {});
    res.json({ settings });
  } catch (error) {
    handleRouteError(res, error, 'Failed to save store settings.');
  }
});

app.get('/api/analytics', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveCurrentUser(req);
    const daysParam = Number(req.query.days);
    const days = [1, 7, 30, 90].includes(daysParam) ? daysParam : 7;
    const analytics = await getDashboardAnalytics(user.id, days);
    res.json({ analytics });
  } catch (error) {
    handleRouteError(res, error, 'Failed to compute analytics.');
  }
});

app.post('/api/catalog', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveCurrentUser(req);
    const {
      sku,
      name,
      category,
      itemType,
      unitCostCents,
      priceCents,
      stockQty,
      reorderLevel,
      barcode,
      barcodeFormat,
      brand,
      unit,
      supplier,
      locationBin,
      warrantyDays,
      description,
      imageUrl,
    } = req.body ?? {};
    if (!sku || !name || !category || !itemType || priceCents === undefined) {
      res.status(400).json({ error: 'Missing required product or service fields.' });
      return;
    }
    const item = await createCatalogItem(user.id, {
      sku: String(sku),
      name: String(name),
      category: String(category),
      itemType: String(itemType),
      unitCostCents: Number(unitCostCents ?? 0),
      priceCents: Number(priceCents),
      stockQty: Number(stockQty ?? 0),
      reorderLevel: Number(reorderLevel ?? 5),
      barcode: barcode ? String(barcode) : '',
      barcodeFormat: barcodeFormat ? String(barcodeFormat) : 'CODE128',
      brand: brand ? String(brand) : '',
      unit: unit ? String(unit) : 'pcs',
      supplier: supplier ? String(supplier) : '',
      locationBin: locationBin ? String(locationBin) : '',
      warrantyDays: warrantyDays !== undefined ? Number(warrantyDays) : 90,
      description: description ? String(description) : '',
      imageUrl: imageUrl ? String(imageUrl) : '',
    });
    res.status(201).json({ item });
  } catch (error) {
    handleRouteError(res, error, 'Failed to create catalog item.');
  }
});

app.post('/api/catalog/bulk', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveCurrentUser(req);
    const rows = req.body?.items;
    if (!Array.isArray(rows) || rows.length === 0) {
      res.status(400).json({ error: 'No catalog rows provided for import.' });
      return;
    }
    const result = await bulkImportCatalogItems(user.id, rows);
    res.json({ ok: true, ...result });
  } catch (error) {
    handleRouteError(res, error, 'Failed to import catalog items.');
  }
});

app.patch('/api/catalog/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveCurrentUser(req);
    const itemId = Number(req.params.id);
    if (!Number.isInteger(itemId)) {
      res.status(400).json({ error: 'Invalid item ID.' });
      return;
    }
    const item = await updateCatalogItem(user.id, itemId, req.body ?? {});
    res.json({ item });
  } catch (error) {
    handleRouteError(res, error, 'Failed to update catalog item.');
  }
});

app.delete('/api/catalog/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveCurrentUser(req);
    const itemId = Number(req.params.id);
    if (!Number.isInteger(itemId)) {
      res.status(400).json({ error: 'Invalid item ID.' });
      return;
    }
    const item = await archiveCatalogItem(user.id, itemId);
    res.json({ item });
  } catch (error) {
    handleRouteError(res, error, 'Failed to remove catalog item.');
  }
});

app.post('/api/customers', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveCurrentUser(req);
    const { name, phone, email, company, notes } = req.body ?? {};
    if (!name || !String(name).trim()) {
      res.status(400).json({ error: 'Customer name is required.' });
      return;
    }
    const resCust = await upsertCustomerAuto(user.id, {
      name: String(name),
      phone: phone ? String(phone) : '',
      email: email ? String(email) : '',
      company: company ? String(company) : '',
      notes: notes ? String(notes) : '',
      sourceTag: 'Customer Form',
    });
    const customer =
      resCust.customer ??
      (await createCustomer(user.id, {
        name: String(name),
        phone: phone ? String(phone) : '',
        email: email ? String(email) : '',
        company: company ? String(company) : '',
        notes: notes ? String(notes) : '',
      }));
    res.status(201).json({ customer });
  } catch (error) {
    handleRouteError(res, error, 'Failed to add customer.');
  }
});

app.patch('/api/customers/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveCurrentUser(req);
    const customerId = Number(req.params.id);
    if (!Number.isInteger(customerId)) {
      res.status(400).json({ error: 'Invalid customer ID.' });
      return;
    }
    const customer = await updateCustomer(user.id, customerId, req.body ?? {});
    res.json({ customer });
  } catch (error) {
    handleRouteError(res, error, 'Failed to update customer.');
  }
});

// Held Carts
app.post('/api/held-carts', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveCurrentUser(req);
    const { label, customerId, customerName, linesJson, notes } = req.body ?? {};
    if (!linesJson) {
      res.status(400).json({ error: 'Cannot park an empty cart.' });
      return;
    }
    const held = await createHeldCart(user.id, {
      label: String(label || 'Parked Sale'),
      customerId: customerId ?? null,
      customerName: customerName ? String(customerName) : 'Walk-in Customer',
      linesJson: String(linesJson),
      notes: notes ? String(notes) : '',
    });
    res.status(201).json({ held });
  } catch (error) {
    handleRouteError(res, error, 'Failed to park cart.');
  }
});

app.delete('/api/held-carts/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveCurrentUser(req);
    const heldId = Number(req.params.id);
    if (!Number.isInteger(heldId)) {
      res.status(400).json({ error: 'Invalid held cart ID.' });
      return;
    }
    await deleteHeldCart(user.id, heldId);
    res.json({ ok: true });
  } catch (error) {
    handleRouteError(res, error, 'Failed to remove held cart.');
  }
});

// Register Shifts & Z-Report
app.post('/api/shifts/open', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveCurrentUser(req);
    const shift = await openRegisterShift(user.id, {
      openedBy: req.body?.openedBy ?? req.user?.name ?? 'Counter Staff',
      openingFloatCents: Number(req.body?.openingFloatCents ?? 0),
      notes: req.body?.notes ?? '',
    });
    res.status(201).json({ shift });
  } catch (error) {
    handleRouteError(res, error, 'Failed to open register shift.');
  }
});

app.post('/api/shifts/:id/close', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveCurrentUser(req);
    const shiftId = Number(req.params.id);
    if (!Number.isInteger(shiftId)) {
      res.status(400).json({ error: 'Invalid shift ID.' });
      return;
    }
    const shift = await closeRegisterShift(user.id, shiftId, {
      countedCashCents: Number(req.body?.countedCashCents ?? 0),
      notes: req.body?.notes ?? '',
    });
    res.json({ shift });
  } catch (error) {
    handleRouteError(res, error, 'Failed to close register shift.');
  }
});

// Sales & Void
app.post('/api/sales', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveCurrentUser(req);
    const sale = await createSaleCheckout(user.id, req.body ?? {});
    const mpesaTxId = Number(req.body?.mpesaTransactionId);
    if (Number.isInteger(mpesaTxId) && mpesaTxId > 0) {
      await claimMpesaTransactionForSale(user.id, { txId: mpesaTxId }, sale.id);
    } else if (req.body?.paymentReference) {
      await claimMpesaTransactionForSale(
        user.id,
        { mpesaReceiptNo: String(req.body.paymentReference).trim() },
        sale.id,
      );
    }
    const customers = await getCustomers(user.id);
    res.status(201).json({ sale, customers });
  } catch (error) {
    handleRouteError(res, error, 'Failed to complete checkout.');
  }
});

app.post('/api/sales/:id/void', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveCurrentUser(req);
    const saleId = Number(req.params.id);
    if (!Number.isInteger(saleId)) {
      res.status(400).json({ error: 'Invalid sale ID.' });
      return;
    }
    const sale = await voidSale(user.id, saleId);
    res.json({ sale });
  } catch (error) {
    handleRouteError(res, error, 'Failed to void receipt.');
  }
});

// Service Tickets & Bench Parts Consumption
app.post('/api/tickets', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveCurrentUser(req);
    const { customerName, deviceType, deviceModel, issueSummary } = req.body ?? {};
    if (!customerName || !deviceType || !deviceModel || !issueSummary) {
      res.status(400).json({ error: 'Customer, device, and issue summary are required.' });
      return;
    }
    const ticket = await createServiceTicket(user.id, req.body);
    res.status(201).json({ ticket });
  } catch (error) {
    handleRouteError(res, error, 'Failed to create repair ticket.');
  }
});

app.patch('/api/tickets/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveCurrentUser(req);
    const ticketId = Number(req.params.id);
    if (!Number.isInteger(ticketId)) {
      res.status(400).json({ error: 'Invalid ticket ID.' });
      return;
    }
    const ticket = await updateServiceTicket(user.id, ticketId, req.body ?? {});
    res.json({ ticket });
  } catch (error) {
    handleRouteError(res, error, 'Failed to update service ticket.');
  }
});

app.post('/api/tickets/:id/parts', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveCurrentUser(req);
    const ticketId = Number(req.params.id);
    if (!Number.isInteger(ticketId)) {
      res.status(400).json({ error: 'Invalid ticket ID.' });
      return;
    }
    const catalogItemId = Number(req.body?.catalogItemId);
    const qty = Number(req.body?.qty ?? 1);
    if (!Number.isInteger(catalogItemId)) {
      res.status(400).json({ error: 'Select a valid inventory part.' });
      return;
    }
    const ticket = await addPartToTicket(user.id, ticketId, { catalogItemId, qty });
    res.json({ ticket });
  } catch (error) {
    handleRouteError(res, error, 'Failed to consume inventory part on ticket.');
  }
});

// --- Business Documents: Quotations, Tax Invoices, Delivery Notes, Credit Notes ---

app.get('/api/documents', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveCurrentUser(req);
    const documents = await getBusinessDocuments(user.id);
    res.json({ documents });
  } catch (error) {
    handleRouteError(res, error, 'Failed to load documents.');
  }
});

app.post('/api/documents', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveCurrentUser(req);
    const doc = await createBusinessDocument(user.id, req.body ?? {});
    res.status(201).json({ document: doc });
  } catch (error) {
    handleRouteError(res, error, 'Failed to create document.');
  }
});

app.patch('/api/documents/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveCurrentUser(req);
    const docId = Number(req.params.id);
    if (!Number.isInteger(docId)) {
      res.status(400).json({ error: 'Invalid document ID.' });
      return;
    }
    const doc = await updateBusinessDocument(user.id, docId, req.body ?? {});
    res.json({ document: doc });
  } catch (error) {
    handleRouteError(res, error, 'Failed to update document.');
  }
});

app.post('/api/documents/:id/pay', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveCurrentUser(req);
    const docId = Number(req.params.id);
    if (!Number.isInteger(docId)) {
      res.status(400).json({ error: 'Invalid invoice ID.' });
      return;
    }
    const doc = await recordInvoicePayment(user.id, docId, req.body ?? {});
    res.json({ document: doc });
  } catch (error) {
    handleRouteError(res, error, 'Failed to record invoice payment.');
  }
});

app.post('/api/documents/:id/convert', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveCurrentUser(req);
    const quoteId = Number(req.params.id);
    if (!Number.isInteger(quoteId)) {
      res.status(400).json({ error: 'Invalid quotation ID.' });
      return;
    }
    const invoice = await convertQuotationToInvoice(user.id, quoteId);
    res.status(201).json({ document: invoice });
  } catch (error) {
    handleRouteError(res, error, 'Failed to convert quotation.');
  }
});

app.post('/api/documents/delivery-note', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveCurrentUser(req);
    const doc = await createDeliveryNoteFromSource(user.id, {
      saleId: req.body?.saleId ? Number(req.body.saleId) : undefined,
      documentId: req.body?.documentId ? Number(req.body.documentId) : undefined,
      notes: req.body?.notes ? String(req.body.notes) : undefined,
    });
    res.status(201).json({ document: doc });
  } catch (error) {
    handleRouteError(res, error, 'Failed to generate delivery note.');
  }
});

app.post('/api/documents/credit-note', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveCurrentUser(req);
    const doc = await createCreditNoteFromSource(user.id, {
      saleId: req.body?.saleId ? Number(req.body.saleId) : undefined,
      documentId: req.body?.documentId ? Number(req.body.documentId) : undefined,
      reason: req.body?.reason ? String(req.body.reason) : undefined,
    });
    res.status(201).json({ document: doc });
  } catch (error) {
    handleRouteError(res, error, 'Failed to issue credit note.');
  }
});

app.delete('/api/documents/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveCurrentUser(req);
    const docId = Number(req.params.id);
    if (!Number.isInteger(docId)) {
      res.status(400).json({ error: 'Invalid document ID.' });
      return;
    }
    await deleteBusinessDocument(user.id, docId);
    res.json({ ok: true });
  } catch (error) {
    handleRouteError(res, error, 'Failed to delete document.');
  }
});

// --- M-Pesa Daraja (Sandbox & Production) & SMS Promotions ---

app.put('/api/mpesa/config', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveCurrentUser(req);
    const updated = await updateMpesaConfig(user.id, req.body ?? {});
    res.json({ mpesaConfig: toPublicMpesaConfig(updated, resolveAppBaseUrl(req)) });
  } catch (error) {
    handleRouteError(res, error, 'Failed to save M-Pesa configuration.');
  }
});

app.post('/api/mpesa/test-connection', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveCurrentUser(req);
    const cfg = await getOrCreateMpesaConfig(user.id);
    const targetEnv =
      req.body?.environment === 'production' || req.body?.environment === 'sandbox'
        ? req.body.environment
        : cfg.environment;
    const creds = resolveActiveDarajaCreds({ ...cfg, environment: targetEnv });

    if (
      creds.environment === 'sandbox' &&
      (!creds.consumerKey || !creds.consumerSecret)
    ) {
      res.json({
        ok: true,
        demo: true,
        environment: 'sandbox',
        message:
          'Sandbox Demo Mode ready (no Daraja keys entered yet — STK Push, C2B & Reversals work locally for testing).',
      });
      return;
    }

    await getDarajaAccessToken(creds.environment, creds.consumerKey, creds.consumerSecret);
    res.json({
      ok: true,
      environment: creds.environment,
      message: `Connected to Safaricom Daraja ${creds.environment.toUpperCase()} OAuth successfully.`,
    });
  } catch (error) {
    handleRouteError(res, error, 'Daraja connection test failed.');
  }
});

app.post('/api/mpesa/register-c2b', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveCurrentUser(req);
    const cfg = await getOrCreateMpesaConfig(user.id);
    const creds = resolveActiveDarajaCreds(cfg);
    if (
      creds.environment === 'sandbox' &&
      (!creds.consumerKey || !creds.consumerSecret)
    ) {
      res.json({
        ok: true,
        demo: true,
        message: 'Sandbox Demo C2B auto-detection listener is active.',
      });
      return;
    }
    const publicCfg = toPublicMpesaConfig(cfg, resolveAppBaseUrl(req));
    const result = await registerDarajaC2BUrls({
      environment: creds.environment,
      consumerKey: creds.consumerKey,
      consumerSecret: creds.consumerSecret,
      shortcode: creds.shortcode,
      confirmationUrl: publicCfg.c2bConfirmationUrl,
      validationUrl: publicCfg.c2bValidationUrl,
    });
    res.json({ ok: true, message: result.responseDescription });
  } catch (error) {
    handleRouteError(res, error, 'Failed to register C2B auto-detection URLs.');
  }
});

app.post('/api/mpesa/stk-push', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveCurrentUser(req);
    const cfg = await getOrCreateMpesaConfig(user.id);
    const creds = resolveActiveDarajaCreds(cfg);
    const publicCfg = toPublicMpesaConfig(cfg, resolveAppBaseUrl(req));

    const phone254 = normalizeKenyanPhone(String(req.body?.phoneNumber ?? ''));
    const amountCents = Math.round(Number(req.body?.amountCents ?? 0));
    const amountKes = Math.round(amountCents / 100);
    if (!Number.isFinite(amountKes) || amountKes < 1) {
      res.status(400).json({ error: 'M-Pesa STK Push amount must be at least 1 KES.' });
      return;
    }

    const accountRef = String(req.body?.accountRef ?? 'GMAARTS').trim() || 'GMAARTS';
    const customerNameInput = String(req.body?.customerName ?? '').trim();
    const customerIdInput = req.body?.customerId ? Number(req.body.customerId) : null;

    // Auto-save / enrich customer immediately when paying via M-Pesa
    const autoCust = await upsertCustomerAuto(user.id, {
      customerId: customerIdInput && Number.isInteger(customerIdInput) ? customerIdInput : null,
      name: customerNameInput,
      phone: phone254,
      sourceTag: 'M-Pesa STK Push',
    });

    const hasDarajaKeys = Boolean(creds.consumerKey && creds.consumerSecret && creds.passkey);

    if (!hasDarajaKeys && creds.environment === 'sandbox') {
      const demoId = `ws_CO_DEMO_${Date.now()}_${Math.floor(100 + Math.random() * 900)}`;
      const tx = await createMpesaTransaction({
        userId: user.id,
        environment: 'sandbox',
        txType: 'stk_push',
        phoneNumber: phone254,
        amountCents,
        accountRef,
        checkoutRequestId: demoId,
        merchantRequestId: `DEMO-MR-${Date.now()}`,
        status: 'pending',
        resultDesc: `Sandbox Demo STK prompt sent to ${phone254}`,
        rawPayload: JSON.stringify({ demo: true }),
      });
      res.status(201).json({
        transaction: tx,
        customer: autoCust.customer,
        demo: true,
        customerMessage: `Sandbox Demo: Prompt sent to ${phone254} (confirms in ~4s).`,
      });
      return;
    }

    const stkResp = await initiateDarajaStkPush({
      environment: creds.environment,
      consumerKey: creds.consumerKey,
      consumerSecret: creds.consumerSecret,
      shortcode: creds.shortcode,
      tillOrStore: creds.tillOrStore,
      passkey: creds.passkey,
      transactionType: cfg.transactionType,
      phone254,
      amountKes,
      callbackUrl: publicCfg.stkCallbackUrl,
      accountReference: accountRef,
      transactionDesc: 'POS Sale',
    });

    const tx = await createMpesaTransaction({
      userId: user.id,
      environment: creds.environment,
      txType: 'stk_push',
      phoneNumber: phone254,
      amountCents,
      accountRef,
      checkoutRequestId: stkResp.checkoutRequestId,
      merchantRequestId: stkResp.merchantRequestId,
      status: 'pending',
      resultDesc: stkResp.customerMessage,
    });

    res.status(201).json({
      transaction: tx,
      customer: autoCust.customer,
      customerMessage: stkResp.customerMessage,
    });
  } catch (error) {
    handleRouteError(res, error, 'Failed to initiate M-Pesa STK Push.');
  }
});

app.get('/api/mpesa/stk-status/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveCurrentUser(req);
    const txId = Number(req.params.id);
    if (!Number.isInteger(txId)) {
      res.status(400).json({ error: 'Invalid transaction ID.' });
      return;
    }
    const tx = await getMpesaTransactionById(user.id, txId);
    if (!tx) {
      res.status(404).json({ error: 'M-Pesa transaction not found.' });
      return;
    }

    if (tx.status !== 'pending') {
      res.json({ transaction: tx });
      return;
    }

    // Handle Sandbox Demo STK Push auto-confirmation after ~3.5 seconds
    if (tx.checkoutRequestId.startsWith('ws_CO_DEMO_')) {
      const elapsedMs = Date.now() - new Date(tx.createdAt).getTime();
      if (elapsedMs >= 3200) {
        const suffix = String(tx.id).padStart(3, '0');
        const demoReceipt = `UB${new Date().getDate().toString().padStart(2, '0')}DM${suffix}K`;
        const updated = await updateMpesaTransactionById(tx.id, {
          status: 'completed',
          mpesaReceiptNo: demoReceipt,
          resultDesc: 'Sandbox Demo: Confirmed by customer',
        });
        res.json({ transaction: updated });
        return;
      }
      res.json({ transaction: tx });
      return;
    }

    const cfg = await getOrCreateMpesaConfig(user.id);
    if (cfg.autoDetectMode === 'callback_only' || !tx.checkoutRequestId) {
      res.json({ transaction: tx });
      return;
    }

    // Active Daraja STK Push Query auto-detection
    try {
      const creds = resolveActiveDarajaCreds({ ...cfg, environment: tx.environment });
      const queried = await queryDarajaStkStatus({
        environment: creds.environment,
        consumerKey: creds.consumerKey,
        consumerSecret: creds.consumerSecret,
        shortcode: creds.shortcode,
        passkey: creds.passkey,
        checkoutRequestId: tx.checkoutRequestId,
      });

      if (queried.status !== 'pending') {
        const updated = await updateMpesaTransactionById(tx.id, {
          status: queried.status,
          resultDesc: queried.resultDesc,
          mpesaReceiptNo:
            tx.mpesaReceiptNo ||
            (queried.status === 'completed' ? tx.checkoutRequestId.slice(-10).toUpperCase() : ''),
        });
        res.json({ transaction: updated });
        return;
      }
    } catch {
      // Return current pending state gracefully while customer is entering PIN
    }

    res.json({ transaction: tx });
  } catch (error) {
    handleRouteError(res, error, 'Failed to check M-Pesa status.');
  }
});

app.get('/api/mpesa/unmatched-c2b', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveCurrentUser(req);
    const unmatchedC2B = await getUnmatchedC2BTransactions(user.id);
    res.json({ unmatchedC2B });
  } catch (error) {
    handleRouteError(res, error, 'Failed to fetch incoming M-Pesa payments.');
  }
});

app.post('/api/mpesa/demo-c2b', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveCurrentUser(req);
    const cfg = await getOrCreateMpesaConfig(user.id);
    if (cfg.environment !== 'sandbox') {
      res.status(403).json({ error: 'Demo C2B simulation is only available in Sandbox mode.' });
      return;
    }
    const phone254 = normalizeKenyanPhone(String(req.body?.phoneNumber || '0712345678'));
    const amountCents = Math.max(100, Math.round(Number(req.body?.amountCents ?? 100000)));
    const receipt = `UB${Math.floor(10 + Math.random() * 89)}C2B${Math.floor(100 + Math.random() * 899)}`;
    const tx = await createMpesaTransaction({
      userId: user.id,
      environment: 'sandbox',
      txType: 'c2b_paybill_till',
      phoneNumber: phone254,
      amountCents,
      accountRef: 'DEMO-TILL',
      mpesaReceiptNo: receipt,
      status: 'completed',
      resultDesc: 'Sandbox Demo: Incoming Till/Paybill payment',
      rawPayload: JSON.stringify({ demo: true }),
    });
    res.status(201).json({ transaction: tx });
  } catch (error) {
    handleRouteError(res, error, 'Failed to simulate C2B payment.');
  }
});

app.post('/api/mpesa/reverse', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveCurrentUser(req);
    const cfg = await getOrCreateMpesaConfig(user.id);
    if (!cfg.allowReversals) {
      res.status(403).json({ error: 'M-Pesa reversals are disabled in Settings.' });
      return;
    }
    const mpesaReceiptNo = String(req.body?.mpesaReceiptNo ?? '').trim();
    const amountCents = Math.round(Number(req.body?.amountCents ?? 0));
    const remarks = String(req.body?.remarks ?? 'POS Receipt Reversal').trim();
    const saleId = req.body?.saleId ? Number(req.body.saleId) : null;
    const voidSaleAlso = Boolean(req.body?.voidSaleAlso);

    if (!mpesaReceiptNo || amountCents < 100) {
      res.status(400).json({ error: 'Valid M-Pesa receipt code and amount are required.' });
      return;
    }

    const creds = resolveActiveDarajaCreds(cfg);
    const hasDarajaReversalCreds = Boolean(
      creds.consumerKey && creds.consumerSecret && creds.initiatorName && creds.initiatorPassword,
    );

    if (!hasDarajaReversalCreds && creds.environment === 'sandbox') {
      const tx = await createMpesaTransaction({
        userId: user.id,
        saleId,
        environment: 'sandbox',
        txType: 'reversal',
        phoneNumber: '',
        amountCents,
        accountRef: mpesaReceiptNo,
        mpesaReceiptNo,
        status: 'reversed',
        resultDesc: 'Sandbox Demo: M-Pesa reversal completed.',
        rawPayload: JSON.stringify({ demo: true, remarks }),
      });
      await markMpesaReceiptReversed(user.id, mpesaReceiptNo);
      if (saleId && voidSaleAlso) {
        await voidSale(user.id, saleId);
      }
      res.json({
        transaction: tx,
        demo: true,
        message: 'Sandbox Demo: M-Pesa reversal recorded.',
      });
      return;
    }

    const publicCfg = toPublicMpesaConfig(cfg, resolveAppBaseUrl(req));
    const rev = await initiateDarajaReversal({
      environment: creds.environment,
      consumerKey: creds.consumerKey,
      consumerSecret: creds.consumerSecret,
      shortcode: creds.shortcode,
      initiatorName: creds.initiatorName,
      securityCredential: creds.initiatorPassword,
      transactionId: mpesaReceiptNo,
      amountKes: Math.round(amountCents / 100),
      resultUrl: publicCfg.reversalResultUrl,
      timeoutUrl: publicCfg.reversalResultUrl,
      remarks,
    });

    const tx = await createMpesaTransaction({
      userId: user.id,
      saleId,
      environment: creds.environment,
      txType: 'reversal',
      phoneNumber: '',
      amountCents,
      accountRef: mpesaReceiptNo,
      checkoutRequestId: rev.originatorConversationId,
      merchantRequestId: rev.conversationId,
      mpesaReceiptNo,
      status: 'pending',
      resultDesc: rev.description,
    });

    await markMpesaReceiptReversed(user.id, mpesaReceiptNo);
    if (saleId && voidSaleAlso) {
      await voidSale(user.id, saleId);
    }

    res.json({ transaction: tx, message: rev.description });
  } catch (error) {
    handleRouteError(res, error, 'Failed to initiate M-Pesa reversal.');
  }
});

app.post('/api/mpesa/sms/send', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveCurrentUser(req);
    const cfg = await getOrCreateMpesaConfig(user.id);
    const settings = await getOrCreateStoreSettings(user.id);
    const title = String(req.body?.title ?? 'Store Promotion').trim() || 'Store Promotion';
    const messageTemplate = String(req.body?.message ?? '').trim();
    const personalize = req.body?.personalize !== false;

    if (!messageTemplate) {
      res.status(400).json({ error: 'SMS message body is required.' });
      return;
    }

    // Build deduplicated list of recipients (supports rich {name, phone, company} or legacy phones[])
    const rawRecipients: Array<{ name?: string; phone: string; company?: string }> =
      Array.isArray(req.body?.recipients)
        ? req.body.recipients
        : Array.isArray(req.body?.phones)
          ? (req.body.phones as string[]).map((phone) => ({ phone }))
          : [];

    const seenPhones = new Set<string>();
    const validRecipients: Array<{ name?: string; phone254: string; company?: string }> = [];
    for (const r of rawRecipients) {
      try {
        const phone254 = normalizeKenyanPhone(String(r?.phone ?? ''));
        if (seenPhones.has(phone254)) continue;
        seenPhones.add(phone254);
        validRecipients.push({
          name: r?.name ? String(r.name).trim() : '',
          phone254,
          company: r?.company ? String(r.company).trim() : '',
        });
      } catch {
        // skip invalid phone numbers in bulk selection
      }
    }

    if (validRecipients.length === 0) {
      res.status(400).json({ error: 'No valid Kenyan mobile numbers found for selected recipients.' });
      return;
    }

    const apiKey = cfg.smsApiKey || process.env.SMS_API_KEY || '';
    const isSandboxDemoSms = cfg.smsProvider === 'africastalking_sandbox' && !apiKey;

    if (isSandboxDemoSms) {
      const samplePreview = personalize
        ? personalizePromoMessage(
            messageTemplate,
            validRecipients[0],
            { storeName: settings.storeName, storePhone: settings.storePhone },
            cfg.smsAutoName !== false,
          )
        : messageTemplate;
      const campaign = await createSmsCampaign({
        userId: user.id,
        channel: 'sms',
        title,
        message: messageTemplate,
        recipientCount: validRecipients.length,
        deliveredCount: validRecipients.length,
        provider: 'sandbox_demo',
        status: 'sent',
      });
      res.status(201).json({ campaign, demo: true, samplePreview });
      return;
    }

    if (!cfg.smsEnabled) {
      res.status(400).json({
        error: 'Enable SMS Promotions & Alerts in Settings → SMS & Auto-Detection first.',
      });
      return;
    }

    const needsPerRecipient =
      personalize &&
      (/\{name\}|\{first_name\}|\{company\}/i.test(messageTemplate) ||
        validRecipients.some((r) => Boolean(r.name)));

    let deliveredCount = 0;
    let failedCount = 0;

    if (needsPerRecipient) {
      for (const r of validRecipients) {
        const body = personalizePromoMessage(
          messageTemplate,
          r,
          { storeName: settings.storeName, storePhone: settings.storePhone },
          cfg.smsAutoName !== false,
        );
        try {
          const smsRes = await sendSmsViaGateway({
            provider: cfg.smsProvider,
            username: cfg.smsUsername,
            apiKey,
            senderId: cfg.smsSenderId,
            phones254: [r.phone254],
            message: body,
          });
          deliveredCount += smsRes.deliveredCount;
          failedCount += smsRes.failedCount;
        } catch {
          failedCount += 1;
        }
      }
    } else {
      const body = personalizePromoMessage(
        messageTemplate,
        {},
        { storeName: settings.storeName, storePhone: settings.storePhone },
        false,
      );
      const smsRes = await sendSmsViaGateway({
        provider: cfg.smsProvider,
        username: cfg.smsUsername,
        apiKey,
        senderId: cfg.smsSenderId,
        phones254: validRecipients.map((r) => r.phone254),
        message: body,
      });
      deliveredCount = smsRes.deliveredCount;
      failedCount = smsRes.failedCount;
    }

    const campaign = await createSmsCampaign({
      userId: user.id,
      channel: 'sms',
      title,
      message: messageTemplate,
      recipientCount: validRecipients.length,
      deliveredCount,
      provider: cfg.smsProvider,
      status: failedCount === 0 ? 'sent' : deliveredCount > 0 ? 'partial' : 'failed',
    });

    res.status(201).json({ campaign });
  } catch (error) {
    handleRouteError(res, error, 'Failed to send SMS campaign.');
  }
});

// --- WhatsApp Business Promotions & Test ---

app.post('/api/whatsapp/send', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveCurrentUser(req);
    const cfg = await getOrCreateMpesaConfig(user.id);
    const settings = await getOrCreateStoreSettings(user.id);
    const title = String(req.body?.title ?? 'WhatsApp Promotion').trim() || 'WhatsApp Promotion';
    const messageTemplate = String(req.body?.message ?? '').trim();
    const personalize = req.body?.personalize !== false;

    if (!messageTemplate) {
      res.status(400).json({ error: 'WhatsApp message body is required.' });
      return;
    }

    const rawRecipients: Array<{ name?: string; phone: string; company?: string }> =
      Array.isArray(req.body?.recipients)
        ? req.body.recipients
        : Array.isArray(req.body?.phones)
          ? (req.body.phones as string[]).map((phone) => ({ phone }))
          : [];

    const seenPhones = new Set<string>();
    const validRecipients: Array<{ name: string; phone: string; company: string }> = [];
    for (const r of rawRecipients) {
      try {
        const phone = normalizeAnyPhoneForWhatsApp(String(r?.phone ?? ''));
        if (seenPhones.has(phone)) continue;
        seenPhones.add(phone);
        validRecipients.push({
          name: r?.name ? String(r.name).trim() : '',
          phone,
          company: r?.company ? String(r.company).trim() : '',
        });
      } catch {
        // skip invalid numbers
      }
    }

    if (validRecipients.length === 0) {
      res.status(400).json({ error: 'No valid WhatsApp phone numbers found for selected recipients.' });
      return;
    }

    const provider = cfg.whatsappProvider || 'wa_link';
    const waLinks = validRecipients.map((r) => {
      const text = personalizePromoMessage(
        messageTemplate,
        r,
        { storeName: settings.storeName, storePhone: settings.storePhone },
        personalize,
      );
      return {
        name: r.name || r.phone,
        phone: r.phone,
        message: text,
        url: buildWhatsAppLink(r.phone, text),
      };
    });

    // Click-to-Chat mode (no API key required)
    if (provider === 'wa_link') {
      const campaign = await createSmsCampaign({
        userId: user.id,
        channel: 'whatsapp',
        title,
        message: messageTemplate,
        recipientCount: waLinks.length,
        deliveredCount: waLinks.length,
        provider: 'wa_link',
        status: 'ready',
      });
      res.status(201).json({ campaign, waLinks, mode: 'wa_link' });
      return;
    }

    if (!cfg.whatsappEnabled) {
      res.status(400).json({
        error: 'Enable WhatsApp Promotions in Settings → WhatsApp & Promos first (or switch provider to Click-to-Chat Links).',
      });
      return;
    }

    const accessToken = cfg.whatsappAccessToken || process.env.WHATSAPP_ACCESS_TOKEN || '';
    if (!accessToken) {
      const campaign = await createSmsCampaign({
        userId: user.id,
        channel: 'whatsapp',
        title,
        message: messageTemplate,
        recipientCount: waLinks.length,
        deliveredCount: waLinks.length,
        provider: `${provider}_demo`,
        status: 'sent',
      });
      res.status(201).json({ campaign, waLinks, demo: true });
      return;
    }

    let deliveredCount = 0;
    let failedCount = 0;
    const errors: string[] = [];

    for (const item of waLinks) {
      try {
        const result =
          provider === 'twilio'
            ? await sendWhatsAppViaTwilio({
                accountSid: cfg.whatsappAccountSid,
                authToken: accessToken,
                fromNumber: cfg.whatsappFromNumber,
                toPhoneDigits: item.phone,
                message: item.message,
              })
            : await sendWhatsAppViaMetaCloud({
                phoneNumberId: cfg.whatsappPhoneNumberId,
                accessToken,
                toPhoneDigits: item.phone,
                message: item.message,
                templateName: cfg.whatsappTemplateName,
                templateLang: cfg.whatsappTemplateLang,
              });
        if (result.ok) {
          deliveredCount += 1;
        } else {
          failedCount += 1;
          if (result.error) errors.push(`${item.name}: ${result.error}`);
        }
      } catch (err) {
        failedCount += 1;
        errors.push(`${item.name}: ${err instanceof Error ? err.message : 'Failed'}`);
      }
    }

    const campaign = await createSmsCampaign({
      userId: user.id,
      channel: 'whatsapp',
      title,
      message: messageTemplate,
      recipientCount: waLinks.length,
      deliveredCount,
      provider,
      status: failedCount === 0 ? 'sent' : deliveredCount > 0 ? 'partial' : 'failed',
    });

    res.status(201).json({
      campaign,
      errors: errors.slice(0, 5),
      mode: provider,
    });
  } catch (error) {
    handleRouteError(res, error, 'Failed to send WhatsApp promotion.');
  }
});

app.post('/api/whatsapp/test', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveCurrentUser(req);
    const cfg = await getOrCreateMpesaConfig(user.id);
    const settings = await getOrCreateStoreSettings(user.id);
    const phone = normalizeAnyPhoneForWhatsApp(String(req.body?.phone ?? ''));
    const text = `Test WhatsApp message from ${settings.storeName}. Your WhatsApp integration is ready!`;

    if (cfg.whatsappProvider === 'wa_link') {
      res.json({
        ok: true,
        url: buildWhatsAppLink(phone, text),
        message: 'Click-to-Chat link generated (no API key needed).',
      });
      return;
    }

    const accessToken = cfg.whatsappAccessToken || process.env.WHATSAPP_ACCESS_TOKEN || '';
    if (!accessToken) {
      res.status(400).json({ error: 'Save your WhatsApp Access Token / Auth Token first.' });
      return;
    }

    const result =
      cfg.whatsappProvider === 'twilio'
        ? await sendWhatsAppViaTwilio({
            accountSid: cfg.whatsappAccountSid,
            authToken: accessToken,
            fromNumber: cfg.whatsappFromNumber,
            toPhoneDigits: phone,
            message: text,
          })
        : await sendWhatsAppViaMetaCloud({
            phoneNumberId: cfg.whatsappPhoneNumberId,
            accessToken,
            toPhoneDigits: phone,
            message: text,
            templateName: cfg.whatsappTemplateName,
            templateLang: cfg.whatsappTemplateLang,
          });

    if (!result.ok) {
      res.status(400).json({ error: result.error || 'WhatsApp test message failed.' });
      return;
    }
    res.json({ ok: true, message: `Test WhatsApp sent to +${phone}.` });
  } catch (error) {
    handleRouteError(res, error, 'WhatsApp test failed. Check your credentials and phone number.');
  }
});

// --- Daraja Inbound Webhooks (Verified by per-store cryptographic secret) ---

app.post('/api/mpesa/callback/:secret', async (req, res) => {
  try {
    const cfg = await findMpesaConfigByCallbackSecret(String(req.params.secret ?? ''));
    if (!cfg) {
      res.status(403).json({ error: 'Invalid callback token.' });
      return;
    }
    const cb = req.body?.Body?.stkCallback;
    if (cb && cb.CheckoutRequestID) {
      const tx = await getMpesaTransactionByCheckoutId(cfg.userId, String(cb.CheckoutRequestID));
      if (tx) {
        const resultCode = Number(cb.ResultCode);
        const items: Array<{ Name: string; Value?: unknown }> = cb.CallbackMetadata?.Item ?? [];
        const receiptItem = items.find((i) => i.Name === 'MpesaReceiptNumber');
        const mpesaReceiptNo = receiptItem?.Value ? String(receiptItem.Value) : '';
        const status =
          resultCode === 0 ? 'completed' : resultCode === 1032 ? 'cancelled' : 'failed';

        await updateMpesaTransactionById(tx.id, {
          status,
          mpesaReceiptNo,
          resultDesc: String(cb.ResultDesc ?? ''),
          rawPayload: JSON.stringify(cb).slice(0, 1500),
        });

        if (status === 'completed' && cfg.autoSmsReceipt && cfg.smsEnabled && tx.phoneNumber) {
          const settings = await getOrCreateStoreSettings(cfg.userId);
          const apiKey = cfg.smsApiKey || process.env.SMS_API_KEY || '';
          if (apiKey) {
            sendSmsViaGateway({
              provider: cfg.smsProvider,
              username: cfg.smsUsername,
              apiKey,
              senderId: cfg.smsSenderId,
              phones254: [tx.phoneNumber],
              message: `Confirmed: ${settings.currencySymbol} ${Math.round(tx.amountCents / 100)} received at ${settings.storeName}. Ref: ${mpesaReceiptNo || tx.checkoutRequestId}. Thank you!`,
            }).catch((err) => console.error('Auto SMS receipt failed:', err));
          }
        }
      }
    }
    res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
  } catch (error) {
    console.error('STK callback error:', error);
    res.status(200).json({ ResultCode: 0, ResultDesc: 'Accepted' });
  }
});

app.post('/api/mpesa/c2b/validate/:secret', async (req, res) => {
  const cfg = await findMpesaConfigByCallbackSecret(String(req.params.secret ?? ''));
  if (!cfg) {
    res.status(403).json({ ResultCode: 'C2B00016', ResultDesc: 'Rejected' });
    return;
  }
  res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
});

app.post('/api/mpesa/c2b/confirm/:secret', async (req, res) => {
  try {
    const cfg = await findMpesaConfigByCallbackSecret(String(req.params.secret ?? ''));
    if (!cfg) {
      res.status(403).json({ error: 'Invalid callback token.' });
      return;
    }
    const transId = String(req.body?.TransID ?? '').trim();
    const transAmount = Number(req.body?.TransAmount ?? 0);
    const msisdn = String(req.body?.MSISDN ?? '').trim();
    const billRef = String(req.body?.BillRefNumber ?? '').trim();
    const payerName = [req.body?.FirstName, req.body?.MiddleName, req.body?.LastName]
      .map((part) => String(part ?? '').trim())
      .filter(Boolean)
      .join(' ');
    if (transId && transAmount > 0) {
      if (msisdn || payerName) {
        await upsertCustomerAuto(cfg.userId, {
          name: payerName,
          phone: msisdn,
          sourceTag: 'M-Pesa Till/Paybill',
        }).catch((err) => console.error('C2B auto-save customer failed:', err));
      }
      await createMpesaTransaction({
        userId: cfg.userId,
        environment: cfg.environment,
        txType: 'c2b_paybill_till',
        phoneNumber: msisdn,
        amountCents: Math.round(transAmount * 100),
        accountRef: billRef,
        mpesaReceiptNo: transId,
        status: 'completed',
        resultDesc: payerName
          ? `Auto-detected M-Pesa payment from ${payerName}`
          : 'Auto-detected incoming M-Pesa Till/Paybill payment',
        rawPayload: JSON.stringify(req.body).slice(0, 1500),
      });
    }
    res.json({ ResultCode: 0, ResultDesc: 'Success' });
  } catch (error) {
    console.error('C2B confirm error:', error);
    res.status(200).json({ ResultCode: 0, ResultDesc: 'Accepted' });
  }
});

app.post('/api/mpesa/reversal/result/:secret', async (req, res) => {
  try {
    const cfg = await findMpesaConfigByCallbackSecret(String(req.params.secret ?? ''));
    if (!cfg) {
      res.status(403).json({ error: 'Invalid callback token.' });
      return;
    }
    const result = req.body?.Result;
    if (result?.OriginatorConversationID) {
      const tx = await getMpesaTransactionByCheckoutId(
        cfg.userId,
        String(result.OriginatorConversationID),
      );
      if (tx) {
        const ok = Number(result.ResultCode) === 0;
        await updateMpesaTransactionById(tx.id, {
          status: ok ? 'reversed' : 'failed',
          resultDesc: String(result.ResultDesc ?? ''),
          rawPayload: JSON.stringify(result).slice(0, 1500),
        });
      }
    }
    res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
  } catch (error) {
    console.error('Reversal result error:', error);
    res.status(200).json({ ResultCode: 0, ResultDesc: 'Accepted' });
  }
});

app.use((err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
  const errObj = err as { type?: string; status?: number };
  if (errObj?.type === 'entity.too.large' || errObj?.status === 413) {
    if (req.path.startsWith('/api/')) {
      res.status(413).json({
        error: 'Request payload is too large (max 1 MB). Please upload a smaller image.',
      });
      return;
    }
  }
  if (errObj?.type === 'entity.parse.failed') {
    if (req.path.startsWith('/api/')) {
      res.status(400).json({ error: 'Invalid JSON payload.' });
      return;
    }
  }
  next(err);
});

async function startServer() {
  const PORT = 3000;

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`G-Maarts POS server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
