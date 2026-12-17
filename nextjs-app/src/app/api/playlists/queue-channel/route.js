import { NextResponse } from 'next/server';
import { requirePlaylistAccess } from '../../../../lib/playlistAccess';
import { enqueueAdminChannel, findExistingAdminChannelByUrl } from '../../../../lib/adminDb';

/** Adds a channel found in a playlist to the channel queue (same queue as the admin Channels tab). */
export async function POST(request) {
    const unauthorized = await requirePlaylistAccess();
    if (unauthorized) return unauthorized;
    try {
        const body = await request.json();
        const channelUrl = String(body.channel_url || '').trim();
        const channelName = String(body.channel_name || channelUrl).trim();
        if (!/^https:\/\/www\.youtube\.com\/(@[\w.-]+|channel\/UC[\w-]{22})$/.test(channelUrl)) {
            return NextResponse.json({ error: 'Link kênh không hợp lệ' }, { status: 400 });
        }
        if (await findExistingAdminChannelByUrl(channelUrl)) {
            return NextResponse.json({ error: 'Kênh đã có trong kho' }, { status: 409 });
        }
        const queued = await enqueueAdminChannel({ channelName, channelUrl });
        return NextResponse.json({
            message: queued?.inserted ? 'Đã thêm vào hàng chờ' : 'Kênh đã có trong hàng chờ',
        }, { status: queued?.inserted ? 201 : 200 });
    } catch (err) {
        return NextResponse.json({ error: err.message || 'Không thể thêm kênh' }, { status: 500 });
    }
}
