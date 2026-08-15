/**
 * dsh-scheduler engine tests: fake clock, fake command runner, local webhook
 * sink. No dsh runtime required.
 *
 * Run: node --import tsx test/scheduler.test.mjs
 */
import http from 'node:http';
import assert from 'node:assert/strict';
import { SchedulerEngine } from '../lib/scheduler.js';

const START = 1_700_000_000_000; // 2023-11-14T22:13:20.000Z

/** Next fire time for a "every N ms" cron from a given start (strictly after). */
function nextBoundary(startMs, periodMs) {
	return startMs + periodMs - (startMs % periodMs) + (startMs % periodMs === 0 ? periodMs : 0);
}

/** Fake timer: never schedules; tests drive `engine.tick()` manually. */
function fakeTimer() {
	return () => {};
}

let currentMs = START;

const received = [];
const server = http.createServer((req, res) => {
	let body = '';
	req.on('data', (c) => (body += c));
	req.on('end', () => {
		received.push({ url: req.url, body: body === '' ? null : JSON.parse(body) });
		res.writeHead(200, { Connection: 'close' });
		res.end('ok');
	});
});

function makeEngine(jobs, runner) {
	return new SchedulerEngine({
		jobs,
		now: () => currentMs,
		timer: fakeTimer,
		deliver: async (channel, message) => {
			const res = await fetch(`http://127.0.0.1:${server.address().port}/deliver`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ channel: channel.type, message })
			});
			if (!res.ok) throw new Error(`sink HTTP ${res.status}`);
		},
		runCommand: runner,
		resultMaxChars: 200
	});
}

/** Wait for in-flight async executions (fire() resolves in microtasks). */
async function settle() {
	await new Promise((r) => setTimeout(r, 250));
}

let scenario = 0;
async function check(label, condition, detail) {
	scenario += 1;
	assert.ok(condition, `${label}${detail !== undefined ? `\n  detail: ${detail}` : ''}`);
}

async function run() {
	await new Promise((r) => server.listen(0, '127.0.0.1', r));
	const base = `http://127.0.0.1:${server.address().port}`;

	// --- 1. once job fires exactly once at its timestamp ---
	{
		const onceAt = currentMs + 5000;
		const engine = makeEngine(
			[
				{
					id: 'once-job',
					at: new Date(onceAt).toISOString(),
					task: { type: 'webhook', url: `${base}/once`, payload: { hello: 'world' } }
				}
			],
			async () => ({ stdout: '', stderr: '', code: 0 })
		);
		engine.start();
		engine.tick(); // before due -> nothing
		await settle();
		await check('once job must not fire before its timestamp', received.length === 0);
		currentMs = onceAt;
		engine.tick();
		await settle();
		await check('once job fires at its timestamp', received.length === 1, engine.status());
		await check('once payload carries job id', received[0].body.job === 'once-job' && received[0].body.hello === 'world');
		engine.tick(); // after done -> no second fire
		await settle();
		await check('once job must not re-fire', received.length === 1, engine.status());
		engine.stop();
	}

	// --- 2. cron job fires on the next boundary, once per window ---
	{
		received.length = 0;
		currentMs = START + 123_000; // not on a boundary
		const boundary = nextBoundary(currentMs, 300_000); // */5 minutes
		const engine = makeEngine(
			[{ id: 'cron-job', cron: '*/5 * * * *', task: { type: 'webhook', url: `${base}/cron` } }],
			async () => ({ stdout: '', stderr: '', code: 0 })
		);
		engine.start();
		engine.tick();
		await settle();
		await check('cron job not due before boundary', received.length === 0, engine.status());
		currentMs = boundary;
		engine.tick();
		await settle();
		await check('cron job fires at the boundary', received.length === 1, engine.status());
		currentMs = boundary + 20_000; // still inside the same window
		engine.tick();
		await settle();
		await check('cron job must not re-fire inside the same window', received.length === 1, engine.status());
		engine.stop();
	}

	// --- 3. command job runs the command and delivers result to a channel ---
	{
		received.length = 0;
		currentMs = START + 400_000; // 22:20:00, boundary-aligned
		let ran = '';
		const engine = makeEngine(
			[
				{
					id: 'cmd-job',
					cron: '* * * * *',
					task: {
						type: 'command',
						command: 'echo hello',
						channel: { type: 'generic', url: `${base}/cmd-deliver` }
					}
				}
			],
			async (cmd) => {
				ran = cmd;
				return { stdout: 'hello from command', stderr: '', code: 0 };
			}
		);
		engine.start();
		currentMs = nextBoundary(currentMs, 60_000);
		engine.tick();
		await settle();
		await check('command job runs the command', ran === 'echo hello', engine.status());
		const delivery = received.find((r) => r.url === '/deliver');
		await check('command result is delivered to the channel', delivery !== undefined, JSON.stringify(received));
		await check('delivery carries job title', delivery.body.message.title === '[dsh-scheduler] cmd-job');
		await check('delivery carries command output', /hello from command/.test(delivery.body.message.content));
		await check('status lists the job', /cmd-job/.test(engine.status()));
		engine.stop();
	}

	// --- 4. failing command is isolated: status shows error, engine survives ---
	{
		received.length = 0;
		currentMs = START + 460_000;
		const engine = makeEngine(
			[{ id: 'bad-job', cron: '* * * * *', task: { type: 'command', command: 'boom' } }],
			async () => {
				throw new Error('command not found');
			}
		);
		engine.start();
		currentMs = nextBoundary(currentMs, 60_000);
		engine.tick();
		await settle();
		const status = engine.status();
		await check('failing job reported', /bad-job/.test(status) && /失败/.test(status), status);
		engine.stop();
	}

	// --- 5. config errors are reported, not thrown ---
	{
		const engine = makeEngine(
			[{ id: 'bad-cron', cron: 'not a cron', task: { type: 'webhook', url: `${base}/x` } }],
			async () => ({ stdout: '', stderr: '', code: 0 })
		);
		await check('config error reported', /配置错误/.test(engine.status()), engine.status());
	}

	server.closeAllConnections();
	server.close();
	console.log(`PASS ${scenario} engine scenarios`);
	process.exit(0);
}

run().catch((err) => {
	console.error('FAIL', err);
	server.closeAllConnections();
	server.close();
	process.exit(1);
});
