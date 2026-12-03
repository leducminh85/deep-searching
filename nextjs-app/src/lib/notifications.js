import { getPool } from './localDb';

/**
 * User notifications. Every notification starts as `pending` and reaches users only
 * after an admin sends it from /admin/notifications.
 *
 * audience 'all'   → every user
 * audience 'users' → only the e-mails in `recipients`
 */

export const NOTIFICATION_TYPES = ['channel_added', 'request_approved', 'admin'];
const USER_LIST_LIMIT = 30;

let schemaPromise = null;

export function ensureNotificationSchema() {
    if (!schemaPromise) {
        schemaPromise = (async () => {
            const db = getPool();
            await db.query(`
                CREATE TABLE IF NOT EXISTS notifications (
                    id BIGSERIAL PRIMARY KEY,
                    type TEXT NOT NULL DEFAULT 'admin',
                    title TEXT NOT NULL,
                    body TEXT NOT NULL DEFAULT '',
                    audience TEXT NOT NULL DEFAULT 'all',
                    recipients TEXT[] NOT NULL DEFAULT '{}',
                    status TEXT NOT NULL DEFAULT 'pending',
                    meta JSONB NOT NULL DEFAULT '{}'::jsonb,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    sent_at TIMESTAMPTZ,
                    dismissed_at TIMESTAMPTZ
                )
            `);
            await db.query(`CREATE INDEX IF NOT EXISTS idx_notifications_status ON notifications(status, created_at DESC)`);
            await db.query(`
                CREATE TABLE IF NOT EXISTS notification_reads (
                    notification_id BIGINT NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
                    user_email TEXT NOT NULL,
                    read_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    PRIMARY KEY (notification_id, user_email)
                )
            `);
        })().catch((err) => {
            schemaPromise = null;
            throw err;
        });
    }
    return schemaPromise;
}

const cleanText = (value, max) => String(value ?? '').trim().slice(0, max);
const normalizeEmails = (list) => Array.from(new Set(
    (Array.isArray(list) ? list : [])
        .map((email) => String(email || '').trim().toLowerCase())
        .filter((email) => email.includes('@')),
));

function normalizeRow(row) {
    return {
        id: String(row.id),
        type: row.type,
        title: row.title,
        body: row.body || '',
        audience: row.audience,
        recipients: row.recipients || [],
        status: row.status,
        meta: row.meta || {},
        created_at: row.created_at,
        sent_at: row.sent_at,
        read: row.read === undefined ? undefined : Boolean(row.read),
    };
}

/** Adds a notification to the admin approval queue. Never sends it. */
export async function queueNotification({ type = 'admin', title, body = '', audience = 'all', recipients = [], meta = {} }) {
    const cleanTitle = cleanText(title, 160);
    if (!cleanTitle) throw new Error('Tiêu đề thông báo không được để trống');
    const emails = normalizeEmails(recipients);
    const finalAudience = audience === 'users' ? 'users' : 'all';
    if (finalAudience === 'users' && emails.length === 0) return null;

    await ensureNotificationSchema();
    const result = await getPool().query(`
        INSERT INTO notifications (type, title, body, audience, recipients, meta)
        VALUES ($1, $2, $3, $4, $5, $6::jsonb)
        RETURNING *
    `, [
        NOTIFICATION_TYPES.includes(type) ? type : 'admin',
        cleanTitle,
        cleanText(body, 2000),
        finalAudience,
        finalAudience === 'users' ? emails : [],
        JSON.stringify(meta || {}),
    ]);
    return normalizeRow(result.rows[0]);
}

/** Best-effort wrapper for automatic notifications: a failure must not break the caller. */
export async function queueNotificationSafe(input) {
    try {
        return await queueNotification(input);
    } catch (err) {
        console.error('Failed to queue notification:', err.message || err);
        return null;
    }
}

export async function listAdminNotifications(status = 'pending') {
    await ensureNotificationSchema();
    const order = status === 'pending' ? 'created_at DESC' : status === 'sent' ? 'sent_at DESC' : 'dismissed_at DESC';
    const result = await getPool().query(
        `SELECT * FROM notifications WHERE status = $1 ORDER BY ${order}, id DESC LIMIT 200`,
        [status],
    );
    return result.rows.map(normalizeRow);
}

