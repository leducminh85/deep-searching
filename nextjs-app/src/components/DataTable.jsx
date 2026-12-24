'use client';

import React, { Fragment, useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { Youtube, ArrowUp, Search, Filter, X, Plus, Languages, AlertTriangle, MoreHorizontal, Flag, Sparkles, ChevronDown, ChevronLeft, ChevronRight, Film, Check, Circle, CalendarDays, Loader2, Download, Save, Pencil, Trash2, Unlink } from 'lucide-react';
import SearchCat from './SearchCat';
import SearchHistoryDropdown from './SearchHistoryDropdown';
import { DEMO_DUPLICATE_SITUATION, DEMO_FILTER_PRESETS, DEMO_SEARCH_HISTORY } from '../lib/tourDemoData';


const removeAccents = (str) => {
    return str.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
};

const isAlphaNumeric = (char) => Boolean(char && /[\p{L}\p{N}]/u.test(char));

const canHighlightMatch = (text, start, end) => {
    return !isAlphaNumeric(text[start - 1]) && !isAlphaNumeric(text[end]);
};

const DISPLAY_DATE_OFFSET_MINUTES = 7 * 60;
const NUMBER_FORMAT_LOCALE = 'vi-VN';
const AI_SEARCH_ENABLED = true;

const formatCount = (value) => Number(value || 0).toLocaleString(NUMBER_FORMAT_LOCALE);

const formatDateParts = (year, month, day) => {
    const dd = String(day).padStart(2, '0');
    const mm = String(month).padStart(2, '0');
    return `${dd}/${mm}/${year}`;
};

const formatDateForDisplay = (value) => {
    if (!value) return value;

    if (typeof value === 'string') {
        const trimmed = value.trim();
        const dateParts = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/);
        const hasExplicitOffset = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed);

        if (dateParts && !hasExplicitOffset) {
            return formatDateParts(dateParts[1], dateParts[2], dateParts[3]);
        }
    }

    const date = value instanceof Date ? value : new Date(value);
    if (isNaN(date.getTime())) return value;

    const displayDate = new Date(date.getTime() + DISPLAY_DATE_OFFSET_MINUTES * 60 * 1000);
    return formatDateParts(
        displayDate.getUTCFullYear(),
        displayDate.getUTCMonth() + 1,
        displayDate.getUTCDate()
    );
};

/** The browser's IANA time zone, so the server can store search history in the user's local time. */
const userTimeZoneHeaders = () => {
    try {
        const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
        return timeZone ? { 'X-User-Timezone': timeZone } : {};
    } catch {
        return {};
    }
};

const CHANNEL_ACTIONS = [
    {
        id: 'add',
        label: 'Thêm kênh',
        title: 'Thêm kênh nguồn',
        description: 'Gửi yêu cầu thêm kênh YouTube mới vào hệ thống.',
        noteLabel: 'Ghi chú',
        notePlaceholder: 'Nhập ghi chú nếu có...',
        noteRequired: false,
        Icon: Plus,
    },
    {
        id: 'report',
        label: 'Report kênh',
        title: 'Report kênh',
        description: 'Báo kênh có vấn đề để đội quản trị kiểm tra.',
        noteLabel: 'Lý do',
        notePlaceholder: 'Nhập lý do report kênh...',
        noteRequired: true,
        Icon: Flag,
    },
];

const Highlight = ({ text, searches, enabled }) => {
    if (!enabled || !searches || searches.length === 0) return <span>{text}</span>;

    const validSearches = searches
        .map(s => String(s || '').trim())
        .filter(Boolean);
    if (validSearches.length === 0) return <span>{text}</span>;

    const sourceText = String(text);
    const normalizedSearches = validSearches.map((search, index) => ({
        search,
        normalized: removeAccents(search.toLowerCase()),
        index,
    }));
    const normalizedSource = removeAccents(sourceText.toLowerCase());
    const matches = [];

    normalizedSearches
        .sort((a, b) => b.normalized.length - a.normalized.length)
        .forEach(({ normalized, index }) => {
            let fromIndex = 0;
            while (fromIndex < normalizedSource.length) {
                const start = normalizedSource.indexOf(normalized, fromIndex);
                if (start === -1) break;

                const end = start + normalized.length;
                const overlaps = matches.some(match => start < match.end && end > match.start);
                if (!overlaps && canHighlightMatch(normalizedSource, start, end)) {
                    matches.push({ start, end, index });
                }

                fromIndex = start + Math.max(normalized.length, 1);
            }
        });

    if (matches.length === 0) return <span>{text}</span>;
    matches.sort((a, b) => a.start - b.start);

    const parts = [];
    let cursor = 0;
    matches.forEach((match) => {
        if (match.start > cursor) {
            parts.push({ text: sourceText.slice(cursor, match.start), highlight: false });
        }
        parts.push({
            text: sourceText.slice(match.start, match.end),
            highlight: true,
            index: match.index,
        });
        cursor = match.end;
    });

    if (cursor < sourceText.length) {
        parts.push({ text: sourceText.slice(cursor), highlight: false });
    }

    return (
        <span>
            {parts.map((part, i) => {
                if (part.highlight) {
                    const color = `hsl(${(part.index * 137) % 360}, 70%, 50%)`;
                    return (
                        <mark
                            key={i}
                            style={{
                                backgroundColor: color,
                                color: 'white',
                                padding: '0 2px',
                                borderRadius: '4px',
                                fontWeight: '600',
                                textShadow: '0 0 2px rgba(0,0,0,0.5)'
                            }}
                        >
                            {part.text}
                        </mark>
                    );
                }
                return (
                    <span key={i}>{part.text}</span>
                );
            })}
        </span>
    );
};

const normalizeEditablePlan = (plan) => {
    const groups = Array.isArray(plan?.groups)
        ? plan.groups
            .map(group => ({
                operator: group?.operator === 'AND' ? 'AND' : 'OR',
                terms: Array.isArray(group?.terms)
                    ? group.terms
                        .map(term => String(term || '').trim())
                        .filter(Boolean)
                        .filter((term, index, arr) => arr.findIndex(item => item.toLowerCase() === term.toLowerCase()) === index)
                    : [],
            }))
            .filter(group => group.terms.length > 0)
        : [];

    if (groups.length === 0) return null;
    return {
        rootOperator: plan?.rootOperator === 'OR' ? 'OR' : 'AND',
        groups,
    };
};

const getPlanTerms = (plan) => {
    const normalized = normalizeEditablePlan(plan);
    if (!normalized) return [];
    return normalized.groups
        .flatMap(group => group.terms)
        .filter((term, index, arr) => arr.findIndex(item => item.toLowerCase() === term.toLowerCase()) === index);
};

const formatPlanReadable = (plan) => {
    const normalized = normalizeEditablePlan(plan);
    if (!normalized) return '';

    return normalized.groups
        .map(group => {
            const joiner = group.operator === 'AND' ? ' và ' : ' hoặc ';
            return `(${group.terms.join(joiner)})`;
        })
        .join(normalized.rootOperator === 'OR' ? ' HOẶC ' : ' VÀ ');
};

const clonePlan = (plan) => {
    const normalized = normalizeEditablePlan(plan);
    return normalized ? JSON.parse(JSON.stringify(normalized)) : null;
};

const getMetadataDroppedTerms = (...metas) => {
    const terms = [];
    metas.filter(Boolean).forEach(meta => {
        [
            meta.dropped_terms,
            meta.droppedTerms,
            meta.domain_generic_dropped_terms,
            meta.domainGenericDroppedTerms,
        ].forEach(list => {
            if (!Array.isArray(list)) return;
            list.forEach(item => {
                if (typeof item === 'string') {
                    terms.push({ term: item, reason: '' });
                } else if (item?.term) {
                    terms.push({ term: item.term, reason: item.reason || '' });
                }
            });
        });
    });

    return terms.filter((item, index, arr) =>
        arr.findIndex(other => String(other.term).toLowerCase() === String(item.term).toLowerCase()) === index
    );
};

const getMetadataDroppedFacets = (...metas) => {
    const facets = [];
    metas.filter(Boolean).forEach(meta => {
        [meta.dropped_facets, meta.droppedFacets, meta.unmatched_facets, meta.unmatchedFacets, meta.domain_generic_dropped_facets].forEach(list => {
            if (!Array.isArray(list)) return;
            list.forEach(item => {
                if (Array.isArray(item?.terms) && item.terms.length > 0) {
                    facets.push({
                        terms: item.terms,
                        reason: item.reason || '',
                    });
                }
            });
        });
    });

    return facets;
};

const AiTopicSearchPanelCompact = ({
    topic,
    onTopicChange,
    onGenerate,
    loading,
    slow,
    error,
    onRetry,
    editablePlan,
    termInputs,
    onTermInputChange,
    onAddTerm,
    onRemoveTerm,
    onRunSearch,
    history = [],
    onSelectHistory,
    inputRef,
    demoHistory = null,
}) => {
    const hasEditablePlan = Boolean(editablePlan?.groups?.length) && !loading;
    const [topicFocused, setTopicFocused] = useState(false);
    const showHistory = topicFocused && !topic.trim() && history.length > 0;

    return (
        <div className="ai-search-panel">
            <div className="ai-topic-input-row">
                <div className="ai-topic-input-wrap">
                <input
                    ref={inputRef}
                    type="text"
                    className="ai-topic-input"
                    value={topic}
                    onChange={(event) => onTopicChange(event.target.value)}
                    onFocus={() => setTopicFocused(true)}
                    onBlur={() => setTopicFocused(false)}
                    onKeyDown={(event) => {
                        if (event.key === 'Escape') setTopicFocused(false);
                        if (event.key === 'Enter' && topic.trim() && !loading) {
                            event.preventDefault();
                            onGenerate();
                        }
                    }}
                    placeholder="Nhập chủ đề. Ví dụ: Karen gets arrested in airport"
                    aria-label="Chủ đề tìm kiếm AI"
                />
                {(demoHistory || showHistory) && (
                    <SearchHistoryDropdown
                        items={demoHistory || history}
                        onSelect={demoHistory ? () => {} : onSelectHistory}
                    />
                )}
                </div>
                <div className="ai-topic-actions">
                    <button
                        type="button"
                        className="ai-generate-button"
                        onClick={onGenerate}
                        disabled={loading || !topic.trim()}
                    >
                        <Sparkles size={16} />
                        <span>{loading ? 'Thinking...' : 'Tìm kiếm'}</span>
                    </button>
                    {error && (
                        <button type="button" className="ai-retry-button" onClick={onRetry} disabled={loading}>
                            Thử lại
                        </button>
                    )}
                </div>
            </div>

            {loading && (
                <div className="ai-plan-loading">
                    <Sparkles size={18} />
                    <div>
                        <strong>{slow ? 'Vẫn đang xử lý...' : 'Đang phân tích chủ đề...'}</strong>
                        <span>{slow ? 'AI thinking' : 'AI đang tạo bộ từ khóa và tìm kiếm.'}</span>
                    </div>
                </div>
            )}

            {error && !loading && (
                <div className="ai-plan-error">
                    <AlertTriangle size={16} />
                    <span>{error}</span>
                </div>
            )}

            {hasEditablePlan && (
                <div className="ai-plan-preview compact">
                    <div className="ai-plan-preview-header">
                        <div>
                            <strong>Từ khoá gợi ý</strong>
                        </div>
                    </div>

                    <div className="ai-query-chip-row">
                        {editablePlan.groups.map((group, groupIndex) => (
                            <React.Fragment key={`ai-compact-group-${groupIndex}`}>
                                {groupIndex > 0 && <span className="ai-query-joiner">và</span>}
                                <span className={`ai-query-group color-${groupIndex % 5}`}>
                                    {group.terms.map((term, termIndex) => (
                                        <React.Fragment key={`${groupIndex}-${term}-${termIndex}`}>
                                            {termIndex > 0 && <span className="ai-query-or">hoặc</span>}
                                            <span className="ai-term-chip">
                                                {term}
                                                <button type="button" onClick={() => onRemoveTerm(groupIndex, termIndex)} title="Xóa từ">
                                                    ×
                                                </button>
                                            </span>
                                        </React.Fragment>
                                    ))}
                                    <form className="ai-add-term" onSubmit={(event) => {
                                        event.preventDefault();
                                        onAddTerm(groupIndex);
                                    }}>
                                        <input
                                            type="text"
                                            value={termInputs[groupIndex] || ''}
                                            onChange={(event) => onTermInputChange(groupIndex, event.target.value)}
                                            placeholder="+ Thêm"
                                        />
                                    </form>
                                </span>
                            </React.Fragment>
                        ))}
                    </div>

                    <div className="ai-plan-footer">
                        <button type="button" className="ai-run-search-button" onClick={onRunSearch}>
                            <Search size={16} />
                            <span>Tìm lại</span>
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
};

const arraysEqualAsSets = (left = [], right = []) => {
    if (left.length !== right.length) return false;
    const rightSet = new Set(right);
    return left.every(item => rightSet.has(item));
};

const getChannelInitials = (name) => {
    const normalized = String(name || '')
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .replace(/[^a-zA-Z0-9]+/g, ' ')
        .trim();
    if (!normalized) return '?';

    const parts = normalized.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
        return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    }
    return parts[0].slice(0, 2).toUpperCase();
};

const ChannelFilterItem = ({ channel, thumbnail, selected, onToggle }) => (
    <button
        type="button"
        className={`channel-filter-item ${selected ? 'selected' : ''}`}
        onClick={() => onToggle(channel)}
        aria-pressed={selected}
        title={channel}
    >
        <span className="channel-filter-avatar" aria-hidden="true">
            {thumbnail ? (
                <>
                    <img
                        src={thumbnail}
                        alt=""
                        loading="lazy"
                        onError={(event) => {
                            event.currentTarget.style.display = 'none';
                        }}
                    />
                    <span className="channel-filter-avatar-fallback">{getChannelInitials(channel)}</span>
                </>
            ) : getChannelInitials(channel)}
        </span>
        <span className="channel-filter-name">{channel}</span>
        <span className="channel-filter-state" aria-hidden="true">
            {selected ? <Check size={16} /> : <Circle size={17} />}
        </span>
    </button>
);

const DATE_WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const DATE_MONTHS = [
    'Tháng 1', 'Tháng 2', 'Tháng 3', 'Tháng 4', 'Tháng 5', 'Tháng 6',
    'Tháng 7', 'Tháng 8', 'Tháng 9', 'Tháng 10', 'Tháng 11', 'Tháng 12'
];

const toIsoDate = (date) => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
};

const parseIsoDate = (value) => {
    if (!value) return null;
    const [year, month, day] = String(value).split('-').map(Number);
    if (!year || !month || !day) return null;
    const date = new Date(year, month - 1, day);
    return Number.isNaN(date.getTime()) ? null : date;
};

const formatDisplayDate = (value) => {
    const date = parseIsoDate(value);
    if (!date) return '';
    return new Intl.DateTimeFormat('vi-VN', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
    }).format(date);
};

const addDays = (date, amount) => {
    const next = new Date(date);
    next.setDate(next.getDate() + amount);
    return next;
};

