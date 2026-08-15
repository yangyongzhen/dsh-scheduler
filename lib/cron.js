/**
 * Minimal pure-computation cron matcher.
 *
 * No timers, no hidden handles: parsing and "next occurrence" are plain
 * functions over a wall-clock number, so instances can never keep the host
 * process alive (unlike timer-backed cron libraries). Supports the standard
 * 5-field and 6-field (leading seconds) forms:
 *
 *   *    *    *    *    *        minute hour dom month dow
 *   *    *    *    *    *    *   second minute hour dom month dow
 *
 * Each field accepts a wildcard, a fixed value, a range, a step suffix,
 * and comma lists of those; month/dow also accept English names
 * (jan..dec, sun..sat). `dow` 0 and 7 both mean Sunday. When both dom and
 * dow are restricted, a day matches if either matches (standard cron
 * semantics).
 *
 * Timezones: the expression is evaluated against a fixed UTC offset for the
 * window start (local by default, or any IANA zone via Intl). DST changes
 * inside a long lookahead are not tracked; that is acceptable for scheduled
 * tasks and documented.
 *
 * @module dsh-scheduler/cron
 */
const MONTH_NAMES = {
    jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
    jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12
};
const DOW_NAMES = {
    sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6
};
function normalizeName(value, names) {
    return names[value.toLowerCase()];
}
/** Parse one field. Returns null for a pure wildcard, else a sorted number list. */
function parseField(spec, min, max, names) {
    const trimmed = spec.trim();
    if (trimmed === '*')
        return null;
    const values = new Set();
    for (const item of trimmed.split(',')) {
        const stepMatch = /^(?<body>\*|\d+|\d+-\d+)(?:\/(?<step>\d+))?$/.exec(item.trim());
        if (stepMatch === null) {
            // maybe a name
            if (names !== undefined) {
                const named = normalizeName(item.trim(), names);
                if (named !== undefined) {
                    values.add(named);
                    continue;
                }
            }
            throw new Error(`无效的字段: "${spec}"`);
        }
        const { body, step } = stepMatch.groups ?? {};
        const stepN = step !== undefined ? Number(step) : 1;
        if (!Number.isInteger(stepN) || stepN < 1)
            throw new Error(`无效的步长: "${spec}"`);
        let lo;
        let hi;
        if (body === '*') {
            lo = min;
            hi = max;
        }
        else if (body.includes('-')) {
            const [a, b] = body.split('-').map(Number);
            if (!Number.isInteger(a) || !Number.isInteger(b))
                throw new Error(`无效的区间: "${spec}"`);
            lo = a;
            hi = b;
        }
        else {
            lo = Number(body);
            hi = lo;
        }
        if (lo < min || hi > max || lo > hi)
            throw new Error(`越界: "${spec}"`);
        for (let v = lo; v <= hi; v += stepN)
            values.add(v);
    }
    return [...values].sort((a, b) => a - b);
}
const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;
/** Wall-clock day index (days since epoch) for a wall ms timestamp. */
function dayIndexOf(wallMs) {
    return Math.floor(wallMs / DAY_MS);
}
/** Month (1-12) of a wall ms timestamp. */
function monthOf(wallMs) {
    return new Date(wallMs).getMonth() + 1;
}
/** Day of month (1-31) of a wall ms timestamp. */
function domOf(wallMs) {
    return new Date(wallMs).getDate();
}
/** Day of week (0=Sun) of a wall ms timestamp. */
function dowOf(wallMs) {
    return new Date(wallMs).getDay();
}
/** Parse a 5- or 6-field cron expression into fields. */
export function parseCron(pattern) {
    const parts = pattern.trim().split(/\s+/);
    if (parts.length !== 5 && parts.length !== 6) {
        throw new Error(`cron 表达式必须为 5 或 6 段，收到 ${parts.length} 段`);
    }
    const [secondSpec, minuteSpec, hourSpec, domSpec, monthSpec, dowSpec] = parts.length === 6 ? parts : [undefined, ...parts];
    const fullRange = (min, max) => Array.from({ length: max - min + 1 }, (_, i) => min + i);
    const fields = {
        minutes: parseField(minuteSpec, 0, 59, undefined) ?? fullRange(0, 59),
        hours: parseField(hourSpec, 0, 23, undefined) ?? fullRange(0, 23),
        dom: parseField(domSpec, 1, 31, undefined),
        months: parseField(monthSpec, 1, 12, MONTH_NAMES) ?? fullRange(1, 12),
        dow: parseField(dowSpec, 0, 7, DOW_NAMES)
    };
    if (fields.dow !== null) {
        // normalize 7 -> 0 (Sunday) and dedupe
        fields.dow = [...new Set(fields.dow.map((v) => v % 7))].sort((a, b) => a - b);
    }
    if (fields.dom !== null && fields.dom.length === 0)
        throw new Error(`无效的日期字段: "${domSpec}"`);
    if (secondSpec !== undefined) {
        fields.seconds = parseField(secondSpec, 0, 59, undefined) ?? fullRange(0, 59);
    }
    return fields;
}
/** UTC offset in ms of an IANA zone (or 0 for local) at `atMs`. */
export function zoneOffsetMs(zone, atMs) {
    if (zone === undefined || zone === 'local' || zone === '')
        return 0;
    try {
        const dtf = new Intl.DateTimeFormat('en-US', {
            timeZone: zone,
            hour12: false,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit'
        });
        const parts = Object.fromEntries(dtf.formatToParts(new Date(atMs)).map((p) => [p.type, p.value]));
        const wallAsUTC = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour) % 24, Number(parts.minute), Number(parts.second));
        const atSecond = atMs - (atMs % 1000);
        return wallAsUTC - atSecond;
    }
    catch {
        throw new Error(`无效的时区: ${zone}`);
    }
}
function dayMatches(fields, wallMs) {
    if (!fields.months.includes(monthOf(wallMs)))
        return false;
    const domRestricted = fields.dom !== null;
    const dowRestricted = fields.dow !== null;
    const domOk = fields.dom === null || fields.dom.includes(domOf(wallMs));
    const dowOk = fields.dow === null || fields.dow.includes(dowOf(wallMs));
    if (domRestricted && dowRestricted)
        return domOk || dowOk;
    return domOk && dowOk;
}
/**
 * Next occurrence (real ms) strictly at or after `fromMs` that matches
 * `fields`, evaluated in the zone implied by `tzOffsetMs`, or null when the
 * pattern can never match again (e.g. Feb 30).
 */