export async function countNotificationsByStatus() {
    await ensureNotificationSchema();
    const result = await getPool().query(`SELECT status, COUNT(*)::int AS n FROM notifications GROUP BY status`);
    const counts = { pending: 0, sent: 0, dismissed: 0 };
    result.rows.forEach((row) => { counts[row.status] = row.n; });
    return counts;
}

export async function updatePendingNotification(id, { title, body, audience, recipients }) {
    const sets = [];
    const params = [id];
    if (title !== undefined) {
        const cleanTitle = cleanText(title, 160);
        if (!cleanTitle) throw new Error('Tiêu đề thông báo không được để trống');
        params.push(cleanTitle);
        sets.push(`title = $${params.length}`);
    }
    if (body !== undefined) {
        params.push(cleanText(body, 2000));
        sets.push(`body = $${params.length}`);
    }
    if (audience !== undefined) {
        params.push(audience === 'users' ? 'users' : 'all');
        sets.push(`audience = $${params.length}`);
    }
    if (recipients !== undefined) {
        params.push(normalizeEmails(recipients));
        sets.push(`recipients = $${params.length}`);
    }
    if (!sets.length) return null;
    await ensureNotificationSchema();
    const result = await getPool().query(
        `UPDATE notifications SET ${sets.join(', ')} WHERE id = $1 AND status = 'pending' RETURNING *`,
        params,
    );
    return result.rows[0] ? normalizeRow(result.rows[0]) : null;
}

export async function setNotificationsStatus(ids, status) {
    const list = (Array.isArray(ids) ? ids : [ids]).map(String).filter((id) => /^\d+$/.test(id));
    if (!list.length || !['sent', 'dismissed'].includes(status)) return 0;
    await ensureNotificationSchema();
    const column = status === 'sent' ? 'sent_at' : 'dismissed_at';
    const result = await getPool().query(
        `UPDATE notifications SET status = $2, ${column} = NOW() WHERE id = ANY($1::bigint[]) AND status = 'pending'`,
        [list, status],
    );
    return result.rowCount;
}

export async function sendAllPendingNotifications() {
    await ensureNotificationSchema();
    const result = await getPool().query(
        `UPDATE notifications SET status = 'sent', sent_at = NOW() WHERE status = 'pending'`,
    );
    return result.rowCount;
}

const VISIBLE_TO_USER = `n.status = 'sent' AND (n.audience = 'all' OR $1 = ANY(n.recipients))`;

export async function listUserNotifications(userEmail) {
    const email = String(userEmail || '').toLowerCase();
    await ensureNotificationSchema();
    const db = getPool();
    const [items, unread] = await Promise.all([
        db.query(`
            SELECT n.*, (r.user_email IS NOT NULL) AS read
            FROM notifications n
            LEFT JOIN notification_reads r ON r.notification_id = n.id AND r.user_email = $1
            WHERE ${VISIBLE_TO_USER}
            ORDER BY n.sent_at DESC, n.id DESC
            LIMIT ${USER_LIST_LIMIT}
        `, [email]),
        db.query(`
            SELECT COUNT(*)::int AS n
            FROM notifications n
            LEFT JOIN notification_reads r ON r.notification_id = n.id AND r.user_email = $1
            WHERE ${VISIBLE_TO_USER} AND r.user_email IS NULL
        `, [email]),
    ]);
    return {
        items: items.rows.map((row) => {
            const item = normalizeRow(row);
            delete item.recipients;
            return item;
        }),
        unread: unread.rows[0].n,
    };
}

/** Marks the given notifications (or all visible ones when ids is empty) as read. */
export async function markNotificationsRead(userEmail, ids = []) {
    const email = String(userEmail || '').toLowerCase();
    const list = (Array.isArray(ids) ? ids : [ids]).map(String).filter((id) => /^\d+$/.test(id));
    await ensureNotificationSchema();
    const filter = list.length ? 'AND n.id = ANY($2::bigint[])' : '';
    const result = await getPool().query(`
        INSERT INTO notification_reads (notification_id, user_email)
        SELECT n.id, $1 FROM notifications n
        WHERE ${VISIBLE_TO_USER} ${filter}
        ON CONFLICT DO NOTHING
    `, list.length ? [email, list] : [email]);
    return result.rowCount;
}
