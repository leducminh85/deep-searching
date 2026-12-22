import { NextResponse } from 'next/server';
import { createClient } from '../../../../utils/supabase/server';
import { applySituationEdit, listSituationEdits, SITUATION_EDIT_ACTIONS, undoSituationEdit } from '../../../../lib/situationEdits';

async function currentUser() {
    try {
        const supabase = await createClient();
        const { data, error } = await supabase.auth.getUser();
        return error ? null : data.user;
    } catch {
        return null;
    }
}

export async function GET() {
    const user = await currentUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    try {
        return NextResponse.json({ edits: await listSituationEdits() });
    } catch (err) {
        return NextResponse.json({ error: err.message }, { status: 500 });
    }
}

// { url, action: 'detach' | 'hide' }
export async function POST(request) {
    const user = await currentUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const body = await request.json().catch(() => ({}));
    const url = typeof body.url === 'string' ? body.url.trim() : '';
    if (!url || !SITUATION_EDIT_ACTIONS.has(body.action)) {
        return NextResponse.json({ error: 'Thiếu link video hoặc hành động không hợp lệ' }, { status: 400 });
    }
    try {
        const result = await applySituationEdit(url, body.action, user.email);
        if (!result) return NextResponse.json({ error: 'Không tìm thấy video trong kho' }, { status: 404 });
        return NextResponse.json({ ok: true, ...result });
    } catch (err) {
        return NextResponse.json({ error: err.message }, { status: 500 });
    }
}

// ?url=<video url>
export async function DELETE(request) {
    const user = await currentUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const url = new URL(request.url).searchParams.get('url') || '';
    if (!url) return NextResponse.json({ error: 'Thiếu link video' }, { status: 400 });
    try {
        return NextResponse.json({ ok: await undoSituationEdit(url) });
    } catch (err) {
        return NextResponse.json({ error: err.message }, { status: 500 });
    }
}
