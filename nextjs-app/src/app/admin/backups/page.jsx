'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CloudUpload, Download, FileUp, Loader2, UploadCloud } from 'lucide-react';
import { Toast } from '../../../components/admin/AdminFeedback';

const RESTORE_FIELDS = [
    ['imported_users', 'Users'],
    ['imported_admin_accounts', 'Admin'],
    ['imported_channel_sources', 'Kênh'],
    ['imported_channel_source_queue', 'Danh sách chờ'],
    ['imported_videos', 'Video'],
    ['imported_usage_profiles', 'Profile'],
    ['imported_profile_used_videos', 'Video đã dùng'],
    ['imported_profile_doc_syncs', 'Doc sync'],
    ['imported_usage_user_settings', 'Cài đặt user'],
];

function formatDateTime(value) {
    if (!value) return '—';
    try {
        return new Date(value).toLocaleString('vi-VN');
    } catch {
        return value;
    }
}

function LastCloudBackup({ status }) {
    if (!status) return <strong>…</strong>;
    if (status.running) return <strong className="admin-bk-state warn"><Loader2 className="spin" size={14} /> Đang sao lưu</strong>;
    const last = status.last;
    if (!last) return <strong className="admin-bk-state">Chưa chạy</strong>;
    const ok = last.status === 'success';
    return (
        <strong className={`admin-bk-state ${ok ? 'ok' : 'bad'}`} title={last.error || `${last.bucket}/${last.key}`}>
            {ok ? 'Thành công' : 'Thất bại'} · {formatDateTime(last.finished_at)}{last.trigger === 'cron' ? ' (tự động)' : ''}
        </strong>
    );
}

