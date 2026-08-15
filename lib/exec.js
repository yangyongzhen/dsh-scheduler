/**
 * Shell command execution with a hard timeout and bounded capture.
 *
 * Kept separate from the scheduling engine so tests can inject a fake runner.
 *
 * @module dsh-scheduler/exec
 */
import { exec } from 'node:child_process';
/** Default ceiling for captured command output (keeps memory bounded). */
const MAX_OUTPUT_BYTES = 1 << 20; // 1 MiB
/**
 * Run `command` through the platform shell (cmd on Windows, /bin/sh on POSIX).
 * Resolves with captured output; rejects with a readable error when the
 * process fails to start, times out, or exits non-zero.
 */
export async function runShell(command, cwd, timeoutMs = 120_000) {
    return new Promise((resolve, reject) => {
        exec(command, { cwd, timeout: timeoutMs, maxBuffer: MAX_OUTPUT_BYTES, windowsHide: true }, (error, stdout, stderr) => {
            if (error !== null) {
                // exec reports non-zero exits as errors; surface code + stderr.
                const code = typeof error.code === 'number' ? error.code : -1;
                reject(new Error(`exit ${code}: ${stderr.trim().slice(0, 2000) || stdout.trim().slice(0, 2000)}`));
                return;
            }
            resolve({ stdout: stdout.trim(), stderr: stderr.trim(), code: 0 });
        });
    });
}
