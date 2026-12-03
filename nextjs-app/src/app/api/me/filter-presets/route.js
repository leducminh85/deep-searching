import { NextResponse } from 'next/server';
import { requireUserEmail, errorResponse } from '../_user';
import { createFilterPreset, deleteFilterPreset, listFilterPresets, updateFilterPreset } from '../../../../lib/userFeatures';

export const runtime = 'nodejs';

export async function GET() {
    const { email, response } = await requireUserEmail();
    if (response) return response;
    try {
        return NextResponse.json({ items: await listFilterPresets(email) });
    } catch (err) {
        return errorResponse(err, 'Không tải được bộ lọc đã lưu');
    }
}

export async function POST(request) {
    const { email, response } = await requireUserEmail();
    if (response) return response;
    try {
        const body = await request.json().catch(() => ({}));
        const item = await createFilterPreset(email, body);
        return NextResponse.json({ item, items: await listFilterPresets(email) });
    } catch (err) {
        return errorResponse(err, 'Không lưu được bộ lọc', 400);
    }
}

export async function PATCH(request) {
    const { email, response } = await requireUserEmail();
    if (response) return response;
    try {
        const body = await request.json().catch(() => ({}));
        if (!/^\d+$/.test(String(body.id || ''))) return NextResponse.json({ error: 'Thiếu id' }, { status: 400 });
        const item = await updateFilterPreset(email, String(body.id), { name: body.name, filters: body.filters });
        if (!item) return NextResponse.json({ error: 'Không tìm thấy bộ lọc' }, { status: 404 });
        return NextResponse.json({ item, items: await listFilterPresets(email) });
    } catch (err) {
        return errorResponse(err, 'Không cập nhật được bộ lọc', 400);
    }
}

export async function DELETE(request) {
    const { email, response } = await requireUserEmail();
    if (response) return response;
    try {
        const id = new URL(request.url).searchParams.get('id');
        if (!/^\d+$/.test(id || '')) return NextResponse.json({ error: 'Thiếu id' }, { status: 400 });
        await deleteFilterPreset(email, id);
        return NextResponse.json({ items: await listFilterPresets(email) });
    } catch (err) {
        return errorResponse(err, 'Không xoá được bộ lọc');
    }
}
