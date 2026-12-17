import { NextResponse } from 'next/server';
import { requireAdmin } from '../../../../../lib/adminAuth';
import { listMissingChannels, parsePlaylistScope } from '../../../../../lib/playlistImports';

export async function GET(request) {
    const unauthorized = await requireAdmin();
    if (unauthorized) return unauthorized;
    try {
        const ids = parsePlaylistScope(new URL(request.url).searchParams.get('playlist'));
        return NextResponse.json({ channels: ids.length ? await listMissingChannels(ids) : [] });
    } catch (err) {
        return NextResponse.json({ error: err.message || 'Không thể tải danh sách kênh' }, { status: 500 });
    }
}
