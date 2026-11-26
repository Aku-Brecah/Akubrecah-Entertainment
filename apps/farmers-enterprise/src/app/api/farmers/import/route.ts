import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { farmersDb } from '../../../../lib/db';
import { ensureEnterpriseBootstrap } from '../../../../lib/bootstrap';
import {
  resolveEnterpriseRequestSession,
  writeEnterpriseAuditLog,
} from '../../../../lib/session';
import {
  generateFarmerImportTemplateCsv,
  generateImportErrorReportCsv,
  processFarmerBatchInChunks,
  type RawFarmerImportRow,
} from '../../../../lib/farmer-onboarding';
import { checkEnterpriseRateLimit, extractClientIp } from '../../../../lib/rate-limit';

/**
 * RFC 4180 compliant CSV parser for 10,000+ farmer bulk uploads.
 */
function parseCsvTextToFarmerRows(csvText: string): RawFarmerImportRow[] {
  const lines: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i++) {
    const ch = csvText[i]!;
    if (inQuotes) {
      if (ch === '"' && csvText[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && csvText[i + 1] === '\n') i++;
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) lines.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    if (row.some((cell) => cell.length > 0)) lines.push(row);
  }

  if (lines.length < 2) return [];
  const headerMap = new Map<string, number>();
  lines[0]!.forEach((h, idx) => {
    headerMap.set(h.toLowerCase().replace(/[\s-]+/g, '_'), idx);
  });

  const get = (cols: string[], ...keys: string[]) => {
    for (const k of keys) {
      const idx = headerMap.get(k);
      if (idx !== undefined && cols[idx] !== undefined) return cols[idx]!;
    }
    return '';
  };

  return lines.slice(1).map((cols, idx) => ({
    rowNumber: idx + 2,
    farmerReference: get(cols, 'farmer_reference', 'reference', 'ref') || undefined,
    fullName: get(cols, 'full_name', 'name', 'farmer_name'),
    nationalId: get(cols, 'national_id', 'id_number', 'id'),
    phoneNumber: get(cols, 'phone_number', 'phone', 'mobile'),
    email: get(cols, 'email') || undefined,
    county: get(cols, 'county'),
    subCounty: get(cols, 'sub_county', 'subcounty') || undefined,
    ward: get(cols, 'ward') || undefined,
    village: get(cols, 'village', 'location') || undefined,
    cooperative: get(cols, 'cooperative', 'coop') || undefined,
    existingKraPin: get(cols, 'existing_kra_pin', 'kra_pin', 'pin') || undefined,
  }));
}

export async function GET(req: NextRequest) {
  const session = await resolveEnterpriseRequestSession(req);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  if (req.nextUrl.searchParams.get('template') === '1') {
    return new NextResponse(generateFarmerImportTemplateCsv(), {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="akubrecah_farmers_import_template.csv"',
      },
    });
  }
  return NextResponse.json({
    success: true,
    maxRecommendedChunkSize: 500,
    templateUrl: '/api/farmers/import?template=1',
  });
}

