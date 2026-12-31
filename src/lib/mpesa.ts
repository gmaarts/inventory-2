// Safaricom M-Pesa Daraja & SMS Gateway integration helpers

export type DarajaEnvironment = 'sandbox' | 'production';
export type SmsProvider = 'africastalking_sandbox' | 'africastalking_live';

export function getDarajaBaseUrl(env: DarajaEnvironment | string): string {
  return env === 'production'
    ? 'https://api.safaricom.co.ke'
    : 'https://sandbox.safaricom.co.ke';
}

export function getSmsEndpoint(provider: SmsProvider | string): string {
  return provider === 'africastalking_live'
    ? 'https://api.africastalking.com/version1/messaging'
    : 'https://api.sandbox.africastalking.com/version1/messaging';
}

export function getEatTimestamp(date = new Date()): string {
  // Daraja expects East Africa Time (UTC+3) formatted as YYYYMMDDHHmmss
  const eat = new Date(date.getTime() + 3 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    String(eat.getUTCFullYear()) +
    pad(eat.getUTCMonth() + 1) +
    pad(eat.getUTCDate()) +
    pad(eat.getUTCHours()) +
    pad(eat.getUTCMinutes()) +
    pad(eat.getUTCSeconds())
  );
}

export function normalizeKenyanPhone(raw: string): string {
  const digits = raw.replace(/[^\d]/g, '');
  let normalized = digits;
  if (digits.startsWith('0') && digits.length === 10) {
    normalized = `254${digits.slice(1)}`;
  } else if ((digits.startsWith('7') || digits.startsWith('1')) && digits.length === 9) {
    normalized = `254${digits}`;
  }
  if (!/^254(7|1)\d{8}$/.test(normalized)) {
    throw new Error('Enter a valid Kenyan M-Pesa phone number (e.g. 0712345678 or 254712345678).');
  }
  return normalized;
}

export function validateCallbackBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Callback base URL must be a valid https:// URL.');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('Callback base URL must use https://.');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '::1' ||
    host.startsWith('127.') ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    host.startsWith('169.254.') ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
  ) {
    throw new Error('Callback base URL cannot target localhost or private network addresses.');
  }
  return parsed.origin;
}

export function maskSecretValue(val: string): string {
  if (!val) return '';
  if (val.length <= 6) return '••••••';
  return `${val.slice(0, 4)}••••${val.slice(-4)}`;
}

export async function getDarajaAccessToken(
  environment: DarajaEnvironment | string,
  consumerKey: string,
  consumerSecret: string,
): Promise<string> {
  if (!consumerKey || !consumerSecret) {
    throw new Error(
      `Missing Safaricom Daraja ${environment} Consumer Key or Consumer Secret.`,
    );
  }
  const baseUrl = getDarajaBaseUrl(environment);
  const authHeader = Buffer.from(`${consumerKey}:${consumerSecret}`).toString('base64');
  const res = await fetch(`${baseUrl}/oauth/v1/generate?grant_type=client_credentials`, {
    method: 'GET',
    headers: {
      Authorization: `Basic ${authHeader}`,
    },
    signal: AbortSignal.timeout(12000),
  });
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = JSON.parse(text);
  } catch {
    data = {};
  }
  if (!res.ok || typeof data.access_token !== 'string') {
    const msg =
      (typeof data.errorMessage === 'string' && data.errorMessage) ||
      (typeof data.error_description === 'string' && data.error_description) ||
      `Daraja OAuth failed (${res.status}).`;
    throw new Error(msg);
  }
  return data.access_token;
}

