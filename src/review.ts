/**
 * Output review for scheduled commands.
 *
 * Three review modes:
 *   - 'none'  : skip review, always notify (backward compatible)
 *   - 'llm'   : direct LLM API call (lightweight, no agent context)
 *   - 'agent' : full DSH headless agent session (tools, memory, workspace)
 *
 * The 'agent' mode spawns a headless agent that has access to:
 *   - All registered tools (shell, file ops, web search, etc.)
 *   - Notification tools (wecom_send, dsh-notify, dsh-lark-bridge, etc.)
 *   - Long-term memory and project context
 *   - Skills and MCP servers
 *   - The workspace directory
 *
 * In 'agent' mode, the agent decides:
 *   - Whether notification is needed
 *   - Which notification channel/tool to use
 *   - What content to include in the notification
 *
 * @module dsh-scheduler/review
 */
import { postJson } from './deliver.js';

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

	// --- 'llm' mode fields ---
	/** OpenAI-compatible chat completions endpoint. */
	endpoint?: string;
	/** API key for the LLM endpoint. */
	apiKey?: string;
	/** Model name (default: 'deepseek-chat'). */
	model?: string;
	/** Request timeout in ms (default: 30000). */
	timeoutMs?: number;

	// --- 'agent' mode fields ---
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

	// --- common fields ---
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

/** Default review prompt for 'llm' mode. */
const DEFAULT_LLM_PROMPT = `你是一个运维监控助手。分析以下脚本输出，判断是否需要通知用户。

判断标准：
- 如果脚本输出中包含错误（ERROR）、异常（EXCEPTION）、失败（FAILED）、超时（TIMEOUT）、警告（WARNING）等关键信息，应该通知用户
- 如果脚本输出显示一切正常（OK、SUCCESS、PASS），则不需要通知
- 如果退出码非零，通常需要通知

请按以下格式回复：
- 如果需要通知：NOTIFY: <简要说明原因>
- 如果不需要通知：OK: <简要说明原因>

脚本退出码：{{exitCode}}
脚本输出：
{{output}}`;

/**
 * Default review prompt for 'agent' mode.
 *
 * The agent has full tool access and can:
 * - Use notification tools directly (wecom_send, dsh-notify, etc.)
 * - Investigate further using available tools
 * - Decide the best notification channel and format
 */
const DEFAULT_AGENT_PROMPT = `## 定时任务审查

以下是一个定时脚本的执行结果，请分析并决定是否需要通知用户。

### 脚本信息
- 退出码: {{exitCode}}
- 任务 ID: {{jobId}}

### 脚本输出
\`\`\`
{{output}}
\`\`\`

{{stderrSection}}

### 你的任务
1. **分析输出**：判断是否存在异常、错误或需要关注的问题
2. **调查（可选）**：如果需要，使用工具进一步调查（查看日志、检查服务状态等）
3. **决定并通知**：
   - 如果发现异常，**直接使用通知工具**（如 wecom_send、dsh-notify 等）通知用户，说明问题和建议
   - 如果一切正常，无需通知，直接回复 "OK: <简要原因>"

### 重要提示
- 你可以使用任何可用的通知工具，选择最合适的方式通知用户
- 通知内容应简洁明了，包含关键信息和建议
- 不要修改任何文件，只做分析和通知`;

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
export async function reviewOutput(
	config: ReviewConfig,
	output: string,
	stderr: string,
	exitCode: number,
	jobId: string,
	agentRunner?: AgentRunner
): Promise<ReviewResult> {
	// No review configured → always notify (backward compatible)
	if (config.mode === 'none' || !config.mode) {
		return {
			shouldNotify: true,
			verdict: '(no review configured)',
			reason: 'Review not enabled, notifying unconditionally'
		};
	}

	// LLM review (direct API call)
	if (config.mode === 'llm') {
		return await llmReview(config, output, stderr, exitCode);
	}

	// Agent review (full DSH headless agent)
	if (config.mode === 'agent') {
		return await agentReview(config, output, stderr, exitCode, jobId, agentRunner);
	}

	return {
		shouldNotify: true,
		verdict: `unknown review mode: ${config.mode}`,
		reason: 'Unknown mode, defaulting to notify'
	};
}

/**
 * Perform LLM-based review (direct API call, no agent context).
 *
 * The LLM analyzes the output and returns a verdict.
 * Notification is handled by the plugin via the configured channel.
 */
async function llmReview(
	config: ReviewConfig,
	output: string,
	stderr: string,
	exitCode: number
): Promise<ReviewResult> {
	if (!config.endpoint) {
		return {
			shouldNotify: true,
			verdict: '(missing endpoint)',
			reason: 'LLM endpoint not configured, notifying unconditionally'
		};
	}

	// Build prompt with placeholders replaced
	const promptTemplate = config.prompt || DEFAULT_LLM_PROMPT;
	const combinedOutput = stderr ? `stderr:\n${stderr}\n\nstdout:\n${output}` : output;
	const prompt = promptTemplate
		.replace(/\{\{output\}\}/g, combinedOutput.slice(0, 8000))
		.replace(/\{\{exitCode\}\}/g, String(exitCode))
		.replace(/\{\{stderr\}\}/g, stderr);

	try {
		const response = await callLLM(
			config.endpoint,
			config.apiKey,
			config.model || 'deepseek-chat',
			prompt,
			config.timeoutMs || 30_000
		);

		const shouldNotify = determineNotify(config, response);
		const reason = shouldNotify
			? `LLM recommended notification: ${response.slice(0, 200)}`
			: `LLM determined no notification needed: ${response.slice(0, 200)}`;

		return { shouldNotify, verdict: response, reason };
	} catch (cause) {
		// LLM call failed → default to notifying (fail-closed)
		const errMsg = cause instanceof Error ? cause.message : String(cause);
		return {
			shouldNotify: true,
			verdict: `(review failed: ${errMsg})`,
			reason: `LLM review failed (${errMsg}), defaulting to notify`
		};
	}
}

