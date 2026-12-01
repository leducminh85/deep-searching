export const DEFAULT_TIME_ZONE = process.env.DAILY_LOG_TIME_ZONE || 'Asia/Bangkok';

/** Returns the IANA zone if Node knows it, otherwise null. */
export function validTimeZone(value) {
    const zone = String(value || '').trim();
    if (!zone || zone.length > 64) return null;
    try {
        new Intl.DateTimeFormat('en-US', { timeZone: zone });
        return zone;
    } catch {
        return null;
    }
}

/** Wall-clock time of `date` in `timeZone`, formatted as a Postgres `timestamp` literal. */
export function localWallClock(date, timeZone) {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
    }).formatToParts(date).map((part) => [part.type, part.value]));
    return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`;
}
