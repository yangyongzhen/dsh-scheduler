/**
 * dsh-scheduler — cron / one-shot scheduled tasks for DeepSeek Harness.
 *
 * Config-driven: each job either matches a cron expression (optional IANA
 * timezone) or fires once at an absolute ISO timestamp, then runs a shell
 * command or POSTs a webhook. Command results can optionally be delivered to
 * a ServerChan / DingTalk / Feishu / generic webhook channel.
 *
 * Exposes one model-visible tool, `scheduler_status`, so the agent can answer
 * "what's scheduled?" without reading config files.
 *
 * @module dsh-scheduler
 */
import z from '@deepseek-ai/schemastery';
import type { Context } from '@deepseek-ai/cordis';
import { defineTool, type ToolDefinition } from '@deepseek-ai/dsh-tools';
import { sendNotification, type NotifyChannel } from './deliver.js';
import { runShell } from './exec.js';
import { SchedulerEngine, type JobSpec, type TaskSpec } from './scheduler.js';

/** Stable Cordis plugin name. */
const name = 'scheduler';
/** Core service required before tools can be registered. */
const inject = ['tools'];

/** One delivery channel (same shape as dsh-notify). */
const Channel = z.object({
	type: z.union([z.const('serverchan'), z.const('dingtalk'), z.const('feishu'), z.const('generic')]),
	url: z.string(),
	secret: z.string()
});

/** A job task: webhook POST or shell command with optional result delivery. */
const Task = z.union([
	z.object({
		type: z.const('webhook'),
		url: z.string(),
		payload: z.any()
	}),
	z.object({
		type: z.const('command'),
		command: z.string(),
		cwd: z.string(),
		channel: Channel
	})
]);

const Job = z.object({
	id: z.string(),
	cron: z.string(),
	at: z.string(),
	timezone: z.string(),
	task: Task
});

const Config = z.object({
	enabled: z.boolean().default(true),
	/** Tick granularity for due-job scanning (ms). */
	tickMs: z.number().default(1000),
	jobs: z.array(Job).default([])
});

/** Plugin configuration after schema validation. */
export interface SchedulerConfig {
	enabled: boolean;
	tickMs: number;
	jobs: JobSpec[];
}

/** Model-visible listing of configured jobs and their next runs. */
function statusTool(engine: SchedulerEngine): ToolDefinition {
	return defineTool({
		name: 'scheduler_status',
		description:
			'列出 dsh-scheduler 已配置的定时任务：类型（cron/once）、调度表达式、下一次执行时间、上次执行状态与结果摘要。只读，不触发任何任务。',
		parameters: {},
		output: {
			schema: { type: 'string' },
			render: (_args, value) => [{ type: 'text', text: value }]
		},
		execute: async () => engine.status()
	});
}

/**
 * Mount the scheduler: build the engine from config, start the tick loop
 * (auto-disposed with the fiber), register the status tool.
 */
function apply(ctx: Context, rawConfig: unknown) {
	const config = Config(rawConfig as never) as SchedulerConfig;
	if (!config.enabled) return;
	const engine = new SchedulerEngine({
		jobs: config.jobs,
		now: () => Date.now(),
		// Bare setInterval + unref: the tick never blocks process exit, so
		// one-shot (headless) runs terminate normally. Cleared on dispose.
		timer: (fn, ms) => {
			const handle = setInterval(fn, ms);
			handle.unref();
			return () => clearInterval(handle);
		},
		deliver: sendNotification,
		runCommand: (command, cwd) => runShell(command, cwd),
		log: (message) => ctx.logger('scheduler').info(message),
		tickMs: config.tickMs
	});
	engine.start();
	ctx.effect(() => () => engine.stop());
	ctx.tools.register(statusTool(engine));
}

export { Config, apply, inject, name };
export { SchedulerEngine, type JobSpec, type TaskSpec } from './scheduler.js';
export { sendNotification, dingtalkSignature, type NotifyChannel } from './deliver.js';
export { runShell, type ExecResult, type CommandRunner } from './exec.js';
