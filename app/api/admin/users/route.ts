import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { verifyAdminCaller, isSuperAdminCaller } from '@/lib/admin-auth';
import { ALLOWED_BUSINESS_ROLES } from '@/app/api/admin/auth/route';

export async function GET(req: NextRequest) {
  const admin = await verifyAdminCaller(req);
  if (!admin) {
    return NextResponse.json(
      { success: false, error: 'Unauthorized: Business Admin access required.' },
      { status: 403 }
    );
  }

  try {
    const db = prisma as any;
    const rows = await db.businessStaffUser?.findMany({
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        totpEnabled: true,
        isActive: true,
        lastLoginAt: true,
        createdAt: true,
      },
    });

    const formatted = (rows || []).map((u: any) => ({
      id: u.id,
      name: u.fullName,
      email: u.email,
      role: u.role,
      status: u.isActive ? 'Active' : 'Inactive',
      totpEnabled: Boolean(u.totpEnabled),
      lastLogin: u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString() : 'Never',
      initials: String(u.fullName || u.email)
        .split(' ')
        .map((w: string) => w[0])
        .join('')
        .toUpperCase()
        .slice(0, 2),
    }));

    return NextResponse.json({
      success: true,
      users: formatted,
      roles: ALLOWED_BUSINESS_ROLES,
      pagination: {
        page: 1,
        limit: formatted.length || 50,
        totalCount: formatted.length,
        totalPages: 1,
      },
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to load business staff accounts.' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const admin = await verifyAdminCaller(req);
  if (!isSuperAdminCaller(admin)) {
    return NextResponse.json(
      { success: false, error: 'Unauthorized: Super Admin privileges required to update staff roles.' },
      { status: 403 }
    );
  }

  try {
    const body = await req.json().catch(() => ({}));
    const staffId = String(body.userId || body.staffId || '').trim();
    const role = body.role ? String(body.role).trim() : undefined;
    const isActive = typeof body.isActive === 'boolean' ? body.isActive : undefined;

    if (!staffId) {
      return NextResponse.json({ success: false, error: 'userId is required.' }, { status: 400 });
    }

    const updateData: Record<string, any> = {};
    if (role !== undefined) {
      if (!ALLOWED_BUSINESS_ROLES.includes(role as any)) {
        return NextResponse.json({ success: false, error: 'Invalid Business Admin role.' }, { status: 400 });
      }
      updateData.role = role;
    }
    if (isActive !== undefined) {
      updateData.isActive = isActive;
    }

    const updated = await (prisma as any).businessStaffUser.update({
      where: { id: staffId },
      data: updateData,
      select: { id: true, email: true, fullName: true, role: true, isActive: true },
    });

    return NextResponse.json({ success: true, user: updated });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to update staff account.' },
      { status: 500 }
    );
  }
}
