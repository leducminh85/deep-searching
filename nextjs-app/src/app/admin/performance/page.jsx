'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Bot, Eye, Loader2, RefreshCcw, Search, Users } from 'lucide-react';

const RANGES = [
    { id: 7, label: '7 ngày' },
    { id: 30, label: '30 ngày' },
    { id: 90, label: '90 ngày' },
];

const fmt = (value) => (value === null || value === undefined ? '—' : Number(value).toLocaleString('vi-VN'));

function fmtMs(value) {
    if (value === null || value === undefined) return '—';
    return value >= 1000 ? `${(value / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} s` : `${fmt(Math.round(value))} ms`;
}

function fmtBytes(value) {
    if (!value) return '—';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let size = Number(value);
    let unit = 0;
    while (size >= 1024 && unit < units.length - 1) {
        size /= 1024;
        unit += 1;
    }
    return `${size.toLocaleString('vi-VN', { maximumFractionDigits: 1 })} ${units[unit]}`;
}

function fmtUptime(seconds) {
    if (!seconds) return '—';
    const days = Math.floor(seconds / 86400);
    const hours = Math.floor((seconds % 86400) / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    return days ? `${days} ngày ${hours} giờ` : `${hours} giờ ${minutes} phút`;
}

function fmtDateTime(value) {
    if (!value) return '—';
    try {
        return new Date(value).toLocaleString('vi-VN');
    } catch {
        return value;
    }
}

function shortDay(day) {
    const [, month, date] = String(day).split('-');
    return `${date}/${month}`;
}

function niceCeiling(max) {
    if (max <= 4) return 4;
    const magnitude = 10 ** Math.floor(Math.log10(max / 4));
    const step = [1, 2, 2.5, 5, 10].find((factor) => factor * magnitude >= max / 4) * magnitude;
    return Math.ceil(max / step) * step;
}

function StatTile({ icon: Icon, label, today, month, format = fmt }) {
    return (
        <article className="admin-metric-card admin-perf-tile">
            <div className="admin-perf-tile-head">
                <div className="admin-metric-icon"><Icon size={18} /></div>
                <strong>{label}</strong>
            </div>
            <span>{format(today)}</span>
            <small>Tháng này <b>{format(month)}</b></small>
        </article>
    );
}

/** Single-series line chart: crosshair + dot + tooltip on hover, arrow keys when focused. */
function LineChart({ title, wide = false, data, valueKey, labelKey, formatLabel = (v) => v, formatValue = fmt, labelEvery = 1, headline = 'sum' }) {
    const [hover, setHover] = useState(null);
    const count = data.length;
    const raw = data.map((item) => (item[valueKey] === null || item[valueKey] === undefined ? null : Number(item[valueKey])));
    const present = raw.filter((value) => value !== null);
    const top = niceCeiling(Math.max(...present, 0));
    const xOf = (index) => (count <= 1 ? 50 : (index / (count - 1)) * 100);
    const yOf = (value) => 100 - (value / top) * 100;

    // Break the line where a day has no data (e.g. no searches → no response time).
    const segments = [];
    let current = [];
    raw.forEach((value, index) => {
        if (value === null) {
            if (current.length) segments.push(current);
            current = [];
        } else {
            current.push([xOf(index), yOf(value)]);
        }
    });
    if (current.length) segments.push(current);

    const linePath = segments.map((points) => `M${points.map(([x, y]) => `${x},${y}`).join('L')}`).join(' ');
    const areaPath = segments
        .filter((points) => points.length > 1)
        .map((points) => `M${points[0][0]},100L${points.map(([x, y]) => `${x},${y}`).join('L')}L${points[points.length - 1][0]},100Z`)
        .join(' ');

    let total = null;
    if (headline === 'sum') total = present.reduce((sum, value) => sum + value, 0);
    if (headline === 'avg' && present.length) total = present.reduce((sum, value) => sum + value, 0) / present.length;

    const pick = (event) => {
        const rect = event.currentTarget.getBoundingClientRect();
        const ratio = Math.min(Math.max((event.clientX - rect.left) / rect.width, 0), 1);
        setHover(Math.round(ratio * (count - 1)));
    };

    const onKeyDown = (event) => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        event.preventDefault();
        setHover((index) => {
            const start = index === null ? count - 1 : index;
            return Math.min(Math.max(start + (event.key === 'ArrowRight' ? 1 : -1), 0), count - 1);
        });
    };

    const hoveredValue = hover === null ? null : raw[hover];

    return (
        <article className={`admin-panel admin-perf-chart ${wide ? 'wide' : ''}`}>
            <div className="admin-panel-header">
                <h3>{title}</h3>
                {headline !== 'none' && (
                    <strong className="admin-perf-chart-total" title={headline === 'avg' ? 'Trung bình' : 'Tổng'}>{formatValue(total)}</strong>
                )}
            </div>
            <div className="admin-perf-plot">
                <div className="admin-perf-yaxis" aria-hidden="true">
                    <span>{formatValue(top)}</span>
                    <span>{formatValue(top / 2)}</span>
                    <span>0</span>
                </div>
                <div className="admin-perf-area">
                    <div
                        className="admin-perf-canvas"
                        tabIndex={0}
                        role="img"
                        aria-label={`${title}: ${data.map((item, index) => `${formatLabel(item[labelKey])} ${formatValue(raw[index])}`).join(', ')}`}
                        onMouseMove={pick}
                        onMouseLeave={() => setHover(null)}
                        onKeyDown={onKeyDown}
                        onBlur={() => setHover(null)}
                    >
                        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                            <line x1="0" x2="100" y1="0" y2="0" className="grid" />
                            <line x1="0" x2="100" y1="50" y2="50" className="grid" />
                            <line x1="0" x2="100" y1="100" y2="100" className="baseline" />
                            {areaPath && <path d={areaPath} className="area" />}
                            {linePath && <path d={linePath} className="line" />}
                            {hover !== null && <line x1={xOf(hover)} x2={xOf(hover)} y1="0" y2="100" className="crosshair" />}
                        </svg>
                        {segments.filter((points) => points.length === 1).map(([[x, y]]) => (
                            <span key={`${x}-${y}`} className="admin-perf-dot single" style={{ left: `${x}%`, top: `${y}%` }} />
                        ))}
                        {hover !== null && hoveredValue !== null && (
                            <span className="admin-perf-dot" style={{ left: `${xOf(hover)}%`, top: `${yOf(hoveredValue)}%` }} />
                        )}
                        {hover !== null && (
                            <div
                                className={`admin-perf-tooltip ${xOf(hover) > 70 ? 'left' : ''}`}
                                style={{ left: `${xOf(hover)}%` }}
                                role="status"
                            >
                                <small>{formatLabel(data[hover][labelKey])}</small>
                                <strong>{formatValue(hoveredValue)}</strong>
                            </div>
                        )}
                    </div>
                    <div className="admin-perf-xaxis" aria-hidden="true">
                        {data.map((item, index) => (
                            (index % labelEvery === 0 || index === count - 1) && (
                                <span
                                    key={item[labelKey]}
                                    className={index === 0 ? 'first' : index === count - 1 ? 'last' : ''}
                                    style={{ left: `${xOf(index)}%` }}
                                >
                                    {formatLabel(item[labelKey])}
                                </span>
                            )
                        ))}
                    </div>
                </div>
            </div>
        </article>
    );
}