export default function AdminBackupsPage() {
    const fileInputRef = useRef(null);
    const [exporting, setExporting] = useState(false);
    const [importing, setImporting] = useState(false);
    const [selectedFile, setSelectedFile] = useState(null);
    const [lastImport, setLastImport] = useState(null);
    const [toast, setToast] = useState(null);
    const [cloudStatus, setCloudStatus] = useState(null);
    const [startingCloud, setStartingCloud] = useState(false);

    const showToast = (message, type = 'success') => {
        setToast({ message, type });
        window.setTimeout(() => setToast(null), type === 'danger' ? 5200 : 3000);
    };

    const loadCloudStatus = useCallback(async () => {
        try {
            const response = await fetch('/api/admin/backups/cloud', { cache: 'no-store' });
            const payload = await response.json();
            if (response.ok) setCloudStatus(payload);
        } catch {
            // Keep the previous status on transient errors.
        }
    }, []);

    useEffect(() => {
        const timer = window.setTimeout(loadCloudStatus, 0);
        return () => window.clearTimeout(timer);
    }, [loadCloudStatus]);

    useEffect(() => {
        if (!cloudStatus?.running) return undefined;
        const timer = window.setInterval(loadCloudStatus, 5000);
        return () => window.clearInterval(timer);
    }, [cloudStatus?.running, loadCloudStatus]);

    const handleCloudBackup = async () => {
        setStartingCloud(true);
        try {
            const response = await fetch('/api/admin/backups/cloud', { method: 'POST' });
            const payload = await response.json();
            if (!response.ok) throw new Error(payload.error || 'Không thể sao lưu lên đám mây');
            setCloudStatus(payload);
            showToast('Đã bắt đầu sao lưu lên R2');
        } catch (err) {
            showToast(err.message, 'danger');
        } finally {
            setStartingCloud(false);
        }
    };

    const handleExport = () => {
        setExporting(true);
        const link = document.createElement('a');
        link.href = `/api/admin/backups/export?t=${Date.now()}`;
        link.download = '';
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => setExporting(false), 1200);
    };

    const handleImport = async (event) => {
        event.preventDefault();
        if (!selectedFile) return;
        setImporting(true);
        setLastImport(null);

        try {
            const formData = new FormData();
            formData.append('file', selectedFile);
            const response = await fetch('/api/admin/backups/import', { method: 'POST', body: formData });
            const payload = await response.json();
            if (!response.ok) throw new Error(payload.error || 'Không thể import backup');

            setLastImport(payload);
            setSelectedFile(null);
            if (fileInputRef.current) fileInputRef.current.value = '';
            showToast('Đã phục hồi dữ liệu');
        } catch (err) {
            showToast(err.message, 'danger');
        } finally {
            setImporting(false);
        }
    };

    return (
        <div className="admin-management-page">
            <section className="admin-bk-grid">
                <article className="admin-panel admin-bk-card">
                    <div className="admin-panel-header"><h3>Sao lưu</h3></div>
                    <dl className="admin-bk-rows">
                        <div>
                            <dt>Cloudflare R2</dt>
                            <dd>
                                {cloudStatus
                                    ? <strong className={`admin-bk-state ${cloudStatus.enabled ? 'ok' : 'bad'}`} title={cloudStatus.config_error || ''}>{cloudStatus.enabled ? 'Đang bật' : 'Đang tắt'}</strong>
                                    : <strong>…</strong>}
                            </dd>
                        </div>
                        <div>
                            <dt>Tự động</dt>
                            <dd><strong>06:00 hằng ngày</strong></dd>
                        </div>
                        <div>
                            <dt>Lần gần nhất</dt>
                            <dd><LastCloudBackup status={cloudStatus} /></dd>
                        </div>
                    </dl>
                    <div className="admin-bk-actions">
                        <button
                            className="admin-primary-btn"
                            type="button"
                            onClick={handleCloudBackup}
                            disabled={startingCloud || cloudStatus?.running || !cloudStatus?.enabled}
                        >
                            {startingCloud || cloudStatus?.running ? <Loader2 className="spin" size={16} /> : <CloudUpload size={16} />}
                            Sao lưu lên R2
                        </button>
                        <button className="admin-secondary-btn" type="button" onClick={handleExport} disabled={exporting}>
                            {exporting ? <Loader2 className="spin" size={16} /> : <Download size={16} />}
                            Tải xuống
                        </button>
                    </div>
                </article>

                <article className="admin-panel admin-bk-card">
                    <div className="admin-panel-header"><h3>Phục hồi</h3></div>
                    <form className="admin-bk-restore" onSubmit={handleImport}>
                        <label className="admin-bk-file">
                            <FileUp size={18} />
                            <span>{selectedFile ? selectedFile.name : 'Chọn file .jsonl'}</span>
                            <input
                                ref={fileInputRef}
                                type="file"
                                accept="application/json,application/x-ndjson,.json,.jsonl,.ndjson"
                                onChange={(event) => setSelectedFile(event.target.files?.[0] || null)}
                            />
                        </label>
                        <p className="admin-bk-warn">Ghi đè record trùng, không xóa dữ liệu hiện có. User khôi phục cần đặt lại mật khẩu.</p>
                        <div className="admin-bk-actions">
                            <button className="admin-primary-btn" type="submit" disabled={importing || !selectedFile}>
                                {importing ? <Loader2 className="spin" size={16} /> : <UploadCloud size={16} />}
                                Phục hồi
                            </button>
                        </div>
                    </form>

                    {lastImport && (
                        <dl className="admin-bk-rows admin-bk-result">
                            {RESTORE_FIELDS.filter(([key]) => Number(lastImport[key])).map(([key, label]) => (
                                <div key={key}>
                                    <dt>{label}</dt>
                                    <dd><strong>{Number(lastImport[key]).toLocaleString('vi-VN')}</strong></dd>
                                </div>
                            ))}
                            {lastImport.user_restore_error && (
                                <div>
                                    <dt>Lỗi user</dt>
                                    <dd><strong className="admin-bk-state bad">{lastImport.user_restore_error}</strong></dd>
                                </div>
                            )}
                        </dl>
                    )}
                </article>
            </section>

            <Toast toast={toast} onClose={() => setToast(null)} />
        </div>
    );
}
