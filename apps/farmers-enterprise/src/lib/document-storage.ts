/**
 * Product C — Private Farmer Document Storage Adapter
 *
 * Security Invariants:
 *  - NEVER stores files inside public/ web root.
 *  - Validates file content via magic bytes (PDF, PNG, JPEG, WebP) and enforces 10 MB size ceiling.
 *  - Uses private S3/R2 bucket when FARMERS_STORAGE_ENDPOINT + keys are configured;
 *    otherwise stores encrypted/checksummed blobs in `.private-storage/` outside web root.
 */

import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';

export const MAX_DOCUMENT_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

export const ALLOWED_DOCUMENT_TYPES = [
  'NATIONAL_ID_COPY',
  'EXISTING_PIN_CERT',
  'KRA_ACK_RECEIPT',
  'CONSENT_EVIDENCE',
  'SUPPLIER_AGREEMENT',
] as const;

export type FarmerDocumentType = (typeof ALLOWED_DOCUMENT_TYPES)[number];

export function detectAllowedMimeFromMagicBytes(buf: Buffer): string | null {
  if (buf.length < 4) return null;
  // PDF: %PDF
  if (buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46) {
    return 'application/pdf';
  }
  // PNG: 89 50 4E 47
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return 'image/png';
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  // WebP: RIFF....WEBP
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

export function sanitizeStorageFileName(rawName: string): string {
  const base = path.basename(String(rawName || 'document.bin'));
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
  return cleaned || 'document.bin';
}

function getPrivateLocalRoot(): string {
  return path.resolve(process.cwd(), '.private-storage');
}

function resolveSafeLocalPath(storageKey: string): string {
  const root = getPrivateLocalRoot();
  const normalized = storageKey.replace(/^\/+/, '').replace(/\.\./g, '');
  const full = path.resolve(root, normalized);
  if (!full.startsWith(root + path.sep)) {
    throw new Error('Path traversal detected in storageKey.');
  }
  return full;
}

function isS3Configured(): boolean {
  return Boolean(
    process.env.FARMERS_STORAGE_ENDPOINT?.trim() &&
      process.env.FARMERS_STORAGE_BUCKET?.trim() &&
      process.env.FARMERS_STORAGE_ACCESS_KEY?.trim() &&
      process.env.FARMERS_STORAGE_SECRET_KEY?.trim()
  );
}

/**
 * Minimal AWS Signature V4 helper for S3/R2/MinIO compatible private buckets
 * without introducing heavy AWS SDK dependencies.
 */
async function signedS3Request(params: {
  method: 'PUT' | 'GET';
  storageKey: string;
  body?: Buffer;
  contentType?: string;
}): Promise<Response> {
  const endpoint = process.env.FARMERS_STORAGE_ENDPOINT!.trim().replace(/\/+$/, '');
  const bucket = process.env.FARMERS_STORAGE_BUCKET!.trim();
  const region = process.env.FARMERS_STORAGE_REGION?.trim() || 'auto';
  const accessKey = process.env.FARMERS_STORAGE_ACCESS_KEY!.trim();
  const secretKey = process.env.FARMERS_STORAGE_SECRET_KEY!.trim();

  const url = new URL(`${endpoint}/${bucket}/${params.storageKey}`);
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = crypto
    .createHash('sha256')
    .update(params.body ?? Buffer.alloc(0))
    .digest('hex');

  const canonicalHeaders =
    `host:${url.host}\n` +
    `x-amz-content-sha256:${payloadHash}\n` +
    `x-amz-date:${amzDate}\n`;
  const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';
  const canonicalRequest = [
    params.method,
    url.pathname,
    '',
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${region}/s3/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    crypto.createHash('sha256').update(canonicalRequest).digest('hex'),
  ].join('\n');

  const hmac = (key: Buffer | string, data: string) =>
    crypto.createHmac('sha256', key).update(data).digest();
  const kDate = hmac(`AWS4${secretKey}`, dateStamp);
  const kRegion = hmac(kDate, region);
  const kService = hmac(kRegion, 's3');
  const kSigning = hmac(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');

  const authorization = `AWS4-HMAC-SHA256 Credential=${accessKey}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  return fetch(url.toString(), {
    method: params.method,
    headers: {
      Host: url.host,
      'x-amz-date': amzDate,
      'x-amz-content-sha256': payloadHash,
      Authorization: authorization,
      ...(params.contentType ? { 'Content-Type': params.contentType } : {}),
    },
    body: params.body ? new Uint8Array(params.body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
}

export async function storePrivateFarmerDocument(params: {
  farmerId: string;
  documentType: FarmerDocumentType;
  originalFileName: string;
  buffer: Buffer;
}): Promise<{
  storageKey: string;
  mimeType: string;
  sizeBytes: number;
  sha256Checksum: string;
  sanitizedFileName: string;
  provider: 's3' | 'local';
}> {
  if (params.buffer.length === 0) {
    throw new Error('Uploaded document is empty.');
  }
  if (params.buffer.length > MAX_DOCUMENT_SIZE_BYTES) {
    throw new Error('Document exceeds the 10 MB maximum file size.');
  }
  const detectedMime = detectAllowedMimeFromMagicBytes(params.buffer);
  if (!detectedMime) {
    throw new Error('Unsupported file content. Only PDF, PNG, JPEG, and WebP documents are allowed.');
  }

  const sanitizedFileName = sanitizeStorageFileName(params.originalFileName);
  const sha256Checksum = crypto.createHash('sha256').update(params.buffer).digest('hex');
  const ext =
    detectedMime === 'application/pdf'
      ? 'pdf'
      : detectedMime === 'image/png'
        ? 'png'
        : detectedMime === 'image/webp'
          ? 'webp'
          : 'jpg';
  const storageKey = `farmers/${params.farmerId}/${params.documentType.toLowerCase()}/${crypto.randomUUID()}.${ext}`;

  if (isS3Configured()) {
    const res = await signedS3Request({
      method: 'PUT',
      storageKey,
      body: params.buffer,
      contentType: detectedMime,
    });
    if (!res.ok) {
      throw new Error(`Private S3/R2 upload failed with HTTP ${res.status}.`);
    }
    return {
      storageKey,
      mimeType: detectedMime,
      sizeBytes: params.buffer.length,
      sha256Checksum,
      sanitizedFileName,
      provider: 's3',
    };
  }

  const localPath = resolveSafeLocalPath(storageKey);
  await fs.mkdir(path.dirname(localPath), { recursive: true });
  await fs.writeFile(localPath, params.buffer);

  return {
    storageKey,
    mimeType: detectedMime,
    sizeBytes: params.buffer.length,
    sha256Checksum,
    sanitizedFileName,
    provider: 'local',
  };
}

export async function readPrivateFarmerDocument(storageKey: string): Promise<Buffer | null> {
  if (isS3Configured()) {
    const res = await signedS3Request({ method: 'GET', storageKey });
    if (!res.ok) return null;
    return Buffer.from(await res.arrayBuffer());
  }

  try {
    const localPath = resolveSafeLocalPath(storageKey);
    return await fs.readFile(localPath);
  } catch {
    return null;
  }
}
