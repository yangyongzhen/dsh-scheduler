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
/**
 * POST `body` to `url` with node:http/https and `Connection: close`.
 * Resolves with the status and body; rejects on network error or timeout.
 */
export declare function postJson(url: string, body: string, headers?: Record<string, string>, timeoutMs?: number): Promise<PostResponse>;
/** DingTalk signed-mode query suffix (timestamp + hmac-sha256 signature). */
export declare function dingtalkSignature(secret: string): string;
/**
 * Deliver one notification to one channel. Resolves when the HTTP request
 * completes; rejects with a readable error when the endpoint fails.
 */
export declare function sendNotification(channel: NotifyChannel, message: Notification): Promise<void>;
export type Deliverer = (channel: NotifyChannel, message: Notification) => Promise<void>;
