/**
 * User-submitted channel requests ("Thêm kênh" / "Report kênh").
 *
 * Requests live in the Supabase `channel_sources` table (user_email, action_type,
 * note, channel_url). The app's own channel list lives in local PostgreSQL, so
 * syncing a request means enqueueing + promoting its URL locally and then
 * running the normal YouTube sync + analysis for that channel.
 */
import { getSupabaseAdminClient } from './adminUsers';
import { queueNotificationSafe } from './notifications';
import {
    enqueueAdminChannel,
    findExistingAdminChannelByUrl,
    findQueuedAdminChannelByUrl,
} from './adminDb';

const TABLE = 'channel_sources';
const MAX_REQUESTS = 2000;

function normalizeRequest(row) {
    return {
        id: row.id,
        channel_url: String(row.channel_url || '').trim(),
        action_type: String(row.action_type || 'add').toLowerCase(),
        note: row.note || '',
        user_email: row.user_email || null,
        created_at: row.created_at || null,
    };
}

async function selectRequests(supabase) {
    const ordered = await supabase
        .from(TABLE)
        .select('*')
        .order('created_at', { ascending: false })
        .limit(MAX_REQUESTS);
    if (!ordered.error) return ordered.data || [];

    // Older tables may not have created_at; fall back to unordered rows.
    const plain = await supabase.from(TABLE).select('*').limit(MAX_REQUESTS);
    if (plain.error) throw new Error(plain.error.message || 'Không thể tải yêu cầu kênh từ Supabase');
    return (plain.data || []).reverse();
}

export async function listChannelRequests() {
    const supabase = getSupabaseAdminClient();
    const rows = (await selectRequests(supabase)).map(normalizeRequest);

    // Resolve each distinct URL against the app's channel list once.
    const lookupCache = new Map();
    for (const row of rows) {
        const key = row.channel_url.toLowerCase();
        if (!key || lookupCache.has(key)) continue;
        const [channel, queued] = await Promise.all([
            findExistingAdminChannelByUrl(row.channel_url).catch(() => null),
            findQueuedAdminChannelByUrl(row.channel_url).catch(() => null),
        ]);
        lookupCache.set(key, { channel, queued });
    }

    return rows.map((row) => {
        const { channel = null, queued = null } = lookupCache.get(row.channel_url.toLowerCase()) || {};
        return {
            ...row,
            queued: Boolean(queued),
            app_channel: channel ? {
                id: channel.id,
                channel_name: channel.channel_name,
                channel_thumbnail: channel.channel_thumbnail,
                sync_status: channel.sync_status,
                analysis_status: channel.analysis_status,
                last_sync_at: channel.last_sync_at,
            } : null,
        };
    });
}

export async function getChannelRequest(id) {
    const supabase = getSupabaseAdminClient();
    const { data, error } = await supabase.from(TABLE).select('*').eq('id', id).maybeSingle();
    if (error) throw new Error(error.message || 'Không thể tải yêu cầu kênh');
    return data ? normalizeRequest(data) : null;
}

export async function deleteChannelRequests(ids) {
    const list = (Array.isArray(ids) ? ids : [ids]).filter((id) => id !== null && id !== undefined && id !== '');
    if (!list.length) return 0;

    const supabase = getSupabaseAdminClient();
    const { data, error } = await supabase.from(TABLE).delete().in('id', list).select('id');
    if (error) throw new Error(error.message || 'Không thể xóa yêu cầu kênh');
    return (data || []).length;
}

/**
 * Moves the channels of the given requests into the admin channel queue.
 * Channels already in the app or already queued are skipped.
 */
function channelLabel(url) {
    const clean = String(url || '').replace(/[?#].*$/, '').replace(/\/+$/, '');
    const handle = clean.match(/\/(@[^/]+)/);
    return handle ? handle[1] : clean.split('/').pop() || clean;
}

export async function approveChannelRequests(ids) {
    const wanted = new Set((Array.isArray(ids) ? ids : [ids]).map(String));
    const requests = (await listChannelRequests()).filter((item) => wanted.has(String(item.id)));
    const seen = new Set();
    const result = { queued: 0, skipped: 0 };

    for (const request of requests) {
        const key = request.channel_url.toLowerCase();
        if (!key || seen.has(key)) continue;
        seen.add(key);
        if (request.app_channel || request.queued) {
            result.skipped += 1;
            continue;
        }
        await enqueueAdminChannel({ channelUrl: request.channel_url });
        result.queued += 1;

        // Everyone who asked for this channel hears that it was approved (after admin review).
        const requesters = requests
            .filter((item) => item.action_type === 'add' && item.channel_url.toLowerCase() === key && item.user_email)
            .map((item) => item.user_email);
        await queueNotificationSafe({
            type: 'request_approved',
            title: 'Kênh bạn đề xuất đã được duyệt',
            body: `${channelLabel(request.channel_url)} đã được duyệt và sẽ có video sau lần cập nhật tới.`,
            audience: 'users',
            recipients: requesters,
            meta: { channel_url: request.channel_url },
        });
    }
    return result;
}
