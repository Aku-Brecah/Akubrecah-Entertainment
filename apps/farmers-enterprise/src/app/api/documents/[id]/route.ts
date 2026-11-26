import { NextRequest, NextResponse } from 'next/server';
import { farmersDb } from '../../../../lib/db';
import {
  canViewUnmaskedFarmerPii,
  verifySignedDocumentSignature,
} from '../../../../lib/auth';
import {
  resolveEnterpriseRequestSession,
  writeEnterpriseAuditLog,
} from '../../../../lib/session';
import { readPrivateFarmerDocument } from '../../../../lib/document-storage';
import { extractClientIp } from '../../../../lib/rate-limit';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const session = await resolveEnterpriseRequestSession(req);
  const exp = Number(req.nextUrl.searchParams.get('exp') || 0);
  const sig = req.nextUrl.searchParams.get('sig') || '';

  const doc = await farmersDb.farmerDocument.findUnique({
    where: { id },
    include: { farmer: { include: { project: { select: { clientId: true } } } } },
  });

  if (!doc) {
    return NextResponse.json({ success: false, error: 'Document not found.' }, { status: 404 });
  }

  let authorized = false;

  if (exp && sig) {
    authorized = verifySignedDocumentSignature({
      documentId: doc.id,
      storageKey: doc.storageKey,
      exp,
      sig,
    });
  }

  if (!authorized && session) {
    if (doc.farmer.project.clientId === session.clientId) {
      authorized =
        canViewUnmaskedFarmerPii(session.actor, doc.farmerId, session.activeSupportGrant) ||
        session.actor.role === 'CLIENT_FIELD_OFFICER';
    }
  }

  if (!authorized) {
    return NextResponse.json({ success: false, error: 'Forbidden or expired document signature.' }, { status: 403 });
  }

  const data = await readPrivateFarmerDocument(doc.storageKey);
  if (!data) {
    return NextResponse.json({ success: false, error: 'Document blob missing from private storage.' }, { status: 404 });
  }

  if (session) {
    await writeEnterpriseAuditLog({
      actorUserId: session.actor.userId,
      actorEmail: session.actor.email,
      actorRole: session.actor.role,
      action: 'DOCUMENT_DOWNLOADED',
      resource: 'FarmerDocument',
      resourceId: doc.id,
      ipAddress: extractClientIp(req),
      details: { farmerId: doc.farmerId, documentType: doc.documentType },
    });
  }

  return new NextResponse(new Uint8Array(data), {
    status: 200,
    headers: {
      'Content-Type': doc.mimeType,
      'Content-Disposition': `attachment; filename="${doc.fileName.replace(/"/g, '')}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
