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
export interface CronFields {
    seconds?: number[];
    minutes: number[];
    hours: number[];
    dom: number[] | null;
    months: number[];
    dow: number[] | null;
}
/** Parse a 5- or 6-field cron expression into fields. */
export declare function parseCron(pattern: string): CronFields;
/** UTC offset in ms of an IANA zone (or 0 for local) at `atMs`. */
export declare function zoneOffsetMs(zone: string | undefined, atMs: number): number;
/**
 * Next occurrence (real ms) strictly at or after `fromMs` that matches
 * `fields`, evaluated in the zone implied by `tzOffsetMs`, or null when the
 * pattern can never match again (e.g. Feb 30).
 */
export declare function nextCronMatch(fields: CronFields, fromMs: number, tzOffsetMs: number): number | null;