/**
 * Perform agent-based review (full DSH headless agent with tools/memory).
 *
 * The agent has access to:
 * - All registered tools (shell, file ops, web search, etc.)
 * - Notification tools (wecom_send, dsh-notify, dsh-lark-bridge, etc.)
 * - Long-term memory and project context
 * - Skills and MCP servers
 * - The workspace directory
 *
 * The agent:
 * 1. Analyzes the command output
 * 2. Optionally investigates further using tools
 * 3. Decides whether notification is needed
 * 4. If needed, uses available notification tools directly
 *    (the agent chooses the channel and format)
 */
async function agentReview(
	config: ReviewConfig,
	output: string,
	stderr: string,
	exitCode: number,
	jobId: string,
	agentRunner?: AgentRunner
): Promise<ReviewResult> {
	if (!agentRunner) {
		return {
			shouldNotify: true,
			verdict: '(agent runner not available)',
			reason: 'Agent runner not injected, notifying unconditionally'
		};
	}

	// Build prompt with placeholders replaced
	const promptTemplate = config.prompt || DEFAULT_AGENT_PROMPT;
	const stderrSection = stderr ? `### 标准错误\n\`\`\`\n${stderr}\n\`\`\`` : '';

	// Add notification tools info if specified
	const notifyToolsHint = config.notifyTools && config.notifyTools.length > 0
		? `\n### 可用通知工具\n${config.notifyTools.map(t => `- \`${t}\``).join('\n')}\n`
		: '';

	const prompt = promptTemplate
		.replace(/\{\{output\}\}/g, output.slice(0, 10000))
		.replace(/\{\{exitCode\}\}/g, String(exitCode))
		.replace(/\{\{stderr\}\}/g, stderr)
		.replace(/\{\{stderrSection\}\}/g, stderrSection)
		.replace(/\{\{jobId\}\}/g, jobId)
		+ notifyToolsHint;

	try {
		const response = await agentRunner({
			prompt,
			cwd: config.agentCwd,
			profile: config.profile || 'headless',
			timeoutMs: config.agentTimeoutMs || 120_000
		});

		// Check if the agent already sent a notification
		// (heuristic: look for common notification confirmation patterns)
		const agentNotified = /已发送|已通知|已推送|notification sent|message sent/i.test(response);

		const shouldNotify = determineNotify(config, response);
		const reason = shouldNotify
			? `Agent recommended notification: ${response.slice(0, 200)}`
			: `Agent determined no notification needed: ${response.slice(0, 200)}`;

		return { shouldNotify, verdict: response, reason, agentNotified };
	} catch (cause) {
		// Agent call failed → default to notifying (fail-closed)
		const errMsg = cause instanceof Error ? cause.message : String(cause);
		return {
			shouldNotify: true,
			verdict: `(agent review failed: ${errMsg})`,
			reason: `Agent review failed (${errMsg}), defaulting to notify`
		};
	}
}

/**
 * Call an OpenAI-compatible chat completions endpoint.
 */
async function callLLM(
	endpoint: string,
	apiKey: string | undefined,
	model: string,
	prompt: string,
	timeoutMs: number
): Promise<string> {
	const headers: Record<string, string> = {
		'Content-Type': 'application/json'
	};
	if (apiKey) {
		headers['Authorization'] = `Bearer ${apiKey}`;
	}

	const body = JSON.stringify({
		model,
		messages: [
			{ role: 'system', content: '你是一个运维监控助手，负责分析脚本输出并判断是否需要通知用户。回复要简洁。' },
			{ role: 'user', content: prompt }
		],
		temperature: 0.1,
		max_tokens: 500
	});

	const response = await postJson(endpoint, body, headers, timeoutMs);
	if (response.status < 200 || response.status >= 300) {
		throw new Error(`LLM API returned HTTP ${response.status}: ${response.text.slice(0, 200)}`);
	}

	// Parse OpenAI-compatible response
	try {
		const parsed = JSON.parse(response.text);
		if (parsed.choices?.[0]?.message?.content) {
			return parsed.choices[0].message.content.trim();
		}
		if (parsed.result) return String(parsed.result).trim();
		if (parsed.text) return String(parsed.text).trim();
		return response.text.trim();
	} catch {
		return response.text.trim();
	}
}

/**
 * Determine whether to notify based on review response and config.
 */
function determineNotify(config: ReviewConfig, response: string): boolean {
	const notifyWhen = config.notifyWhen || 'keyword';

	switch (notifyWhen) {
		case 'always':
			return true;
		case 'never':
			return false;
		case 'keyword':
		default: {
			const keywords = config.notifyKeywords || ['NOTIFY', 'ERROR', 'FAILED', 'CRITICAL', 'WARNING'];
			const upperResponse = response.toUpperCase();
			return keywords.some(kw => upperResponse.includes(kw.toUpperCase()));
		}
	}
}
