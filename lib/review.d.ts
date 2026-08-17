/** Review mode. */
export type ReviewMode = 'none' | 'llm' | 'agent';
/** When to trigger a notification based on review response. */
export type NotifyWhen = 'always' | 'keyword' | 'never';
/** Configuration for the review step. */
export interface ReviewConfig {
    /** Review mode: 'none' = skip, 'llm' = direct API, 'agent' = full DSH agent. */
    mode: ReviewMode;
    /** When to notify: 'always' | 'keyword' | 'never'. */
    notifyWhen?: NotifyWhen;
    /** Keywords that trigger notification (case-insensitive). Default: ['NOTIFY','ERROR','FAILED','CRITICAL','WARNING']. */
    notifyKeywords?: string[];
    /** OpenAI-compatible chat completions endpoint. */
    endpoint?: string;
    /** API key for the LLM endpoint. */
    apiKey?: string;
    /** Model name (default: 'deepseek-chat'). */
    model?: string;
    /** Request timeout in ms (default: 30000). */
    timeoutMs?: number;
    /** DSH profile to use for the agent session (default: 'headless'). */
    profile?: string;
    /** Working directory for the agent (inherits job's cwd if not set). */
    agentCwd?: string;
    /** Agent timeout in ms (default: 120000 = 2 min). */
    agentTimeoutMs?: number;
    /**
     * Available notification tools for the agent.
     * The agent can use these tools directly during its review session.
     * If empty, the agent will use whatever notification tools are available in the profile.
     * Example: ['wecom_send', 'dsh-notify', 'dsh-lark-bridge']
     */
    notifyTools?: string[];
    /**
     * Review prompt template. Placeholders: {{output}}, {{exitCode}}, {{stderr}}, {{jobId}}.
     * For 'agent' mode, this becomes the user message sent to the agent.
     * For 'llm' mode, this is the full prompt sent to the LLM API.
     */
    prompt?: string;
}
/** Result of the review step. */
export interface ReviewResult {
    /** Whether the user should be notified. */
    shouldNotify: boolean;
    /** The reviewer's raw response (LLM output or agent output). */
    verdict: string;
    /** Human-readable reason for the decision. */
    reason: string;
    /** Whether the agent already sent a notification (for agent mode). */
    agentNotified?: boolean;
}
/**
 * Function signature for running a headless agent session.
 * Returns the agent's final text output.
 */
export type AgentRunner = (opts: {
    prompt: string;
    cwd?: string;
    profile?: string;
    timeoutMs?: number;
}) => Promise<string>;
/**
 * Review command output.
 *
 * @param config - Review configuration
 * @param output - Command stdout
 * @param stderr - Command stderr
 * @param exitCode - Command exit code
 * @param jobId - Job identifier
 * @param agentRunner - Injected agent runner function (required for 'agent' mode)
 * @returns Review result with shouldNotify flag
 */
export declare function reviewOutput(config: ReviewConfig, output: string, stderr: string, exitCode: number, jobId: string, agentRunner?: AgentRunner): Promise<ReviewResult>;
