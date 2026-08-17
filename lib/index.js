/**
 * dsh-scheduler — cron / one-shot scheduled tasks for DeepSeek Harness.
 *
 * Config-driven: each job either matches a cron expression (optional IANA
 * timezone) or fires once at an absolute ISO timestamp, then runs a shell
 * command or POSTs a webhook. Command results can optionally be delivered to
 * a ServerChan / DingTalk / Feishu / generic webhook channel.
 *
 * NEW: LLM/Agent review mode — after command execution, send output to an
 * LLM or a full DSH agent for analysis. The reviewer decides whether the
 * output warrants notifying the user (keyword matching or always/never).
 *
 *   - 'llm'   : direct API call (lightweight, no agent context)
 *   - 'agent' : full DSH headless agent session (tools, memory, workspace)
 *
 * Exposes one model-visible tool, `scheduler_status`, so the agent can answer
 * "what's scheduled?" without reading config files.
 *
 * @module dsh-scheduler
 */
import { exec as cpExec } from 'node:child_process';
import z from '@deepseek-ai/schemastery';
import { defineTool } from '@deepseek-ai/dsh-tools';
import { sendNotification } from './deliver.js';
import { runShell } from './exec.js';
import { SchedulerEngine } from './scheduler.js';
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
/**
 * Review configuration.
 * When enabled, after command execution the output is analyzed before deciding
 * whether to notify the user.
 *
 * Two modes:
 *   - 'llm'   : direct API call to an OpenAI-compatible endpoint (lightweight)
 *   - 'agent' : full DSH headless agent session (tools, memory, workspace context)
 */
const Review = z.object({
    /** Review mode: 'none' = skip, 'llm' = direct API, 'agent' = full DSH agent. */
    mode: z.union([z.const('none'), z.const('llm'), z.const('agent')]).default('none'),
    /** When to notify: 'always' | 'keyword' | 'never'. */
    notifyWhen: z.union([z.const('always'), z.const('keyword'), z.const('never')]).default('keyword'),
    /** Keywords that trigger notification (case-insensitive). */
    notifyKeywords: z.array(z.string()).default(['NOTIFY', 'ERROR', 'FAILED', 'CRITICAL', 'WARNING']),
    // --- 'llm' mode fields ---
    /** OpenAI-compatible chat completions endpoint (required for mode='llm'). */
    endpoint: z.string(),
    /** API key for the LLM endpoint. */
    apiKey: z.string(),
    /** Model name (default: 'deepseek-chat'). */
    model: z.string().default('deepseek-chat'),
    /** LLM request timeout in ms (default: 30000). */
    timeoutMs: z.number().default(30_000),
    // --- 'agent' mode fields ---
    /** DSH profile for the agent session (default: 'headless'). */
    profile: z.string().default('headless'),
    /** Working directory for the agent (inherits job's cwd if not set). */
    agentCwd: z.string(),
    /** Agent session timeout in ms (default: 120000 = 2 min). */
    agentTimeoutMs: z.number().default(120_000),
    // --- common fields ---
    /**
     * Review prompt template. Placeholders: {{output}}, {{exitCode}}, {{stderr}}, {{jobId}}.
     * For 'agent' mode, this becomes the user message sent to the agent.
     * For 'llm' mode, this is the full prompt sent to the LLM API.
     */
    prompt: z.string()
});
/** A job task: webhook POST or shell command with optional result delivery and review. */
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
        channel: Channel,
        review: Review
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
/** Model-visible listing of configured jobs and their next runs. */
function statusTool(engine) {
    return defineTool({
        name: 'scheduler_status',
        description: '列出 dsh-scheduler 已配置的定时任务：类型（cron/once）、调度表达式、下一次执行时间、上次执行状态与结果摘要。只读，不触发任何任务。',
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
function apply(ctx, rawConfig) {
    const config = Config(rawConfig);
    if (!config.enabled)
        return;
    // Agent runner: spawns a headless DSH agent session for review.
    // The agent has full access to tools, memory, workspace context.
    const runAgent = async (opts) => {
        const profile = opts.profile || 'headless';
        const cwd = opts.cwd || process.cwd();
        const timeoutMs = opts.timeoutMs || 120_000;
        return new Promise((resolve, reject) => {
            // Build the command to spawn a headless agent session.
            // Uses `dsh --profile <profile> -- "<prompt>"` which creates a fresh
            // agent session with full tool access, memory, and workspace context.
            const escapedPrompt = opts.prompt.replace(/'/g, "'\\''");
            const command = `dsh --profile ${profile} --cwd '${cwd}' -- '${escapedPrompt}'`;
            const child = cpExec(command, {
                cwd,
                timeout: timeoutMs,
                maxBuffer: 2 * 1024 * 1024, // 2 MiB
                windowsHide: true,
                env: { ...process.env, DSH_SKIP_UPDATE_CHECK: '1' }
            }, (error, stdout, stderr) => {
                if (error !== null) {
                    // exec reports non-zero exits as errors; try to use stdout anyway
                    const output = stdout?.trim() || stderr?.trim() || '';
                    if (output.length > 0) {
                        resolve(output);
                    }
                    else {
                        reject(new Error(`Agent session failed: ${error.message}`));
                    }
                    return;
                }
                const output = stdout.trim();
                if (output.length === 0) {
                    reject(new Error('Agent session returned empty output'));
                    return;
                }
                resolve(output);
            });
            // Ensure child process doesn't keep the parent alive
            child.stdin?.end();
        });
    };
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
        runAgent,
        log: (message) => ctx.logger('scheduler').info(message),
        tickMs: config.tickMs
    });
    engine.start();
    ctx.effect(() => () => engine.stop());
    ctx.tools.register(statusTool(engine));
}
export { Config, apply, inject, name };
export { SchedulerEngine } from './scheduler.js';
export { sendNotification, dingtalkSignature } from './deliver.js';
export { runShell } from './exec.js';
export { reviewOutput } from './review.js';
