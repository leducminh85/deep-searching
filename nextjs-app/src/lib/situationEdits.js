import { ensureUsageSchema, getPool } from './localDb';

// Hand edits made on /duplicate. They are stored apart from video_situations so the daily
// grouping run (scripts/group-situations.mjs), which rebuilds that table, keeps them.
//  - detach: the video leaves its situation group and is never grouped again.
//  - hide:   the video also disappears from every list (the row stays in videos, so the
//            next channel scan does not bring it back, and it can be restored).
export const SITUATION_EDIT_ACTIONS = new Set(['detach', 'hide']);

export async function applySituationEdit(url, action, userEmail) {
    if (!SITUATION_EDIT_ACTIONS.has(action)) throw new Error('Hành động không hợp lệ');
    await ensureUsageSchema();
    const client = await getPool().connect();
    try {
        await client.query('BEGIN');
        const found = await client.query('SELECT id FROM videos WHERE url = $1', [url]);
        const videoId = found.rows[0]?.id;
        if (!videoId) {
            await client.query('ROLLBACK');
            return null;
        }
        await client.query(
            `INSERT INTO video_situation_edits (video_id, action, user_email)
             VALUES ($1, $2, $3)
             ON CONFLICT (video_id) DO UPDATE SET action = EXCLUDED.action, user_email = EXCLUDED.user_email, created_at = NOW()`,
            [videoId, action, userEmail],
        );
        const removed = await client.query('DELETE FROM video_situations WHERE video_id = $1 RETURNING group_id', [videoId]);
        const groupId = removed.rows[0]?.group_id ?? null;
        // A group left with one video is no longer a duplicate.
        if (groupId !== null) {
            await client.query(
                `DELETE FROM video_situations WHERE group_id = $1
                 AND (SELECT COUNT(*) FROM video_situations WHERE group_id = $1) < 2`,
                [groupId],
            );
        }
        await client.query('COMMIT');
        return { videoId, groupId };
    } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
    } finally {
        client.release();
    }
}

// Undo: the video shows again; it rejoins a group at the next daily grouping run.
export async function undoSituationEdit(url) {
    await ensureUsageSchema();
    const result = await getPool().query(
        `DELETE FROM video_situation_edits
         WHERE video_id = (SELECT id FROM videos WHERE url = $1)
         RETURNING video_id`,
        [url],
    );
    return result.rowCount > 0;
}

export async function listSituationEdits(limit = 200) {
    await ensureUsageSchema();
    const result = await getPool().query(
        `SELECT e.action, e.user_email, e.created_at, v.title, v.url, v.channel_name, v.thumbnail
         FROM video_situation_edits e
         INNER JOIN videos v ON v.id = e.video_id
         ORDER BY e.created_at DESC
         LIMIT $1`,
        [limit],
    );
    return result.rows;
}
