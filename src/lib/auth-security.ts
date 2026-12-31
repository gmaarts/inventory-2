import crypto from 'node:crypto';
import nodemailer from 'nodemailer';

// Session/OTP signing secret: prefer process.env.SESSION_SECRET, fallback to ephemeral random key
const SIGNING_SECRET = process.env.SESSION_SECRET?.trim() || crypto.randomBytes(32).toString('hex');

const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const CUSTOM_TOKEN_PREFIX = 'gm1.';

export interface CustomSessionPayload {
  sub: number;
  uid: string;
  email: string;
  name: string;
  tv: number;
  iat: number;
  exp: number;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
  return `scrypt:${salt}:${derived.toString('hex')}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  if (!storedHash || !storedHash.startsWith('scrypt:')) return false;
  const parts = storedHash.split(':');
  if (parts.length !== 3) return false;
  const [, salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const expected = Buffer.from(keyHex, 'hex');
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(password, salt, expected.length, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
  if (expected.length !== derived.length) return false;
  return crypto.timingSafeEqual(expected, derived);
}

export function isCustomSessionToken(token: string): boolean {
  return token.startsWith(CUSTOM_TOKEN_PREFIX);
}

export function signSessionToken(user: {
  id: number;
  uid: string;
  email: string;
  name: string | null;
  tokenVersion: number;
}): string {
  const now = Date.now();
  const payload: CustomSessionPayload = {
    sub: user.id,
    uid: user.uid,
    email: user.email,
    name: user.name ?? '',
    tv: user.tokenVersion ?? 0,
    iat: now,
    exp: now + SESSION_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', SIGNING_SECRET)
    .update(encoded)
    .digest('base64url');
  return `${CUSTOM_TOKEN_PREFIX}${encoded}.${sig}`;
}

export function verifySessionToken(token: string): CustomSessionPayload | null {
  if (!isCustomSessionToken(token)) return null;
  const body = token.slice(CUSTOM_TOKEN_PREFIX.length);
  const dotIdx = body.indexOf('.');
  if (dotIdx <= 0) return null;
  const encoded = body.slice(0, dotIdx);
  const sig = body.slice(dotIdx + 1);
  if (!encoded || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', SIGNING_SECRET)
    .update(encoded)
    .digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as CustomSessionPayload;
    if (
      typeof parsed.sub !== 'number' ||
      typeof parsed.uid !== 'string' ||
      typeof parsed.email !== 'string' ||
      typeof parsed.exp !== 'number' ||
      parsed.exp < Date.now()
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function generateOtpCode(): string {
  return String(crypto.randomInt(100000, 1000000));
}

export function hashOtpCode(userId: number, code: string): string {
  return crypto
    .createHmac('sha256', SIGNING_SECRET)
    .update(`otp:${userId}:${code.trim()}`)
    .digest('hex');
}

export function verifyOtpCodeHash(userId: number, code: string, storedHash: string): boolean {
  const actual = Buffer.from(hashOtpCode(userId, code), 'hex');
  const expected = Buffer.from(storedHash, 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

export function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return '***';
  const shown = local.slice(0, Math.min(2, local.length));
  return `${shown}***@${domain}`;
}

export function maskPhone(phone: string): string {
  const digits = phone.replace(/[^\d]/g, '');
  if (digits.length <= 5) return '***';
  return `${digits.slice(0, 4)}***${digits.slice(-3)}`;
}

const ALLOWED_SMTP_PORTS = new Set([25, 465, 587, 2525]);

export function validateSmtpHost(rawHost: string): string {
  const host = rawHost.trim().toLowerCase();
  if (!host) return '';
  if (/[\s/\\:@]/.test(host) || host.includes('..')) {
    throw new Error('Enter a valid SMTP hostname (e.g. smtp.gmail.com), without http:// or paths.');
  }
  // Block loopback, link-local, and private network ranges to prevent SSRF / port scanning
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
    /^\[.*\]$/.test(host)
  ) {
    throw new Error('SMTP host cannot point to localhost or private network addresses.');
  }
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host)) {
    throw new Error('SMTP host must be a valid public domain name (e.g. smtp.gmail.com).');
  }
  return host;
}

export function validateSmtpPort(rawPort: number): number {
  const port = Math.round(Number(rawPort));
  if (!ALLOWED_SMTP_PORTS.has(port)) {
    throw new Error('SMTP port must be 25, 465, 587, or 2525.');
  }
  return port;
}

export function validateEmailAddress(raw: string): string {
  const clean = raw.trim().toLowerCase();
  if (!clean) return '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean) || clean.length > 160) {
    throw new Error('Enter a valid email address.');
  }
  return clean;
}

export interface SmtpSendParams {
  host: string;
  port: number;
  secure: boolean;
  username: string;
  password: string;
  fromEmail: string;
  fromName: string;
  toEmail: string;
  subject: string;
  text: string;
  html: string;
}

export async function sendSmtpEmail(params: SmtpSendParams): Promise<void> {
  const safeHost = validateSmtpHost(params.host);
  const safePort = validateSmtpPort(params.port);
  const fromEmail = validateEmailAddress(params.fromEmail || params.username);
  const toEmail = validateEmailAddress(params.toEmail);
  if (!safeHost || !params.username || !params.password || !fromEmail || !toEmail) {
    throw new Error('SMTP configuration is incomplete (host, username, password, and from email required).');
  }

  const transporter = nodemailer.createTransport({
    host: safeHost,
    port: safePort,
    secure: params.secure || safePort === 465,
    auth: {
      user: params.username,
      pass: params.password,
    },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });

  const cleanFromName = params.fromName.replace(/[\r\n"<>]/g, '').trim() || 'POS Account Security';
  await transporter.sendMail({
    from: `"${cleanFromName}" <${fromEmail}>`,
    to: toEmail,
    subject: params.subject,
    text: params.text,
    html: params.html,
  });
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildOtpEmailContent(params: {
  storeName: string;
  recipientName: string;
  code: string;
  expiresMinutes: number;
  isTest?: boolean;
}) {
  const safeStore = escapeHtml(params.storeName || 'G-Maarts POS');
  const safeName = escapeHtml(params.recipientName || 'there');
  const safeCode = escapeHtml(params.code);
  const subject = params.isTest
    ? `${params.storeName} — SMTP Test Email`
    : `${params.storeName} — Password Reset Code: ${params.code}`;
  const text = params.isTest
    ? `Hello ${params.recipientName || 'there'},\n\nYour SMTP email settings for ${params.storeName} are working properly.\n\nNo action is needed.`
    : `Hello ${params.recipientName || 'there'},\n\nYour password reset code for ${params.storeName} is: ${params.code}\n\nThis code expires in ${params.expiresMinutes} minutes. If you did not request this, you can safely ignore this email.`;
  const html = params.isTest
    ? `<div style="font-family:system-ui,-apple-system,sans-serif;max-width:480px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:10px;color:#0f172a;">
        <h2 style="margin:0 0 8px;font-size:18px;">${safeStore}</h2>
        <p style="margin:0 0 12px;color:#475569;font-size:14px;">Hello ${safeName},</p>
        <p style="margin:0;color:#0f172a;font-size:14px;">Your SMTP email configuration is verified and ready for password recovery emails.</p>
      </div>`
    : `<div style="font-family:system-ui,-apple-system,sans-serif;max-width:480px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:10px;color:#0f172a;">
        <h2 style="margin:0 0 8px;font-size:18px;">${safeStore}</h2>
        <p style="margin:0 0 12px;color:#475569;font-size:14px;">Hello ${safeName},</p>
        <p style="margin:0 0 16px;color:#334155;font-size:14px;">Use the verification code below to reset your account password:</p>
        <div style="background:#f8fafc;border:1px solid #cbd5e1;border-radius:8px;padding:16px;text-align:center;font-family:monospace;font-size:28px;font-weight:700;letter-spacing:6px;color:#0f172a;">${safeCode}</div>
        <p style="margin:16px 0 0;color:#64748b;font-size:12px;">This code expires in ${params.expiresMinutes} minutes. If you did not request a password reset, you can safely ignore this message.</p>
      </div>`;
  return { subject, text, html };
}

// Lightweight in-memory rate limiter for auth & OTP routes
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

export function checkRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const bucket = rateBuckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (bucket.count >= maxRequests) {
    return false;
  }
  bucket.count += 1;
  return true;
}
