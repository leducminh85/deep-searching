import { NextResponse } from 'next/server';
import { requireUserEmail, errorResponse } from '../_user';
import { addSearchHistory, listSearchHistory } from '../../../../lib/userFeatures';

export const runtime = 'nodejs';

export async function GET() {
    const { email, response } = await requireUserEmail();
    if (response) return response;
    try {
        return NextResponse.json({ items: await listSearchHistory(email) });
    } catch (err) {
        return errorResponse(err, 'Không tải được lịch sử tìm kiếm');
    }
}

export async function POST(request) {
    const { email, response } = await requireUserEmail();
    if (response) return response;
    try {
        const body = await request.json().catch(() => ({}));
        await addSearchHistory(email, body);
        return NextResponse.json({ items: await listSearchHistory(email) });
    } catch (err) {
        return errorResponse(err, 'Không lưu được lịch sử tìm kiếm', 400);
    }
}

