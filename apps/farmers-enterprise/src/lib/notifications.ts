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
  } catch (err: any) {
    return {
      configured: true,
      healthy: false,
      senderName: brand.emailSenderName,
      error: err?.message || 'Enterprise SMTP TLS verification failed.',
    };
  }
}
