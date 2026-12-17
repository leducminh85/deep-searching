'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
    Activity,
    Bell,
    DatabaseBackup,
    Inbox,
    Loader2,
    Lock,
    LogOut,
    Moon,
    ShieldCheck,
    Sun,
    Users,
    Youtube,
    ListVideo,
} from 'lucide-react';

const NAV_ITEMS = [
    { href: '/admin/performance', label: 'Hiệu suất', description: 'Lưu lượng & tìm kiếm', icon: Activity },
    { href: '/admin/channels', label: 'Kênh & Video', description: 'Nguồn dữ liệu', icon: Youtube },
    { href: '/admin/playlists', label: 'Playlist', description: 'Import playlist YouTube', icon: ListVideo },
    { href: '/admin/requests', label: 'Yêu cầu kênh', description: 'User thêm & report', icon: Inbox },
    { href: '/admin/notifications', label: 'Thông báo', description: 'Duyệt trước khi gửi', icon: Bell, badge: 'notifications' },
    { href: '/admin/accounts', label: 'Tài khoản', description: 'Quản trị viên', icon: Users },
    { href: '/admin/backups', label: 'Sao lưu', description: 'Phục hồi dữ liệu', icon: DatabaseBackup },
];

function readTheme() {
    try {
        return window.localStorage.getItem('theme') || 'dark';
    } catch {
        return 'dark';
    }
}

function persistTheme(theme) {
    try {
        window.localStorage.setItem('theme', theme);
    } catch {
        // Keep the selected theme in memory if storage is unavailable.
    }
}