export async function initiateDarajaStkPush(params: {
  environment: DarajaEnvironment | string;
  consumerKey: string;
  consumerSecret: string;
  shortcode: string;
  tillOrStore: string;
  passkey: string;
  transactionType: string;
  phone254: string;
  amountKes: number;
  callbackUrl: string;
  accountReference: string;
  transactionDesc: string;
}): Promise<{
  merchantRequestId: string;
  checkoutRequestId: string;
  customerMessage: string;
}> {
  if (!params.shortcode || !params.passkey) {
    throw new Error(`Missing ${params.environment} Business Shortcode or Lipa Na M-Pesa Passkey.`);
  }
  const token = await getDarajaAccessToken(
    params.environment,
    params.consumerKey,
    params.consumerSecret,
  );
  const baseUrl = getDarajaBaseUrl(params.environment);
  const timestamp = getEatTimestamp();
  const password = Buffer.from(`${params.shortcode}${params.passkey}${timestamp}`).toString('base64');
  const amount = Math.max(1, Math.round(params.amountKes));
  const partyB = params.tillOrStore || params.shortcode;

  const res = await fetch(`${baseUrl}/mpesa/stkpush/v1/processrequest`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      BusinessShortCode: params.shortcode,
      Password: password,
      Timestamp: timestamp,
      TransactionType:
        params.transactionType === 'CustomerPayBillOnline'
          ? 'CustomerPayBillOnline'
          : 'CustomerBuyGoodsOnline',
      Amount: amount,
      PartyA: params.phone254,
      PartyB: partyB,
      PhoneNumber: params.phone254,
      CallBackURL: params.callbackUrl,
      AccountReference: params.accountReference.slice(0, 12) || 'GMAARTS',
      TransactionDesc: params.transactionDesc.slice(0, 13) || 'POS Payment',
    }),
    signal: AbortSignal.timeout(15000),
  });

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || data.ResponseCode !== '0') {
    const msg =
      (typeof data.errorMessage === 'string' && data.errorMessage) ||
      (typeof data.ResponseDescription === 'string' && data.ResponseDescription) ||
      `STK Push request failed (${res.status}).`;
    throw new Error(msg);
  }

  return {
    merchantRequestId: String(data.MerchantRequestID ?? ''),
    checkoutRequestId: String(data.CheckoutRequestID ?? ''),
    customerMessage: String(data.CustomerMessage ?? 'STK Push prompt sent to customer phone.'),
  };
}

export async function queryDarajaStkStatus(params: {
  environment: DarajaEnvironment | string;
  consumerKey: string;
  consumerSecret: string;
  shortcode: string;
  passkey: string;
  checkoutRequestId: string;
}): Promise<{
  status: 'pending' | 'completed' | 'failed' | 'cancelled';
  resultDesc: string;
}> {
  const token = await getDarajaAccessToken(
    params.environment,
    params.consumerKey,
    params.consumerSecret,
  );
  const baseUrl = getDarajaBaseUrl(params.environment);
  const timestamp = getEatTimestamp();
  const password = Buffer.from(`${params.shortcode}${params.passkey}${timestamp}`).toString('base64');

  const res = await fetch(`${baseUrl}/mpesa/stkpushquery/v1/query`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      BusinessShortCode: params.shortcode,
      Password: password,
      Timestamp: timestamp,
      CheckoutRequestID: params.checkoutRequestId,
    }),
    signal: AbortSignal.timeout(12000),
  });

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;

  // Daraja returns 500.001.1001 while customer has not yet entered PIN
  if (data.errorCode === '500.001.1001') {
    return {
      status: 'pending',
      resultDesc: 'Waiting for customer to enter M-Pesa PIN...',
    };
  }

  const resultCode = data.ResultCode !== undefined ? String(data.ResultCode) : '';
  const resultDesc = String(data.ResultDesc ?? data.errorMessage ?? '');

  if (resultCode === '0') {
    return { status: 'completed', resultDesc: resultDesc || 'Confirmed via STK Query' };
  }
  if (resultCode === '1032') {
    return { status: 'cancelled', resultDesc: resultDesc || 'Cancelled by customer' };
  }
  if (resultCode !== '') {
    return { status: 'failed', resultDesc: resultDesc || `Declined (code ${resultCode})` };
  }
  return { status: 'pending', resultDesc: resultDesc || 'Processing M-Pesa prompt...' };
}

export async function registerDarajaC2BUrls(params: {
  environment: DarajaEnvironment | string;
  consumerKey: string;
  consumerSecret: string;
  shortcode: string;
  confirmationUrl: string;
  validationUrl: string;
}): Promise<{ responseDescription: string }> {
  const token = await getDarajaAccessToken(
    params.environment,
    params.consumerKey,
    params.consumerSecret,
  );
  const baseUrl = getDarajaBaseUrl(params.environment);
  const endpoint =
    params.environment === 'production'
      ? `${baseUrl}/mpesa/c2b/v2/registerurl`
      : `${baseUrl}/mpesa/c2b/v1/registerurl`;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      ShortCode: params.shortcode,
      ResponseType: 'Completed',
      ConfirmationURL: params.confirmationUrl,
      ValidationURL: params.validationUrl,
    }),
    signal: AbortSignal.timeout(12000),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const msg =
      (typeof data.errorMessage === 'string' && data.errorMessage) ||
      (typeof data.ResponseDescription === 'string' && data.ResponseDescription) ||
      `C2B URL registration failed (${res.status}).`;
    throw new Error(msg);
  }
  return {
    responseDescription: String(
      data.ResponseDescription ?? 'C2B Validation & Confirmation URLs registered.',
    ),
  };
}