export function nextCronMatch(fields, fromMs, tzOffsetMs) {
    const t = fromMs + tzOffsetMs; // wall clock
    const startWall = dayIndexOf(t) * DAY_MS;
    for (let d = 0; d < 400; d += 1) {
        const dayWall = startWall + d * DAY_MS;
        if (!dayMatches(fields, dayWall))
            continue;
        const minuteStart = Math.max(0, Math.floor((t - dayWall) / MINUTE_MS));
        for (let m = minuteStart; m < 1440; m += 1) {
            const minuteWall = dayWall + m * MINUTE_MS;
            if (!fields.hours.includes(new Date(minuteWall).getHours()))
                continue;
            if (!fields.minutes.includes(new Date(minuteWall).getMinutes()))
                continue;
            if (fields.seconds === undefined) {
                // 5-field cron fires at second 0 of the minute; skip the
                // current minute once its start has passed.
                if (minuteWall < t)
                    continue;
                return minuteWall - tzOffsetMs;
            }
            const secondStart = m === minuteStart ? Math.max(0, Math.ceil((t - minuteWall) / 1000)) : 0;
            for (let s = secondStart; s < 60; s += 1) {
                if (fields.seconds.includes(new Date(minuteWall + s * 1000).getSeconds())) {
                    return minuteWall + s * 1000 - tzOffsetMs;
                }
            }
        }
    }
    return null;
}
