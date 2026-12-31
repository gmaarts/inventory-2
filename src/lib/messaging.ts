// Shared SMS & WhatsApp personalization and delivery helpers

export type WhatsAppProvider = 'wa_link' | 'meta_cloud' | 'twilio';

export interface PromoRecipient {
  name?: string;
  phone: string;
  company?: string;
}

export function getFirstName(fullName?: string): string {
  const clean = (fullName ?? '').trim();
  if (!clean) return 'Valued Customer';
  if (/^m-?pesa\b/i.test(clean) || /^walk-?in\b/i.test(clean)) return 'Valued Customer';
  return clean.split(/\s+/)[0] || clean;
}

export function personalizePromoMessage(
  template: string,
  recipient: { name?: string; company?: string },
  store: { storeName: string; storePhone: string },
  autoName = true,
): string {
  const cleanName = (recipient.name ?? '').trim();
  const isPlaceholder =
    !cleanName || /^m-?pesa\b/i.test(cleanName) || /^walk-?in\b/i.test(cleanName);
  const resolvedName = isPlaceholder ? 'Valued Customer' : cleanName;
  const resolvedFirst = isPlaceholder ? 'Valued Customer' : getFirstName(cleanName);

  let output = template
    .replace(/\{name\}/gi, resolvedName)
    .replace(/\{first_name\}/gi, resolvedFirst)
    .replace(/\{company\}/gi, (recipient.company ?? '').trim() || '')
    .replace(/\{store\}/gi, store.storeName)
    .replace(/\{phone\}/gi, store.storePhone);

  // If auto-name is ON and the user forgot to include {name} / {first_name}, prepend greeting cleanly
  if (
    autoName &&
    !isPlaceholder &&
    !/\{name\}|\{first_name\}/i.test(template) &&
    !output.toLowerCase().includes(resolvedFirst.toLowerCase())
  ) {
    output = `Hi ${resolvedFirst}, ${output.charAt(0).toLowerCase()}${output.slice(1)}`;
  }

  return output.trim();
}

export function normalizeAnyPhoneForWhatsApp(raw: string): string {
  const digits = raw.replace(/[^\d]/g, '');
  if (digits.startsWith('0') && digits.length === 10) {
    return `254${digits.slice(1)}`;
  }
  if ((digits.startsWith('7') || digits.startsWith('1')) && digits.length === 9) {
    return `254${digits}`;
  }
  if (digits.length >= 10 && digits.length <= 15) {
    return digits;
  }
  throw new Error('Enter a valid phone number including country code (e.g. 0712345678 or 254712345678).');
}

export function buildWhatsAppLink(phoneDigits: string, message: string): string {
  const clean = phoneDigits.replace(/[^\d]/g, '');
  return `https://wa.me/${clean}?text=${encodeURIComponent(message)}`;
}

export async function sendWhatsAppViaMetaCloud(params: {
  phoneNumberId: string;
  accessToken: string;
  toPhoneDigits: string;
  message: string;
  templateName?: string;
  templateLang?: string;
}): Promise<{ ok: boolean; messageId?: string; error?: string }> {
  const phoneId = params.phoneNumberId.trim();
  const token = params.accessToken.trim();
  if (!phoneId || !token) {
    throw new Error('Configure Meta Phone Number ID and Access Token in Settings → WhatsApp.');
  }

  const endpoint = `https://graph.facebook.com/v21.0/${encodeURIComponent(phoneId)}/messages`;
  const templateName = (params.templateName ?? '').trim();

  const body = templateName
    ? {
        messaging_product: 'whatsapp',
        to: params.toPhoneDigits,
        type: 'template',
        template: {
          name: templateName,
          language: { code: (params.templateLang ?? 'en_US').trim() || 'en_US' },
          components: [
            {
              type: 'body',
              parameters: [{ type: 'text', text: params.message.slice(0, 1000) }],
            },
          ],
        },
      }
    : {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: params.toPhoneDigits,
        type: 'text',
        text: {
          preview_url: true,
          body: params.message.slice(0, 4096),
        },
      };

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });

  const data = (await res.json().catch(() => ({}))) as {
    messages?: Array<{ id?: string }>;
    error?: { message?: string };
  };

  if (!res.ok) {
    return {
      ok: false,
      error: data.error?.message || `Meta WhatsApp API error (${res.status}).`,
    };
  }

  return {
    ok: true,
    messageId: data.messages?.[0]?.id,
  };
}

export async function sendWhatsAppViaTwilio(params: {
  accountSid: string;
  authToken: string;
  fromNumber: string;
  toPhoneDigits: string;
  message: string;
}): Promise<{ ok: boolean; messageId?: string; error?: string }> {
  const sid = params.accountSid.trim();
  const token = params.authToken.trim();
  const rawFrom = params.fromNumber.trim();
  if (!sid || !token || !rawFrom) {
    throw new Error('Configure Twilio Account SID, Auth Token, and From Number in Settings → WhatsApp.');
  }

  const from = rawFrom.startsWith('whatsapp:') ? rawFrom : `whatsapp:+${rawFrom.replace(/[^\d]/g, '')}`;
  const to = `whatsapp:+${params.toPhoneDigits.replace(/[^\d]/g, '')}`;
  const endpoint = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`;
  const auth = Buffer.from(`${sid}:${token}`).toString('base64');

  const form = new URLSearchParams();
  form.set('From', from);
  form.set('To', to);
  form.set('Body', params.message.slice(0, 1600));

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: form.toString(),
    signal: AbortSignal.timeout(15000),
  });

  const data = (await res.json().catch(() => ({}))) as {
    sid?: string;
    message?: string;
  };

  if (!res.ok) {
    return {
      ok: false,
      error: data.message || `Twilio WhatsApp API error (${res.status}).`,
    };
  }

  return { ok: true, messageId: data.sid };
}
