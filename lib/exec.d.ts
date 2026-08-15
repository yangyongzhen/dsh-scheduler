export interface ExecResult {
    /** Trimmed stdout; clipped to the capture bound. */
    stdout: string;
    /** Trimmed stderr; clipped to the capture bound. */
    stderr: string;
    /** Process exit code; 0 means success. */
    code: number;
}
/**
 * Run `command` through the platform shell (cmd on Windows, /bin/sh on POSIX).
 * Resolves with captured output; rejects with a readable error when the
 * process fails to start, times out, or exits non-zero.
 */
export declare function runShell(command: string, cwd: string | undefined, timeoutMs?: number): Promise<ExecResult>;
export type CommandRunner = (command: string, cwd: string | undefined) => Promise<ExecResult>;
