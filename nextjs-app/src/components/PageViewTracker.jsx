'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';

const VISITOR_KEY = 'wevic_visitor_id';

function getVisitorId() {
    try {
        let id = window.localStorage.getItem(VISITOR_KEY);
        if (!id) {
            id = (window.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`);
            window.localStorage.setItem(VISITOR_KEY, id);
        }
        return id;
    } catch {
        return null;
    }
}

export default function PageViewTracker() {
    const pathname = usePathname();

    useEffect(() => {
        if (!pathname || pathname.startsWith('/admin')) return;

        const body = JSON.stringify({ path: pathname, visitor_id: getVisitorId() });
        try {
            if (navigator.sendBeacon?.('/api/metrics/track', new Blob([body], { type: 'application/json' }))) return;
        } catch {
            // Fall through to fetch.
        }
        fetch('/api/metrics/track', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body,
            keepalive: true,
        }).catch(() => {});
    }, [pathname]);

    return null;
}
