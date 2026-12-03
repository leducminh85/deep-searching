import { NextResponse } from 'next/server';
import { requireUserEmail, errorResponse } from '../_user';
import { listUserNotifications, markNotificationsRead } from '../../../../lib/notifications';

export const runtime = 'nodejs';

export async function GET() {
    const { email, response } = await requireUserEmail();
    if (response) return response;
    try {
        return NextResponse.json(await listUserNotifications(email));
    } catch (err) {
        return errorResponse(err, 'Không tải được thông báo');
    }
}

/** POST { ids?: string[] } marks those (or all) notifications as read. */
export async function POST(request) {
    const { email, response } = await requireUserEmail();
    if (response) return response;
    try {
        const body = await request.json().catch(() => ({}));
        await markNotificationsRead(email, body.ids || []);
        return NextResponse.json(await listUserNotifications(email));
    } catch (err) {
        return errorResponse(err, 'Không cập nhật được thông báo');
    }
}
