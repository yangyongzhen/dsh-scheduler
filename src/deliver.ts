/**
 * Delivery channels for scheduled-task results.
 *
 * Same payload shapes as dsh-notify so one config style works across the
 * ecosystem: ServerChan / DingTalk (with optional signed mode) / Feishu /
 * generic JSON webhook.
 *
 * Every request sends `Connection: close` (via node:http/https, not fetch) so
 * no keep-alive socket can hold the event loop open in one-shot (headless)
 * runs after the plugin tree is disposed.
 *
 * @module dsh-scheduler/deliver
 */
import { createHmac } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';

/** One configured delivery channel. */
export interface NotifyChannel {
	/** Channel flavor; selects the payload shape. */
	type: 'serverchan' | 'dingtalk' | 'feishu' | 'generic';
	/** Webhook endpoint. */
	url: string;
	/** DingTalk signed-mode secret; ignored by other channels. */
	secret?: string;
}

/** A notification message (title + markdown-ish content). */
export interface Notification {
	title: string;
	content: string;
}

/** Response of one HTTP POST. */
export interface PostResponse {
	status: number;
	text: string;
}

function clip(text: string, maxChars: number): string {
	if (text.length <= maxChars) return text;
	return `${text.slice(0, maxChars)}…`;
}

/**
 * POST `body` to `url` with node:http/https and `Connection: close`.
 * Resolves with the status and body; rejects on network error or timeout.
 */
export function postJson(
	url: string,
	body: string,
	headers: Record<string, string> = {},
	timeoutMs = 10_000
): Promise<PostResponse> {
	return new Promise((resolve, reject) => {
		let parsed: URL;
		try {
			parsed = new URL(url);
		} catch {
			reject(new Error(`无效的 URL: ${url}`));
			return;
		}
		const isHttps = parsed.protocol === 'https:';
		const requester = isHttps ? httpsRequest : httpRequest;
		const req = requester(
			{
				hostname: parsed.hostname,
				port: parsed.port !== '' ? Number(parsed.port) : isHttps ? 443 : 80,
				path: `${parsed.pathname}${parsed.search}`,
				method: 'POST',
				headers: {
					...headers,
					Connection: 'close',
					'Content-Type': headers['Content-Type'] ?? 'application/json',
					'Content-Length': Buffer.byteLength(body)
				}
			},
			(res) => {
				let data = '';
				res.on('data', (chunk: Buffer) => {
					data += chunk.toString();
				});
				res.on('end', () => resolve({ status: res.statusCode ?? 0, text: data }));
			}
		);
		req.setTimeout(timeoutMs, () => {
			req.destroy(new Error(`请求超时（${timeoutMs}ms）`));
		});
		req.on('error', reject);
		req.write(body);
		req.end();
	});
}

/** DingTalk signed-mode query suffix (timestamp + hmac-sha256 signature). */
export function dingtalkSignature(secret: string): string {
	const timestamp = Date.now();
	const hmac = createHmac('sha256', secret).update(`${timestamp}\n${secret}`).digest('base64');
	const sign = encodeURIComponent(hmac);
	return `&timestamp=${timestamp}&sign=${sign}`;
}

/**
 * Deliver one notification to one channel. Resolves when the HTTP request
 * completes; rejects with a readable error when the endpoint fails.
 */
export async function sendNotification(channel: NotifyChannel, message: Notification): Promise<void> {
	let url = channel.url;
	let body: string;
	let headers: Record<string, string> = { 'Content-Type': 'application/json' };
	switch (channel.type) {
		case 'serverchan': {
			const form = new URLSearchParams({ title: message.title, desp: message.content });
			body = form.toString();
			headers = { 'Content-Type': 'application/x-www-form-urlencoded' };
			break;
		}
		case 'dingtalk': {
			if (channel.secret !== undefined) {
				url = `${channel.url}${channel.url.includes('?') ? '&' : '?'}${dingtalkSignature(channel.secret).slice(1)}`;
			}
			body = JSON.stringify({ msgtype: 'text', text: { content: `${message.title}\n${message.content}` } });
			break;
		}
		case 'feishu': {
			body = JSON.stringify({ msg_type: 'text', content: { text: `${message.title}\n${message.content}` } });
			break;
		}
		default: {
			body = JSON.stringify({ title: message.title, content: message.content, timestamp: new Date().toISOString() });
			break;
		}
	}
	const response = await postJson(url, body, headers);
	if (response.status < 200 || response.status >= 300) {
		throw new Error(`${channel.type} HTTP ${response.status}: ${clip(response.text, 200)}`);
	}
}

export type Deliverer = (channel: NotifyChannel, message: Notification) => Promise<void>;
