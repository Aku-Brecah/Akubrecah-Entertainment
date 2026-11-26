/**
 * Product C — Official KRA eTIMS OSCU/VSCU HTTP Transmission Adapter
 *
 * Non-Negotiable Compliance Rules:
 *  - NEVER fabricates KRA receipt numbers, signatures, or accepted statuses.
 *  - Enforces assertEtimsSubmissionAllowed() hard safety gate before any network transmission.
 *  - Logs every request/response in EtimsSubmissionLog and locks transmitted invoices immutably.
 */

import { farmersDb } from './db';
import {
  assertEtimsSubmissionAllowed,
  getEtimsConfigFromEnv,
  type EtimsEnvironmentConfig,
} from './etims-reverse-invoicing';

export interface EtimsTransmissionOutcome {
  transmitted: boolean;
  accepted: boolean;
  environment: 'sandbox' | 'production';
  channel: 'OSCU' | 'VSCU';
  httpStatus: number | null;
  resultCode: string | null;
  resultMessage: string;
  kraReceiptNumber?: string | null;
  kraInternalData?: string | null;
  kraReceiptSignature?: string | null;
  kraSdcId?: string | null;
  durationMs: number;
}

export async function transmitPayloadToKraEtims(params: {
  invoiceId: string;
  endpointPath: string;
  payload: Record<string, unknown>;
  config?: EtimsEnvironmentConfig;
}): Promise<EtimsTransmissionOutcome> {
  const config = params.config ?? getEtimsConfigFromEnv();
  const gate = assertEtimsSubmissionAllowed(config);
  const start = Date.now();

  if (!gate.allowed) {
    return {
      transmitted: false,
      accepted: false,
      environment: config.environment,
      channel: config.channel,
      httpStatus: null,
      resultCode: 'SAFETY_GATE_BLOCKED',
      resultMessage: gate.reason || 'KRA eTIMS submission gate blocked transmission.',
      durationMs: Date.now() - start,
    };
  }

  const baseUrl = (config.channel === 'VSCU' ? config.vscuBaseUrl : config.oscuBaseUrl).replace(
    /\/+$/,
    ''
  );
  const fullUrl = `${baseUrl}${params.endpointPath}`;

  let httpStatus: number | null = null;
  let responseBody: Record<string, unknown> | null = null;
  let resultCode: string | null = null;
  let resultMessage = 'No response received from KRA eTIMS endpoint.';
  let accepted = false;
  let kraReceiptNumber: string | null = null;
  let kraInternalData: string | null = null;
  let kraReceiptSignature: string | null = null;
  let kraSdcId: string | null = null;

  try {
    const res = await fetch(fullUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        tin: config.buyerTin,
        bhfId: process.env.ETIMS_BUYER_BHF_ID || '00',
        ...(config.cmcKey ? { cmcKey: config.cmcKey } : {}),
      },
      body: JSON.stringify(params.payload),
      signal: AbortSignal.timeout(15000),
    });

    httpStatus = res.status;
    const rawText = await res.text();
    try {
      responseBody = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      responseBody = { rawText: rawText.slice(0, 2000) };
    }

    resultCode = responseBody?.resultCd ? String(responseBody.resultCd) : String(res.status);
    resultMessage = responseBody?.resultMsg
      ? String(responseBody.resultMsg)
      : res.ok
        ? 'Response received from KRA eTIMS.'
        : `KRA eTIMS returned HTTP ${res.status}.`;

    const dataObj = (responseBody?.data as Record<string, unknown> | undefined) ?? undefined;
    // KRA eTIMS official success code is "000"
    if (res.ok && resultCode === '000' && dataObj) {
      accepted = true;
      kraReceiptNumber = dataObj.rcptNo ? String(dataObj.rcptNo) : null;
      kraInternalData = dataObj.intrlData ? String(dataObj.intrlData) : null;
      kraReceiptSignature = dataObj.rcptSign ? String(dataObj.rcptSign) : null;
      kraSdcId = dataObj.sdcId ? String(dataObj.sdcId) : null;
    }
  } catch (err) {
    resultCode = 'NETWORK_ERROR';
    resultMessage =
      err instanceof Error ? err.message : 'Unable to reach KRA eTIMS OSCU/VSCU endpoint.';
    responseBody = { error: resultMessage };
  }

  const durationMs = Date.now() - start;

  await farmersDb.etimsSubmissionLog.create({
    data: {
      invoiceId: params.invoiceId,
      environment: config.environment,
      channel: config.channel,
      endpointPath: params.endpointPath,
      requestPayload: params.payload as object,
      responseStatusCode: httpStatus,
      responseBody: (responseBody ?? {}) as object,
      resultCode,
      resultMessage,
      durationMs,
    },
  });

  return {
    transmitted: true,
    accepted,
    environment: config.environment,
    channel: config.channel,
    httpStatus,
    resultCode,
    resultMessage,
    kraReceiptNumber,
    kraInternalData,
    kraReceiptSignature,
    kraSdcId,
    durationMs,
  };
}