const addMonths = (date, amount) => {
    const next = new Date(date);
    next.setMonth(next.getMonth() + amount);
    return next;
};

const isSameDay = (left, right) => (
    left
    && right
    && left.getFullYear() === right.getFullYear()
    && left.getMonth() === right.getMonth()
    && left.getDate() === right.getDate()
);

const buildCalendarDays = (monthDate) => {
    const firstOfMonth = new Date(monthDate.getFullYear(), monthDate.getMonth(), 1);
    const mondayOffset = (firstOfMonth.getDay() + 6) % 7;
    const gridStart = addDays(firstOfMonth, -mondayOffset);

    return Array.from({ length: 42 }, (_, index) => {
        const date = addDays(gridStart, index);
        return {
            date,
            iso: toIsoDate(date),
            inMonth: date.getMonth() === monthDate.getMonth(),
        };
    });
};

const CustomDatePicker = ({ id, label, value, onChange, rangeStart, rangeEnd }) => {
    const selectedDate = parseIsoDate(value);
    const startDate = parseIsoDate(rangeStart);
    const endDate = parseIsoDate(rangeEnd);
    const today = useMemo(() => {
        const now = new Date();
        return new Date(now.getFullYear(), now.getMonth(), now.getDate());
    }, []);
    const [isOpen, setIsOpen] = useState(false);
    const [openUp, setOpenUp] = useState(false);
    const [popoverStyle, setPopoverStyle] = useState({});
    const [viewMonth, setViewMonth] = useState(selectedDate || today);
    const [focusedDate, setFocusedDate] = useState(selectedDate || today);
    const pickerRef = useRef(null);
    const calendarRef = useRef(null);

    useEffect(() => {
        if (selectedDate) {
            setViewMonth(selectedDate);
            setFocusedDate(selectedDate);
        }
    }, [value]);

    const updatePopoverPosition = useCallback(() => {
        const triggerRect = pickerRef.current?.querySelector('.custom-date-trigger')?.getBoundingClientRect();
        if (!triggerRect) return;

        const width = Math.min(304, window.innerWidth - 24);
        const gap = 8;
        const popoverHeight = 328;
        const shouldOpenUp = window.innerHeight - triggerRect.bottom < popoverHeight + gap && triggerRect.top > popoverHeight + gap;
        const left = Math.min(Math.max(12, triggerRect.left), window.innerWidth - width - 12);
        const top = shouldOpenUp
            ? Math.max(12, triggerRect.top - popoverHeight - gap)
            : Math.min(triggerRect.bottom + gap, window.innerHeight - popoverHeight - 12);

        setOpenUp(shouldOpenUp);
        setPopoverStyle({ left, top, width });
    }, []);

    useEffect(() => {
        if (!isOpen) return undefined;

        updatePopoverPosition();

        const handlePointerDown = (event) => {
            if (!pickerRef.current?.contains(event.target)) {
                setIsOpen(false);
            }
        };

        const handleReposition = () => updatePopoverPosition();

        document.addEventListener('pointerdown', handlePointerDown);
        window.addEventListener('resize', handleReposition);
        window.addEventListener('scroll', handleReposition, true);
        window.setTimeout(() => calendarRef.current?.focus(), 0);

        return () => {
            document.removeEventListener('pointerdown', handlePointerDown);
            window.removeEventListener('resize', handleReposition);
            window.removeEventListener('scroll', handleReposition, true);
        };
    }, [isOpen, updatePopoverPosition]);

    const calendarDays = useMemo(() => buildCalendarDays(viewMonth), [viewMonth]);
    const rangeFrom = startDate && endDate && startDate <= endDate ? startDate : null;
    const rangeTo = startDate && endDate && startDate <= endDate ? endDate : null;

    const selectDate = (date) => {
        onChange(toIsoDate(date));
        setViewMonth(date);
        setFocusedDate(date);
        setIsOpen(false);
    };

    const moveFocus = (days) => {
        setFocusedDate(prev => {
            const next = addDays(prev || selectedDate || today, days);
            setViewMonth(new Date(next.getFullYear(), next.getMonth(), 1));
            return next;
        });
    };

    const handleCalendarKeyDown = (event) => {
        if (event.key === 'Escape') {
            event.preventDefault();
            setIsOpen(false);
            return;
        }
        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            selectDate(focusedDate || selectedDate || today);
            return;
        }
        if (event.key === 'ArrowLeft') {
            event.preventDefault();
            moveFocus(-1);
        } else if (event.key === 'ArrowRight') {
            event.preventDefault();
            moveFocus(1);
        } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            moveFocus(-7);
        } else if (event.key === 'ArrowDown') {
            event.preventDefault();
            moveFocus(7);
        }
    };

    return (
        <div className="custom-date-picker" ref={pickerRef}>
            <span id={`${id}-label`} className="custom-date-label">{label}</span>
            <button
                type="button"
                className={`custom-date-trigger ${isOpen ? 'open' : ''}`}
                onClick={() => setIsOpen(open => !open)}
                aria-haspopup="dialog"
                aria-expanded={isOpen}
                aria-labelledby={`${id}-label`}
            >
                <CalendarDays size={21} aria-hidden="true" />
                <span className={value ? 'has-value' : ''}>{value ? formatDisplayDate(value) : 'Chọn ngày'}</span>
            </button>

            {isOpen && (
                <div className={`custom-date-popover ${openUp ? 'open-up' : ''}`} style={popoverStyle}>
                    <div className="custom-calendar-header">
                        <button
                            type="button"
                            onClick={() => setViewMonth(prev => addMonths(prev, -1))}
                            aria-label="Tháng trước"
                        >
                            <ChevronLeft size={18} />
                        </button>
                        <strong>{DATE_MONTHS[viewMonth.getMonth()]} / {viewMonth.getFullYear()}</strong>
                        <button
                            type="button"
                            onClick={() => setViewMonth(prev => addMonths(prev, 1))}
                            aria-label="Tháng sau"
                        >
                            <ChevronRight size={18} />
                        </button>
                    </div>

                    <div
                        className="custom-calendar-grid"
                        ref={calendarRef}
                        tabIndex={0}
                        onKeyDown={handleCalendarKeyDown}
                        role="grid"
                        aria-label={`Lịch ${label}`}
                    >
                        {DATE_WEEKDAYS.map(day => (
                            <div key={day} className="custom-calendar-weekday" role="columnheader">{day}</div>
                        ))}
                        {calendarDays.map(({ date, iso, inMonth }) => {
                            const isSelected = isSameDay(date, selectedDate);
                            const isToday = isSameDay(date, today);
                            const isFocused = isSameDay(date, focusedDate);
                            const isRangeStart = isSameDay(date, rangeFrom);
                            const isRangeEnd = isSameDay(date, rangeTo);
                            const inRange = rangeFrom && rangeTo && date > rangeFrom && date < rangeTo;

                            return (
                                <button
                                    key={iso}
                                    type="button"
                                    role="gridcell"
                                    aria-selected={isSelected}
                                    className={[
                                        'custom-calendar-day',
                                        inMonth ? '' : 'outside',
                                        isToday ? 'today' : '',
                                        isSelected ? 'selected' : '',
                                        inRange ? 'in-range' : '',
                                        isRangeStart ? 'range-start' : '',
                                        isRangeEnd ? 'range-end' : '',
                                        isFocused ? 'focused' : '',
                                    ].filter(Boolean).join(' ')}
                                    onClick={() => selectDate(date)}
                                    onMouseEnter={() => setFocusedDate(date)}
                                >
                                    {date.getDate()}
                                </button>
                            );
                        })}
                    </div>
                </div>
            )}
        </div>
    );
};

