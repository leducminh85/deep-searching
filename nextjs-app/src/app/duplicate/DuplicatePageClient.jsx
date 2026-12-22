'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Highlighter, History, Loader2, Moon, RotateCcw, Sun } from 'lucide-react';
import DataTable from '../../components/DataTable';
import ProfileManager from '../../components/ProfileManager';

const ACTION_LABELS = { detach: 'Đã tách khỏi bộ', hide: 'Đã xoá khỏi kho' };

function readSetting(name, fallback) {
    try {
        return window.localStorage.getItem(name) ?? fallback;
    } catch {
        return fallback;
    }
}

function formatDate(value) {
    return value ? new Date(value).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }) : '';
}

export default function DuplicatePageClient({ initialProfile = null }) {
    const [theme, setTheme] = useState('dark');
    const [highlightEnabled, setHighlightEnabled] = useState(true);
    const [searchMode, setSearchMode] = useState('and');
    const [activeProfile, setActiveProfile] = useState(initialProfile);
    const [usageRefreshKey, setUsageRefreshKey] = useState(0);
    const [edits, setEdits] = useState([]);
    const [editsOpen, setEditsOpen] = useState(false);
    const [undoingUrl, setUndoingUrl] = useState(null);

    useEffect(() => {
        const saved = readSetting('theme', 'dark');
        setTheme(saved);
        document.documentElement.setAttribute('data-theme', saved);
        setHighlightEnabled(readSetting('highlightEnabled', 'true') === 'true');
    }, []);

    const toggleTheme = () => {
        const next = theme === 'dark' ? 'light' : 'dark';
        setTheme(next);
        document.documentElement.setAttribute('data-theme', next);
        try { window.localStorage.setItem('theme', next); } catch { /* keep in memory */ }
    };

    const loadEdits = useCallback(async () => {
        const res = await fetch('/api/situations/edits', { cache: 'no-store' });
        const payload = await res.json().catch(() => ({}));
        if (res.ok) setEdits(payload.edits || []);
    }, []);

    useEffect(() => { loadEdits(); }, [loadEdits]);

    const undo = async (edit) => {
        setUndoingUrl(edit.url);
        try {
            const res = await fetch(`/api/situations/edits?url=${encodeURIComponent(edit.url)}`, { method: 'DELETE' });
            if (!res.ok) throw new Error('Không hoàn tác được');
            setEdits((list) => list.filter((item) => item.url !== edit.url));
            // A hidden video shows again at once; a detached one rejoins its group at the next daily update.
            setUsageRefreshKey((n) => n + 1);
        } catch (err) {
            window.alert(err.message);
        } finally {
            setUndoingUrl(null);
        }
    };

    return (
        <div className="container search-page duplicate-page">
            <header className="header">
                <div className="duplicate-page-title">
                    <Link href="/" className="header-icon-btn" title="Về trang chủ" aria-label="Về trang chủ">
                        <ArrowLeft size={20} />
                    </Link>
                    <h1>Video trùng tình huống</h1>
                </div>
                <div className="header-actions">
                    <button
                        type="button"
                        className={`header-icon-btn ${editsOpen ? 'on' : ''}`}
                        onClick={() => setEditsOpen((v) => !v)}
                        aria-pressed={editsOpen}
                        title="Các video đã tách hoặc đã xoá"
                    >
                        <History size={22} />
                        {edits.length > 0 && <span className="duplicate-edit-count">{edits.length}</span>}
                    </button>
                    <button
                        type="button"
                        className={`header-icon-btn ${highlightEnabled ? 'on' : ''}`}
                        onClick={() => setHighlightEnabled((v) => !v)}
                        title={highlightEnabled ? 'Tắt Highlight' : 'Bật Highlight'}
                    >
                        <Highlighter size={22} />
                    </button>
                    <button type="button" className="header-icon-btn" onClick={toggleTheme} title="Đổi giao diện">
                        {theme === 'light' ? <Moon size={22} /> : <Sun size={19} />}
                    </button>
                </div>
            </header>

            {editsOpen && (
                <section className="duplicate-edits">
                    <h2>Đã chỉnh sửa <small>{edits.length}</small></h2>
                    {edits.length === 0 ? (
                        <p>Chưa có video nào bị tách hoặc xoá.</p>
                    ) : (
                        <ul>
                            {edits.map((edit) => (
                                <li key={edit.url}>
                                    <span className={`duplicate-edit-tag ${edit.action}`}>{ACTION_LABELS[edit.action]}</span>
                                    <a href={edit.url} target="_blank" rel="noopener noreferrer">
                                        <strong>{edit.title}</strong>
                                        <small>{edit.channel_name} · {edit.user_email} · {formatDate(edit.created_at)}</small>
                                    </a>
                                    <button type="button" onClick={() => undo(edit)} disabled={undoingUrl === edit.url}>
                                        {undoingUrl === edit.url ? <Loader2 className="spin" size={14} /> : <RotateCcw size={14} />}
                                        Hoàn tác
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                </section>
            )}

            <main>
                <DataTable
                    listScope="duplicates=1"
                    groupSituations={true}
                    situationEditing={true}
                    onSituationEdited={loadEdits}
                    highlightEnabled={highlightEnabled}
                    searchMode={searchMode}
                    onToggleSearchMode={() => setSearchMode((prev) => (prev === 'or' ? 'and' : 'or'))}
                    translateEnabled={false}
                    captionSearchEnabled={false}
                    hideUsedEnabled={true}
                    activeProfile={activeProfile}
                    profileControl={(
                        <ProfileManager
                            initialProfile={initialProfile}
                            onActiveProfileChange={setActiveProfile}
                            onUsageChanged={() => setUsageRefreshKey((prev) => prev + 1)}
                        />
                    )}
                    usageRefreshKey={`${usageRefreshKey}:${activeProfile?.id || ''}`}
                    captionRefreshKey={0}
                    initialData={null}
                />
            </main>
        </div>
    );
}
