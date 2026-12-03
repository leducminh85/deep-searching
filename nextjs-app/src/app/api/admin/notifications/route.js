import { NextResponse } from 'next/server';
import { requireAdmin } from '../../../../lib/adminAuth';
import {
    countNotificationsByStatus,
    listAdminNotifications,
    queueNotification,
    sendAllPendingNotifications,
    setNotificationsStatus,
    updatePendingNotification,
} from '../../../../lib/notifications';

export const runtime = 'nodejs';

const STATUSES = new Set(['pending', 'sent', 'dismissed']);

export async function GET(request) {
    const unauthorized = await requireAdmin();
    if (unauthorized) return unauthorized;
    try {
        const status = new URL(request.url).searchParams.get('status') || 'pending';
        const [items, counts] = await Promise.all([
            listAdminNotifications(STATUSES.has(status) ? status : 'pending'),
            countNotificationsByStatus(),
        ]);
        return NextResponse.json({ items, counts });
    } catch (err) {
        return NextResponse.json({ error: err.message || 'Không tải được thông báo' }, { status: 500 });
    }
}

/**
 * POST { action: 'create', title, body, audience, recipients }
 *      { action: 'update', id, title, body }
 *      { action: 'send' | 'dismiss', ids }
 *      { action: 'send_all' }
 */
export async function POST(request) {
    const unauthorized = await requireAdmin();
    if (unauthorized) return unauthorized;
    try {
        const body = await request.json().catch(() => ({}));
        let result = {};
        switch (body.action) {
            case 'create':
                result.item = await queueNotification({
                    type: 'admin',
                    title: body.title,
                    body: body.body,
                    audience: body.audience,
                    recipients: body.recipients,
                });
                if (!result.item) throw new Error('Chưa có người nhận hợp lệ');
                break;
            case 'update':
                result.item = await updatePendingNotification(String(body.id || ''), {
                    title: body.title,
                    body: body.body,
                });
                if (!result.item) return NextResponse.json({ error: 'Thông báo không còn ở hàng chờ' }, { status: 404 });
                break;
            case 'send':
                result.count = await setNotificationsStatus(body.ids, 'sent');
                break;
            case 'dismiss':
                result.count = await setNotificationsStatus(body.ids, 'dismissed');
                break;
            case 'send_all':
                result.count = await sendAllPendingNotifications();
                break;
            default:
                return NextResponse.json({ error: 'Hành động không hợp lệ' }, { status: 400 });
        }
        return NextResponse.json({ ...result, counts: await countNotificationsByStatus() });
    } catch (err) {
        return NextResponse.json({ error: err.message || 'Không xử lý được thông báo' }, { status: 400 });
    }
}
