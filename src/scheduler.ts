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
import { nextCronMatch, parseCron, zoneOffsetMs, type CronFields } from './cron.js';
import { postJson, type Deliverer, type NotifyChannel } from './deliver.js';
import type { CommandRunner } from './exec.js';
import { reviewOutput, type AgentRunner, type ReviewConfig, type ReviewResult } from './review.js';

/** A scheduled task definition (from plugin config). */
export type TaskSpec =
	| { type: 'webhook'; url: string; payload?: Record<string, unknown> }
	| { type: 'command'; command: string; cwd?: string; channel?: NotifyChannel; review?: ReviewConfig };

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

const DEFAULT_RESULT_CHARS = 2000;

/** Build a job state from a spec; validates the schedule eagerly. */
function initState(spec: JobSpec, nowMs: number): JobState {
	const base = { task: spec.task, done: false, running: false };
	if (spec.cron === undefined && spec.at === undefined) {
		return { id: spec.id, kind: 'cron', error: '必须配置 cron 或 at 之一', nextAt: null, ...base };
	}
	if (spec.cron !== undefined && spec.at !== undefined) {
		return { id: spec.id, kind: 'cron', cron: spec.cron, timezone: spec.timezone, error: 'cron 与 at 不能同时配置', nextAt: null, ...base };
	}
	if (spec.at !== undefined) {
		const atMs = Date.parse(spec.at);
		if (Number.isNaN(atMs)) {
			return { id: spec.id, kind: 'once', at: spec.at, error: `无效的时间戳: ${spec.at}`, nextAt: null, ...base };
		}
		return { id: spec.id, kind: 'once', at: spec.at, nextAt: atMs, ...base };
	}
	// cron kind
	let fields: CronFields | null = null;
	let error: string | undefined;
	try {
		fields = parseCron(spec.cron as string);
	} catch (cause) {
		error = `无效的 cron 表达式: ${spec.cron}（${cause instanceof Error ? cause.message : String(cause)}）`;
	}
	const state: JobState = {
		id: spec.id,
		kind: 'cron',
		cron: spec.cron,
		timezone: spec.timezone,
		nextAt: null,
		done: false,
		running: false,
		task: spec.task,
		error
	};
	if (fields !== null) {
		try {
			state.cronFields = fields;
			state.nextAt = nextCronMatch(fields, nowMs, zoneOffsetMs(spec.timezone, nowMs));
		} catch (cause) {
			state.error = `无效的时区: ${spec.timezone}（${cause instanceof Error ? cause.message : String(cause)}）`;
		}
	}
	return state;
}

function fmtTime(ms: number): string {
	return new Date(ms).toISOString();
}

function clip(text: string, max: number): string {
	if (text.length <= max) return text;
	return `${text.slice(0, max)}…`;
}

/**
 * Deterministic scheduler engine. Call `start()` once mounted; `stop()` tears
 * down the tick timer.
 */
export class SchedulerEngine {
	private readonly states: JobState[] = [];
	private readonly opts: SchedulerOptions;
	private disposeTimer: (() => void) | undefined;

	constructor(opts: SchedulerOptions) {
		this.opts = opts;
		const now = opts.now();
		for (const spec of opts.jobs) {
			this.states.push(initState(spec, now));
		}
	}

	start(): void {
		if (this.disposeTimer !== undefined) return;
		const ms = this.opts.tickMs ?? 1000;
		this.disposeTimer = this.opts.timer(() => this.tick(), ms);
	}

	stop(): void {
		this.disposeTimer?.();
		this.disposeTimer = undefined;
	}

	/** Check every job once: fire due jobs, advance cron cursors. */
	tick(): void {
		const now = this.opts.now();
		for (const s of this.states) {
			if (s.running || s.nextAt === null) continue;
			if (now < s.nextAt) continue;
			if (s.kind === 'once') {
				s.done = true;
				s.nextAt = null;
				this.fire(s, now);
				continue;
			}
			this.fire(s, now);
			// Advance past the current instant so a long task or pause cannot
			// re-fire the same window; no backfill storm on wake-up.
			let next = this.nextCronAfter(s, now);
			while (next !== null && next <= now) next = this.nextCronAfter(s, next + 1000);
			s.nextAt = next;
		}
	}

	private nextCronAfter(s: JobState, fromMs: number): number | null {
		if (s.cronFields === undefined) return null;
		try {
			return nextCronMatch(s.cronFields, fromMs, zoneOffsetMs(s.timezone, fromMs));
		} catch {
			s.error = `无效的时区: ${s.timezone}`;
			return null;
		}
	}

	/** Fire a job; state transitions happen inside so re-entry is guarded. */
	private fire(s: JobState, atMs: number): void {
		s.running = true;
		s.lastRunAt = atMs;
		const label = `[dsh-scheduler] ${s.id}`;
		this.opts.log?.(`${label} 触发 at ${fmtTime(atMs)}`);
		void this.execute(s)
			.then((result) => {
				s.lastStatus = 'ok';
				s.lastResult = clip(result, this.opts.resultMaxChars ?? DEFAULT_RESULT_CHARS);
				this.opts.log?.(`${label} 完成: ${s.lastResult.slice(0, 200)}`);
			})
			.catch((cause: unknown) => {
				s.lastStatus = 'error';
				s.lastResult = clip(cause instanceof Error ? cause.message : String(cause), this.opts.resultMaxChars ?? DEFAULT_RESULT_CHARS);
				this.opts.log?.(`${label} 失败: ${s.lastResult}`);
			})
			.finally(() => {
				s.running = false;
			});
	}