function hourRange(hour) {
    return `${hour}h–${hour + 1}h`;
}

function fmtAvg(value) {
    if (!value) return '0';
    return value.toLocaleString('vi-VN', { maximumFractionDigits: value < 10 ? 1 : 0 });
}

/** All-time search habit: average searches per day in each hour (viewer's time zone). */
function SearchHourChart({ profile, timeZone }) {
    const [hover, setHover] = useState(null);
    const hours = profile?.hours || [];
    const max = Math.max(...hours.map((item) => item.avg_per_day), 0);
    const top = niceCeiling(max);
    const peak = max > 0 ? hours.reduce((best, item) => (item.avg_per_day > best.avg_per_day ? item : best), hours[0]) : null;
    const hovered = hover === null ? null : hours[hover];

    return (
        <article className="admin-panel admin-perf-chart wide">
            <div className="admin-panel-header">
                <div>
                    <h3>Khung giờ tìm kiếm (trung bình mỗi ngày)</h3>
                    <p>{timeZone} · {fmt(profile?.total)} lượt trong {fmt(profile?.days)} ngày</p>
                </div>
                {peak && (
                    <strong className="admin-perf-chart-total" title="Khung giờ tìm kiếm nhiều nhất">
                        Cao nhất {hourRange(peak.hour)}
                    </strong>
                )}
            </div>
            <div className="admin-perf-plot">
                <div className="admin-perf-yaxis" aria-hidden="true">
                    <span>{fmtAvg(top)}</span>
                    <span>{fmtAvg(top / 2)}</span>
                    <span>0</span>
                </div>
                <div className="admin-perf-area">
                    <div className="admin-perf-bars" onMouseLeave={() => setHover(null)}>
                        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" className="admin-perf-bars-grid">
                            <line x1="0" x2="100" y1="0" y2="0" className="grid" />
                            <line x1="0" x2="100" y1="50" y2="50" className="grid" />
                            <line x1="0" x2="100" y1="100" y2="100" className="baseline" />
                        </svg>
                        {hours.map((item, index) => (
                            <button
                                key={item.hour}
                                type="button"
                                className={`admin-perf-bar-col ${peak && item.hour === peak.hour ? 'peak' : ''} ${hover === index ? 'active' : ''}`}
                                aria-label={`${hourRange(item.hour)}: trung bình ${fmtAvg(item.avg_per_day)} lượt mỗi ngày, ${Math.round(item.share * 100)}% tổng`}
                                onMouseEnter={() => setHover(index)}
                                onFocus={() => setHover(index)}
                                onBlur={() => setHover(null)}
                            >
                                <span style={{ height: top ? `${(item.avg_per_day / top) * 100}%` : 0 }} />
                            </button>
                        ))}
                        {hovered && (
                            <div
                                className={`admin-perf-tooltip ${hover > 17 ? 'left' : ''}`}
                                style={{ left: `${((hover + 0.5) / hours.length) * 100}%` }}
                                role="status"
                            >
                                <small>{hourRange(hovered.hour)}</small>
                                <strong>{fmtAvg(hovered.avg_per_day)} lượt/ngày</strong>
                                <small>{Math.round(hovered.share * 100)}% tổng · {fmt(hovered.searches)} lượt</small>
                            </div>
                        )}
                    </div>
                    <div className="admin-perf-bar-labels" aria-hidden="true">
                        {hours.map((item) => <span key={item.hour}>{item.hour % 3 === 0 ? `${item.hour}h` : ''}</span>)}
                    </div>
                </div>
            </div>
        </article>
    );
}