export async function POST(req: NextRequest) {
  const session = await resolveEnterpriseRequestSession(req);
  if (
    !session ||
    !['CLIENT_ORG_ADMIN', 'CLIENT_FIELD_OFFICER', 'CLIENT_COMPLIANCE_OFFICER', 'AKUBRECAH_PROJECT_ADMIN'].includes(
      session.actor.role
    )
  ) {
    return NextResponse.json(
      { success: false, error: 'Forbidden: Only authorized onboarding officers/admins may import farmer batches.' },
      { status: 403 }
    );
  }

  const ip = extractClientIp(req);
  const rl = await checkEnterpriseRateLimit({
    key: `farmers_import:${session.actor.userId}`,
    limit: 20,
    windowSeconds: 60,
  });
  if (!rl.allowed) {
    return NextResponse.json({ success: false, error: 'Import rate limit exceeded. Wait 60 seconds.' }, { status: 429 });
  }

  const contentType = req.headers.get('content-type') || '';
  let rows: RawFarmerImportRow[] = [];
  let sourceFileName = 'batch_upload.csv';
  let chunkSize = 250;
  let resumeAfterRowNumber = 0;

  if (contentType.includes('multipart/form-data')) {
    const formData = await req.formData();
    const file = formData.get('file');
    if (!(file instanceof File)) {
      return NextResponse.json({ success: false, error: 'CSV file is required in form field "file".' }, { status: 400 });
    }
    sourceFileName = file.name || 'farmers_upload.csv';
    const text = await file.text();
    rows = parseCsvTextToFarmerRows(text);
  } else if (contentType.includes('text/csv')) {
    const text = await req.text();
    rows = parseCsvTextToFarmerRows(text);
  } else {
    const body = await req.json().catch(() => ({}));
    if (typeof body.csvText === 'string') {
      rows = parseCsvTextToFarmerRows(body.csvText);
      sourceFileName = String(body.fileName || 'pasted_farmers.csv');
    } else if (Array.isArray(body.rows)) {
      rows = body.rows as RawFarmerImportRow[];
      sourceFileName = String(body.fileName || 'api_farmers.json');
    }
    chunkSize = Number(body.chunkSize || 250);
    resumeAfterRowNumber = Number(body.resumeAfterRowNumber || 0);
  }

  if (rows.length === 0) {
    return NextResponse.json({ success: false, error: 'No farmer rows supplied for import.' }, { status: 400 });
  }

  const ctx = await ensureEnterpriseBootstrap();

  // Load existing hashes from DB for true cross-batch deduplication
  const existingFarmers = await farmersDb.farmer.findMany({
    where: { projectId: ctx.projectId },
    select: { nationalIdHash: true, kraPinHash: true },
  });
  const existingNationalIdHashes = new Set(existingFarmers.map((f) => f.nationalIdHash));
  const existingPinHashes = new Set(
    existingFarmers.map((f) => f.kraPinHash).filter((h): h is string => Boolean(h))
  );

  const batchCode = `BATCH-${new Date().getFullYear()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const idempotencyKey = crypto
    .createHash('sha256')
    .update(`${ctx.projectId}:${sourceFileName}:${rows.length}:${Date.now()}`)
    .digest('hex');

  const batch = await farmersDb.farmerBatch.create({
    data: {
      projectId: ctx.projectId,
      batchCode,
      sourceFileName: sourceFileName.slice(0, 180),
      sourceFormat: 'CSV',
      idempotencyKey,
      totalRows: rows.length,
      chunkSize: Math.max(50, Math.min(1000, chunkSize)),
      status: 'PROCESSING',
      uploadedByUserId: session.actor.userId,
      startedAt: new Date(),
    },
  });

  const result = await processFarmerBatchInChunks({
    rows,
    existingNationalIdHashes,
    existingPinHashes,
    chunkSize,
    resumeAfterRowNumber,
    onChunkProcessed: async (chunkRecords) => {
      if (chunkRecords.length === 0) return;
      await farmersDb.farmer.createMany({
        data: chunkRecords.map((rec) => ({
          projectId: ctx.projectId,
          batchId: batch.id,
          farmerCode: rec.farmerCode,
          externalReference: rec.externalReference,
          fullName: rec.fullName,
          nationalIdEncrypted: rec.nationalIdEncrypted,
          nationalIdHash: rec.nationalIdHash,
          nationalIdMasked: rec.nationalIdMasked,
          phoneNumber: rec.phoneNumber,
          email: rec.email,
          county: rec.county,
          subCounty: rec.subCounty,
          ward: rec.ward,
          village: rec.village,
          cooperative: rec.cooperative,
          pinCategory: rec.pinCategory,
          kraPinEncrypted: rec.kraPinEncrypted,
          kraPinHash: rec.kraPinHash,
          kraPinMasked: rec.kraPinMasked,
          onboardingStatus: rec.onboardingStatus,
        })),
        skipDuplicates: true,
      });
    },
  });

  if (result.errors.length > 0) {
    await farmersDb.farmerImportError.createMany({
      data: result.errors.slice(0, 5000).map((e) => ({
        batchId: batch.id,
        originalRowNumber: e.originalRowNumber,
        farmerReference: e.farmerReference,
        invalidField: e.invalidField,
        validationError: e.validationError,
        requiredCorrection: e.requiredCorrection,
      })),
    });
  }

  const finalStatus = result.errors.length > 0 ? 'COMPLETED_WITH_ERRORS' : 'COMPLETED';
  await farmersDb.farmerBatch.update({
    where: { id: batch.id },
    data: {
      processedRows: result.processedRows,
      validRows: result.validRows,
      duplicateRows: result.duplicateRows,
      invalidRows: result.invalidRows,
      existingPinRows: result.existingPinRows,
      lastProcessedRowNum: result.lastProcessedRowNumber,
      status: finalStatus,
      completedAt: new Date(),
    },
  });

  await writeEnterpriseAuditLog({
    actorUserId: session.actor.userId,
    actorEmail: session.actor.email,
    actorRole: session.actor.role,
    action: 'BATCH_UPLOAD',
    resource: 'FarmerBatch',
    resourceId: batch.id,
    ipAddress: ip,
    details: {
      batchCode,
      sourceFileName,
      totalRows: result.totalRows,
      validRows: result.validRows,
      duplicateRows: result.duplicateRows,
      invalidRows: result.invalidRows,
    },
  });

  return NextResponse.json({
    success: true,
    batchId: batch.id,
    batchCode,
    status: finalStatus,
    summary: {
      totalRows: result.totalRows,
      processedRows: result.processedRows,
      validRows: result.validRows,
      duplicateRows: result.duplicateRows,
      invalidRows: result.invalidRows,
      existingPinRows: result.existingPinRows,
      chunksProcessed: result.chunksProcessed,
      lastProcessedRowNumber: result.lastProcessedRowNumber,
    },
    errorReportCsv: result.errors.length > 0 ? generateImportErrorReportCsv(result.errors) : null,
  });
}
