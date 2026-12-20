'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, ExternalLink, Highlighter, Layers, Moon, Sun, ListPlus, ListVideo, Loader2, Plus, RefreshCcw, Trash2, UserPlus } from 'lucide-react';
import DataTable from '../../components/DataTable';
import ProfileManager from '../../components/ProfileManager';
import { Toast } from '../../components/admin/AdminFeedback';

function formatDate(value) {
    if (!value) return 'Chưa cập nhật';
    return new Date(value).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' });
}

function readTheme() {
    try {
        return window.localStorage.getItem('theme') || 'dark';
    } catch {
        return 'dark';
    }
}

export default function PlaylistPageClient({ initialProfile = null, initialGroupSituations = false }) {
    const [groupSituations, setGroupSituations] = useState(initialGroupSituations);
    const [theme, setTheme] = useState('dark');
    const [playlists, setPlaylists] = useState([]);
    const [selectedIds, setSelectedIds] = useState(null); // null = every playlist
    const [links, setLinks] = useState('');
    const [importing, setImporting] = useState(false);
    const [busyId, setBusyId] = useState(null);
    const [missing, setMissing] = useState([]);
    const [missingLoading, setMissingLoading] = useState(false);
    const [queueBusy, setQueueBusy] = useState(null);
    const [toast, setToast] = useState(null);
    const [highlightEnabled, setHighlightEnabled] = useState(true);
    const [searchMode, setSearchMode] = useState('and');
    const [activeProfile, setActiveProfile] = useState(initialProfile);
    const [usageRefreshKey, setUsageRefreshKey] = useState(0);
    const [dataVersion, setDataVersion] = useState(0);

    const notify = (message, type = 'success') => {
        setToast({ message, type });
        window.setTimeout(() => setToast(null), type === 'danger' ? 5200 : 2600);
    };

    const loadPlaylists = useCallback(async () => {
        const res = await fetch('/api/playlists', { cache: 'no-store' });
        const payload = await res.json().catch(() => ({}));
        if (res.ok) setPlaylists(payload.playlists || []);
    }, []);

    useEffect(() => { loadPlaylists(); }, [loadPlaylists]);

    useEffect(() => {
        const saved = readTheme();
        setTheme(saved);
        document.documentElement.setAttribute('data-theme', saved);
    }, []);

    const toggleTheme = () => {
        const next = theme === 'dark' ? 'light' : 'dark';
        setTheme(next);
        document.documentElement.setAttribute('data-theme', next);
        try { window.localStorage.setItem('theme', next); } catch { /* keep in memory */ }
    };

    const scopeIds = useMemo(() => {
        const all = playlists.map((p) => p.id);
        return selectedIds ? all.filter((id) => selectedIds.has(id)) : all;
    }, [playlists, selectedIds]);
    const scopeKey = scopeIds.join(',');

    const loadMissing = useCallback(async () => {
        if (!scopeKey) { setMissing([]); return; }
        setMissingLoading(true);
        try {
            const res = await fetch(`/api/playlists/missing-channels?playlist=${scopeKey}`, { cache: 'no-store' });
            const payload = await res.json().catch(() => ({}));
            if (res.ok) setMissing(payload.channels || []);
        } finally {
            setMissingLoading(false);
        }
    }, [scopeKey]);

    useEffect(() => { loadMissing(); }, [loadMissing, dataVersion]);


    const importLinks = async (event) => {
        event.preventDefault();
        if (!links.trim() || importing) return;
        setImporting(true);
        try {
            const res = await fetch('/api/playlists', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ url: links }),
            });
            const payload = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(payload.error || 'Không thể import playlist');
            setPlaylists(payload.playlists || []);
            const failed = (payload.results || []).filter((r) => !r.ok);
            const done = (payload.results || []).filter((r) => r.ok);
            if (done.length) setLinks(failed.map((r) => r.url).join('\n'));
            setDataVersion((v) => v + 1);
            if (failed.length) notify(`Lỗi ${failed.length} link: ${failed[0].error}`, 'danger');
            else notify(`Đã import ${done.length} playlist, ${done.reduce((sum, r) => sum + r.items, 0)} video`);
        } catch (err) {
            notify(err.message, 'danger');
        } finally {
            setImporting(false);
        }
    };

    const resync = async (id) => {
        setBusyId(id);
        try {
            const res = await fetch(`/api/playlists/${id}`, { method: 'POST' });
            const payload = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(payload.error || 'Không thể cập nhật playlist');
            setPlaylists(payload.playlists || []);
            setDataVersion((v) => v + 1);
            notify(`Đã cập nhật: ${payload.items} video`);
        } catch (err) {
            notify(err.message, 'danger');
            loadPlaylists();
        } finally {
            setBusyId(null);
        }
    };

    const remove = async (playlist) => {
        if (!window.confirm(`Xoá playlist "${playlist.title || playlist.playlist_id}" khỏi danh sách import?`)) return;
        setBusyId(playlist.id);
        try {
            const res = await fetch(`/api/playlists/${playlist.id}`, { method: 'DELETE' });
            const payload = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(payload.error || 'Không thể xoá playlist');
            setPlaylists(payload.playlists || []);
            setDataVersion((v) => v + 1);
        } catch (err) {
            notify(err.message, 'danger');
        } finally {
            setBusyId(null);
        }
    };

    const toggleSelected = (id) => {
        setSelectedIds((current) => {
            const next = new Set(current || playlists.map((p) => p.id));
            if (next.has(id)) next.delete(id); else next.add(id);
            return next.size === playlists.length ? null : next;
        });
    };

    const queueChannel = async (channel) => {
        setQueueBusy(channel.channel_youtube_id);
        try {
            const res = await fetch('/api/playlists/queue-channel', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ channel_url: channel.channel_url, channel_name: channel.channel_name }),
            });
            const payload = await res.json().catch(() => ({}));
            if (!res.ok && res.status !== 409) throw new Error(payload.error || 'Không thể thêm kênh');
            notify(res.status === 409 ? 'Kênh đã có trong kho' : (payload.message || 'Đã thêm vào hàng chờ'));
            setMissing((list) => list.map((c) => (
                c.channel_youtube_id === channel.channel_youtube_id ? { ...c, queued: true } : c
            )));
        } catch (err) {
            notify(err.message, 'danger');
        } finally {
            setQueueBusy(null);
        }
    };

    return (
        <div className="admin-management-page admin-playlist-page playlist-standalone">
            <header className="playlist-standalone-header">
                <Link href="/" className="admin-icon-btn" title="Về trang chủ" aria-label="Về trang chủ">
                    <ArrowLeft size={16} />
                </Link>
                <h1>Playlist</h1>
                <button className="theme-toggle" type="button" onClick={toggleTheme} title="Đổi giao diện" aria-label="Đổi giao diện">
                    {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
                </button>
            </header>
            <section className="admin-panel admin-playlist-panel">
                <form className="admin-playlist-import" onSubmit={importLinks}>
                    <textarea
                        value={links}
                        onChange={(event) => setLinks(event.target.value)}
                        onKeyDown={(event) => {
                            if (event.key === 'Enter' && !event.shiftKey) importLinks(event);
                        }}
                        placeholder="Dán link playlist YouTube (nhiều link: mỗi dòng một link, Shift+Enter để xuống dòng)"
                        rows={Math.min(4, Math.max(1, links.split('\n').length))}
                        aria-label="Link playlist YouTube"
                    />
                    <button className="admin-primary-btn" type="submit" disabled={importing || !links.trim()}>
                        {importing ? <Loader2 className="spin" size={16} /> : <Plus size={16} />}
                        {importing ? 'Đang import...' : 'Import'}
                    </button>
                </form>

                {playlists.length === 0 ? (
                    <p className="admin-playlist-empty">Chưa có playlist nào. Dán link ở trên để bắt đầu.</p>
                ) : (
                    <div className="admin-playlist-list">
                        {playlists.map((playlist) => {
                            const checked = !selectedIds || selectedIds.has(playlist.id);
                            return (
                                <div key={playlist.id} className={`admin-playlist-card ${checked ? 'selected' : ''}`}>
                                    <label className="admin-playlist-check">
                                        <input type="checkbox" checked={checked} onChange={() => toggleSelected(playlist.id)} />
                                        <ListVideo size={18} />
                                        <span>
                                            <strong>{playlist.title || playlist.playlist_id}</strong>
                                            <small>
                                                {playlist.item_count} video · {playlist.in_library_count} có trong kho · {playlist.sync_status === 'failed'
                                                    ? `Lỗi: ${playlist.last_error}`
                                                    : `Cập nhật ${formatDate(playlist.last_synced_at)}`}
                                            </small>
                                        </span>
                                    </label>
                                    <a className="admin-icon-btn" href={playlist.url} target="_blank" rel="noopener noreferrer" title="Mở trên YouTube" aria-label="Mở trên YouTube">
                                        <ExternalLink size={15} />
                                    </a>
                                    <button className="admin-icon-btn" type="button" onClick={() => resync(playlist.id)} disabled={busyId === playlist.id} title="Cập nhật ngay" aria-label="Cập nhật ngay">
                                        {busyId === playlist.id ? <Loader2 className="spin" size={15} /> : <RefreshCcw size={15} />}
                                    </button>
                                    <button className="admin-icon-btn danger" type="button" onClick={() => remove(playlist)} disabled={busyId === playlist.id} title="Xoá playlist" aria-label="Xoá playlist">
                                        <Trash2 size={15} />
                                    </button>
                                </div>
                            );
                        })}
                    </div>
                )}
            </section>

            {scopeKey && (
                <section className="admin-panel admin-playlist-missing">
                    <header>
                        <h2><UserPlus size={17} /> Kênh chưa có trong kho <small>{missing.length}</small></h2>
                        {missingLoading && <Loader2 className="spin" size={15} />}
                    </header>
                    {missing.length === 0 && !missingLoading ? (
                        <p className="admin-playlist-empty">Mọi kênh trong playlist đã có trong kho.</p>
                    ) : (
                        <ul>
                            {missing.map((channel) => (
                                <li key={channel.channel_youtube_id}>
                                    {channel.thumbnail
                                        ? <img src={channel.thumbnail} alt="" width={32} height={32} />
                                        : <span className="admin-playlist-avatar">{(channel.channel_name || '?').slice(0, 1)}</span>}
                                    <a href={channel.channel_url} target="_blank" rel="noopener noreferrer">
                                        <strong>{channel.channel_name}</strong>
                                        <small>{channel.handle || channel.channel_youtube_id} · {channel.video_count} video trong playlist</small>
                                    </a>
                                    <button
                                        type="button"
                                        className={channel.queued ? 'admin-secondary-btn' : 'admin-primary-btn'}
                                        disabled={channel.queued || queueBusy === channel.channel_youtube_id}
                                        onClick={() => queueChannel(channel)}
                                    >
                                        {queueBusy === channel.channel_youtube_id ? <Loader2 className="spin" size={14} /> : <ListPlus size={14} />}
                                        {channel.queued ? 'Đã trong hàng chờ' : 'Thêm kênh'}
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                </section>
            )}

            {scopeKey && (
                <section className="admin-playlist-table">
                    <DataTable
                        key={scopeKey}
                        listScope={`playlist=${scopeKey}`}
                        dataEndpoint="/api/playlists/videos"
                        suggestionsEndpoint="/api/playlists/suggestions"
                        suggestionsSearchEndpoint="/api/playlists/suggestions"
                        channelsEndpoint={`/api/playlists/channels?playlist=${scopeKey}`}
                        highlightEnabled={highlightEnabled}
                        searchMode={searchMode}
                        onToggleSearchMode={() => setSearchMode((prev) => (prev === 'or' ? 'and' : 'or'))}
                        translateEnabled={false}
                        captionSearchEnabled={false}
                        hideUsedEnabled={true}
                        groupSituations={groupSituations}
                        activeProfile={activeProfile}
                        profileControl={(
                            <>
                                <button
                                    type="button"
                                    className={`theme-toggle admin-playlist-hl ${highlightEnabled ? 'on' : ''}`}
                                    onClick={() => setHighlightEnabled((v) => !v)}
                                    aria-pressed={highlightEnabled}
                                    title={highlightEnabled ? 'Tắt highlight từ khóa' : 'Bật highlight từ khóa'}
                                >
                                    <Highlighter size={20} />
                                </button>
                                <button
                                    type="button"
                                    className={`theme-toggle admin-playlist-hl ${groupSituations ? 'on' : ''}`}
                                    onClick={() => {
                                        const next = !groupSituations;
                                        setGroupSituations(next);
                                        // Shared with the home page.
                                        document.cookie = `groupSituations=${next}; Path=/; Max-Age=31536000; SameSite=Lax`;
                                    }}
                                    aria-pressed={groupSituations}
                                    title={groupSituations ? 'Hiện lại video trùng tình huống' : 'Ẩn video trùng tình huống'}
                                >
                                    <Layers size={20} />
                                </button>
                                <ProfileManager
                                    initialProfile={activeProfile}
                                    onActiveProfileChange={setActiveProfile}
                                    onUsageChanged={() => setUsageRefreshKey((prev) => prev + 1)}
                                />
                            </>
                        )}
                        // Playlist changes and profile switches reload the table in place.
                        usageRefreshKey={`${usageRefreshKey}:${dataVersion}:${activeProfile?.id || ''}`}
                        captionRefreshKey={0}
                        initialData={null}
                    />
                </section>
            )}

            <Toast toast={toast} onClose={() => setToast(null)} />
        </div>
    );
}
