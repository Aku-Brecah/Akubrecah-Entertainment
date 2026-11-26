/**
 * Product C — Dedicated Enterprise SMTP, Pluggable SMS & WhatsApp Notification Engine (Sections 8.7 & 11)
 *
 * Security & Privacy Rules:
 *  - Client-specific sender name and branding from EnterpriseClient config.
 *  - Strict TLS certificate verification (rejectUnauthorized: true).
 *  - Farmer notifications include invoice reference, purchase date, commodity, quantity, amount,
 *    buyer identification, and support contact — NEVER exposing raw National IDs or full KRA PINs.
 */

import nodemailer from 'nodemailer';
import { getEnterpriseClientBranding } from './client-branding';

export interface FarmerInvoiceNotificationInput {
  farmerName: string;
  invoiceReference: string;
  purchaseDate: string;
  commodity: string;
  quantity: number;
  unitOfMeasurement: string;
  amountKes: number;
}

export function composeFarmerInvoiceNotificationText(
  input: FarmerInvoiceNotificationInput
): string {
  const brand = getEnterpriseClientBranding();
  return [
    `Hello ${input.farmerName},`,
    `${brand.organizationName} has raised a KRA eTIMS Reverse Invoice on your behalf for your produce delivery:`,
    `- Invoice Ref: ${input.invoiceReference}`,
    `- Date: ${input.purchaseDate}`,
    `- Commodity: ${input.commodity} (${input.quantity} ${input.unitOfMeasurement})`,
    `- Amount: KES ${Number(input.amountKes).toLocaleString()}`,
    `No fee is charged to you. For any questions or corrections, contact ${brand.organizationName} at ${brand.supportPhone} or ${brand.supportEmail}.`,
  ].join('\n');
}

export function maskNotificationRecipient(recipient: string): string {
  const clean = String(recipient || '').trim();
  if (clean.includes('@')) {
    const [local, domain] = clean.split('@');
    return `${(local || '').slice(0, 2)}***@${domain || '***'}`;
  }
  if (clean.length <= 4) return '****';
  return `${clean.slice(0, 4)}****${clean.slice(-3)}`;
}

export function createEnterpriseSmtpTransport() {
  const host = process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT) || 587;
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  const secure = process.env.SMTP_SECURE === 'true' || port === 465;

  if (!host || !user || !pass) return null;

  return nodemailer.createTransport({
    host,
    port,
    secure,
    auth: { user, pass },
    tls: { rejectUnauthorized: true },
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 10000,
  });
}

export async function verifyEnterpriseSmtpHealth(): Promise<{
  configured: boolean;
  healthy: boolean;
  senderName: string;
  error?: string;
}> {
  const brand = getEnterpriseClientBranding();
  const transport = createEnterpriseSmtpTransport();
  if (!transport) {
    return {
      configured: false,
      healthy: false,
      senderName: brand.emailSenderName,
      error: 'Enterprise SMTP credentials (SMTP_HOST, SMTP_USER, SMTP_PASS) are not configured.',
    };
  }
  try {
    await transport.verify();
    return { configured: true, healthy: true, senderName: brand.emailSenderName };
  } catch (err: unknown) {
    return {
      configured: true,
      healthy: false,
      senderName: brand.emailSenderName,
      error: err instanceof Error ? err.message : 'Enterprise SMTP TLS verification failed.',
    };
  }
}

export async function sendEnterpriseNotificationChannel(params: {
  channel: 'EMAIL' | 'SMS' | 'WHATSAPP';
  recipient: string;
  subject?: string;
  message: string;
}): Promise<{
  sent: boolean;
  providerMessageId?: string;
  error?: string;
}> {
  const brand = getEnterpriseClientBranding();

  if (params.channel === 'EMAIL') {
    const transport = createEnterpriseSmtpTransport();
    if (!transport) {
      return { sent: false, error: 'Enterprise SMTP is not configured.' };
    }
    try {
      const info = await transport.sendMail({
        from: brand.emailSenderName,
        to: params.recipient,
        replyTo: process.env.SMTP_REPLY_TO || brand.supportEmail,
        subject: params.subject || `${brand.organizationName} — Farmer Notification`,
        text: params.message,
      });
      return { sent: true, providerMessageId: info.messageId };
    } catch (err) {
      return { sent: false, error: err instanceof Error ? err.message : 'SMTP send failed.' };
    }
  }

  if (params.channel === 'SMS') {
    const atApiKey = process.env.AFRICASTALKING_API_KEY?.trim();
    const atUsername = process.env.AFRICASTALKING_USERNAME?.trim();
    const webhookUrl = process.env.SMS_WEBHOOK_URL?.trim();

    if (atApiKey && atUsername) {
      try {
        const form = new URLSearchParams({
          username: atUsername,
          to: params.recipient.startsWith('+') ? params.recipient : `+${params.recipient}`,
          message: params.message,
          ...(process.env.AFRICASTALKING_SENDER_ID
            ? { from: process.env.AFRICASTALKING_SENDER_ID.trim() }
            : {}),
        });
        const res = await fetch('https://api.africastalking.com/version1/messaging', {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/x-www-form-urlencoded',
            apiKey: atApiKey,
          },
          body: form.toString(),
          signal: AbortSignal.timeout(10000),
        });
        if (!res.ok) return { sent: false, error: `Africa's Talking HTTP ${res.status}` };
        return { sent: true, providerMessageId: `AT-${Date.now()}` };
      } catch (err) {
        return { sent: false, error: err instanceof Error ? err.message : 'SMS dispatch failed.' };
      }
    }

    if (webhookUrl) {
      try {
        const res = await fetch(webhookUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(process.env.SMS_WEBHOOK_SECRET
              ? { 'x-webhook-secret': process.env.SMS_WEBHOOK_SECRET }
              : {}),
          },
          body: JSON.stringify({ to: params.recipient, message: params.message }),
          signal: AbortSignal.timeout(10000),
        });
        if (!res.ok) return { sent: false, error: `SMS webhook HTTP ${res.status}` };
        return { sent: true, providerMessageId: `SMSWH-${Date.now()}` };
      } catch (err) {
        return { sent: false, error: err instanceof Error ? err.message : 'SMS webhook failed.' };
      }
    }

    return { sent: false, error: 'No SMS provider configured (AFRICASTALKING_* or SMS_WEBHOOK_URL).' };
  }

  // WHATSAPP via Evolution API
  const waUrl = process.env.WHATSAPP_API_URL?.trim();
  const waKey = process.env.WHATSAPP_API_KEY?.trim();
  const waInstance = process.env.WHATSAPP_INSTANCE_NAME?.trim();
  if (!waUrl || !waKey || !waInstance) {
    return { sent: false, error: 'Enterprise WhatsApp API is not configured.' };
  }
  try {
    const res = await fetch(
      `${waUrl.replace(/\/+$/, '')}/message/sendText/${encodeURIComponent(waInstance)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: waKey },
        body: JSON.stringify({ number: params.recipient, text: params.message }),
        signal: AbortSignal.timeout(10000),
      }
    );
    if (!res.ok) return { sent: false, error: `WhatsApp API HTTP ${res.status}` };
    return { sent: true, providerMessageId: `WA-${Date.now()}` };
  } catch (err) {
    return { sent: false, error: err instanceof Error ? err.message : 'WhatsApp send failed.' };
  }
}
