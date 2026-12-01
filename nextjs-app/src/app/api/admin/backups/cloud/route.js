import { NextResponse } from 'next/server';
import { requireAdmin } from '../../../../../lib/adminAuth';
import { getCloudBackupStatus, startCloudBackup } from '../../../../../lib/cloudBackupTask';

export const runtime = 'nodejs';

export async function GET() {
    const unauthorized = await requireAdmin();
    if (unauthorized) return unauthorized;

    return NextResponse.json(getCloudBackupStatus());
}

export async function POST() {
    const unauthorized = await requireAdmin();
    if (unauthorized) return unauthorized;

    try {
        const result = startCloudBackup({ trigger: 'manual' });
        return NextResponse.json({ started: result.started, ...result.status }, { status: result.started ? 202 : 200 });
    } catch (err) {
        return NextResponse.json({ error: err.message || 'Không thể bắt đầu sao lưu đám mây' }, { status: 409 });
    }
}