	private async execute(s: JobState): Promise<string> {
		const task = s.task;
		const atIso = fmtTime(this.opts.now());
		if (task.type === 'webhook') {
			const body = { ...(task.payload ?? {}), job: s.id, at: atIso };
			const response = await postJson(task.url, JSON.stringify(body), { 'Content-Type': 'application/json' });
			if (response.status < 200 || response.status >= 300) {
				throw new Error(`webhook HTTP ${response.status}: ${clip(response.text, 200)}`);
			}
			return `已投递 webhook（HTTP ${response.status}）`;
		}
		// command task
		const res = await this.opts.runCommand(task.command, task.cwd);
		const output = res.stdout !== '' ? res.stdout : '(无输出)';
		const stderr = res.stderr ?? '';

		// Review step: if review is configured, analyze output before deciding to notify
		const reviewConfig = task.review;
		if (reviewConfig && (reviewConfig.mode === 'llm' || reviewConfig.mode === 'agent')) {
			const label = `[dsh-scheduler] ${s.id}`;
			const isAgentMode = reviewConfig.mode === 'agent';
			const modeLabel = isAgentMode ? 'Agent 审查' : 'LLM 审查';
			this.opts.log?.(`${label} 开始${modeLabel}...`);
			let reviewResult: ReviewResult;
			try {
				reviewResult = await reviewOutput(
					reviewConfig,
					output,
					stderr,
					res.code,
					s.id,
					this.opts.runAgent
				);
			} catch (cause) {
				reviewResult = {
					shouldNotify: true,
					verdict: `(review error: ${cause instanceof Error ? cause.message : String(cause)})`,
					reason: 'Review call failed, defaulting to notify'
				};
			}
			this.opts.log?.(`${label} 审查结果: ${reviewResult.shouldNotify ? '需要通知' : '无需通知'} — ${reviewResult.reason.slice(0, 100)}`);

			// Decision logic for notification:
			// - If agent already sent a notification (agentNotified=true), skip fallback channel
			// - If review says to notify AND channel is configured, use fallback channel
			// - For agent mode, channel is optional (agent handles notification itself)
			const agentAlreadyNotified = isAgentMode && reviewResult.agentNotified === true;
			if (reviewResult.shouldNotify && !agentAlreadyNotified && task.channel !== undefined) {
				try {
					const reviewFooter = `\n\n---\n📋 ${modeLabel}: ${reviewResult.verdict.slice(0, 500)}`;
					await this.opts.deliver(task.channel, {
						title: `[dsh-scheduler] ${s.id}`,
						content: clip(`${res.stderr !== '' ? `stderr:\n${res.stderr}\n\n` : ''}${output}${reviewFooter}`, 4000)
					});
				} catch (cause) {
					return `${output}\n\n（通知投递失败：${cause instanceof Error ? cause.message : String(cause)}）`;
				}
			} else if (isAgentMode && agentAlreadyNotified) {
				this.opts.log?.(`${label} Agent 已自行通知用户，跳过 fallback channel`);
			}

			// Return structured result with review info
			const reviewTag = reviewResult.shouldNotify ? '[通知]' : '[静默]';
			return `${reviewTag} ${output}\n\n审查结论: ${reviewResult.reason.slice(0, 500)}`;
		}

		// Original behavior: no review, deliver unconditionally if channel configured
		if (task.channel !== undefined) {
			try {
				await this.opts.deliver(task.channel, {
					title: `[dsh-scheduler] ${s.id}`,
					content: clip(`${res.stderr !== '' ? `stderr:\n${res.stderr}\n\n` : ''}${output}`, 4000)
				});
			} catch (cause) {
				return `${output}\n\n（通知投递失败：${cause instanceof Error ? cause.message : String(cause)}）`;
			}
		}
		return output;
	}

	/** Human-readable status listing for the scheduler_status tool. */
	status(): string {
		const lines: string[] = [];
		for (const s of this.states) {
			if (s.error !== undefined) {
				lines.push(`- ${s.id}：配置错误 — ${s.error}`);
				continue;
			}
			const schedule =
				s.kind === 'once'
					? s.done
						? `once @ ${fmtTime(s.lastRunAt ?? 0)}（已执行）`
						: `once @ ${fmtTime(s.nextAt as number)}`
					: `cron "${s.cron}"${s.timezone !== undefined ? ` (${s.timezone})` : ''}，下次 ${s.nextAt !== null ? fmtTime(s.nextAt) : '无'}`;
			const last =
				s.lastRunAt === undefined
					? '尚未执行'
					: `上次 ${fmtTime(s.lastRunAt)}：${s.lastStatus === 'ok' ? '成功' : '失败'}${s.lastResult !== undefined ? ` — ${s.lastResult.slice(0, 200)}` : ''}`;
			lines.push(`- ${s.id}：${schedule}；${last}`);
		}
		return lines.length > 0 ? lines.join('\n') : '（未配置定时任务）';
	}
}
