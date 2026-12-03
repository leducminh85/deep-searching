'use client';

import React from 'react';

/**
 * The user's last searches, shown under an empty search input.
 * Items use onMouseDown so choosing one does not blur the input first.
 */
export default function SearchHistoryDropdown({ items, onSelect }) {
    if (!items?.length) return null;

    return (
        <div className="search-history-dropdown" role="listbox" aria-label="Lịch sử tìm kiếm">
            {items.map((item) => (
                <div
                    key={item.id}
                    role="option"
                    aria-selected="false"
                    className="search-history-item"
                    onMouseDown={(event) => {
                        event.preventDefault();
                        onSelect(item);
                    }}
                >
                    <span className={`search-history-mode mode-${item.mode}`}>{item.mode.toUpperCase()}</span>
                    <span className="search-history-terms">
                        {item.mode === 'ai' ? (
                            <span className="search-history-topic">{item.topic}</span>
                        ) : item.terms.map((term, index) => (
                            <React.Fragment key={`${term}-${index}`}>
                                {index > 0 && item.mode === 'or' && <span className="search-history-sep">HOẶC</span>}
                                <span className="search-history-chip">{term}</span>
                            </React.Fragment>
                        ))}
                    </span>
                </div>
            ))}
        </div>
    );
}
