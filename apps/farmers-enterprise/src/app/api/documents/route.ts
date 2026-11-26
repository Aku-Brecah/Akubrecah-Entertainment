import { NextRequest, NextResponse } from 'next/server';
import { farmersDb } from '../../../lib/db';
import { createSignedDocumentUrl } from '../../../lib/auth';
import {
  resolveEnterpriseRequestSession,
  writeEnterpriseAuditLog,
} from '../../../lib/session';
import {
  ALLOWED_DOCUMENT_TYPES,
  storePrivateFarmerDocument,
  type FarmerDocumentType,
} from '../../../lib/document-storage';
import { extractClientIp } from '../../../lib/rate-limit';

export async function POST(req: NextRequest) {
  const session = await resolveEnterpriseRequestSession(req);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  if (
    !['CLIENT_ORG_ADMIN', 'CLIENT_FIELD_OFFICER', 'CLIENT_COMPLIANCE_OFFICER', 'INVITED_FARMER'].includes(
      session.actor.role
    )
  ) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
  }

  const formData = await req.formData().catch(() => null);
  if (!formData) {
    return NextResponse.json({ success: false, error: 'Expected multipart/form-data upload.' }, { status: 400 });
  }

  const farmerId = String(formData.get('farmerId') || '').trim();
  const documentType = String(formData.get('documentType') || '') as FarmerDocumentType;
  const file = formData.get('file');

  if (!farmerId || !ALLOWED_DOCUMENT_TYPES.includes(documentType) || !(file instanceof File)) {
    return NextResponse.json(
      { success: false, error: 'Valid farmerId, documentType, and file are required.' },
      { status: 400 }
    );
  }

  if (session.actor.role === 'INVITED_FARMER' && session.actor.farmerId !== farmerId) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
  }

  const farmer = await farmersDb.farmer.findFirst({
    where: { id: farmerId, project: { clientId: session.clientId } },
    select: { id: true, farmerCode: true },
  });
  if (!farmer) {
    return NextResponse.json({ success: false, error: 'Farmer not found.' }, { status: 404 });
  }

  try {
    const buffer = Buffer.from(await file.arrayBuffer());
    const stored = await storePrivateFarmerDocument({
      farmerId: farmer.id,
      documentType,
      originalFileName: file.name,
      buffer,
    });

    const doc = await farmersDb.farmerDocument.create({
      data: {
        farmerId: farmer.id,
        documentType,
        storageKey: stored.storageKey,
        fileName: stored.sanitizedFileName,
        mimeType: stored.mimeType,
        sizeBytes: stored.sizeBytes,
        sha256Checksum: stored.sha256Checksum,
        uploadedByUserId: session.actor.userId,
      },
    });

    const signed = createSignedDocumentUrl({
      documentId: doc.id,
      storageKey: doc.storageKey,
    });

    await writeEnterpriseAuditLog({
      actorUserId: session.actor.userId,
      actorEmail: session.actor.email,
      actorRole: session.actor.role,
      action: 'DOCUMENT_UPLOADED',
      resource: 'FarmerDocument',
      resourceId: doc.id,
      ipAddress: extractClientIp(req),
      details: { farmerId: farmer.id, documentType, sizeBytes: stored.sizeBytes, provider: stored.provider },
    });

    return NextResponse.json({ success: true, document: doc, signedUrl: signed.signedUrl }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Document upload failed.' },
      { status: 400 }
    );
  }
}
