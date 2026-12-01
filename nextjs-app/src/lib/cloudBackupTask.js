import fs from 'node:fs';
import path from 'node:path';
import { createAdminBackupNdjsonStream } from './adminBackups';
import { assertR2BackupReady, uploadBackupStreamToR2 } from './r2Backups';

const STATUS_DIR = path.join(process.cwd(), 'data');
const STATUS_PATH = path.join(STATUS_DIR, 'cloud-backup-status.json');

const state = globalThis.__wevicCloudBackupTask || { running: false, startedAt: null, trigger: null, promise: null };
globalThis.__wevicCloudBackupTask = state;

function readLastResult() {
    try {
        if (!fs.existsSync(STATUS_PATH)) return null;
        return JSON.parse(fs.readFileSync(STATUS_PATH, 'utf8'));
    } catch {
        return null;
    }
}

function writeLastResult(result) {
    try {
        fs.mkdirSync(STATUS_DIR, { recursive: true });
        const tempPath = `${STATUS_PATH}.tmp`;
        fs.writeFileSync(tempPath, `${JSON.stringify(result, null, 2)}\n`, 'utf8');
        fs.renameSync(tempPath, STATUS_PATH);
    } catch (err) {
        console.error('Failed to write cloud backup status:', err);
    }
}

export function getCloudBackupStatus() {
    let configured = false;
    let configError = null;
    try {
        configured = assertR2BackupReady();
    } catch (err) {
        configError = err.message;
    }

    return {
        running: state.running,
        started_at: state.running ? state.startedAt : null,
        trigger: state.running ? state.trigger : null,
        enabled: configured,
        config_error: configError,
        last: readLastResult(),
    };
}

async function runCloudBackup(trigger) {
    const startedAt = state.startedAt;
    console.info(`[cloud-backup] Started (trigger=${trigger}).`);
    try {
        const result = await uploadBackupStreamToR2(createAdminBackupNdjsonStream(), 'latest.jsonl');
        const record = {
            status: 'success',
            trigger,
            started_at: startedAt,
            finished_at: new Date().toISOString(),
            bucket: result.bucket || null,
            key: result.key || null,
            error: null,
        };
        writeLastResult(record);
        console.info(`[cloud-backup] Uploaded to R2: ${record.bucket}/${record.key}`);
        return record;
    } catch (err) {
        const record = {
            status: 'failed',
            trigger,
            started_at: startedAt,
            finished_at: new Date().toISOString(),
            bucket: null,
            key: null,
            error: err.message || 'Cloud backup failed',
        };
        writeLastResult(record);
        console.error('[cloud-backup] Failed:', err);
        return record;
    } finally {
        state.running = false;
        state.promise = null;
    }
}

/**
 * Starts a full NDJSON backup upload to Cloudflare R2 in the background.
 * Throws when R2 is disabled or misconfigured so callers can report it.
 */
export function startCloudBackup({ trigger = 'manual' } = {}) {
    if (!assertR2BackupReady()) {
        throw new Error('Sao lưu đám mây đang tắt. Đặt R2_BACKUP_ENABLED=true và cấu hình R2 trong .env.');
    }

    if (state.running) {
        return { started: false, status: getCloudBackupStatus() };
    }

    state.running = true;
    state.startedAt = new Date().toISOString();
    state.trigger = trigger;
    state.promise = runCloudBackup(trigger);
    state.promise.catch(() => {});

    return { started: true, status: getCloudBackupStatus() };
}
