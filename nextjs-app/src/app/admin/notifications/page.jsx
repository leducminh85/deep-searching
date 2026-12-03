'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Bell, Check, Loader2, Pencil, Plus, RefreshCcw, Send, X } from 'lucide-react';
import { Toast } from '../../../components/admin/AdminFeedback';

const TABS = [
    { id: 'pending', label: 'Chờ duyệt' },
    { id: 'sent', label: 'Đã gửi' },
    { id: 'dismissed', label: 'Đã bỏ' },
];

const TYPE_LABELS = {
    channel_added: 'Kênh mới',
    request_approved: 'Đề xuất được duyệt',
    admin: 'Từ admin',
};

const EMPTY_DRAFT = { title: '', body: '', audience: 'all', recipients: '' };

function formatTime(value) {
    if (!value) return '—';
    const date = new Date(value);
    const today = new Date();
    const yesterday = new Date();
    yesterday.setDate(today.getDate() - 1);
    const time = date.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
    if (date.toDateString() === today.toDateString()) return `Hôm nay ${time}`;
    if (date.toDateString() === yesterday.toDateString()) return `Hôm qua ${time}`;
    return `${date.toLocaleDateString('vi-VN')} ${time}`;
}

function audienceLabel(item) {
    if (item.audience !== 'users') return 'Tất cả người dùng';
    if (item.recipients.length === 1) return item.recipients[0];
    return `${item.recipients.length} người dùng`;
}

function notifyLayout() {
    window.dispatchEvent(new Event('admin-notifications-changed'));
}

