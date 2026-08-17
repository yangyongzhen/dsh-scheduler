/**
 * Pure scheduling engine for dsh-scheduler.
 *
 * No dsh runtime dependency: clock, timer, command runner and deliverer are
 * injected, so the engine is unit-testable with a fake clock and a local
 * webhook sink.
 *
 * Supports two job kinds:
 *   - cron  : a 5/6-field cron expression, evaluated with the optional IANA
 *             `timezone` (defaults to the host zone)
 *   - once  : an absolute ISO timestamp, fired a single time
 *
 * @module dsh-scheduler/scheduler
 */
import { type CronFields } from './cron.js';
import { type Deliverer, type NotifyChannel } from './deliver.js';
import type { CommandRunner } from './exec.js';
import { type AgentRunner, type ReviewConfig } from './review.js';
/** A scheduled task definition (from plugin config). */
export type TaskSpec = {
    type: 'webhook';
    url: string;
    payload?: Record<string, unknown>;
} | {
    type: 'command';
    command: string;
    cwd?: string;
    channel?: NotifyChannel;
    review?: ReviewConfig;
};
/** One job definition as configured. */
export interface JobSpec {
    id: string;
    /** 5/6-field cron expression; mutually exclusive with `at`. */
    cron?: string;
    /** ISO timestamp for a one-shot job; mutually exclusive with `cron`. */
    at?: string;
    /** IANA timezone name for cron evaluation (e.g. 'Asia/Shanghai'). */
    timezone?: string;
    task: TaskSpec;
}
/** Runtime state of one job. */
export interface JobState {
    id: string;
    kind: 'cron' | 'once';
    cron?: string;
    at?: string;
    timezone?: string;
    /** Next fire time (ms epoch); null = nothing scheduled (done / invalid). */
    nextAt: number | null;
    /** True once a one-shot job has fired. */
    done: boolean;
    /** True while the job's task is executing (prevents re-entry). */
    running: boolean;
    lastRunAt?: number;
    lastStatus?: 'ok' | 'error';
    lastResult?: string;
    /** Parsed cron fields for cron jobs (null for once/config-error). */
    cronFields?: CronFields;
    /** The task definition to execute. */
    task: TaskSpec;
    /** Configuration error detail (invalid cron / timezone / missing kind). */
    error?: string;
}
/** One tick of result text for the status tool. */
export interface JobStatusLine {
    id: string;
    line: string;
}
export interface SchedulerOptions {
    jobs: JobSpec[];
    /** Current epoch ms. */
    now: () => number;
    /** Schedule `fn` every `ms`; returns a dispose function. */
    timer: (fn: () => void, ms: number) => () => void;
    /** Deliver a notification to a configured channel. */
    deliver: Deliverer;
    /** Run a shell command (injected runner, see exec.ts). */
    runCommand: CommandRunner;
    /** Run a headless agent session (injected, see index.ts). Required for review mode 'agent'. */
    runAgent?: AgentRunner;
    /** Optional logger for lifecycle/run events. */
    log?: (message: string) => void;
    /** Tick granularity in ms (default 1000). */
    tickMs?: number;
    /** Output capture bound for command results (default 2000 chars). */
    resultMaxChars?: number;
}
/**
 * Deterministic scheduler engine. Call `start()` once mounted; `stop()` tears
 * down the tick timer.
 */
export declare class SchedulerEngine {
    private readonly states;
    private readonly opts;
    private disposeTimer;
    constructor(opts: SchedulerOptions);
    start(): void;
    stop(): void;
    /** Check every job once: fire due jobs, advance cron cursors. */
    tick(): void;
    private nextCronAfter;
    /** Fire a job; state transitions happen inside so re-entry is guarded. */
    private fire;
    private execute;
    /** Human-readable status listing for the scheduler_status tool. */
    status(): string;
}