export default function AdminPerformancePage() {
    const [days, setDays] = useState(30);
    const [stats, setStats] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');

    const load = useCallback(async () => {
        setLoading(true);
        try {
            let tz = '';
            try {
                tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
            } catch {
                // Server falls back to its default zone.
            }
            const response = await fetch(`/api/admin/performance?days=${days}&tz=${encodeURIComponent(tz)}`, { cache: 'no-store' });
            const payload = await response.json();
            if (!response.ok) throw new Error(payload.error || 'Không thể tải số liệu hiệu suất');
            setStats(payload);
            setError('');
        } catch (err) {
            setError(err.message);
        } finally {
            setLoading(false);
        }
    }, [days]);

    // Fresh numbers each time the admin opens this tab (or returns to the browser tab); no background polling.
    useEffect(() => {
        const first = window.setTimeout(load, 0);
        const onVisible = () => {
            if (document.visibilityState === 'visible') load();
        };
        document.addEventListener('visibilitychange', onVisible);
        return () => {
            window.clearTimeout(first);
            document.removeEventListener('visibilitychange', onVisible);
        };
    }, [load]);

    const s = stats?.summary || {};
    const daily = stats?.daily || [];
    const labelEvery = daily.length > 45 ? 15 : daily.length > 14 ? 5 : 1;
    const zeroRate = s.searches_month ? Math.round((s.zero_result_searches_month / s.searches_month) * 100) : null;
    const lastBackup = stats?.jobs?.cloud_backup?.last;

    return (
        <div className="admin-management-page">
            <section className="admin-perf-toolbar">
                <div className="admin-segmented" role="tablist" aria-label="Khoảng thời gian">
                    {RANGES.map(({ id, label }) => (
                        <button key={id} type="button" role="tab" aria-selected={days === id} className={days === id ? 'active' : ''} onClick={() => setDays(id)}>
                            {label}
                        </button>
                    ))}
                </div>
                {stats?.system?.tracking_since && (
                    <span className="admin-muted">Dữ liệu từ {new Date(stats.system.tracking_since).toLocaleDateString('vi-VN')}</span>
                )}
                <button className="admin-icon-btn" type="button" onClick={load} disabled={loading} title="Làm mới" aria-label="Làm mới">
                    {loading ? <Loader2 className="spin" size={16} /> : <RefreshCcw size={16} />}
                </button>
            </section>

            {error && <div className="admin-alert danger"><AlertTriangle size={17} /> {error}</div>}

            {!stats && loading ? (
                <div className="admin-empty-state"><Loader2 className="spin" size={26} /></div>
            ) : stats && (
                <>
                    <section className="admin-perf-tiles">
                        <StatTile icon={Eye} label="Lượt truy cập" today={s.pageviews_today} month={s.pageviews_month} />
                        <StatTile icon={Users} label="Người dùng hoạt động" today={s.active_users_today} month={s.active_users_month} />
                        <StatTile icon={Search} label="Lượt tìm kiếm" today={s.searches_today} month={s.searches_month} />
                        <StatTile icon={Bot} label="Tìm kiếm AI (topic)" today={s.ai_plans_today} month={s.ai_plans_month} />
                    </section>

                    <section className="admin-perf-charts">
                        <LineChart title="Lượt truy cập theo ngày" data={daily} valueKey="pageviews" labelKey="day" formatLabel={shortDay} labelEvery={labelEvery} />
                        <LineChart title="Lượt tìm kiếm theo ngày" data={daily} valueKey="searches" labelKey="day" formatLabel={shortDay} labelEvery={labelEvery} />
                        <SearchHourChart profile={stats.searches_by_hour} timeZone={stats.time_zone} />
                        <LineChart title="Người dùng hoạt động theo ngày" wide data={daily} valueKey="active_users" labelKey="day" formatLabel={shortDay} labelEvery={labelEvery} headline="none" />
                    </section>

                    <section className="admin-panel">
                        <div className="admin-panel-header"><h3>Chất lượng & hệ thống</h3></div>
                        <div className="admin-perf-system">
                            <div><span>Tìm kiếm không có kết quả</span><strong>{zeroRate === null ? '—' : `${zeroRate}% (${fmt(s.zero_result_searches_month)})`}</strong></div>
                            <div><span>Tạo từ khóa AI TB</span><strong>{fmtMs(s.ai_plan_avg_ms_month)}</strong></div>
                            <div><span>Lỗi trình duyệt (hôm nay / tháng)</span><strong>{fmt(s.client_errors_today)} / {fmt(s.client_errors_month)}</strong></div>
                            <div><span>Dung lượng database</span><strong>{fmtBytes(stats.system.db_bytes)}</strong></div>
                            <div><span>RAM server (RSS / heap)</span><strong>{fmtBytes(stats.system.memory_rss_bytes)} / {fmtBytes(stats.system.memory_heap_used_bytes)}</strong></div>
                            <div><span>Server chạy liên tục</span><strong>{fmtUptime(stats.system.process_uptime_seconds)}</strong></div>
                            <div><span>Cập nhật hằng ngày</span><strong>{stats.jobs?.daily_update?.status || '—'}{stats.jobs?.daily_update?.finished_at ? ` · ${fmtDateTime(stats.jobs.daily_update.finished_at)}` : ''}</strong></div>
                            <div><span>Sao lưu đám mây gần nhất</span><strong>{lastBackup ? `${lastBackup.status === 'success' ? 'Thành công' : 'Thất bại'} · ${fmtDateTime(lastBackup.finished_at)}` : 'Chưa chạy'}</strong></div>
                        </div>
                    </section>

                    <details className="admin-panel admin-perf-table">
                        <summary>Xem dạng bảng theo ngày</summary>
                        <div className="admin-table-wrap">
                            <table className="admin-table">
                                <thead>
                                    <tr><th>Ngày</th><th>Lượt truy cập</th><th>Tìm kiếm</th><th>Người dùng hoạt động</th></tr>
                                </thead>
                                <tbody>
                                    {[...daily].reverse().map((row) => (
                                        <tr key={row.day}>
                                            <td>{shortDay(row.day)}/{row.day.slice(0, 4)}</td>
                                            <td>{fmt(row.pageviews)}</td>
                                            <td>{fmt(row.searches)}</td>
                                            <td>{fmt(row.active_users)}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </details>
                </>
            )}
        </div>
    );
}