const toLocalDateString = (date) => {
    const pad = (value) => String(value).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

/** "Last N days" ending today, recomputed every time so saved presets roll forward. */
const datePresetRange = (days) => {
    const end = new Date();
    const start = new Date();
    start.setDate(end.getDate() - days);
    return { start: toLocalDateString(start), end: toLocalDateString(end) };
};

const formatPresetDate = (value) => (value ? value.split('-').reverse().join('/') : '');

const describePresetFilters = (filters = {}, totalChannels = 0) => {
    const parts = [];
    const fmt = (value) => new Intl.NumberFormat('vi-VN').format(Number(value));
    if (filters.minViews && filters.maxViews) parts.push(`${fmt(filters.minViews)} – ${fmt(filters.maxViews)} lượt xem`);
    else if (filters.minViews) parts.push(`≥ ${fmt(filters.minViews)} lượt xem`);
    else if (filters.maxViews) parts.push(`≤ ${fmt(filters.maxViews)} lượt xem`);

    if (filters.datePresetDays) parts.push(`${filters.datePresetDays} ngày gần nhất`);
    else if (filters.startDate && filters.endDate) parts.push(`${formatPresetDate(filters.startDate)} – ${formatPresetDate(filters.endDate)}`);
    else if (filters.startDate) parts.push(`từ ${formatPresetDate(filters.startDate)}`);
    else if (filters.endDate) parts.push(`đến ${formatPresetDate(filters.endDate)}`);

    if (Array.isArray(filters.selectedChannels)) {
        parts.push(`${filters.selectedChannels.length}${totalChannels ? `/${totalChannels}` : ''} kênh`);
    } else {
        parts.push('tất cả kênh');
    }
    return parts.join(' · ');
};

const DataTable = ({
    highlightEnabled,
    searchMode,
    onToggleSearchMode,
    translateEnabled,
    captionSearchEnabled,
    hideUsedEnabled,
    activeProfile,
    profileControl,
    usageRefreshKey,
    captionRefreshKey,
    initialData,
    // Set by the guided tour: 'history' | 'presets' opens that UI with sample data.
    tourDemo = null,
    // Extra query string for /api/data, e.g. 'playlist=1,2' on the /playlist page.
    // The parent remounts DataTable (key) when it changes.
    listScope = '',
    // Overrides for the /playlist page, which reads through /api/playlists/*.
    dataEndpoint = '/api/data',
    channelsEndpoint = '/api/channels',
    suggestionsEndpoint = '/api/suggestions/preload',
    suggestionsSearchEndpoint = '/api/suggestions',
    // Show one row per situation; its other videos open under it.
    groupSituations = false,
    // /duplicate page: each grouped video gets "Tách khỏi bộ" and "Xoá khỏi kho" buttons.
    situationEditing = false,
    onSituationEdited = null,
}) => {

    const [data, setData] = useState(initialData?.data || []);
    const [loading, setLoading] = useState(!initialData?.data || initialData?.data.length === 0);
    const [progress, setProgress] = useState(0);
    const [error, setError] = useState(initialData?.error || null);

    const isFirstRun = useRef(true);
    const lastUsageRefreshKeyRef = useRef(usageRefreshKey || 0);
    const lastCaptionRefreshKeyRef = useRef(captionRefreshKey || 0);
    const lastGroupSituationsRef = useRef(groupSituations);
    // situation id -> { loading, error, rows } for each opened "N video trùng".
    const [openSituations, setOpenSituations] = useState({});
    // URL of the video whose edit is being saved.
    const [editingUrl, setEditingUrl] = useState(null);
    // Bumped to reload the list from page 1 after an edit changes which video leads a group.
    const [reloadNonce, setReloadNonce] = useState(0);
    const lastReloadNonceRef = useRef(0);

    const [searchTags, setSearchTags] = useState([]);
    const [appliedTags, setAppliedTags] = useState([]);
    const [appliedAdvancedSearch, setAppliedAdvancedSearch] = useState(null);
    const [activeSearchTab, setActiveSearchTab] = useState('keyword');
    const [aiTopicInput, setAiTopicInput] = useState('');
    const [aiEditablePlan, setAiEditablePlan] = useState(null);
    const [aiTopicMeta, setAiTopicMeta] = useState(null);
    const [aiTopicWarning, setAiTopicWarning] = useState('');
    const [aiTopicLoading, setAiTopicLoading] = useState(false);
    const [aiTopicSlow, setAiTopicSlow] = useState(false);
    const [aiTopicError, setAiTopicError] = useState('');
    const [aiTermInputs, setAiTermInputs] = useState({});
    const [advancedSearchMeta, setAdvancedSearchMeta] = useState(null);
    const [appliedFilters, setAppliedFilters] = useState({});
    const [isInitialized, setIsInitialized] = useState(true);
    const abortControllerRef = useRef(null);
    const progressIntervalRef = useRef(null);
    const [inputValue, setInputValue] = useState('');
    const [sortConfig, setSortConfig] = useState({ key: 'date_published', direction: 'desc' });

    // Autocomplete state
    const [suggestions, setSuggestions] = useState([]);
    const [showSuggestions, setShowSuggestions] = useState(false);
    const [activeSuggestionIndex, setActiveSuggestionIndex] = useState(-1);
    const suggestionsDebounceRef = useRef(null);
    const suggestionsAbortRef = useRef(null);
    const searchModeMenuRef = useRef(null);
    const searchWrapperRef = useRef(null);
    const searchInputRef = useRef(null);
    const isSearchComposingRef = useRef(false);
    const seenSuggestionsRef = useRef(new Set());
    const localIndexRef = useRef(null); // Pre-loaded keyword+channel index for instant local filtering
    const suggestionsCacheRef = useRef(new Map()); // Client-side cache for API results
    const tableScrollRef = useRef(null);
    const [visibleRows, setVisibleRows] = useState(50);
    const [showScrollTop, setShowScrollTop] = useState(false);
    const [isSearchModeOpen, setIsSearchModeOpen] = useState(false);
    const [searchHistory, setSearchHistory] = useState([]);
    const aiTopicInputRef = useRef(null);
    const searchTagsScrollRef = useRef(null);

    // The tag area is capped at 3 rows; keep the input row in view as tags are added.
    useEffect(() => {
        const box = searchTagsScrollRef.current;
        if (box) box.scrollTop = box.scrollHeight;
    }, [searchTags.length]);
    const [keywordInputFocused, setKeywordInputFocused] = useState(false);

    // Pagination state
    const [page, setPage] = useState(1);
    const [hasMore, setHasMore] = useState(true);
    const [totalResults, setTotalResults] = useState(initialData?.total || 0);
    const [loadingMore, setLoadingMore] = useState(false);
    const pageSize = 50; // Set pageSize=50 để match với backend initial data. Nếu scroll page 2 sẽ nạp tiếp 50 rows

    // Advanced Filter state
    const [isFilterOpen, setIsFilterOpen] = useState(false);
    const [minViews, setMinViews] = useState('');
    const [maxViews, setMaxViews] = useState('');
    const [startDate, setStartDate] = useState('');
    const [endDate, setEndDate] = useState('');
    const [availableChannels, setAvailableChannels] = useState([]);
    const [selectedChannels, setSelectedChannels] = useState([]); // List of channels to INCLUDE
    const [channelMetaByName, setChannelMetaByName] = useState({});
    const [channelFilterQuery, setChannelFilterQuery] = useState('');
    const [isApplyingFilters, setIsApplyingFilters] = useState(false);
    const [datePresetDays, setDatePresetDays] = useState(null);
    const [filterPresets, setFilterPresets] = useState([]);
    const [activePresetId, setActivePresetId] = useState(null);
    const [presetMenuId, setPresetMenuId] = useState(null);
    const [renamingPreset, setRenamingPreset] = useState(null); // { id, name }
    const [savePresetName, setSavePresetName] = useState(null); // null = save form closed
    const [presetError, setPresetError] = useState('');

    const API_BASE = '';
    const openSituationsRef = useRef(openSituations);
    useEffect(() => { openSituationsRef.current = openSituations; }, [openSituations]);

    // Column resizing state
    const [columnWidths, setColumnWidths] = useState({});
    const resizingRef = useRef(null);
    const isRequestPendingRef = useRef(false);
    const [channelActionMenuOpen, setChannelActionMenuOpen] = useState(false);
    const [activeChannelAction, setActiveChannelAction] = useState(null);
    const [channelActionUrl, setChannelActionUrl] = useState('');
    const [channelActionNote, setChannelActionNote] = useState('');
    const [isSubmittingChannel, setIsSubmittingChannel] = useState(false);
    const [showSuccessModal, setShowSuccessModal] = useState('');
    const [channelActionError, setChannelActionError] = useState('');
    const [isExporting, setIsExporting] = useState(false);
    const [exportError, setExportError] = useState('');
    const exportControllerRef = useRef(null);
    // Match the initial server-rendered list until a client search succeeds.
    const displayedListUrlRef = useRef(`/api/data?page=1&size=50&sort=date_published&order=desc&mode=${searchMode}&caption_search=1${activeProfile?.id ? `&profile_id=${encodeURIComponent(activeProfile.id)}&hide_used=1` : ''}${groupSituations ? '&group=1' : ''}`);
    const [urlError, setUrlError] = useState('');
    const [noteError, setNoteError] = useState('');
    const channelActionCloseTimerRef = useRef(null);

    // Translation state
    const hoverTimeoutRef = useRef(null);
    const [activeTranslation, setActiveTranslation] = useState(null);

    // Lightbox state
    const [selectedThumbnail, setSelectedThumbnail] = useState(null);
    const [copyrightLink, setCopyrightLink] = useState(null);

    useEffect(() => {
        if (!AI_SEARCH_ENABLED && activeSearchTab === 'ai') {
            setActiveSearchTab('keyword');
            setAppliedAdvancedSearch(null);
            setAdvancedSearchMeta(null);
        }
    }, [activeSearchTab]);

    useEffect(() => {
        return () => {
            exportControllerRef.current?.abort();
            if (channelActionCloseTimerRef.current) {
                clearTimeout(channelActionCloseTimerRef.current);
            }
        };
    }, []);

    useEffect(() => {
        if (!aiTopicLoading) {
            setAiTopicSlow(false);
            return undefined;
        }

        const timer = setTimeout(() => setAiTopicSlow(true), 5000);
        return () => clearTimeout(timer);
    }, [aiTopicLoading]);

    const extractMainStory = (summary) => {
        if (!summary || typeof summary !== 'string') return "";
        // Match 1. MAIN STORY: ... until 2. or end
        const patterns = [
            /(?:MAIN STORY|Main Story|1\.\s*MAIN STORY):\s*([\s\S]+?)(?=\n\d\.|\n\*\*|$)/i,
            /\*\*1\.\s*MAIN STORY:\*\*\s*([\s\S]+?)(?=\n\d\.|\n\*\*|$)/i
        ];
        for (const pattern of patterns) {
            const match = summary.match(pattern);
            if (match) return match[1].trim();
        }
        return summary//.trim().substring(0, 500); // Fallback to first 500 chars
    };

    const handleMouseEnterSummary = (summary, mouseX, mouseY) => {
        if (!translateEnabled || !summary) return;

        if (hoverTimeoutRef.current) clearTimeout(hoverTimeoutRef.current);

        hoverTimeoutRef.current = setTimeout(async () => {
            const mainStory = extractMainStory(summary);
            setActiveTranslation({ loading: true, x: mouseX, y: mouseY });

            try {
                // Fetch translation directly from Google Translate free client (Frontend)
                const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=vi&dt=t&q=${encodeURIComponent(mainStory)}`;
                const res = await fetch(url);
                if (res.ok) {
                    const data = await res.json();
                    const translatedText = data[0].map(segment => segment[0]).join('');
                    setActiveTranslation({ content: translatedText, x: mouseX, y: mouseY });
                }
            } catch (err) {
                console.error("Translation failed on frontend", err);
                setActiveTranslation(null);
            }
        }, 1000);
    };

    const handleMouseLeaveSummary = () => {
        if (hoverTimeoutRef.current) {
            clearTimeout(hoverTimeoutRef.current);
            hoverTimeoutRef.current = null;
        }
        setActiveTranslation(null);
    };

    // Gọi fetch khi trang, từ khóa hoặc sắp xếp thay đổi
    useEffect(() => {
        const query = appliedAdvancedSearch?.displayQuery || appliedTags.join(',');
        const usageRefreshChanged = lastUsageRefreshKeyRef.current !== (usageRefreshKey || 0);
        const captionRefreshChanged = lastCaptionRefreshKeyRef.current !== (captionRefreshKey || 0);

        if (usageRefreshChanged) {
            lastUsageRefreshKeyRef.current = usageRefreshKey || 0;
        }
        if (captionRefreshChanged) {
            lastCaptionRefreshKeyRef.current = captionRefreshKey || 0;
        }

        const groupChanged = lastGroupSituationsRef.current !== groupSituations;
        lastGroupSituationsRef.current = groupSituations;
        const reloadRequested = lastReloadNonceRef.current !== reloadNonce;
        lastReloadNonceRef.current = reloadNonce;

        if ((usageRefreshChanged || captionRefreshChanged || groupChanged || reloadRequested) && page !== 1) {
            setPage(1);
            return;
        }

        // Skip client fetch on first render if initialData is provided and we are on default view
        if (isFirstRun.current && initialData?.data?.length > 0 && !usageRefreshChanged && !captionRefreshChanged) {
            isFirstRun.current = false;
            if (page === 1 && !query && Object.keys(appliedFilters).length === 0) {
                // Đã có từ SRR cho bản mặc định
                setLoading(false);
                return;
            }
        }
        isFirstRun.current = false;

        fetchData(
            query,
            page,
            sortConfig,
            appliedAdvancedSearch ? 'advanced' : searchMode,
            appliedFilters,
            captionSearchEnabled,
            activeProfile?.id || null,
            Boolean(hideUsedEnabled && activeProfile?.id),
            appliedAdvancedSearch?.plan || null
        );
    }, [appliedTags, appliedAdvancedSearch, page, sortConfig, appliedFilters, usageRefreshKey, captionRefreshKey, groupSituations, reloadNonce]);

    // Lấy danh sách kênh khi component mount
    useEffect(() => {
        fetchChannels();
    }, []);

    // Pre-load suggestion index on mount for instant local filtering
    useEffect(() => {
        const preloadIndex = async () => {
            try {
                const res = await fetch(`${API_BASE}${suggestionsEndpoint}`);
                if (res.ok) {
                    const data = await res.json();
                    localIndexRef.current = data;
                    // Also populate seenSuggestions for spell-check
                    data.keywords?.forEach(k => seenSuggestionsRef.current.add(k.text.toLowerCase()));

                }
            } catch (err) {
                console.error('Failed to preload suggestion index:', err);
            }
        };
        preloadIndex();
    }, []);

    // Handle Escape key to close lightbox
    useEffect(() => {
        const handleKeyDown = (e) => {
            if (e.key === 'Escape') {
                setSelectedThumbnail(null);
            }
        };
        if (selectedThumbnail) {
            window.addEventListener('keydown', handleKeyDown);
        }
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [selectedThumbnail]);

    const fetchChannels = async () => {
        try {
            const res = await fetch(`${API_BASE}${channelsEndpoint}`);
            if (res.ok) {
                const data = await res.json();
                const normalizedChannels = Array.isArray(data)
                    ? data
                        .map(item => {
                            if (typeof item === 'string') return { name: item, thumbnail: '' };
                            return {
                                name: item?.name || item?.channel_name || '',
                                thumbnail: item?.thumbnail || item?.channel_thumbnail || '',
                            };
                        })
                        .filter(item => item.name)
                    : [];
                const channelNames = normalizedChannels.map(item => item.name);
                const metaByName = normalizedChannels.reduce((acc, item) => {
                    acc[item.name] = item;
                    return acc;
                }, {});

                setAvailableChannels(channelNames);
                setSelectedChannels(channelNames);
                setChannelMetaByName(metaByName);
                // No setAppliedFilters here to avoid redundant fetch on mount
            }
        } catch (err) {
            console.error("Failed to fetch channels", err);
        } finally {
            // Done
        }
    };

    const fetchData = async (
        query = '',
        pageNum = 1,
        sort = sortConfig,
        mode = 'or',
        filters = {},
        captionSearch = false,
        profileId = null,
        hideUsed = false,
        advancedQuery = null
    ) => {
        // Chỉ abort request cũ khi tải trang 1 (tải lại từ đầu)
        if (pageNum === 1) {
            if (abortControllerRef.current) {
                abortControllerRef.current.abort();
            }
        }
        const controller = new AbortController();
        if (pageNum === 1) {
            abortControllerRef.current = controller;
        }
        const { signal } = controller;

        // Luôn dọn dẹp progress interval cũ trước khi tạo mới
        if (progressIntervalRef.current) {
            clearInterval(progressIntervalRef.current);
            progressIntervalRef.current = null;
        }

        if (pageNum === 1) {
            tableScrollRef.current?.scrollTo({ top: 0, left: 0 });
            setShowScrollTop(false);
            setLoading(true);
            setData([]);
            setOpenSituations({});
            setProgress(0);

            // Giả lập tiến trình chạy từ 0 đến 60-80% trong 5 giây
            const targetP = Math.floor(Math.random() * (95 - 60 + 1)) + 60;
            const duration = 2000;
            const step = 100;
            const increment = targetP / (duration / step);

            let currentP = 0;
            progressIntervalRef.current = setInterval(() => {
                currentP += increment;
                if (currentP >= targetP) {
                    clearInterval(progressIntervalRef.current);
                    progressIntervalRef.current = null;
                    setProgress(targetP);
                } else {
                    setProgress(Math.floor(currentP));
                }
            }, step);
        } else {
            setLoadingMore(true);
        }
        setError(null);

        try {
            const sortParam = sort.key || 'date_published';
            const orderParam = sort.direction;

            // Build filter query params
            let filterParams = '';
            if (filters.minViews) filterParams += `&min_views=${filters.minViews}`;
            if (filters.maxViews) filterParams += `&max_views=${filters.maxViews}`;
            if (filters.startDate) filterParams += `&start_date=${filters.startDate}`;
            if (filters.endDate) filterParams += `&end_date=${filters.endDate}`;
            if (Array.isArray(filters.selectedChannels) && filters.selectedChannels.length < availableChannels.length) {
                const channelParam = filters.selectedChannels.length > 0 ? filters.selectedChannels.join(',') : '__NO_CHANNELS_SELECTED__';
                filterParams += `&channels=${encodeURIComponent(channelParam)}`;
            }
            if (profileId) {
                filterParams += `&profile_id=${encodeURIComponent(profileId)}&hide_used=${hideUsed ? '1' : '0'}`;
            }
            if (mode === 'advanced' && advancedQuery) {
                filterParams += `&advanced_query=${encodeURIComponent(JSON.stringify(advancedQuery))}`;
            }
            if (listScope) filterParams += `&${listScope}`;
            if (groupSituations) filterParams += '&group=1';

            const url = `${API_BASE}${dataEndpoint}?page=${pageNum}&size=${pageSize}${query ? `&q=${encodeURIComponent(query)}` : ''}&sort=${encodeURIComponent(sortParam)}&order=${orderParam}&mode=${mode}${filterParams}&caption_search=${captionSearch ? '1' : '0'}`;
            const response = await fetch(url, { signal, headers: userTimeZoneHeaders() });

            if (!response.ok) throw new Error('Failed to fetch data');

            const result = await response.json();
            if (signal.aborted) return;
            const newData = result.data || [];

            if (pageNum === 1) {
                displayedListUrlRef.current = url;
                setData(newData);
            } else {
                setData(prev => [...prev, ...newData]);
                // Tự động tăng số dòng hiển thị một chút khi có dữ liệu mới để người dùng thấy ngay kết quả
                setVisibleRows(prev => prev + 30);
            }

            setTotalResults(result.total || 0);
            setHasMore(newData.length === pageSize);
            if (pageNum === 1) {
                setAdvancedSearchMeta(result.search || null);
            }

            if (pageNum === 1) {
                if (progressIntervalRef.current) {
                    clearInterval(progressIntervalRef.current);
                    progressIntervalRef.current = null;
                }
                setProgress(100);
                setVisibleRows(50);
            }
        } catch (err) {
            if (err.name === 'AbortError') return;
            if (pageNum === 1 && progressIntervalRef.current) {
                clearInterval(progressIntervalRef.current);
                progressIntervalRef.current = null;
            }
            setError(`${err.message}`);
            if (pageNum === 1) {
                setAdvancedSearchMeta(null);
            }
        } finally {
            isRequestPendingRef.current = false;
            if (signal.aborted) return;
            if (pageNum === 1) {
                setTimeout(() => {
                    if (!signal.aborted) setLoading(false);
                }, 400);
            } else {
                setLoadingMore(false);
            }
        }
    };

    // Opens or closes the other videos of a situation, read with the filters of the shown list.
    const toggleSituation = useCallback(async (row) => {
        const id = row['Situation Id'];
        const setOne = (value) => setOpenSituations((prev) => {
            const next = { ...prev };
            if (value) next[id] = value;
            else delete next[id];
            return next;
        });
        if (openSituationsRef.current[id] && !openSituationsRef.current[id].error) {
            setOne(null);
            return;
        }
        setOne({ loading: true, rows: [] });
        const listUrl = displayedListUrlRef.current;
        try {
            const url = new URL(listUrl, window.location.origin);
            url.searchParams.delete('group');
            url.searchParams.set('situation', id);
            url.searchParams.set('page', '1');
            url.searchParams.set('size', '100');
            url.searchParams.set('sort', 'date_published');
            url.searchParams.set('order', 'asc');
            const response = await fetch(url.toString(), { headers: userTimeZoneHeaders() });
            if (!response.ok) throw new Error('Failed to fetch data');
            const result = await response.json();
            // The list was reloaded or the row was closed meanwhile.
            if (displayedListUrlRef.current !== listUrl || !openSituationsRef.current[id]) return;
            setOne({ rows: (result.data || []).filter((video) => video.URL !== row.URL) });
        } catch {
            if (displayedListUrlRef.current === listUrl && openSituationsRef.current[id]) setOne({ error: true, rows: [] });
        }
    }, []);

    // Takes a video out of its group ('detach') or out of the library lists ('hide').
    // A video under an opened group is removed in place; the leading video of a group
    // reloads the list, since another video of the group now leads it.
    const editSituation = async (row, action) => {
        const parent = row.__situationOf || null;
        const title = row.Title || row.URL;
        const question = action === 'hide'
            ? `Xoá "${title}" khỏi kho? Video sẽ không hiện ở mọi danh sách nữa (có thể hoàn tác).`
            : `Tách "${title}" ra khỏi bộ video trùng?`;
        if (!window.confirm(question)) return;
        setEditingUrl(row.URL);
        try {
            const res = await fetch(`${API_BASE}/api/situations/edits`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ url: row.URL, action }),
            });
            const payload = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(payload.error || 'Không lưu được thay đổi');
            if (parent) {
                const id = parent['Situation Id'];
                setOpenSituations((prev) => (prev[id]
                    ? { ...prev, [id]: { ...prev[id], rows: prev[id].rows.filter((video) => video.URL !== row.URL) } }
                    : prev));
                setData((prev) => prev.map((item) => (item.URL === parent.URL
                    ? { ...item, 'Duplicate Count': Math.max(0, (item['Duplicate Count'] || 0) - 1) }
                    : item)));
            } else {
                setReloadNonce((n) => n + 1);
            }
            onSituationEdited?.({ url: row.URL, action });
        } catch (err) {
            window.alert(err.message);
        } finally {
            setEditingUrl(null);
        }
    };

    const handleExport = async () => {
        if (exportControllerRef.current || loading || data.length === 0) return;

        const controller = new AbortController();
        exportControllerRef.current = controller;
        setIsExporting(true);
        setExportError('');
        try {
            // Snapshot the displayed query; draft inputs and later edits do not affect it.
            const url = new URL(displayedListUrlRef.current, window.location.origin);
            url.searchParams.set('export', 'json');
            url.searchParams.set('page', '1');
            const response = await fetch(url.toString(), { signal: controller.signal });
            if (!response.ok) {
                throw new Error(response.status === 401
                    ? 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại rồi xuất dữ liệu.'
                    : 'Không thể xuất dữ liệu. Vui lòng thử lại.');
            }

            const blob = await response.blob();
            if (controller.signal.aborted) return;
            const downloadUrl = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = downloadUrl;
            link.download = `videos-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
            document.body.appendChild(link);
            link.click();
            link.remove();
            setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
        } catch (err) {
            if (err.name !== 'AbortError') setExportError(err.message);
        } finally {
            exportControllerRef.current = null;
            if (!controller.signal.aborted) setIsExporting(false);
        }
    };

    // ---- SEARCH HISTORY (last 5 searches of this account) ----
    useEffect(() => {
        let cancelled = false;
        fetch(`${API_BASE}/api/me/search-history`, { cache: 'no-store' })
            .then((res) => (res.ok ? res.json() : null))
            .then((result) => {
                if (!cancelled && Array.isArray(result?.items)) setSearchHistory(result.items);
            })
            .catch(() => {});
        return () => { cancelled = true; };
    }, []);

    const recordSearchHistory = (entry) => {
        fetch(`${API_BASE}/api/me/search-history`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(entry),
        })
            .then((res) => (res.ok ? res.json() : null))
            .then((result) => {
                if (Array.isArray(result?.items)) setSearchHistory(result.items);
            })
            .catch(() => {});
    };

    // Picking a history item only fills the input and search mode; the user presses search.
    const applySearchHistoryItem = (item) => {
        if (item.mode === 'ai') {
            setActiveSearchTab('ai');
            // Only the topic line; the user presses search to build fresh tags.
            setAiTopicInput(item.topic || '');
            setAiEditablePlan(null);
            setAiTopicMeta(null);
            setAiTopicWarning('');
            setAiTermInputs({});
            focusAfterRender(aiTopicInputRef);
            return;
        }

        handleSearchTabChange('keyword');
        if (item.mode !== searchMode) onToggleSearchMode();
        setSearchTags(item.terms || []);
        setInputValue('');
        focusAfterRender(searchInputRef);
    };

    // Keep the caret in the input so the user can add a tag or press Enter right away.
    function focusAfterRender(ref) {
        window.setTimeout(() => {
            const input = ref.current;
            if (!input) return;
            input.focus();
            const end = input.value.length;
            input.setSelectionRange?.(end, end);
        }, 0);
    }

    const handleSearch = () => {
        let newTags = [...searchTags];
        if (inputValue.trim()) {
            const tag = inputValue.trim();
            if (!newTags.includes(tag)) {
                newTags.push(tag);
                setSearchTags(newTags);
            }
            setInputValue('');
        }
        setAppliedTags(newTags);
        setAppliedAdvancedSearch(null);
        setAdvancedSearchMeta(null);
        setActiveSearchTab('keyword');
        setKeywordInputFocused(false);
        if (newTags.length > 0) recordSearchHistory({ mode: searchMode, terms: newTags });
        setAiTopicError('');
        setPage(1);
        // Cancel any pending debounced fetch and in-flight request
        if (suggestionsDebounceRef.current) clearTimeout(suggestionsDebounceRef.current);
        if (suggestionsAbortRef.current) suggestionsAbortRef.current.abort();
        setShowSuggestions(false);
        setSuggestions([]);
    };

    const applyAiSearchPlan = (plan, options = {}) => {
        if (!AI_SEARCH_ENABLED) return false;

        const normalizedPlan = clonePlan(plan);
        if (!normalizedPlan) return false;

        const terms = getPlanTerms(normalizedPlan);
        const nextWarning = options.warning ?? aiTopicWarning;
        const nextMeta = options.metadata ?? aiTopicMeta;
        const nextTopic = options.topic ?? aiTopicInput.trim();

        setAppliedTags([]);
        setAppliedAdvancedSearch({
            topic: nextTopic,
            displayQuery: formatPlanReadable(normalizedPlan),
            plan: normalizedPlan,
            warning: nextWarning,
            metadata: nextMeta,
            terms,
        });
        setActiveSearchTab('ai');
        setAiTopicError('');
        setAdvancedSearchMeta(null);
        setPage(1);
        if (nextTopic) recordSearchHistory({ mode: 'ai', topic: nextTopic });
        return true;
    };

    const handleGenerateTopicSearch = async () => {
        if (!AI_SEARCH_ENABLED) return;

        const topic = aiTopicInput.trim();
        if (!topic) {
            setAiTopicError('Nhập chủ đề trước khi tạo bộ từ khóa AI.');
            return;
        }

        setAiTopicLoading(true);
        setAiTopicError('');
        setAiTopicWarning('');
        setAdvancedSearchMeta(null);

        try {
            const response = await fetch(`${API_BASE}/api/search/topic`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ topic }),
            });
            const result = await response.json().catch(() => ({}));

            if (!response.ok) {
                throw new Error(result.error || 'Không tạo được bộ từ khóa AI.');
            }

            const plan = clonePlan(result.plan);
            if (!plan) {
                throw new Error('AI chưa tạo được nhóm từ khóa hợp lệ.');
            }

            setAiEditablePlan(plan);
            setAiTopicMeta(result.planMetadata || null);
            setAiTopicWarning(result.warning || '');
            setAiTermInputs({});
            applyAiSearchPlan(plan, {
                topic: result.topic || topic,
                warning: result.warning || '',
                metadata: result.planMetadata || null,
            });
            setShowSuggestions(false);
            setSuggestions([]);
        } catch (err) {
            setAiTopicError(err.message || 'Không tạo được bộ từ khóa AI.');
        } finally {
            setAiTopicLoading(false);
        }
    };

    const handleSearchTabChange = (tab) => {
        setActiveSearchTab(AI_SEARCH_ENABLED || tab !== 'ai' ? tab : 'keyword');
        setAiTopicError('');
        setShowSuggestions(false);
        setSuggestions([]);
    };

    const updateAiPlanGroups = (updater, applyAfterUpdate = false) => {
        const current = clonePlan(aiEditablePlan);
        if (!current) return;

        const nextGroups = updater(current.groups).filter(group => group.terms.length > 0);
        const nextPlan = normalizeEditablePlan({
            rootOperator: nextGroups.length > 1 ? 'AND' : 'OR',
            groups: nextGroups,
        });

        setAiEditablePlan(nextPlan);
        if (applyAfterUpdate && appliedAdvancedSearch) {
            if (nextPlan) {
                applyAiSearchPlan(nextPlan);
            } else {
                setAppliedAdvancedSearch(null);
                setAdvancedSearchMeta(null);
                setPage(1);
            }
        }
    };

    const handleAiTermInputChange = (groupIndex, value) => {
        setAiTermInputs(prev => ({ ...prev, [groupIndex]: value }));
    };

    const handleAddAiTerm = (groupIndex) => {
        const term = String(aiTermInputs[groupIndex] || '').trim();
        if (!term) return;

        updateAiPlanGroups(groups => groups.map((group, index) => {
            if (index !== groupIndex) return group;
            const exists = group.terms.some(item => item.toLowerCase() === term.toLowerCase());
            return exists ? group : { ...group, terms: [...group.terms, term] };
        }));
        setAiTermInputs(prev => ({ ...prev, [groupIndex]: '' }));
    };

    const handleRemoveAiTerm = (groupIndex, termIndex) => {
        updateAiPlanGroups(groups => groups.map((group, index) => {
            if (index !== groupIndex) return group;
            return {
                ...group,
                terms: group.terms.filter((_, indexTerm) => indexTerm !== termIndex),
            };
        }));
    };

    const handleRunAiSearch = () => {
        const plan = clonePlan(aiEditablePlan);
        if (!plan) {
            setAiTopicError('Bộ từ khóa AI đang trống. Hãy tạo hoặc chỉnh lại nhóm từ khóa.');
            return;
        }

        applyAiSearchPlan(plan);
    };

    const handleDisableAdvancedSearch = () => {
        setAppliedAdvancedSearch(null);
        setAdvancedSearchMeta(null);
        setActiveSearchTab('keyword');
        setPage(1);
    };

    const removeTag = (tagToRemove) => {
        const newTags = searchTags.filter(tag => tag !== tagToRemove);
        setSearchTags(newTags);
        // Do NOT update appliedTags or page here to satisfy "only search on Enter/Icon"
    };

    // ---- HYBRID INSTANT AUTOCOMPLETE ----

    // Local filter: instant results from pre-loaded index (0ms)
    const filterLocal = useCallback((value) => {
        const index = localIndexRef.current;
        if (!index || !value) return [];

        const q = value.trim().toLowerCase();
        if (q.length < 1) return [];

        const results = [];

        // Match keywords (prefix)
        index.keywords?.forEach(k => {
            if (k.text.startsWith(q) && results.length < 12) {
                results.push({ text: k.text, type: 'keyword', count: k.count });
            }
        });

        return results;
    }, []);

    // API fetch with client-side caching + abort control
    const fetchSuggestionsFromAPI = useCallback(async (value) => {
        const trimmed = value.trim();
        if (!trimmed || trimmed.length < 1) return;

        // Check client-side cache first
        const cacheKey = trimmed.toLowerCase();
        if (suggestionsCacheRef.current.has(cacheKey)) {
            const cached = suggestionsCacheRef.current.get(cacheKey);
            setSuggestions(cached);
            setShowSuggestions(cached.length > 0);
            setActiveSuggestionIndex(-1);
            return;
        }

        // Cancel previous in-flight request
        if (suggestionsAbortRef.current) {
            suggestionsAbortRef.current.abort();
        }
        const controller = new AbortController();
        suggestionsAbortRef.current = controller;

        try {
            const res = await fetch(
                `${API_BASE}${suggestionsSearchEndpoint}?q=${encodeURIComponent(trimmed)}`,
                { signal: controller.signal }
            );
            if (res.ok) {
                const data = await res.json();
                const items = data.suggestions || [];
                // Cache this result
                suggestionsCacheRef.current.set(cacheKey, items);
                // Keep cache manageable (max 100 entries)
                if (suggestionsCacheRef.current.size > 100) {
                    const firstKey = suggestionsCacheRef.current.keys().next().value;
                    suggestionsCacheRef.current.delete(firstKey);
                }
                // Accumulate for spell-check
                items.forEach(s => seenSuggestionsRef.current.add(s.text.toLowerCase()));
                // An aborted response may finish parsing after the input changed.
                if (controller.signal.aborted) return;
                setSuggestions(items);
                setShowSuggestions(items.length > 0);
                setActiveSuggestionIndex(-1);
            }
        } catch (err) {
            if (err.name !== 'AbortError') {
                console.error('Suggestions fetch error:', err);
            }
        }
    }, []);

    const handleInputChange = (value) => {
        if (isSearchComposingRef.current) {
            setInputValue(value);
            return;
        }

        // Commit only comma-terminated terms; keep the final segment editable.
        const parts = value.split(',');
        const remainingInput = parts.pop();
        if (parts.length > 0) {
            const completedTags = parts.map(part => part.trim()).filter(Boolean);
            setSearchTags(previousTags => [...new Set([...previousTags, ...completedTags])]);
        }
        setInputValue(remainingInput);

        // Suggestions must follow the remaining text, never the consumed tags.
        if (suggestionsDebounceRef.current) clearTimeout(suggestionsDebounceRef.current);
        if (suggestionsAbortRef.current) suggestionsAbortRef.current.abort();
        setSuggestions([]);
        setShowSuggestions(false);
        setActiveSuggestionIndex(-1);

        if (!remainingInput.trim()) return;

        // Step 1: INSTANT local filter (0ms) — show results immediately
        const localResults = filterLocal(remainingInput);
        if (localResults.length > 0) {
            setSuggestions(localResults);
            setShowSuggestions(true);
            setActiveSuggestionIndex(-1);
        }

        // Step 2: Debounced API fetch (200ms) — refine with fresh DB data
        if (suggestionsDebounceRef.current) {
            clearTimeout(suggestionsDebounceRef.current);
        }
        suggestionsDebounceRef.current = setTimeout(() => {
            fetchSuggestionsFromAPI(remainingInput);
        }, 200);
    };

    const handleSuggestionSelect = (suggestion) => {
        const text = suggestion.text;
        setInputValue(text);
        
        // Cancel any pending debounced fetch and in-flight request
        if (suggestionsDebounceRef.current) clearTimeout(suggestionsDebounceRef.current);
        if (suggestionsAbortRef.current) suggestionsAbortRef.current.abort();
        
        setShowSuggestions(false);
        setSuggestions([]);
        
        // Focus back to input after selection
        if (searchInputRef.current) {
            searchInputRef.current.focus();
        }
    };

    // Close suggestions when clicking outside
    useEffect(() => {
        const handleClickOutside = (e) => {
            if (searchWrapperRef.current && !searchWrapperRef.current.contains(e.target)) {
                setShowSuggestions(false);
            }
            if (searchModeMenuRef.current && !searchModeMenuRef.current.contains(e.target)) {
                setIsSearchModeOpen(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    const handleKeyDown = (e) => {
        if (isSearchComposingRef.current || e.nativeEvent?.isComposing || e.keyCode === 229) return;
        if (e.key === 'Escape') setKeywordInputFocused(false);

        if (showSuggestions && suggestions.length > 0) {
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveSuggestionIndex(prev => Math.min(prev + 1, suggestions.length - 1));
                return;
            }
            if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveSuggestionIndex(prev => Math.max(prev - 1, -1));
                return;
            }
            if (e.key === 'Enter' && activeSuggestionIndex >= 0) {
                e.preventDefault();
                handleSuggestionSelect(suggestions[activeSuggestionIndex]);
                return;
            }
            if (e.key === 'Escape') {
                setShowSuggestions(false);
                return;
            }
        }
        if (e.key === 'Enter') {
            e.preventDefault();
            handleSearch();
        } else if (e.key === 'Backspace' && !inputValue && searchTags.length > 0) {
            removeTag(searchTags[searchTags.length - 1]);
        }
    };

    const handleSearchModeSelect = (nextMode) => {
        if (nextMode === 'ai') {
            if (AI_SEARCH_ENABLED) {
                handleSearchTabChange('ai');
            }
            setIsSearchModeOpen(false);
            return;
        }

        handleSearchTabChange('keyword');
        if (nextMode !== searchMode) {
            onToggleSearchMode();
        }
        setIsSearchModeOpen(false);
    };

    const sortData = (key) => {
        let direction = 'asc';
        if (sortConfig.key === key && sortConfig.direction === 'asc') {
            direction = 'desc';
        }
        setSortConfig({ key, direction });
        setPage(1); // Reset về trang 1 khi đổi sắp xếp
    };

    const toggleFilter = () => setIsFilterOpen(!isFilterOpen);

    const handleChannelToggle = (channel) => {
        setSelectedChannels(prev =>
            prev.includes(channel)
                ? prev.filter(c => c !== channel)
                : [...prev, channel]
        );
    };

    const filteredChannels = useMemo(() => {
        const query = channelFilterQuery.trim().toLowerCase();
        if (!query) return availableChannels;
        return availableChannels.filter(channel => String(channel).toLowerCase().includes(query));
    }, [availableChannels, channelFilterQuery]);

    const allVisibleChannelsSelected = filteredChannels.length > 0 && filteredChannels.every(channel => selectedChannels.includes(channel));
    const noVisibleChannelsSelected = filteredChannels.every(channel => !selectedChannels.includes(channel));

    const handleSelectAllChannels = () => {
        setSelectedChannels(prev => Array.from(new Set([...prev, ...filteredChannels])));
    };

    const handleDeselectAllChannels = () => {
        const visibleSet = new Set(filteredChannels);
        setSelectedChannels(prev => prev.filter(channel => !visibleSet.has(channel)));
    };

    const resetAdvancedFilters = () => {
        setDatePresetDays(null);
        setActivePresetId(null);
        setMinViews('');
        setMaxViews('');
        setStartDate('');
        setEndDate('');
        setSelectedChannels(availableChannels);
        setChannelFilterQuery('');
        // Only clears the draft; results change when the user presses "Áp dụng".
    };

    const normalizedAppliedSelectedChannels = useMemo(() => {
        return Array.isArray(appliedFilters.selectedChannels) ? appliedFilters.selectedChannels : availableChannels;
    }, [appliedFilters.selectedChannels, availableChannels]);

    const filterDraftChanged = useMemo(() => (
        String(minViews || '') !== String(appliedFilters.minViews || '')
        || String(maxViews || '') !== String(appliedFilters.maxViews || '')
        || String(startDate || '') !== String(appliedFilters.startDate || '')
        || String(endDate || '') !== String(appliedFilters.endDate || '')
        || !arraysEqualAsSets(selectedChannels, normalizedAppliedSelectedChannels)
    ), [minViews, maxViews, startDate, endDate, selectedChannels, normalizedAppliedSelectedChannels, appliedFilters]);

    const hasDefaultFilterDraft = useMemo(() => (
        !minViews
        && !maxViews
        && !startDate
        && !endDate
        && arraysEqualAsSets(selectedChannels, availableChannels)
    ), [minViews, maxViews, startDate, endDate, selectedChannels, availableChannels]);

    const activeFilterCount = useMemo(() => {
        let count = 0;
        if (minViews) count += 1;
        if (maxViews) count += 1;
        if (startDate) count += 1;
        if (endDate) count += 1;
        if (selectedChannels.length < availableChannels.length) count += 1;
        return count;
    }, [minViews, maxViews, startDate, endDate, selectedChannels.length, availableChannels.length]);

    const sortedData = useMemo(() => {
        return data; // Dữ liệu đã được Backend sắp xếp
    }, [data]);

    // Header translation mapping
    const headerTranslations = {
        'title': 'Tiêu đề',
        'url': 'Link',
        'link': 'Link',
        'views': 'Lượt xem',
        'thumbnail': 'Thumbnail',
        'summary': 'Phân tích',
        'date published': 'Ngày đăng',
        'published': 'Ngày đăng',
        'channel name': 'Tên kênh',
        'channel': 'Tên kênh'
    };

    const getTranslation = (header) => {
        if (!header) return header;
        const normalized = header.toLowerCase().trim();
        return headerTranslations[normalized] || header;
    };

    const applyAdvancedFilters = () => {
        if (!filterDraftChanged || isApplyingFilters) return;
        setIsApplyingFilters(true);
        const filters = {
            minViews,
            maxViews,
            startDate,
            endDate,
            selectedChannels
        };
        setPage(1);
        setAppliedFilters(filters);
        window.setTimeout(() => {
            setIsApplyingFilters(false);
            setIsFilterOpen(false);
        }, 120);
    };

    const setDatePreset = (days) => {
        const { start, end } = datePresetRange(days);
        setStartDate(start);
        setEndDate(end);
        setDatePresetDays(days);
    };

    // ---- SAVED FILTER PRESETS ----
    useEffect(() => {
        let cancelled = false;
        fetch(`${API_BASE}/api/me/filter-presets`, { cache: 'no-store' })
            .then((res) => (res.ok ? res.json() : null))
            .then((result) => {
                if (!cancelled && Array.isArray(result?.items)) setFilterPresets(result.items);
            })
            .catch(() => {});
        return () => { cancelled = true; };
    }, []);

    const currentPresetFilters = () => ({
        minViews,
        maxViews,
        datePresetDays,
        startDate: datePresetDays ? '' : startDate,
        endDate: datePresetDays ? '' : endDate,
        selectedChannels: arraysEqualAsSets(selectedChannels, availableChannels) ? null : selectedChannels,
    });

    const callPresetApi = async (method, body, query = '') => {
        setPresetError('');
        try {
            const res = await fetch(`${API_BASE}/api/me/filter-presets${query}`, {
                method,
                headers: body ? { 'Content-Type': 'application/json' } : undefined,
                body: body ? JSON.stringify(body) : undefined,
            });
            const result = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(result.error || 'Không lưu được bộ lọc');
            if (Array.isArray(result.items)) setFilterPresets(result.items);
            return result;
        } catch (err) {
            setPresetError(err.message || 'Không lưu được bộ lọc');
            return null;
        }
    };

    const applyFilterPreset = (preset) => {
        const saved = preset.filters || {};
        const range = saved.datePresetDays ? datePresetRange(saved.datePresetDays) : { start: saved.startDate || '', end: saved.endDate || '' };
        const channels = Array.isArray(saved.selectedChannels)
            ? saved.selectedChannels.filter((name) => availableChannels.includes(name))
            : availableChannels;

        setMinViews(saved.minViews || '');
        setMaxViews(saved.maxViews || '');
        setStartDate(range.start);
        setEndDate(range.end);
        setDatePresetDays(saved.datePresetDays || null);
        setSelectedChannels(channels);
        setChannelFilterQuery('');
        setActivePresetId(preset.id);
        setPresetMenuId(null);
        setPage(1);
        setAppliedFilters({
            minViews: saved.minViews || '',
            maxViews: saved.maxViews || '',
            startDate: range.start,
            endDate: range.end,
            selectedChannels: channels,
        });
        setIsFilterOpen(false);
    };

    useEffect(() => {
        if (!presetMenuId) return undefined;
        const close = (event) => {
            if (!event.target.closest?.('.filter-preset-icon-btn.confirm')) setPresetMenuId(null);
        };
        document.addEventListener('mousedown', close);
        return () => document.removeEventListener('mousedown', close);
    }, [presetMenuId]);

    const submitSavePreset = async () => {
        const name = String(savePresetName || '').trim();
        if (!name) return;
        const result = await callPresetApi('POST', { name, filters: currentPresetFilters() });
        if (result?.item) {
            setSavePresetName(null);
            applyFilterPreset(result.item);
        }
    };

    // The radio stays on only while the draft still equals the chosen preset.
    const presetMatchesDraft = (preset) => {
        const saved = preset.filters || {};
        const draft = currentPresetFilters();
        if (String(saved.minViews || '') !== String(draft.minViews || '')) return false;
        if (String(saved.maxViews || '') !== String(draft.maxViews || '')) return false;
        if ((saved.datePresetDays || null) !== (draft.datePresetDays || null)) return false;
        if (!draft.datePresetDays && ((saved.startDate || '') !== (draft.startDate || '') || (saved.endDate || '') !== (draft.endDate || ''))) return false;
        const savedChannels = Array.isArray(saved.selectedChannels)
            ? saved.selectedChannels.filter((name) => availableChannels.includes(name))
            : availableChannels;
        return arraysEqualAsSets(selectedChannels, savedChannels);
    };

    const submitRenamePreset = async () => {
        if (!renamingPreset) return;
        const name = renamingPreset.name.trim();
        if (!name) return;
        const result = await callPresetApi('PATCH', { id: renamingPreset.id, name });
        if (result) setRenamingPreset(null);
    };

    const removePreset = async (preset) => {
        setPresetMenuId(null);
        setRenamingPreset(null);
        setFilterPresets((items) => items.filter((item) => item.id !== preset.id));
        if (activePresetId === preset.id) setActivePresetId(null);
        await callPresetApi('DELETE', null, `?id=${encodeURIComponent(preset.id)}`);
    };

    const headers = useMemo(() => {
        return [
            'Title',
            'URL',
            'Views',
            'Thumbnail',
            'Summary',
            'Date Published',
            'Channel Name'
        ];
    }, []);
    const activeHighlightTerms = useMemo(
        () => appliedAdvancedSearch ? (appliedAdvancedSearch.terms || getPlanTerms(appliedAdvancedSearch.plan)) : appliedTags,
        [appliedAdvancedSearch, appliedTags]
    );

    // Auto-scroll to first highlight in each cell when searching
    useEffect(() => {
        if (!highlightEnabled || activeHighlightTerms.length === 0 || loading) return;

        // Use requestAnimationFrame and a slightly longer timeout to ensure DOM is fully rendered and browsers have calculated offsets
        const timer = setTimeout(() => {
            const cells = document.querySelectorAll('.scroll-cell');
            cells.forEach(cell => {
                const firstHighlight = cell.querySelector('mark');
                if (firstHighlight) {
                    // OffsetTop relative to positioned parent (.scroll-cell itself)
                    cell.scrollTo({
                        top: firstHighlight.offsetTop - 15,
                        behavior: 'smooth'
                    });
                }
            });
        }, 300);

        return () => clearTimeout(timer);
    }, [activeHighlightTerms, visibleRows, highlightEnabled, loading, data]);

    // Fill the table viewport if the current batch is shorter than the scroll area.
    useEffect(() => {
        const handleAutoLoad = () => {
            const scrollElement = tableScrollRef.current;
            if (!scrollElement) return;

            const { scrollTop, clientHeight, scrollHeight } = scrollElement;
            setShowScrollTop(scrollTop > 400);

            if (scrollHeight - scrollTop <= clientHeight + 800) {
                if (visibleRows < sortedData.length) {
                    setVisibleRows(prev => Math.min(prev + 30, sortedData.length));
                } else if (hasMore && !loading && !loadingMore && !isRequestPendingRef.current) {
                    // Synchronously lock the request to prevent double fetching
                    isRequestPendingRef.current = true;
                    setPage(prev => prev + 1);
                }
            }
        };

        handleAutoLoad();
    }, [visibleRows, sortedData.length, hasMore, loading, loadingMore, page]);

    const handleScroll = (e) => {
        const { scrollTop, clientHeight, scrollHeight } = e.target;
        setShowScrollTop(scrollTop > 400);
        if (scrollHeight - scrollTop <= clientHeight + 50) {
            if (visibleRows < sortedData.length) {
                setVisibleRows(prev => Math.min(prev + 30, sortedData.length));
            } else if (hasMore && !loading && !loadingMore && !isRequestPendingRef.current) {
                isRequestPendingRef.current = true;
                setPage(prev => prev + 1);
            }
        }
    };

    const scrollToTop = () => {
        tableScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    };

    const openChannelActionMenu = () => {
        if (channelActionCloseTimerRef.current) {
            clearTimeout(channelActionCloseTimerRef.current);
            channelActionCloseTimerRef.current = null;
        }
        setChannelActionMenuOpen(true);
    };

    const scheduleCloseChannelActionMenu = () => {
        if (channelActionCloseTimerRef.current) clearTimeout(channelActionCloseTimerRef.current);
        channelActionCloseTimerRef.current = setTimeout(() => {
            setChannelActionMenuOpen(false);
            channelActionCloseTimerRef.current = null;
        }, 550);
    };

    const toggleChannelActionMenu = () => {
        if (channelActionCloseTimerRef.current) {
            clearTimeout(channelActionCloseTimerRef.current);
            channelActionCloseTimerRef.current = null;
        }
        setChannelActionMenuOpen((open) => !open);
    };

    const openChannelAction = (actionId) => {
        if (channelActionCloseTimerRef.current) {
            clearTimeout(channelActionCloseTimerRef.current);
            channelActionCloseTimerRef.current = null;
        }
        setActiveChannelAction(actionId);
        setChannelActionMenuOpen(false);
        setUrlError('');
        setNoteError('');
        setChannelActionError('');
    };

    const closeChannelAction = () => {
        if (isSubmittingChannel) return;
        setActiveChannelAction(null);
        setUrlError('');
        setNoteError('');
    };

    const handleChannelActionSubmit = async (e) => {
        e.preventDefault();
        setUrlError('');
        setNoteError('');

        const actionConfig = CHANNEL_ACTIONS.find((action) => action.id === activeChannelAction);
        if (!actionConfig) return;

        if (!channelActionUrl.trim()) {
            setUrlError('Vui lòng nhập địa chỉ kênh');
            return;
        }

        // Simple URL validation
        try {
            new URL(channelActionUrl);
        } catch (_) {
            setUrlError('Vui lòng nhập một địa chỉ URL hợp lệ (ví dụ: https://youtube.com/...)');
            return;
        }

        if (actionConfig.noteRequired && !channelActionNote.trim()) {
            setNoteError('Vui lòng nhập lý do');
            return;
        }

        setIsSubmittingChannel(true);
        try {
            const response = await fetch('/api/channel-sources', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    action_type: actionConfig.id,
                    channel_url: channelActionUrl,
                    note: channelActionNote,
                    reason: actionConfig.id === 'report' ? channelActionNote : undefined,
                }),
            });

            if (response.ok) {
                setChannelActionUrl('');
                setChannelActionNote('');
                setActiveChannelAction(null);
                setChannelActionError('');
                setShowSuccessModal(actionConfig.id === 'report'
                    ? 'Cảm ơn bạn! Report kênh đã được ghi nhận và sẽ được kiểm tra.'
                    : 'Cảm ơn bạn! Kênh nguồn đã được ghi nhận vào hệ thống và sẽ được cập nhật sau ít ngày.'
                );
            } else {
                const errData = await response.json().catch(() => ({}));
                setChannelActionError(errData.error || 'Không thể gửi yêu cầu. Vui lòng thử lại sau.');
            }
        } catch (error) {
            console.error('Error submitting channel action:', error);
            setChannelActionError('Lỗi hệ thống: Không thể kết nối tới máy chủ. Vui lòng thử lại sau.');
        } finally {
            setIsSubmittingChannel(false);
        }
    };

    // Resizing logic
    const startResizing = (header, e) => {
        e.preventDefault();
        resizingRef.current = {
            header,
            startX: e.clientX,
            startWidth: e.target.parentElement.offsetWidth
        };

        document.addEventListener('mousemove', handleResizing);
        document.addEventListener('mouseup', stopResizing);
    };

    const handleResizing = (e) => {
        if (!resizingRef.current) return;
        const { header, startX, startWidth } = resizingRef.current;
        const newWidth = Math.max(50, startWidth + (e.clientX - startX));
        setColumnWidths(prev => ({ ...prev, [header]: newWidth }));
    };

    const stopResizing = () => {
        resizingRef.current = null;
        document.removeEventListener('mousemove', handleResizing);
        document.removeEventListener('mouseup', stopResizing);
    };

    // Tour demo: one sample situation stands in for the list while its steps show; closed
    // while the tour points at its "N video trùng" button, then opened.
    const duplicateDemo = tourDemo === 'duplicateToggle' || tourDemo === 'duplicates';
    const visibleData = duplicateDemo ? [DEMO_DUPLICATE_SITUATION.main] : sortedData.slice(0, visibleRows);
    const shownSituations = tourDemo === 'duplicates'
        ? { [DEMO_DUPLICATE_SITUATION.main['Situation Id']]: { rows: DEMO_DUPLICATE_SITUATION.duplicates } }
        : openSituations;
    const activeChannelActionConfig = CHANNEL_ACTIONS.find((action) => action.id === activeChannelAction);


    const getYouTubeID = (url) => {
        if (!url || typeof url !== 'string') return null;
        const regExp = /^.*((youtu.be\/)|(v\/)|(\/u\/\w\/)|(embed\/)|(watch\?))\??v?=?([^#&?]*).*/;
        const match = url.match(regExp);
        return (match && match[7].length === 11) ? match[7] : null;
    };

    const handleThumbnailClick = (src, row) => {
        let largeSrc = src;
        // YouTube domain includes i.ytimg.com or img.youtube.com
        if (src && (src.includes('ytimg.com') || src.includes('youtube.com'))) {
            const videoUrl = row['URL'] || row['url'] || row['Link'];
            const videoId = getYouTubeID(videoUrl);
            if (videoId) {
                // Try maxresdefault for best quality
                largeSrc = `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`;
            }
        }
        setSelectedThumbnail(largeSrc);
    };

    const isCopyrightChannel = (row) => {
        return String(row?.['Channel Status'] || '').toLowerCase() === 'copyright';
    };

    const handleVideoLinkClick = (event, url, row) => {
        if (!isCopyrightChannel(row)) return;
        event.preventDefault();
        setCopyrightLink({
            url,
            channelName: row?.['Channel Name'] || 'Kênh này',
        });
    };

    const confirmCopyrightVisit = () => {
        if (!copyrightLink?.url) return;
        const opened = window.open(copyrightLink.url, '_blank', 'noopener,noreferrer');
        if (opened) opened.opener = null;
        setCopyrightLink(null);
    };

    const renderCell = (header, value, row) => {
        const lowerHeader = header.toLowerCase();

        if (lowerHeader === 'thumbnail') {
            let src = value;
            if (!src || src === '#') {
                const videoUrl = row['URL'] || row['url'] || row['Link'];
                const videoId = getYouTubeID(videoUrl);
                if (videoId) {
                    src = `https://img.youtube.com/vi/${videoId}/mqdefault.jpg`;
                }
            }

            if (src) {
                return (
                    <img
                        src={src}
                        alt="Thumbnail"
                        onClick={() => handleThumbnailClick(src, row)}
                        style={{
                            width: '100%',
                            aspectRatio: '16/9',
                            borderRadius: '4px',
                            objectFit: 'cover',
                            display: 'block',
                            cursor: 'zoom-in',
                            transition: 'transform 0.2s'
                        }}
                        className="thumbnail-img"
                        onError={(e) => { e.target.style.display = 'none'; }}
                    />
                );
            }
            return null;
        }

        if (lowerHeader === 'title') {
            return (
                <div className="title-cell">
                    <Highlight text={value} searches={activeHighlightTerms} enabled={highlightEnabled} />
                    {row.Used && <span className="used-video-badge">Đã dùng</span>}
                    {(row['Duplicate Count'] > 0 || (situationEditing && row.__situationOf)) && (
                    <div className="title-cell-meta">
                    {row['Duplicate Count'] > 0 && (
                        <button
                            type="button"
                            className="duplicate-toggle"
                            onClick={() => toggleSituation(row)}
                            aria-expanded={Boolean(shownSituations[row['Situation Id']])}
                            title="Xem các video dùng chung tình huống"
                        >
                            {formatCount(row['Duplicate Count'])} video trùng
                            {shownSituations[row['Situation Id']]?.loading
                                ? <Loader2 className="spin" size={13} aria-hidden="true" />
                                : <ChevronDown size={13} aria-hidden="true" />}
                        </button>
                    )}
                    {situationEditing && (row.__situationOf || row['Duplicate Count'] > 0) && (
                        <span className="situation-edit-actions">
                            {editingUrl === row.URL ? <Loader2 className="spin" size={13} aria-hidden="true" /> : (
                                <>
                                    <button type="button" onClick={() => editSituation(row, 'detach')} disabled={Boolean(editingUrl)} title="Tách video này khỏi bộ trùng (ghép nhầm)">
                                        <Unlink size={13} aria-hidden="true" /> Tách khỏi bộ
                                    </button>
                                    <button type="button" className="danger" onClick={() => editSituation(row, 'hide')} disabled={Boolean(editingUrl)} title="Xoá video khỏi kho (có thể hoàn tác)">
                                        <Trash2 size={13} aria-hidden="true" /> Xoá khỏi kho
                                    </button>
                                </>
                            )}
                        </span>
                    )}
                    </div>
                    )}
                </div>
            );
        }

        if (typeof value === 'string' && value.startsWith('http')) {
            const isCopyright = isCopyrightChannel(row);
            return (
                <a
                    href={value}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`video-link-button ${isCopyright ? 'copyright-warning' : ''}`}
                    onClick={(event) => handleVideoLinkClick(event, value, row)}
                    title={isCopyright ? 'Kênh này đang ở trạng thái bản quyền' : 'Mở video trên YouTube'}
                >
                    <Youtube color="red" size={24} />
                </a>
            );
        }

        if (lowerHeader === 'views' || header === 'Lượt xem') {
            return new Intl.NumberFormat('vi-VN').format(value || 0);
        }

        if (lowerHeader === 'date published' || header === 'Ngày đăng') {
            return formatDateForDisplay(value);
        }

        if (lowerHeader === 'summary' || header === 'Phân tích') {
            return (
                <div
                    onMouseEnter={(e) => {
                        const x = e.clientX;
                        const y = e.clientY;
                        handleMouseEnterSummary(value, x, y);
                    }}
                    onMouseLeave={handleMouseLeaveSummary}
                >
                    <Highlight text={value} searches={activeHighlightTerms} enabled={highlightEnabled} />
                </div>
            );
        }

        return <span>{value}</span>;
    };

    const getHeaderClass = (header) => {
        const low = header.toLowerCase();
        if (low === 'summary') return 'col-summary';
        if (low === 'thumbnail') return 'col-thumbnail';
        return '';
    };

    // The result rows (long summaries + highlighting) are the most expensive part of this
    // component. Memoize them so typing in the search inputs does not re-render every row.
    // renderCell only closes over the deps below plus stable setters/refs.
    const renderRow = (row, key, className) => (
        <tr key={key} className={className}>
            {headers.map(header => (
                <td key={header} className={getHeaderClass(header)}>
                    <div className="scroll-cell">
                        {renderCell(header, row[header], row)}
                    </div>
                </td>
            ))}
        </tr>
    );
    const tableRows = useMemo(() => visibleData.map((row, index) => {
        const situation = row['Duplicate Count'] > 0 ? shownSituations[row['Situation Id']] : null;
        return (
            <Fragment key={index}>
                {renderRow(row, 'main', [situation && 'situation-open', duplicateDemo && 'tour-dup-demo'].filter(Boolean).join(' ') || undefined)}
                {situation?.rows.map((video) => renderRow({ ...video, __situationOf: row }, video.URL, duplicateDemo ? 'duplicate-row tour-dup-demo' : 'duplicate-row'))}
                {situation?.error && (
                    <tr className="duplicate-row">
                        <td colSpan={headers.length}>Không tải được video trùng. Bấm lại để thử.</td>
                    </tr>
                )}
            </Fragment>
        );
    }    // eslint-disable-next-line react-hooks/exhaustive-deps
    ), [sortedData, visibleRows, headers, activeHighlightTerms, highlightEnabled, translateEnabled, shownSituations, situationEditing, editingUrl, duplicateDemo]);

    const activeSearchMode = activeSearchTab === 'ai' ? 'ai' : searchMode;
    const activeSearchModeTitle = activeSearchMode === 'ai'
        ? 'Tim kiem bang AI'
        : searchMode === 'or'
            ? 'Ket qua chi can chua it nhat mot tu khoa'
            : 'Ket qua phai chua tat ca tu khoa';
    const searchModeOptions = [
        ['and', 'AND', 'Ket qua phai chua tat ca tu khoa'],
        ['or', 'OR', 'Ket qua chi can chua it nhat mot tu khoa'],
        ...(AI_SEARCH_ENABLED ? [['ai', 'AI', 'Tim kiem bang AI']] : []),
    ];

    const filterShown = isFilterOpen || tourDemo === 'presets';
    const shownPresets = tourDemo === 'presets' ? DEMO_FILTER_PRESETS : filterPresets;
    const isPresetActive = (preset) => (tourDemo === 'presets'
        ? preset.id === DEMO_FILTER_PRESETS[0].id
        : activePresetId === preset.id && presetMatchesDraft(preset));

    return (
        <>
            <div
                className={`sidebar-overlay ${filterShown ? 'visible' : ''}`}
                onClick={toggleFilter}
            />

            <div
                className={`filter-sidebar ${filterShown ? 'open' : ''}`}
                role="dialog"
                aria-modal="true"
                aria-labelledby="advanced-filter-title"
            >
                <div className="sidebar-header">
                        <h2 id="advanced-filter-title">Bộ lọc nâng cao</h2>
                    <button type="button" onClick={toggleFilter} className="close-btn" aria-label="Đóng bộ lọc">
                        <X size={20} />
                    </button>
                </div>

                <div className="sidebar-content">
                    {shownPresets.length > 0 && (
                        <div className="filter-group filter-preset-group">
                            <h3>Bộ lọc đã lưu</h3>
                            <div className="filter-preset-list">
                                {shownPresets.map((preset) => (
                                    <div
                                        key={preset.id}
                                        className={`filter-preset-item ${isPresetActive(preset) ? 'active' : ''}`}
                                    >
                                        {renamingPreset?.id === preset.id ? (
                                            <input
                                                className="filter-preset-rename"
                                                value={renamingPreset.name}
                                                autoFocus
                                                maxLength={60}
                                                onChange={(event) => setRenamingPreset({ id: preset.id, name: event.target.value })}
                                                onKeyDown={(event) => {
                                                    if (event.key === 'Enter') submitRenamePreset();
                                                    if (event.key === 'Escape') setRenamingPreset(null);
                                                }}
                                                onBlur={submitRenamePreset}
                                            />
                                        ) : (
                                            <button
                                                type="button"
                                                className="filter-preset-main"
                                                onClick={() => applyFilterPreset(preset)}
                                            >
                                                <span className="filter-preset-radio" aria-hidden="true" />
                                                <span className="filter-preset-text">
                                                    <strong>{preset.name}</strong>
                                                    <small>{describePresetFilters(preset.filters, availableChannels.length)}</small>
                                                </span>
                                            </button>
                                        )}
                                        <div className="filter-preset-actions">
                                            <button
                                                type="button"
                                                className="filter-preset-icon-btn"
                                                title="Đổi tên"
                                                aria-label={`Đổi tên ${preset.name}`}
                                                onClick={() => { setPresetMenuId(null); setRenamingPreset({ id: preset.id, name: preset.name }); }}
                                            >
                                                <Pencil size={15} />
                                            </button>
                                            <button
                                                type="button"
                                                className={`filter-preset-icon-btn danger ${presetMenuId === preset.id ? 'confirm' : ''}`}
                                                title={presetMenuId === preset.id ? 'Bấm lần nữa để xoá' : 'Xoá bộ lọc'}
                                                aria-label={presetMenuId === preset.id ? `Xác nhận xoá ${preset.name}` : `Xoá ${preset.name}`}
                                                onClick={() => (presetMenuId === preset.id ? removePreset(preset) : setPresetMenuId(preset.id))}
                                            >
                                                {presetMenuId === preset.id ? <span>Xoá?</span> : <Trash2 size={15} />}
                                            </button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                    <div className="filter-group">
                        <h3>Khoảng lượt xem</h3>
                        <div className="side-by-side">
                            <label className="filter-field">
                                <span>Tối thiểu</span>
                                <input
                                    type="number"
                                    inputMode="numeric"
                                    placeholder="VD: 10000"
                                    value={minViews}
                                    onChange={(e) => setMinViews(e.target.value)}
                                />
                            </label>
                            <label className="filter-field">
                                <span>Tối đa</span>
                                <input
                                    type="number"
                                    inputMode="numeric"
                                    placeholder="VD: 500000"
                                    value={maxViews}
                                    onChange={(e) => setMaxViews(e.target.value)}
                                />
                            </label>
                        </div>
                    </div>

                    <div className="filter-group">
                        <div className="filter-section-heading">
                            <h3>Khoảng ngày đăng</h3>
                            <div className="filter-preset-row">
                                <button
                                    type="button"
                                    onClick={() => setDatePreset(7)}
                                >
                                    7 ngày
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setDatePreset(30)}
                                >
                                    30 ngày
                                </button>
                            </div>
                        </div>
                        <div className="date-inputs">
                            <CustomDatePicker
                                id="filter-start-date"
                                label="Từ ngày"
                                value={startDate}
                                onChange={(value) => { setStartDate(value); setDatePresetDays(null); }}
                                rangeStart={startDate}
                                rangeEnd={endDate}
                            />
                            <CustomDatePicker
                                id="filter-end-date"
                                label="Đến ngày"
                                value={endDate}
                                onChange={(value) => { setEndDate(value); setDatePresetDays(null); }}
                                rangeStart={startDate}
                                rangeEnd={endDate}
                            />
                        </div>
                    </div>

                    <div className="filter-group channel-filter-group">
                        <div className="filter-section-heading channel-heading">
                            <h3>Chọn kênh hiển thị</h3>
                            <span className="channel-selected-count">
                                Đã chọn {selectedChannels.length}/{availableChannels.length} kênh
                            </span>
                        </div>

                        <div className="channel-toolbar">
                            <label className="channel-search-field">
                                <Search size={17} aria-hidden="true" />
                                <input
                                    type="search"
                                    placeholder="Tìm kiếm kênh..."
                                    value={channelFilterQuery}
                                    onChange={(event) => setChannelFilterQuery(event.target.value)}
                                />
                            </label>
                            <div className="channel-bulk-actions">
                                <button
                                    type="button"
                                    onClick={handleSelectAllChannels}
                                    disabled={filteredChannels.length === 0 || allVisibleChannelsSelected}
                                >
                                    Chọn tất cả
                                </button>
                                <button
                                    type="button"
                                    onClick={handleDeselectAllChannels}
                                    disabled={filteredChannels.length === 0 || noVisibleChannelsSelected}
                                >
                                    Bỏ chọn tất cả
                                </button>
                            </div>
                        </div>

                        <div className="channel-list">
                            {filteredChannels.length > 0 ? (
                                filteredChannels.map(channel => (
                                    <ChannelFilterItem
                                        key={channel}
                                        channel={channel}
                                        thumbnail={channelMetaByName[channel]?.thumbnail}
                                        selected={selectedChannels.includes(channel)}
                                        onToggle={handleChannelToggle}
                                    />
                                ))
                            ) : (
                                <div className="channel-empty-state">Không tìm thấy kênh phù hợp</div>
                            )}
                        </div>
                    </div>
                </div>

                {presetError && <div className="filter-preset-error">{presetError}</div>}
                {savePresetName !== null ? (
                <div className="sidebar-footer filter-preset-save">
                    <input
                        type="text"
                        value={savePresetName}
                        autoFocus
                        maxLength={60}
                        placeholder="Tên bộ lọc"
                        onChange={(event) => setSavePresetName(event.target.value)}
                        onKeyDown={(event) => {
                            if (event.key === 'Enter') submitSavePreset();
                            if (event.key === 'Escape') setSavePresetName(null);
                        }}
                    />
                    <button type="button" className="reset-btn" onClick={() => setSavePresetName(null)}>Huỷ</button>
                    <button type="button" className="apply-btn" onClick={submitSavePreset} disabled={!savePresetName.trim()}>Lưu</button>
                </div>
                ) : (
                <div className="sidebar-footer has-save">
                    <button
                        type="button"
                        onClick={resetAdvancedFilters}
                        className="reset-btn"
                        disabled={hasDefaultFilterDraft || isApplyingFilters}
                    >
                        Đặt lại
                    </button>
                    <button
                        type="button"
                        className="reset-btn"
                        onClick={() => { setPresetError(''); setSavePresetName(''); }}
                        disabled={hasDefaultFilterDraft}
                        title="Lưu bộ lọc hiện tại để dùng lại"
                    >
                        <Save size={16} />
                        Lưu bộ lọc
                    </button>
                    <button
                        type="button"
                        onClick={applyAdvancedFilters}
                        className="apply-btn"
                        disabled={!filterDraftChanged || isApplyingFilters}
                    >
                        {isApplyingFilters ? (
                            <>
                                <Loader2 size={17} className="spin-icon" />
                                <span>Đang áp dụng...</span>
                            </>
                        ) : (
                            activeFilterCount > 0 ? `Áp dụng ${activeFilterCount} bộ lọc` : 'Áp dụng bộ lọc'
                        )}
                    </button>
                </div>
                )}
            </div>

            {activeSearchTab === 'keyword' && (
                <SearchCat
                    inputValue={inputValue}
                    searchTags={searchTags}
                    knownWords={seenSuggestionsRef.current}
                    anchorRef={searchWrapperRef}
                    inputRef={searchInputRef}
                />
            )}

            <div className="table-container">
                {(appliedTags.length > 0 || Object.keys(appliedFilters).some(k => appliedFilters[k] && (Array.isArray(appliedFilters[k]) ? appliedFilters[k].length > 0 : true))) && (
                    <div style={{
                        padding: '0.5rem 1.25rem',
                        display: 'flex',
                        gap: '0.75rem',
                        alignItems: 'center',
                        background: 'rgba(99, 102, 241, 0.05)',
                        borderBottom: '1px solid var(--glass-border)',
                        flexWrap: 'wrap'
                    }}>
                        <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Bộ lọc:</span>

                        {appliedFilters.minViews && (
                            <div className="filter-tag" style={{ background: 'var(--glass-bg)', padding: '2px 8px', borderRadius: '4px', fontSize: '0.75rem', border: '1px solid var(--primary-color)', color: 'var(--text-color)' }}>
                                Views ⏶ {formatCount(appliedFilters.minViews)}
                            </div>
                        )}
                        {appliedFilters.maxViews && (
                            <div className="filter-tag" style={{ background: 'var(--glass-bg)', padding: '2px 8px', borderRadius: '4px', fontSize: '0.75rem', border: '1px solid var(--primary-color)', color: 'var(--text-color)' }}>
                                Views ⏷ {formatCount(appliedFilters.maxViews)}
                            </div>
                        )}
                        {appliedFilters.startDate && (
                            <div className="filter-tag" style={{ background: 'var(--glass-bg)', padding: '2px 8px', borderRadius: '4px', fontSize: '0.75rem', border: '1px solid var(--primary-color)', color: 'var(--text-color)' }}>
                                Từ {appliedFilters.startDate}
                            </div>
                        )}
                        {appliedFilters.endDate && (
                            <div className="filter-tag" style={{ background: 'var(--glass-bg)', padding: '2px 8px', borderRadius: '4px', fontSize: '0.75rem', border: '1px solid var(--primary-color)', color: 'var(--text-color)' }}>
                                Đến {appliedFilters.endDate}
                            </div>
                        )}
                        {appliedFilters.selectedChannels && appliedFilters.selectedChannels.length > 0 && (
                            <div className="filter-tag" style={{ background: 'var(--glass-bg)', padding: '2px 8px', borderRadius: '4px', fontSize: '0.75rem', border: '1px solid var(--primary-color)', color: 'var(--text-color)' }}>
                                Kênh ({appliedFilters.selectedChannels.length})
                            </div>
                        )}
                    </div>
                )}
                <div className="toolbar search-toolbar" style={{ gap: '0.625rem', flexWrap: 'wrap' }}>
                    <div className="search-mode-menu-wrap tour-search-mode" ref={searchModeMenuRef}>
                        <button
                            type="button"
                            className={`search-mode-trigger mode-${activeSearchMode} ${isSearchModeOpen ? 'open' : ''}`}
                            onClick={() => setIsSearchModeOpen((open) => !open)}
                            title={activeSearchModeTitle}
                            aria-label="Chọn điều kiện tìm kiếm từ khóa"
                            aria-haspopup="menu"
                            aria-expanded={isSearchModeOpen}
                        >
                            <span>{activeSearchMode.toUpperCase()}</span>
                            <ChevronDown className="search-mode-chevron" size={16} aria-hidden="true" />
                        </button>

                        {isSearchModeOpen && (
                            <div className="search-mode-menu" role="menu">
                                {searchModeOptions.map(([value, label, title]) => (
                                    <button
                                        key={value}
                                        type="button"
                                        role="menuitem"
                                        className={`search-mode-option mode-${value} ${activeSearchMode === value ? 'active' : ''}`}
                                        onClick={() => handleSearchModeSelect(value)}
                                        title={title}
                                    >
                                        <span>{label}</span>
                                        {activeSearchMode === value && <Check size={14} className="search-mode-check" />}
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>

                    {!AI_SEARCH_ENABLED || activeSearchTab === 'keyword' ? (
                    <div className="search-wrapper" ref={searchWrapperRef} style={{
                        flex: 1,
                        position: 'relative',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.5rem',
                        padding: '0 4px 0 12px',
                        background: 'var(--glass-bg)',
                        border: '1px solid var(--glass-border)',
                        borderRadius: '10px',
                        minHeight: 'var(--search-control-height)',
                        minWidth: '280px',
                        flexWrap: 'nowrap'
                    }}>

                        {tourDemo === 'history' ? (
                            <SearchHistoryDropdown items={DEMO_SEARCH_HISTORY} onSelect={() => {}} />
                        ) : keywordInputFocused && !inputValue && searchTags.length === 0 && (
                            <SearchHistoryDropdown
                                items={searchHistory}
                                onSelect={applySearchHistoryItem}
                            />
                        )}

                        <div className="search-tags-scroll" ref={searchTagsScrollRef}>
                        {searchTags.map((tag, index) => (
                            <span key={index} style={{
                                background: `hsl(${(index * 137) % 360}, 70%, 50%)`,
                                color: 'white',
                                height: '24px',
                                boxSizing: 'border-box',
                                padding: '2px 8px',
                                borderRadius: '6px',
                                fontSize: '0.85rem',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '4px',
                                fontWeight: '600'
                            }}>
                                {tag}
                                <button
                                    onClick={() => removeTag(tag)}
                                    style={{
                                        background: 'none',
                                        border: 'none',
                                        color: 'white',
                                        cursor: 'pointer',
                                        padding: '0 2px',
                                        fontSize: '1rem',
                                        lineHeight: 1,
                                        display: 'flex',
                                        alignItems: 'center'
                                    }}
                                >
                                    ×
                                </button>
                            </span>
                        ))}
                        <div style={{ position: 'relative', flex: 1, display: 'flex', alignItems: 'center' }}>
                            <input
                                ref={searchInputRef}
                                type="text"
                                className="search-input"
                                placeholder={searchTags.length === 0 ? "Nhập từ khóa tìm kiếm (dùng dấu phẩy để tách tag)..." : ""}
                                value={inputValue}
                                onChange={(e) => handleInputChange(e.target.value)}
                                onCompositionStart={() => { isSearchComposingRef.current = true; }}
                                onCompositionEnd={(e) => {
                                    isSearchComposingRef.current = false;
                                    handleInputChange(e.currentTarget.value);
                                }}
                                onKeyDown={handleKeyDown}
                                onFocus={() => {
                                    setKeywordInputFocused(true);
                                    if (suggestions.length > 0) setShowSuggestions(true);
                                }}
                                onBlur={() => setKeywordInputFocused(false)}
                                style={{
                                    flex: 1,
                                    minWidth: '150px',
                                    border: 'none',
                                    background: 'transparent',
                                    outline: 'none',
                                    color: 'var(--text-color)',
                                    padding: '2px 0',
                                    height: '24px'
                                }}
                            />

                        </div>
                        </div>

                            {/* Autocomplete dropdown sits outside the scrolling tag area so it is not clipped */}
                            {showSuggestions && suggestions.length > 0 && (
                                <div className="autocomplete-dropdown">
                                    {suggestions.map((item, idx) => {
                                        const matchIndex = item.text.toLowerCase().indexOf(inputValue.toLowerCase());
                                        let textContent;
                                        if (matchIndex >= 0) {
                                            const before = item.text.slice(0, matchIndex);
                                            const match = item.text.slice(matchIndex, matchIndex + inputValue.length);
                                            const after = item.text.slice(matchIndex + inputValue.length);
                                            textContent = <>{before}<span className="match">{match}</span>{after}</>;
                                        } else {
                                            textContent = item.text;
                                        }

                                        return (
                                            <div
                                                key={idx}
                                                className={`autocomplete-item ${idx === activeSuggestionIndex ? 'active' : ''}`}
                                                onClick={() => handleSuggestionSelect(item)}
                                                onMouseEnter={() => setActiveSuggestionIndex(idx)}
                                            >
                                                <div className="autocomplete-item-icon"><Search size={14} /></div>
                                                <span className="autocomplete-item-text">
                                                    {textContent}
                                                </span>
                                                {item.count && (
                                                    <span className="autocomplete-item-count">
                                                        {item.count}
                                                    </span>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        <div style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px',
                            marginLeft: 'auto'
                        }}>
                            <span style={{
                                fontSize: '0.65rem',
                                color: 'var(--text-muted)',
                                opacity: 0.6,
                                fontStyle: 'italic',
                                pointerEvents: 'none'
                            }}>
                                nhấn , hoặc Enter ↵
                            </span>
                            <button
                                onClick={handleSearch}
                                style={{
                                    background: 'var(--primary-color)',
                                    border: 'none',
                                    borderRadius: '8px',
                                    minWidth: '108px',
                                    height: 'calc(var(--search-control-height) - 8px)',
                                    padding: '0 0.9rem',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    gap: '0.4rem',
                                    cursor: 'pointer',
                                    color: 'white'
                                }}
                            >
                                <Search size={18} />
                                <span style={{ fontWeight: 850, fontSize: '0.84rem' }}>Tìm kiếm</span>
                            </button>
                        </div>
                    </div>
                    ) : (
                        <AiTopicSearchPanelCompact
                            topic={aiTopicInput}
                            onTopicChange={setAiTopicInput}
                            onGenerate={handleGenerateTopicSearch}
                            loading={aiTopicLoading}
                            slow={aiTopicSlow}
                            error={aiTopicError}
                            onRetry={handleGenerateTopicSearch}
                            editablePlan={aiEditablePlan}
                            termInputs={aiTermInputs}
                            onTermInputChange={handleAiTermInputChange}
                            onAddTerm={handleAddAiTerm}
                            onRemoveTerm={handleRemoveAiTerm}
                            onRunSearch={handleRunAiSearch}
                            history={searchHistory}
                            onSelectHistory={applySearchHistoryItem}
                            inputRef={aiTopicInputRef}
                            demoHistory={tourDemo === 'history' ? DEMO_SEARCH_HISTORY : null}
                        />
                    )}

                    <button
                        onClick={toggleFilter}
                        className={`theme-toggle tour-filter ${filterShown ? 'active' : ''}`}
                        title="Bộ lọc nâng cao"
                    >
                        <Filter size={20} />
                    </button>

                    {profileControl}

                    <span className="video-count-badge" role="status" aria-label={`${formatCount(totalResults)} videos`}>
                        <Film size={16} aria-hidden="true" />
                        <strong>{formatCount(totalResults)}</strong>
                        <span>videos</span>
                    </span>
                </div>

                {loading && (
                    <div className="table-wrapper video-table-skeleton-wrap" aria-busy="true">
                        <table>
                            <thead>
                                <tr>
                                    {headers.map(header => (
                                        <th
                                            key={header}
                                            className={getHeaderClass(header)}
                                            style={columnWidths[header] ? { width: `${columnWidths[header]}px`, minWidth: 'auto', maxWidth: 'none' } : {}}
                                        >
                                            <div className="th-content" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                                <span style={{ flex: 1 }}>{getTranslation(header)}</span>
                                            </div>
                                        </th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody>
                                {Array.from({ length: Math.min(10, pageSize) }).map((_, rowIndex) => (
                                    <tr key={`video-skeleton-${rowIndex}`} className="video-skeleton-row">
                                        {headers.map(header => {
                                            const lowerHeader = header.toLowerCase();
                                            return (
                                                <td key={header} className={getHeaderClass(header)}>
                                                    <div className={`video-skeleton-cell ${getHeaderClass(header)}`}>
                                                        {lowerHeader === 'thumbnail' ? (
                                                            <span className="video-skeleton-thumb" />
                                                        ) : lowerHeader === 'title' ? (
                                                            <>
                                                                <span className="video-skeleton-line wide" />
                                                                <span className="video-skeleton-line short" />
                                                            </>
                                                        ) : lowerHeader === 'summary' ? (
                                                            <>
                                                                <span className="video-skeleton-line wide" />
                                                                <span className="video-skeleton-line medium" />
                                                                <span className="video-skeleton-line short" />
                                                            </>
                                                        ) : (
                                                            <span className="video-skeleton-line medium" />
                                                        )}
                                                    </div>
                                                </td>
                                            );
                                        })}
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}

                {loading && (
                    <div className="empty-state">
                        <span className="progress-label">{progress}%</span>
                        <div className="progress-container">
                            <div className="progress-bar" style={{ width: `${progress}%` }}></div>
                        </div>
                        <p style={{ color: 'var(--text-muted)', fontSize: '0.875rem' }}>
                            Đang tải toàn bộ thư viện video...
                        </p>
                    </div>
                )}

                {error && <div className="empty-state" style={{ color: 'var(--accent-color)' }}>Lỗi: {error}</div>}

                {!loading && !error && (
                    <>
                        <div className="table-wrapper" ref={tableScrollRef} onScroll={handleScroll}>
                            <table>
                                <thead>
                                    <tr>
                                        {headers.map(header => (
                                            <th
                                                key={header}
                                                className={getHeaderClass(header)}
                                                style={columnWidths[header] ? { width: `${columnWidths[header]}px`, minWidth: 'auto', maxWidth: 'none' } : {}}
                                            >
                                                <div className="th-content" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                                    <span onClick={() => sortData(header)} style={{ cursor: 'pointer', flex: 1 }}>
                                                        {getTranslation(header)}
                                                    </span>
                                                    <span style={{ color: sortConfig.key === header ? 'var(--primary-color)' : 'transparent', fontSize: '0.65rem' }}>
                                                        {sortConfig.direction === 'asc' ? '▲' : '▼'}
                                                    </span>
                                                </div>
                                                <div className="resize-handle" onMouseDown={(e) => startResizing(header, e)}></div>
                                            </th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody>
                                    {visibleData.length > 0 ? (
                                        tableRows
                                    ) : (
                                        <tr>
                                            <td colSpan={headers.length || 1} className="empty-state">
                                                Không tìm thấy dữ liệu phù hợp.
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                        {loadingMore && (
                            <div className="loading-more">
                                <div className="loader small"></div>
                                <span>Đang tải thêm video...</span>
                            </div>
                        )}
                    </>
                )}
            </div>

            <div className="floating-actions">
                <button
                    className={`floating-btn scroll-to-top ${showScrollTop ? 'visible' : ''}`}
                    onClick={scrollToTop}
                    title="Scroll to Top"
                >
                    <ArrowUp size={24} />
                </button>
                <div
                    className={`floating-action-hub ${channelActionMenuOpen ? 'open' : ''}`}
                    onMouseEnter={openChannelActionMenu}
                    onMouseLeave={scheduleCloseChannelActionMenu}
                >
                    <div className="floating-action-menu" aria-label="Channel actions">
                        {CHANNEL_ACTIONS.map(({ id, label, title, Icon }) => (
                            <button
                                key={id}
                                type="button"
                                className={`floating-btn floating-action-item ${id === 'report' ? 'danger' : ''}`}
                                onClick={() => openChannelAction(id)}
                                title={title}
                                aria-label={title}
                            >
                                <Icon size={21} />
                                <span>{label}</span>
                            </button>
                        ))}
                        <button
                            type="button"
                            className="floating-btn floating-action-item"
                            onClick={handleExport}
                            disabled={isExporting || loading || data.length === 0}
                            aria-busy={isExporting}
                            title="Xuất JSON: title, URL, tóm tắt của toàn bộ video theo bộ lọc và thứ tự hiện tại"
                            aria-label="Export toàn bộ video ra JSON"
                        >
                            {isExporting ? <Loader2 size={21} /> : <Download size={21} />}
                            <span>{isExporting ? 'Đang xuất...' : 'Export JSON'}</span>
                        </button>
                    </div>
                    <button
                        type="button"
                        className="floating-btn action-hub-btn tour-add-channel"
                        onClick={toggleChannelActionMenu}
                        title="Tác vụ kênh"
                        aria-label="Tác vụ kênh"
                        aria-expanded={channelActionMenuOpen}
                    >
                        <MoreHorizontal size={24} />
                    </button>
                </div>
            </div>

            {activeChannelActionConfig && (
                <div className="modal-overlay" onClick={closeChannelAction}>
                    <div className="modal-container" onClick={e => e.stopPropagation()}>
                        <div className="modal-header">
                            <h2>{activeChannelActionConfig.title}</h2>
                            <p>{activeChannelActionConfig.description}</p>
                        </div>
                        <form onSubmit={handleChannelActionSubmit} noValidate>
                            <div className="form-group">
                                <label>Địa chỉ kênh (URL)</label>
                                <input
                                    type="url"
                                    placeholder="https://www.youtube.com/@channel"
                                    value={channelActionUrl}
                                    onChange={(e) => {
                                        setChannelActionUrl(e.target.value);
                                        if (urlError) setUrlError('');
                                    }}
                                    className={urlError ? 'input-error' : ''}
                                    required
                                    disabled={isSubmittingChannel}
                                />
                                {urlError && (
                                    <div style={{
                                        color: '#f43f5e',
                                        fontSize: '0.75rem',
                                        marginTop: '0.5rem',
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '4px'
                                    }}>
                                        <span>⚠️</span> {urlError}
                                    </div>
                                )}
                            </div>
                            <div className="form-group">
                                <label>{activeChannelActionConfig.noteLabel}</label>
                                <textarea
                                    placeholder={activeChannelActionConfig.notePlaceholder}
                                    value={channelActionNote}
                                    onChange={(e) => {
                                        setChannelActionNote(e.target.value);
                                        if (noteError) setNoteError('');
                                    }}
                                    className={noteError ? 'input-error' : ''}
                                    required={activeChannelActionConfig.noteRequired}
                                    disabled={isSubmittingChannel}
                                />
                                {noteError && (
                                    <div style={{
                                        color: '#f43f5e',
                                        fontSize: '0.75rem',
                                        marginTop: '0.5rem',
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '4px'
                                    }}>
                                        <span>⚠️</span> {noteError}
                                    </div>
                                )}
                            </div>
                            <div className="modal-footer">
                                <button
                                    type="button"
                                    className="modal-btn-cancel"
                                    onClick={closeChannelAction}
                                    disabled={isSubmittingChannel}
                                >
                                    Hủy bỏ
                                </button>
                                <button
                                    type="submit"
                                    className="modal-btn-confirm"
                                    disabled={isSubmittingChannel || !channelActionUrl.trim()}
                                >
                                    {isSubmittingChannel ? 'Đang gửi...' : 'Xác nhận'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {showSuccessModal && (
                <div className="modal-overlay" onClick={() => setShowSuccessModal(false)}>
                    <div className="modal-container success-popup" onClick={e => e.stopPropagation()}>
                        <div style={{ textAlign: 'center' }}>
                            <div style={{ fontSize: '4rem', marginBottom: '1.5rem' }}>✅</div>
                            <h2 style={{ marginBottom: '1rem', color: 'var(--text-color)' }}>Đã ghi nhận!</h2>
                            <p style={{ color: 'var(--text-muted)', lineHeight: '1.6', fontSize: '0.95rem' }}>
                                {showSuccessModal}
                            </p>
                            <button
                                className="modal-btn-confirm"
                                style={{ marginTop: '2rem', width: '100%' }}
                                onClick={() => setShowSuccessModal(false)}
                            >
                                Đóng
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {exportError && (
                <div className="modal-overlay" onClick={() => setExportError('')}>
                    <div className="modal-container channel-action-error-modal" role="alertdialog" aria-modal="true" aria-labelledby="export-error-title" onClick={e => e.stopPropagation()}>
                        <div className="channel-action-error-icon"><AlertTriangle size={34} /></div>
                        <h2 id="export-error-title">Không thể xuất dữ liệu</h2>
                        <p>{exportError}</p>
                        <button type="button" className="modal-btn-confirm danger" onClick={() => setExportError('')}>Đóng</button>
                    </div>
                </div>
            )}

            {channelActionError && (
                <div className="modal-overlay" onClick={() => setChannelActionError('')}>
                    <div className="modal-container channel-action-error-modal" onClick={e => e.stopPropagation()}>
                        <div className="channel-action-error-icon">
                            <AlertTriangle size={34} />
                        </div>
                        <h2>Không thể gửi yêu cầu</h2>
                        <p>{channelActionError}</p>
                        <button
                            type="button"
                            className="modal-btn-confirm danger"
                            style={{ marginTop: '2rem', width: '100%' }}
                            onClick={() => setChannelActionError('')}
                        >
                            Đóng
                        </button>
                    </div>
                </div>
            )}

            {copyrightLink && (
                <div className="modal-overlay" onClick={() => setCopyrightLink(null)}>
                    <div className="modal-container copyright-warning-modal" onClick={e => e.stopPropagation()}>
                        <div className="modal-header copyright-warning-header">
                            <div className="copyright-warning-icon">
                                <AlertTriangle size={26} />
                            </div>
                            <div>
                                <h2>Cảnh báo bản quyền</h2>
                                <p>
                                    Kênh {copyrightLink.channelName} đang được đánh dấu bản quyền.
                                    Bạn có chắc muốn truy cập video này không?
                                </p>
                            </div>
                        </div>
                        <div className="modal-footer">
                            <button
                                type="button"
                                className="modal-btn-cancel"
                                onClick={() => setCopyrightLink(null)}
                            >
                                Hủy
                            </button>
                            <button
                                type="button"
                                className="modal-btn-confirm danger"
                                onClick={confirmCopyrightVisit}
                            >
                                Truy cập
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {activeTranslation && (
                <div
                    className="translation-popover"
                    style={{
                        position: 'fixed',
                        top: activeTranslation.y + 350 > (typeof window !== 'undefined' ? window.innerHeight : 0)
                            ? activeTranslation.y - 330 // Shift up if it hits bottom
                            : activeTranslation.y + 15,
                        left: activeTranslation.x + 340 > (typeof window !== 'undefined' ? window.innerWidth : 0)
                            ? activeTranslation.x - 330 // Show on the left of mouse if it hits right edge
                            : activeTranslation.x + 15,
                        width: '320px',
                        padding: '1.25rem',
                        background: 'var(--glass-bg)',
                        backdropFilter: 'blur(30px)',
                        border: '1px solid var(--primary-color)',
                        borderRadius: '20px',
                        boxShadow: '0 25px 60px rgba(0,0,0,0.6)',
                        zIndex: 10001,
                        color: 'var(--text-color)',
                        fontSize: '0.9375rem',
                        lineHeight: '1.7',
                        animation: 'popoverFadeIn 0.3s cubic-bezier(0.16, 1, 0.3, 1)',
                        pointerEvents: 'none'
                    }}
                >
                    {activeTranslation.loading ? (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '0.5rem 0' }}>
                            <div className="loader small" style={{ width: '20px', height: '20px' }}></div>
                            <span style={{ fontWeight: 600, color: 'var(--text-muted)' }}>Đang dịch thuật AI...</span>
                        </div>
                    ) : (
                        <div style={{ whiteSpace: 'pre-wrap' }}>
                            {activeTranslation.content}
                        </div>
                    )}
                </div>
            )}
            {/* Lightbox Modal */}
            {selectedThumbnail && (
                <div
                    className="modal-overlay lightbox-overlay"
                    onClick={() => setSelectedThumbnail(null)}
                    style={{ background: 'rgba(0, 0, 0, 0.9)' }}
                >
                    <div
                        className="lightbox-container"
                        onClick={(e) => e.stopPropagation()}
                        style={{
                            position: 'relative',
                            maxWidth: '90vw',
                            maxHeight: '90vh',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            animation: 'popoverFadeIn 0.3s cubic-bezier(0.16, 1, 0.3, 1)'
                        }}
                    >
                        <button
                            onClick={() => setSelectedThumbnail(null)}
                            style={{
                                position: 'absolute',
                                top: '-40px',
                                right: '-40px',
                                background: 'transparent',
                                border: 'none',
                                color: 'white',
                                cursor: 'pointer',
                                padding: '8px'
                            }}
                        >
                            <X size={32} />
                        </button>
                        <img
                            src={selectedThumbnail}
                            alt="Large Thumbnail"
                            style={{
                                maxWidth: '100%',
                                maxHeight: '90vh',
                                borderRadius: '12px',
                                boxShadow: '0 20px 50px rgba(0,0,0,0.5)',
                                objectFit: 'contain'
                            }}
                            onLoad={(e) => {
                                // Centralized check: if image is the 120px placeholder, move to next lower resolution
                                if (e.target.naturalWidth === 120) {
                                    const currentSrc = e.target.src;
                                    if (currentSrc.includes('maxresdefault.jpg')) {
                                        e.target.src = currentSrc.replace('maxresdefault.jpg', 'sddefault.jpg');
                                    } else if (currentSrc.includes('sddefault.jpg')) {
                                        e.target.src = currentSrc.replace('sddefault.jpg', 'hqdefault.jpg');
                                    } else if (currentSrc.includes('hqdefault.jpg')) {
                                        e.target.src = currentSrc.replace('hqdefault.jpg', 'mqdefault.jpg');
                                    }
                                }
                            }}
                            onError={(e) => {
                                const currentSrc = e.target.src;
                                if (currentSrc.includes('maxresdefault.jpg')) {
                                    e.target.src = currentSrc.replace('maxresdefault.jpg', 'sddefault.jpg');
                                } else if (currentSrc.includes('sddefault.jpg')) {
                                    e.target.src = currentSrc.replace('sddefault.jpg', 'hqdefault.jpg');
                                } else if (currentSrc.includes('hqdefault.jpg')) {
                                    e.target.src = currentSrc.replace('hqdefault.jpg', 'mqdefault.jpg');
                                }
                            }}
                        />
                    </div>
                </div>
            )}
        </>
    );
};

export default DataTable;