export default function AdminNotificationsPage() {
    const [tab, setTab] = useState('pending');
    const [items, setItems] = useState([]);
    const [counts, setCounts] = useState({ pending: 0, sent: 0, dismissed: 0 });
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState('');
    const [busyIds, setBusyIds] = useState(() => new Set());
    const [sendingAll, setSendingAll] = useState(false);
    const [composeOpen, setComposeOpen] = useState(false);
    const [draft, setDraft] = useState(EMPTY_DRAFT);
    const [savingDraft, setSavingDraft] = useState(false);
    const [editing, setEditing] = useState(null); // { id, title, body }
    const [toast, setToast] = useState(null);

    const showToast = (message, type = 'success') => {
        setToast({ message, type });
        window.setTimeout(() => setToast(null), 3200);
    };

    const load = useCallback(async (status) => {
        setLoading(true);
        setLoadError('');
        try {
            const response = await fetch(`/api/admin/notifications?status=${status}`, { cache: 'no-store' });
            const payload = await response.json();
            if (!response.ok) throw new Error(payload.error || 'Không tải được thông báo');
            setItems(payload.items || []);
            setCounts(payload.counts || {});
        } catch (err) {
            setLoadError(err.message);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        const timer = window.setTimeout(() => load(tab), 0);
        return () => window.clearTimeout(timer);
    }, [load, tab]);

    const post = async (body) => {
        const response = await fetch('/api/admin/notifications', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || 'Không xử lý được thông báo');
        if (payload.counts) setCounts(payload.counts);
        notifyLayout();
        return payload;
    };

    const setBusy = (id, busy) => setBusyIds((current) => {
        const next = new Set(current);
        if (busy) next.add(id); else next.delete(id);
        return next;
    });

    const changeStatus = async (item, action) => {
        setBusy(item.id, true);
        try {
            await post({ action, ids: [item.id] });
            setItems((list) => list.filter((entry) => entry.id !== item.id));
            showToast(action === 'send' ? 'Đã gửi thông báo' : 'Đã bỏ thông báo');
        } catch (err) {
            showToast(err.message, 'danger');
        } finally {
            setBusy(item.id, false);
        }
    };

    const sendAll = async () => {
        setSendingAll(true);
        try {
            const payload = await post({ action: 'send_all' });
            setItems([]);
            showToast(`Đã gửi ${payload.count || 0} thông báo`);
        } catch (err) {
            showToast(err.message, 'danger');
        } finally {
            setSendingAll(false);
        }
    };

    const saveEdit = async () => {
        if (!editing?.title.trim()) return;
        setBusy(editing.id, true);
        try {
            const payload = await post({ action: 'update', id: editing.id, title: editing.title, body: editing.body });
            setItems((list) => list.map((entry) => (entry.id === editing.id ? payload.item : entry)));
            setEditing(null);
        } catch (err) {
            showToast(err.message, 'danger');
        } finally {
            setBusy(editing.id, false);
        }
    };

    const submitDraft = async (event) => {
        event.preventDefault();
        if (!draft.title.trim()) return;
        setSavingDraft(true);
        try {
            await post({
                action: 'create',
                title: draft.title,
                body: draft.body,
                audience: draft.audience,
                recipients: draft.recipients.split(/[\s,;]+/).filter(Boolean),
            });
            setDraft(EMPTY_DRAFT);
            setComposeOpen(false);
            showToast('Đã đưa thông báo vào hàng chờ');
            if (tab === 'pending') load('pending');
            else setTab('pending');
        } catch (err) {
            showToast(err.message, 'danger');
        } finally {
            setSavingDraft(false);
        }
    };

    return (
        <div className="admin-management-page admin-req-page">
            <section className="admin-panel admin-req">
                <div className="admin-req-toolbar">
                    <div className="admin-segmented" role="tablist" aria-label="Lọc thông báo">
                        {TABS.map(({ id, label }) => (
                            <button
                                key={id}
                                type="button"
                                role="tab"
                                aria-selected={tab === id}
                                className={tab === id ? 'active' : ''}
                                onClick={() => { setEditing(null); setTab(id); }}
                            >
                                {label} <small>{counts[id] || 0}</small>
                            </button>
                        ))}
                    </div>
                    <span className="admin-noti-spacer" />
                    <button className="admin-icon-btn" type="button" onClick={() => load(tab)} disabled={loading} title="Làm mới" aria-label="Làm mới">
                        {loading ? <Loader2 className="spin" size={16} /> : <RefreshCcw size={16} />}
                    </button>
                    <button className="admin-secondary-btn admin-noti-btn" type="button" onClick={() => setComposeOpen((open) => !open)}>
                        <Plus size={16} />
                        Tạo thông báo
                    </button>
                    {tab === 'pending' && (
                        <button
                            className="admin-primary-btn admin-noti-btn"
                            type="button"
                            onClick={sendAll}
                            disabled={sendingAll || !counts.pending}
                        >
                            {sendingAll ? <Loader2 className="spin" size={16} /> : <Send size={16} />}
                            Gửi tất cả ({counts.pending || 0})
                        </button>
                    )}
                </div>

                {composeOpen && (
                    <form className="admin-noti-compose" onSubmit={submitDraft}>
                        <div className="admin-noti-compose-main">
                            <input
                                value={draft.title}
                                onChange={(event) => setDraft({ ...draft, title: event.target.value })}
                                placeholder="Tiêu đề"
                                maxLength={160}
                                autoFocus
                            />
                            <textarea
                                value={draft.body}
                                onChange={(event) => setDraft({ ...draft, body: event.target.value })}
                                placeholder="Nội dung"
                                maxLength={2000}
                                rows={2}
                            />
                        </div>
                        <div className="admin-noti-compose-side">
                            <select value={draft.audience} onChange={(event) => setDraft({ ...draft, audience: event.target.value })}>
                                <option value="all">Tất cả người dùng</option>
                                <option value="users">Người dùng cụ thể</option>
                            </select>
                            {draft.audience === 'users' && (
                                <input
                                    value={draft.recipients}
                                    onChange={(event) => setDraft({ ...draft, recipients: event.target.value })}
                                    placeholder="email1@..., email2@..."
                                />
                            )}
                            <div className="admin-noti-compose-actions">
                                <button type="button" className="admin-secondary-btn" onClick={() => setComposeOpen(false)}>Huỷ</button>
                                <button type="submit" className="admin-primary-btn" disabled={savingDraft || !draft.title.trim()}>
                                    {savingDraft && <Loader2 className="spin" size={15} />}
                                    Đưa vào hàng chờ
                                </button>
                            </div>
                        </div>
                    </form>
                )}

                {loadError && <div className="admin-alert danger admin-req-alert">{loadError}</div>}

                <div className="admin-noti-grid admin-req-head" aria-hidden="true">
                    <span>Loại</span>
                    <span>Nội dung</span>
                    <span>Gửi tới</span>
                    <span>{tab === 'sent' ? 'Gửi lúc' : 'Tạo lúc'}</span>
                    <span />
                </div>

                <ul className="admin-req-list">
                    {loading && !items.length ? (
                        <li className="admin-req-empty"><Loader2 className="spin" size={22} /></li>
                    ) : !items.length ? (
                        <li className="admin-req-empty"><Bell size={20} /> Không có thông báo nào</li>
                    ) : items.map((item) => {
                        const busy = busyIds.has(item.id);
                        const isEditing = editing?.id === item.id;
                        return (
                            <li key={item.id} className="admin-noti-grid admin-req-row">
                                <span><span className={`admin-noti-type type-${item.type}`}>{TYPE_LABELS[item.type] || 'Khác'}</span></span>
                                {isEditing ? (
                                    <div className="admin-noti-edit">
                                        <input
                                            value={editing.title}
                                            onChange={(event) => setEditing({ ...editing, title: event.target.value })}
                                            maxLength={160}
                                            autoFocus
                                        />
                                        <textarea
                                            value={editing.body}
                                            onChange={(event) => setEditing({ ...editing, body: event.target.value })}
                                            maxLength={2000}
                                            rows={2}
                                        />
                                    </div>
                                ) : (
                                    <div className="admin-noti-content">
                                        <strong>{item.title}</strong>
                                        {item.body && <span title={item.body}>{item.body}</span>}
                                    </div>
                                )}
                                <span className="admin-noti-to" title={item.recipients.join('\n')}>{audienceLabel(item)}</span>
                                <time className="admin-req-time">{formatTime(tab === 'sent' ? item.sent_at : item.created_at)}</time>
                                <div className="admin-req-actions">
                                    {tab === 'pending' && (isEditing ? (
                                        <>
                                            <button className="admin-icon-btn" type="button" title="Huỷ sửa" aria-label="Huỷ sửa" onClick={() => setEditing(null)}>
                                                <X size={15} />
                                            </button>
                                            <button className="admin-primary-btn admin-req-btn" type="button" disabled={busy || !editing.title.trim()} onClick={saveEdit}>
                                                {busy ? <Loader2 className="spin" size={15} /> : <Check size={15} />}
                                                Lưu
                                            </button>
                                        </>
                                    ) : (
                                        <>
                                            <button
                                                className="admin-icon-btn"
                                                type="button"
                                                title="Sửa"
                                                aria-label="Sửa thông báo"
                                                onClick={() => setEditing({ id: item.id, title: item.title, body: item.body })}
                                            >
                                                <Pencil size={15} />
                                            </button>
                                            <button
                                                className="admin-icon-btn danger"
                                                type="button"
                                                title="Bỏ"
                                                aria-label="Bỏ thông báo"
                                                disabled={busy}
                                                onClick={() => changeStatus(item, 'dismiss')}
                                            >
                                                <X size={15} />
                                            </button>
                                            <button className="admin-primary-btn admin-req-btn" type="button" disabled={busy} onClick={() => changeStatus(item, 'send')}>
                                                {busy ? <Loader2 className="spin" size={15} /> : <Send size={15} />}
                                                Gửi
                                            </button>
                                        </>
                                    ))}
                                </div>
                            </li>
                        );
                    })}
                </ul>
            </section>

            <Toast toast={toast} onClose={() => setToast(null)} />
        </div>
    );
}
