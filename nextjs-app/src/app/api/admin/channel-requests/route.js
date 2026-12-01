import { NextResponse } from 'next/server';
import { requireAdmin } from '../../../../lib/adminAuth';
import {
    approveChannelRequests,
    deleteChannelRequests,
    listChannelRequests,
} from '../../../../lib/channelRequests';

export const runtime = 'nodejs';

export async function GET() {
    const unauthorized = await requireAdmin();
    if (unauthorized) return unauthorized;

    try {
        return NextResponse.json({ requests: await listChannelRequests() });
    } catch (err) {
        return NextResponse.json({ error: err.message || 'Không thể tải yêu cầu kênh' }, { status: 500 });
    }
}

export async function POST(request) {
    const unauthorized = await requireAdmin();
    if (unauthorized) return unauthorized;

    let body = {};
    try {
        body = await request.json();
    } catch {
        return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
    }

    const ids = Array.isArray(body?.ids) ? body.ids : [];
    if (!ids.length) {
        return NextResponse.json({ error: 'Thiếu danh sách yêu cầu' }, { status: 400 });
    }

    try {
        if (body.action === 'delete') {
            const deleted = await deleteChannelRequests(ids);
            return NextResponse.json({ deleted });
        }
        if (body.action === 'approve') {
            const result = await approveChannelRequests(ids);
            return NextResponse.json({
                ...result,
                message: result.queued
                    ? `Đã đưa ${result.queued} kênh vào danh sách chờ`
                    : 'Các kênh này đã có trong app hoặc danh sách chờ',
            });
        }
        return NextResponse.json({ error: 'Unsupported action' }, { status: 400 });
    } catch (err) {
        return NextResponse.json({ error: err.message || 'Không thể xử lý yêu cầu' }, { status: 500 });
    }
}
