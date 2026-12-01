'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, ExternalLink, Inbox, Loader2, RefreshCcw, Search, Trash2 } from 'lucide-react';
import { Toast } from '../../../components/admin/AdminFeedback';

const FILTERS = [
    { id: 'pending', label: 'Chờ duyệt' },
    { id: 'report', label: 'Report' },
    { id: 'all', label: 'Tất cả' },
];

const STATE_LABELS = {
    pending: 'Chờ duyệt',
    queued: 'Trong danh sách chờ',
    synced: 'Đã có trong app',
};

function youtubeUrl(rawUrl) {
    const value = String(rawUrl || '').trim();
    if (!value) return null;
    if (/^https?:\/\//i.test(value)) return value;
    return `https://www.youtube.com/${value.replace(/^\/+/, '')}`;
}

function channelHandle(rawUrl) {
    return String(rawUrl || '')
        .replace(/^https?:\/\/(www\.|m\.)?youtube\.com\//i, '')
        .replace(/[?#].*$/, '')
        .replace(/\/(videos|featured|about|shorts|streams)?\/?$/i, '') || rawUrl;
}

function relativeTime(value) {
    if (!value) return '—';
    const diff = (Date.now() - new Date(value).getTime()) / 1000;
    if (!Number.isFinite(diff)) return '—';
    if (diff < 60) return 'vừa xong';
    if (diff < 3600) return `${Math.floor(diff / 60)} phút trước`;
    if (diff < 86400) return `${Math.floor(diff / 3600)} giờ trước`;
    if (diff < 86400 * 30) return `${Math.floor(diff / 86400)} ngày trước`;
    return new Date(value).toLocaleDateString('vi-VN');
}

/** One row per channel: several users can request the same channel. */
function groupRequests(requests) {
    const groups = new Map();
    for (const item of requests) {
        const key = channelHandle(item.channel_url).toLowerCase();
        if (!groups.has(key)) {
            groups.set(key, { key, url: item.channel_url, appChannel: item.app_channel, queued: item.queued, items: [] });
        }
        groups.get(key).items.push(item);
    }
    return Array.from(groups.values()).map((group) => {
        const emails = [...new Set(group.items.map((item) => item.user_email).filter(Boolean))];
        const isReport = group.items.some((item) => item.action_type === 'report');
        const hasAdd = group.items.some((item) => item.action_type !== 'report');
        const notes = group.items.filter((item) => item.note).map((item) => item.note);
        const latest = group.items.reduce((max, item) => (item.created_at > max ? item.created_at : max), '');
        const state = group.appChannel ? 'synced' : group.queued ? 'queued' : 'pending';
        return { ...group, emails, isReport, hasAdd, notes, latest, state, canApprove: hasAdd && state === 'pending' };
    }).sort((a, b) => String(b.latest).localeCompare(String(a.latest)));
}

export default function AdminChannelRequestsPage() {
    const [requests, setRequests] = useState([]);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState('');
    const [filter, setFilter] = useState('pending');
    const [query, setQuery] = useState('');
    const [busyKeys, setBusyKeys] = useState(() => new Set());
    const [approvingAll, setApprovingAll] = useState(false);
    const [toast, setToast] = useState(null);

    const showToast = (message, type = 'success') => {
        setToast({ message, type });
        window.setTimeout(() => setToast(null), type === 'danger' ? 5200 : 2600);
    };

    const loadRequests = useCallback(async () => {
        setLoading(true);
        try {
            const response = await fetch('/api/admin/channel-requests', { cache: 'no-store' });
            const payload = await response.json();
            if (!response.ok) throw new Error(payload.error || 'Không thể tải yêu cầu kênh');
            setRequests(payload.requests || []);
            setLoadError('');
        } catch (err) {
            setLoadError(err.message);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        const timer = window.setTimeout(loadRequests, 0);
        return () => window.clearTimeout(timer);
    }, [loadRequests]);

    const groups = useMemo(() => groupRequests(requests), [requests]);

    const counts = useMemo(() => ({
        pending: groups.filter((group) => group.canApprove).length,
        report: groups.filter((group) => group.isReport).length,
        all: groups.length,
    }), [groups]);

    const visible = useMemo(() => {
        const needle = query.trim().toLowerCase();
        return groups.filter((group) => {
            if (filter === 'pending' && !group.canApprove) return false;
            if (filter === 'report' && !group.isReport) return false;
            if (!needle) return true;
            return [group.url, group.appChannel?.channel_name, ...group.emails, ...group.notes]
                .some((value) => String(value || '').toLowerCase().includes(needle));
        });
    }, [groups, filter, query]);

    const approvable = visible.filter((group) => group.canApprove);

    const setBusy = (keys, busy) => setBusyKeys((current) => {
        const next = new Set(current);
        keys.forEach((key) => (busy ? next.add(key) : next.delete(key)));
        return next;
    });

    const postAction = async (action, targetGroups) => {
        const response = await fetch('/api/admin/channel-requests', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action, ids: targetGroups.flatMap((group) => group.items.map((item) => item.id)) }),
        });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || 'Thao tác thất bại');
        return payload;
    };

    const approve = async (targetGroups) => {
        if (!targetGroups.length) return;
        const keys = targetGroups.map((group) => group.key);
        setBusy(keys, true);
        try {
            const payload = await postAction('approve', targetGroups);
            const approvedIds = new Set(targetGroups.flatMap((group) => group.items.map((item) => item.id)).map(String));
            setRequests((current) => current.map((item) => (approvedIds.has(String(item.id)) && !item.app_channel ? { ...item, queued: true } : item)));
            showToast(payload.message || 'Đã duyệt');
        } catch (err) {
            showToast(err.message, 'danger');
        } finally {
            setBusy(keys, false);
        }
    };

    const handleApproveAll = async () => {
        setApprovingAll(true);
        await approve(approvable);
        setApprovingAll(false);
    };

    const handleDelete = async (group) => {
        const ids = new Set(group.items.map((item) => String(item.id)));
        const previous = requests;
        setRequests((current) => current.filter((item) => !ids.has(String(item.id))));
        try {
            await postAction('delete', [group]);
        } catch (err) {
            setRequests(previous);
            showToast(err.message, 'danger');
        }
    };

    return (
        <div className="admin-management-page admin-req-page">
            <section className="admin-panel admin-req">
                <div className="admin-req-toolbar">
                    <div className="admin-segmented" role="tablist" aria-label="Lọc yêu cầu">
                        {FILTERS.map(({ id, label }) => (
                            <button
                                key={id}
                                type="button"
                                role="tab"
                                aria-selected={filter === id}
                                className={filter === id ? 'active' : ''}
                                onClick={() => setFilter(id)}
                            >
                                {label} <small>{counts[id]}</small>
                            </button>
                        ))}
                    </div>
                    <label className="admin-search admin-req-search">
                        <Search size={16} />
                        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Tìm kênh, email..." />
                    </label>
                    <button className="admin-icon-btn" type="button" onClick={loadRequests} disabled={loading} title="Làm mới" aria-label="Làm mới">
                        {loading ? <Loader2 className="spin" size={16} /> : <RefreshCcw size={16} />}
                    </button>
                    <button
                        className="admin-primary-btn admin-req-bulk"
                        type="button"
                        onClick={handleApproveAll}
                        disabled={approvingAll || !approvable.length}
                    >
                        {approvingAll ? <Loader2 className="spin" size={16} /> : <Check size={16} />}
                        Duyệt tất cả ({approvable.length})
                    </button>
                </div>

                {loadError && <div className="admin-alert danger admin-req-alert">{loadError}</div>}

                <div className="admin-req-grid admin-req-head" aria-hidden="true">
                    <span>Kênh</span>
                    <span>Loại</span>
                    <span>Người gửi</span>
                    <span>Thời gian</span>
                    <span>Trạng thái</span>
                    <span />
                </div>

                <ul className="admin-req-list">
                    {loading && !requests.length ? (
                        <li className="admin-req-empty"><Loader2 className="spin" size={22} /></li>
                    ) : !visible.length ? (
                        <li className="admin-req-empty"><Inbox size={20} /> Không có kênh nào</li>
                    ) : visible.map((group) => {
                        const name = group.appChannel?.channel_name || channelHandle(group.url);
                        const busy = busyKeys.has(group.key);
                        return (
                            <li key={group.key} className="admin-req-grid admin-req-row">
                                <div className="admin-req-main">
                                    <a className="admin-req-name" href={youtubeUrl(group.url)} target="_blank" rel="noopener noreferrer" title={group.url}>
                                        {group.appChannel?.channel_thumbnail
                                            ? <img src={group.appChannel.channel_thumbnail} alt="" />
                                            : <span className="admin-req-avatar" aria-hidden="true">{name.replace(/^@/, '').charAt(0).toUpperCase()}</span>}
                                        <span className="admin-req-title">{name}</span>
                                        <ExternalLink size={13} />
                                    </a>
                                    {group.notes.length > 0 && (
                                        <p className="admin-req-note" title={group.notes.join('\n')}>{group.notes.join(' · ')}</p>
                                    )}
                                </div>
                                <span className={`admin-req-type ${group.isReport ? 'report' : 'add'}`}>{group.isReport ? 'Report' : 'Thêm'}</span>
                                <span className="admin-req-email" title={group.emails.join('\n')}>
                                    {group.emails[0] || '—'}
                                    {group.emails.length > 1 && <b> +{group.emails.length - 1}</b>}
                                </span>
                                <time className="admin-req-time" dateTime={group.latest} title={group.latest ? new Date(group.latest).toLocaleString('vi-VN') : ''}>
                                    {relativeTime(group.latest)}
                                </time>
                                <span className={`admin-req-state ${group.state}`}>{STATE_LABELS[group.state]}</span>
                                <div className="admin-req-actions">
                                    {group.canApprove && (
                                        <button className="admin-primary-btn admin-req-btn" type="button" disabled={busy} onClick={() => approve([group])}>
                                            {busy ? <Loader2 className="spin" size={15} /> : <Check size={15} />}
                                            Duyệt
                                        </button>
                                    )}
                                    <button
                                        className="admin-icon-btn danger"
                                        type="button"
                                        title="Xóa yêu cầu"
                                        aria-label={`Xóa yêu cầu ${name}`}
                                        onClick={() => handleDelete(group)}
                                    >
                                        <Trash2 size={15} />
                                    </button>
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