export default function AdminLayoutClient({ children }) {
    const pathname = usePathname();
    const router = useRouter();
    const [theme, setTheme] = useState('dark');
    const [checkingSession, setCheckingSession] = useState(true);
    const [authenticated, setAuthenticated] = useState(false);
    const [password, setPassword] = useState('');
    const [authError, setAuthError] = useState('');
    const [loggingIn, setLoggingIn] = useState(false);
    const [pendingNotifications, setPendingNotifications] = useState(0);

    useEffect(() => {
        if (!authenticated) return undefined;
        let cancelled = false;
        const loadCount = async () => {
            try {
                const response = await fetch('/api/admin/notifications?status=pending', { cache: 'no-store' });
                const payload = await response.json();
                if (!cancelled && response.ok) setPendingNotifications(payload.counts?.pending || 0);
            } catch {
                // The badge is informational only.
            }
        };
        const first = window.setTimeout(loadCount, 0);
        window.addEventListener('admin-notifications-changed', loadCount);
        return () => {
            cancelled = true;
            window.clearTimeout(first);
            window.removeEventListener('admin-notifications-changed', loadCount);
        };
    }, [authenticated, pathname]);

    const activeNav = useMemo(() => {
        return NAV_ITEMS.find((item) => (
            pathname?.startsWith(item.href)
        )) || NAV_ITEMS.find((item) => item.href === '/admin/channels');
    }, [pathname]);

    useEffect(() => {
        const saved = readTheme();
        setTheme(saved);
        document.documentElement.setAttribute('data-theme', saved);
    }, []);

    useEffect(() => {
        document.documentElement.setAttribute('data-theme', theme);
        persistTheme(theme);
    }, [theme]);

    useEffect(() => {
        let active = true;
        fetch('/api/admin/session')
            .then((res) => res.json())
            .then((payload) => {
                if (active) setAuthenticated(Boolean(payload.authenticated));
            })
            .catch(() => {
                if (active) setAuthenticated(false);
            })
            .finally(() => {
                if (active) setCheckingSession(false);
            });

        return () => { active = false; };
    }, []);

    const handleLogin = async (event) => {
        event.preventDefault();
        setLoggingIn(true);
        setAuthError('');

        try {
            const response = await fetch('/api/admin/session', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ password }),
            });
            const payload = await response.json();

            if (!response.ok) {
                setAuthError(payload.error || 'Mật khẩu admin không đúng');
                return;
            }

            setAuthenticated(true);
            setPassword('');
            router.refresh();
        } catch {
            setAuthError('Không thể đăng nhập lúc này. Vui lòng thử lại sau.');
        } finally {
            setLoggingIn(false);
        }
    };

    const handleLogout = async () => {
        try {
            await fetch('/api/admin/session', { method: 'DELETE' });
        } finally {
            setAuthenticated(false);
            router.push('/admin');
            router.refresh();
        }
    };

    const toggleTheme = () => {
        setTheme((current) => (current === 'light' ? 'dark' : 'light'));
    };

    if (checkingSession) {
        return (
            <div className="container admin-page">
                <div className="admin-shell admin-centered">
                    <Loader2 className="spin" size={24} />
                </div>
            </div>
        );
    }

    if (!authenticated) {
        return (
            <div className="container admin-page">
                <div className="admin-shell admin-centered">
                    <section className="admin-login-panel">
                        <div className="admin-login-icon"><Lock size={24} /></div>
                        <h2>Khu vực quản trị</h2>
                        <p>Nhập mật khẩu admin để truy cập khu vực quản trị.</p>
                        <form onSubmit={handleLogin} className="admin-login-form">
                            <input
                                type="password"
                                value={password}
                                onChange={(event) => setPassword(event.target.value)}
                                placeholder="Mật khẩu"
                                autoComplete="current-password"
                                autoFocus
                            />
                            {authError && <div className="admin-alert danger">{authError}</div>}
                            <button className="admin-primary-btn" type="submit" disabled={loggingIn || !password}>
                                {loggingIn ? <Loader2 className="spin" size={18} /> : <ShieldCheck size={18} />}
                                Truy cập
                            </button>
                        </form>
                    </section>
                </div>
            </div>
        );
    }

    return (
        <div className="container admin-page">
            <div className="admin-app-shell">
                <aside className="admin-sidebar">
                    <Link href="/" className="admin-brand">
                        <img src="/logo.png" alt="Deep Video Search" />
                        <span className="admin-brand-copy">
                            <strong>Deep Video Search</strong>
                            <small>Admin workspace</small>
                        </span>
                    </Link>
                    <div className="admin-sidebar-section">Điều hướng</div>
                    <nav className="admin-sidebar-nav" aria-label="Điều hướng quản trị">
                        {NAV_ITEMS.map(({ href, label, description, icon: Icon, badge }) => {
                            const active = pathname === '/admin'
                                ? href === '/admin/channels'
                                : pathname?.startsWith(href);
                            return (
                                <Link key={href} href={href} className={active ? 'active' : ''}>
                                    <Icon size={19} />
                                    <span>
                                        <strong>{label}</strong>
                                        <small>{description}</small>
                                    </span>
                                    {badge === 'notifications' && pendingNotifications > 0 && (
                                        <b className="admin-nav-badge">{pendingNotifications > 99 ? '99+' : pendingNotifications}</b>
                                    )}
                                </Link>
                            );
                        })}
                    </nav>
                </aside>

                <div className="admin-main">
                    <header className="admin-topbar">
                        <div>
                            <p className="admin-eyebrow">Admin / {activeNav.description}</p>
                            <h1>{activeNav.label}</h1>
                        </div>
                        <div className="admin-topbar-actions">
                            <button className="theme-toggle" onClick={toggleTheme} title="Đổi giao diện" aria-label="Đổi giao diện">
                                {theme === 'light' ? <Moon size={20} /> : <Sun size={20} />}
                            </button>
                            <button className="theme-toggle admin-logout-btn" onClick={handleLogout} title="Đăng xuất" aria-label="Đăng xuất">
                                <LogOut size={20} />
                            </button>
                        </div>
                    </header>
                    <main className="admin-content">{children}</main>
                </div>
            </div>
        </div>
    );
}