export async function initiateDarajaReversal(params: {
  environment: DarajaEnvironment | string;
  consumerKey: string;
  consumerSecret: string;
  shortcode: string;
  initiatorName: string;
  securityCredential: string;
  transactionId: string;
  amountKes: number;
  resultUrl: string;
  timeoutUrl: string;
  remarks: string;
}): Promise<{ originatorConversationId: string; conversationId: string; description: string }> {
  if (!params.initiatorName || !params.securityCredential) {
    throw new Error(
      `Missing ${params.environment} Initiator Name or encrypted Daraja Security Credential.`,
    );
  }
  const token = await getDarajaAccessToken(
    params.environment,
    params.consumerKey,
    params.consumerSecret,
  );
  const baseUrl = getDarajaBaseUrl(params.environment);

  const res = await fetch(`${baseUrl}/mpesa/reversal/v1/request`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      Initiator: params.initiatorName,
      SecurityCredential: params.securityCredential,
      CommandID: 'TransactionReversal',
      TransactionID: params.transactionId,
      Amount: String(Math.max(1, Math.round(params.amountKes))),
      ReceiverParty: params.shortcode,
      RecieverIdentifierType: '11',
      ResultURL: params.resultUrl,
      QueueTimeOutURL: params.timeoutUrl,
      Remarks: params.remarks.slice(0, 100) || 'POS Refund Reversal',
      Occasion: 'POS Refund',
    }),
    signal: AbortSignal.timeout(15000),
  });

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || (data.ResponseCode !== undefined && data.ResponseCode !== '0')) {
    const msg =
      (typeof data.errorMessage === 'string' && data.errorMessage) ||
      (typeof data.ResponseDescription === 'string' && data.ResponseDescription) ||
      `M-Pesa reversal failed (${res.status}).`;
    throw new Error(msg);
  }

  return {
    originatorConversationId: String(data.OriginatorConversationID ?? ''),
    conversationId: String(data.ConversationID ?? ''),
    description: String(data.ResponseDescription ?? 'Reversal request accepted by Daraja.'),
  };
}

export async function sendSmsViaGateway(params: {
  provider: SmsProvider | string;
  username: string;
  apiKey: string;
  senderId: string;
  phones254: string[];
  message: string;
}): Promise<{ deliveredCount: number; failedCount: number }> {
  if (!params.username || !params.apiKey) {
    throw new Error('Configure SMS Username and API Key in Settings → SMS & Auto-Detection.');
  }
  const endpoint = getSmsEndpoint(params.provider);
  const formattedRecipients = params.phones254.map((p) => (p.startsWith('+') ? p : `+${p}`));

  const form = new URLSearchParams();
  form.set('username', params.username);
  form.set('to', formattedRecipients.join(','));
  form.set('message', params.message);
  if (params.senderId.trim() && params.provider === 'africastalking_live') {
    form.set('from', params.senderId.trim());
  }

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      apiKey: params.apiKey,
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: form.toString(),
    signal: AbortSignal.timeout(15000),
  });

  const data = (await res.json().catch(() => ({}))) as {
    SMSMessageData?: {
      Message?: string;
      Recipients?: Array<{ status?: string; statusCode?: number }>;
    };
    message?: string;
  };

  if (!res.ok) {
    throw new Error(data.message || `SMS gateway error (${res.status}).`);
  }

  const recipients = data.SMSMessageData?.Recipients ?? [];
  const deliveredCount = recipients.filter(
    (r) => r.status === 'Success' || r.status === 'Sent' || r.statusCode === 101 || r.statusCode === 100,
  ).length;
  const failedCount = Math.max(0, recipients.length - deliveredCount);

  return { deliveredCount: deliveredCount || formattedRecipients.length, failedCount };
}
