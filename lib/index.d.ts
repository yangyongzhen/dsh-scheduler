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
