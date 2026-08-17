import z from '@deepseek-ai/schemastery';
import type { Context } from '@deepseek-ai/cordis';
import { type JobSpec } from './scheduler.js';
/** Stable Cordis plugin name. */
declare const name = "scheduler";
/** Core service required before tools can be registered. */
declare const inject: string[];
declare const Config: z<Schemastery.ObjectS<{
    enabled: z<boolean, boolean>;
    /** Tick granularity for due-job scanning (ms). */
    tickMs: z<number, number>;
    jobs: z<({
        id?: string | null | undefined;
        cron?: string | null | undefined;
        at?: string | null | undefined;
        timezone?: string | null | undefined;
        task?: ({
            type?: "webhook" | null | undefined;
            url?: string | null | undefined;
            payload?: any;
        } & import("@deepseek-ai/cosmokit").Dict) | ({
            type?: "command" | null | undefined;
            command?: string | null | undefined;
            cwd?: string | null | undefined;
            channel?: ({
                type?: "serverchan" | "dingtalk" | "feishu" | "generic" | null | undefined;
                url?: string | null | undefined;
                secret?: string | null | undefined;
            } & import("@deepseek-ai/cosmokit").Dict) | null | undefined;
            review?: ({
                mode?: "none" | "llm" | "agent" | null | undefined;
                notifyWhen?: "always" | "never" | "keyword" | null | undefined;
                notifyKeywords?: string[] | null | undefined;
                endpoint?: string | null | undefined;
                apiKey?: string | null | undefined;
                model?: string | null | undefined;
                timeoutMs?: number | null | undefined;
                profile?: string | null | undefined;
                agentCwd?: string | null | undefined;
                agentTimeoutMs?: number | null | undefined;
                prompt?: string | null | undefined;
            } & import("@deepseek-ai/cosmokit").Dict) | null | undefined;
        } & import("@deepseek-ai/cosmokit").Dict) | null | undefined;
    } & import("@deepseek-ai/cosmokit").Dict)[], Schemastery.ObjectT<{
        id: z<string, string>;
        cron: z<string, string>;
        at: z<string, string>;
        timezone: z<string, string>;
        task: z<({
            type?: "webhook" | null | undefined;
            url?: string | null | undefined;
            payload?: any;
        } & import("@deepseek-ai/cosmokit").Dict) | ({
            type?: "command" | null | undefined;
            command?: string | null | undefined;
            cwd?: string | null | undefined;
            channel?: ({
                type?: "serverchan" | "dingtalk" | "feishu" | "generic" | null | undefined;
                url?: string | null | undefined;
                secret?: string | null | undefined;
            } & import("@deepseek-ai/cosmokit").Dict) | null | undefined;
            review?: ({
                mode?: "none" | "llm" | "agent" | null | undefined;
                notifyWhen?: "always" | "never" | "keyword" | null | undefined;
                notifyKeywords?: string[] | null | undefined;
                endpoint?: string | null | undefined;
                apiKey?: string | null | undefined;
                model?: string | null | undefined;
                timeoutMs?: number | null | undefined;
                profile?: string | null | undefined;
                agentCwd?: string | null | undefined;
                agentTimeoutMs?: number | null | undefined;
                prompt?: string | null | undefined;
            } & import("@deepseek-ai/cosmokit").Dict) | null | undefined;
        } & import("@deepseek-ai/cosmokit").Dict), Schemastery.ObjectT<{
            type: z<"webhook", "webhook">;
            url: z<string, string>;
            payload: z<any, any>;
        }> | Schemastery.ObjectT<{
            type: z<"command", "command">;
            command: z<string, string>;
            cwd: z<string, string>;
            channel: z<Schemastery.ObjectS<{
                type: z<"serverchan" | "dingtalk" | "feishu" | "generic", "serverchan" | "dingtalk" | "feishu" | "generic">;
                url: z<string, string>;
                secret: z<string, string>;
            }>, Schemastery.ObjectT<{
                type: z<"serverchan" | "dingtalk" | "feishu" | "generic", "serverchan" | "dingtalk" | "feishu" | "generic">;
                url: z<string, string>;
                secret: z<string, string>;
            }>>;
            review: z<Schemastery.ObjectS<{
                /** Review mode: 'none' = skip, 'llm' = direct API, 'agent' = full DSH agent. */
                mode: z<"none" | "llm" | "agent", "none" | "llm" | "agent">;
                /** When to notify: 'always' | 'keyword' | 'never'. */
                notifyWhen: z<"always" | "never" | "keyword", "always" | "never" | "keyword">;
                /** Keywords that trigger notification (case-insensitive). */
                notifyKeywords: z<string[], string[]>;
                /** OpenAI-compatible chat completions endpoint (required for mode='llm'). */
                endpoint: z<string, string>;
                /** API key for the LLM endpoint. */
                apiKey: z<string, string>;
                /** Model name (default: 'deepseek-chat'). */
                model: z<string, string>;
                /** LLM request timeout in ms (default: 30000). */
                timeoutMs: z<number, number>;
                /** DSH profile for the agent session (default: 'headless'). */
                profile: z<string, string>;
                /** Working directory for the agent (inherits job's cwd if not set). */
                agentCwd: z<string, string>;
                /** Agent session timeout in ms (default: 120000 = 2 min). */
                agentTimeoutMs: z<number, number>;
                /**
                 * Review prompt template. Placeholders: {{output}}, {{exitCode}}, {{stderr}}, {{jobId}}.
                 * For 'agent' mode, this becomes the user message sent to the agent.
                 * For 'llm' mode, this is the full prompt sent to the LLM API.
                 */
                prompt: z<string, string>;
            }>, Schemastery.ObjectT<{
                /** Review mode: 'none' = skip, 'llm' = direct API, 'agent' = full DSH agent. */
                mode: z<"none" | "llm" | "agent", "none" | "llm" | "agent">;
                /** When to notify: 'always' | 'keyword' | 'never'. */
                notifyWhen: z<"always" | "never" | "keyword", "always" | "never" | "keyword">;
                /** Keywords that trigger notification (case-insensitive). */
                notifyKeywords: z<string[], string[]>;
                /** OpenAI-compatible chat completions endpoint (required for mode='llm'). */
                endpoint: z<string, string>;
                /** API key for the LLM endpoint. */
                apiKey: z<string, string>;
                /** Model name (default: 'deepseek-chat'). */
                model: z<string, string>;
                /** LLM request timeout in ms (default: 30000). */
                timeoutMs: z<number, number>;
                /** DSH profile for the agent session (default: 'headless'). */
                profile: z<string, string>;
                /** Working directory for the agent (inherits job's cwd if not set). */
                agentCwd: z<string, string>;
                /** Agent session timeout in ms (default: 120000 = 2 min). */
                agentTimeoutMs: z<number, number>;
                /**
                 * Review prompt template. Placeholders: {{output}}, {{exitCode}}, {{stderr}}, {{jobId}}.
                 * For 'agent' mode, this becomes the user message sent to the agent.
                 * For 'llm' mode, this is the full prompt sent to the LLM API.
                 */
                prompt: z<string, string>;
            }>>;
        }>>;
    }>[]>;
}>, Schemastery.ObjectT<{
    enabled: z<boolean, boolean>;
    /** Tick granularity for due-job scanning (ms). */
    tickMs: z<number, number>;
    jobs: z<({
        id?: string | null | undefined;
        cron?: string | null | undefined;
        at?: string | null | undefined;
        timezone?: string | null | undefined;
        task?: ({
            type?: "webhook" | null | undefined;
            url?: string | null | undefined;
            payload?: any;
        } & import("@deepseek-ai/cosmokit").Dict) | ({
            type?: "command" | null | undefined;
            command?: string | null | undefined;
            cwd?: string | null | undefined;
            channel?: ({
                type?: "serverchan" | "dingtalk" | "feishu" | "generic" | null | undefined;
                url?: string | null | undefined;
                secret?: string | null | undefined;
            } & import("@deepseek-ai/cosmokit").Dict) | null | undefined;
            review?: ({
                mode?: "none" | "llm" | "agent" | null | undefined;
                notifyWhen?: "always" | "never" | "keyword" | null | undefined;
                notifyKeywords?: string[] | null | undefined;
                endpoint?: string | null | undefined;
                apiKey?: string | null | undefined;
                model?: string | null | undefined;
                timeoutMs?: number | null | undefined;
                profile?: string | null | undefined;
                agentCwd?: string | null | undefined;
                agentTimeoutMs?: number | null | undefined;
                prompt?: string | null | undefined;
            } & import("@deepseek-ai/cosmokit").Dict) | null | undefined;
        } & import("@deepseek-ai/cosmokit").Dict) | null | undefined;
    } & import("@deepseek-ai/cosmokit").Dict)[], Schemastery.ObjectT<{
        id: z<string, string>;
        cron: z<string, string>;
        at: z<string, string>;
        timezone: z<string, string>;
        task: z<({
            type?: "webhook" | null | undefined;
            url?: string | null | undefined;
            payload?: any;
        } & import("@deepseek-ai/cosmokit").Dict) | ({
            type?: "command" | null | undefined;
            command?: string | null | undefined;
            cwd?: string | null | undefined;
            channel?: ({
                type?: "serverchan" | "dingtalk" | "feishu" | "generic" | null | undefined;
                url?: string | null | undefined;
                secret?: string | null | undefined;
            } & import("@deepseek-ai/cosmokit").Dict) | null | undefined;
            review?: ({
                mode?: "none" | "llm" | "agent" | null | undefined;
                notifyWhen?: "always" | "never" | "keyword" | null | undefined;
                notifyKeywords?: string[] | null | undefined;
                endpoint?: string | null | undefined;
                apiKey?: string | null | undefined;
                model?: string | null | undefined;
                timeoutMs?: number | null | undefined;
                profile?: string | null | undefined;
                agentCwd?: string | null | undefined;
                agentTimeoutMs?: number | null | undefined;
                prompt?: string | null | undefined;
            } & import("@deepseek-ai/cosmokit").Dict) | null | undefined;
        } & import("@deepseek-ai/cosmokit").Dict), Schemastery.ObjectT<{
            type: z<"webhook", "webhook">;
            url: z<string, string>;
            payload: z<any, any>;
        }> | Schemastery.ObjectT<{
            type: z<"command", "command">;
            command: z<string, string>;
            cwd: z<string, string>;
            channel: z<Schemastery.ObjectS<{
                type: z<"serverchan" | "dingtalk" | "feishu" | "generic", "serverchan" | "dingtalk" | "feishu" | "generic">;
                url: z<string, string>;
                secret: z<string, string>;
            }>, Schemastery.ObjectT<{
                type: z<"serverchan" | "dingtalk" | "feishu" | "generic", "serverchan" | "dingtalk" | "feishu" | "generic">;
                url: z<string, string>;
                secret: z<string, string>;
            }>>;
            review: z<Schemastery.ObjectS<{
                /** Review mode: 'none' = skip, 'llm' = direct API, 'agent' = full DSH agent. */
                mode: z<"none" | "llm" | "agent", "none" | "llm" | "agent">;
                /** When to notify: 'always' | 'keyword' | 'never'. */
                notifyWhen: z<"always" | "never" | "keyword", "always" | "never" | "keyword">;
                /** Keywords that trigger notification (case-insensitive). */
                notifyKeywords: z<string[], string[]>;
                /** OpenAI-compatible chat completions endpoint (required for mode='llm'). */
                endpoint: z<string, string>;
                /** API key for the LLM endpoint. */
                apiKey: z<string, string>;
                /** Model name (default: 'deepseek-chat'). */
                model: z<string, string>;
                /** LLM request timeout in ms (default: 30000). */
                timeoutMs: z<number, number>;
                /** DSH profile for the agent session (default: 'headless'). */
                profile: z<string, string>;
                /** Working directory for the agent (inherits job's cwd if not set). */
                agentCwd: z<string, string>;
                /** Agent session timeout in ms (default: 120000 = 2 min). */
                agentTimeoutMs: z<number, number>;
                /**
                 * Review prompt template. Placeholders: {{output}}, {{exitCode}}, {{stderr}}, {{jobId}}.
                 * For 'agent' mode, this becomes the user message sent to the agent.
                 * For 'llm' mode, this is the full prompt sent to the LLM API.
                 */
                prompt: z<string, string>;
            }>, Schemastery.ObjectT<{
                /** Review mode: 'none' = skip, 'llm' = direct API, 'agent' = full DSH agent. */
                mode: z<"none" | "llm" | "agent", "none" | "llm" | "agent">;
                /** When to notify: 'always' | 'keyword' | 'never'. */
                notifyWhen: z<"always" | "never" | "keyword", "always" | "never" | "keyword">;
                /** Keywords that trigger notification (case-insensitive). */
                notifyKeywords: z<string[], string[]>;
                /** OpenAI-compatible chat completions endpoint (required for mode='llm'). */
                endpoint: z<string, string>;
                /** API key for the LLM endpoint. */
                apiKey: z<string, string>;
                /** Model name (default: 'deepseek-chat'). */
                model: z<string, string>;
                /** LLM request timeout in ms (default: 30000). */
                timeoutMs: z<number, number>;
                /** DSH profile for the agent session (default: 'headless'). */
                profile: z<string, string>;
                /** Working directory for the agent (inherits job's cwd if not set). */
                agentCwd: z<string, string>;
                /** Agent session timeout in ms (default: 120000 = 2 min). */
                agentTimeoutMs: z<number, number>;
                /**
                 * Review prompt template. Placeholders: {{output}}, {{exitCode}}, {{stderr}}, {{jobId}}.
                 * For 'agent' mode, this becomes the user message sent to the agent.
                 * For 'llm' mode, this is the full prompt sent to the LLM API.
                 */
                prompt: z<string, string>;
            }>>;
        }>>;
    }>[]>;
}>>;
/** Plugin configuration after schema validation. */
export interface SchedulerConfig {
    enabled: boolean;
    tickMs: number;
    jobs: JobSpec[];
}
/**
 * Mount the scheduler: build the engine from config, start the tick loop
 * (auto-disposed with the fiber), register the status tool.
 */
declare function apply(ctx: Context, rawConfig: unknown): void;
export { Config, apply, inject, name };
export { SchedulerEngine, type JobSpec, type TaskSpec } from './scheduler.js';
export { sendNotification, dingtalkSignature, type NotifyChannel } from './deliver.js';
export { runShell, type ExecResult, type CommandRunner } from './exec.js';
export { reviewOutput, type ReviewConfig, type ReviewResult } from './review.js';
