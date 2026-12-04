'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, CircleCheck, Megaphone, Youtube } from 'lucide-react';

const POLL_MS = 60_000;

const TYPE_ICONS = {
    channel_added: Youtube,
    request_approved: CircleCheck,
    admin: Megaphone,
};

function formatWhen(value) {
    if (!value) return '';
    const date = new Date(value);
    const diffMinutes = Math.floor((Date.now() - date.getTime()) / 60000);
    if (diffMinutes < 1) return 'Vừa xong';
    if (diffMinutes < 60) return `${diffMinutes} phút trước`;
    const diffHours = Math.floor(diffMinutes / 60);
    if (diffHours < 24) return `${diffHours} giờ trước`;
    const diffDays = Math.floor(diffHours / 24);
    if (diffDays === 1) return 'Hôm qua';
    if (diffDays < 7) return `${diffDays} ngày trước`;
    return date.toLocaleDateString('vi-VN');
}

/** demoItems: sample notifications the guided tour shows in an open panel; real data is untouched. */
export default function NotificationBell({ demoItems = null }) {
    const [items, setItems] = useState([]);
    const [unread, setUnread] = useState(0);
    const [open, setOpen] = useState(false);
    const wrapRef = useRef(null);

    const applyResult = (result) => {
        if (!result) return;
        if (Array.isArray(result.items)) setItems(result.items);
        if (Number.isFinite(result.unread)) setUnread(result.unread);
    };

    const load = useCallback(async () => {
        try {
            const res = await fetch('/api/me/notifications', { cache: 'no-store' });
            if (res.ok) applyResult(await res.json());
        } catch {
            // Notifications are best-effort; keep the last known state.
        }
    }, []);

    const markRead = async (ids = []) => {
        if (ids.length) {
            setItems((list) => list.map((item) => (ids.includes(item.id) ? { ...item, read: true } : item)));
        } else {
            setItems((list) => list.map((item) => ({ ...item, read: true })));
        }
        try {
            const res = await fetch('/api/me/notifications', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ids }),
            });
            if (res.ok) applyResult(await res.json());
        } catch {
            // ignore
        }
    };

    useEffect(() => {
        const first = window.setTimeout(load, 0);
        const timer = window.setInterval(load, POLL_MS);
        const onVisible = () => {
            if (document.visibilityState === 'visible') load();
        };
        document.addEventListener('visibilitychange', onVisible);
        return () => {
            window.clearTimeout(first);
            window.clearInterval(timer);
            document.removeEventListener('visibilitychange', onVisible);
        };
    }, [load]);

    useEffect(() => {
        if (!open) return undefined;
        const close = (event) => {
            if (wrapRef.current && !wrapRef.current.contains(event.target)) setOpen(false);
        };
        const onKey = (event) => {
            if (event.key === 'Escape') setOpen(false);
        };
        document.addEventListener('mousedown', close);
        document.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('mousedown', close);
            document.removeEventListener('keydown', onKey);
        };
    }, [open]);

    const demo = Array.isArray(demoItems);
    const shownItems = demo ? demoItems : items;
    const shownUnread = demo ? demoItems.filter((item) => !item.read).length : unread;
    const panelOpen = demo || open;

    return (
        <div className="notif-wrap" ref={wrapRef}>
            <button
                type="button"
                className={`header-icon-btn ${panelOpen ? 'active' : ''}`}
                onClick={() => {
                    if (demo) return;
                    setOpen((value) => !value);
                    if (!open) load();
                }}
                title="Thông báo"
                aria-label={shownUnread ? `Thông báo (${shownUnread} chưa đọc)` : 'Thông báo'}
                aria-expanded={panelOpen}
            >
                <Bell size={20} />
                {shownUnread > 0 && <span className="notif-badge">{shownUnread > 99 ? '99+' : shownUnread}</span>}
            </button>

            {panelOpen && (
                <div className="notif-panel" role="dialog" aria-label="Thông báo">
                    <div className="notif-panel-head">
                        <strong>Thông báo</strong>
                        {shownUnread > 0 && (
                            <button type="button" onClick={() => { if (!demo) markRead([]); }}>Đánh dấu đã đọc</button>
                        )}
                    </div>
                    <div className="notif-list">
                        {shownItems.length === 0 ? (
                            <div className="notif-empty">Chưa có thông báo</div>
                        ) : shownItems.map((item) => {
                            const Icon = TYPE_ICONS[item.type] || Megaphone;
                            return (
                                <button
                                    type="button"
                                    key={item.id}
                                    className={`notif-item type-${item.type} ${item.read ? '' : 'unread'}`}
                                    onClick={() => { if (!demo && !item.read) markRead([item.id]); }}
                                >
                                    <span className="notif-icon"><Icon size={17} /></span>
                                    <span className="notif-text">
                                        <strong>{item.title}</strong>
                                        {item.body && <span>{item.body}</span>}
                                        <small>{formatWhen(item.sent_at || item.created_at)}</small>
                                    </span>
                                    {!item.read && <span className="notif-dot" aria-hidden="true" />}
                                </button>
                            );
                        })}
                    </div>
                </div>
            )}
        </div>
    );
}
