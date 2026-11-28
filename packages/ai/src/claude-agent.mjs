// The in-app agent's process (ADR 0006): starts the configured `claude` program with arguments the server built, feeds the prompt on stdin, hands each
// stdout line to the caller, and stops the whole process tree on cancel or timeout. No filesystem or network access of its own: the server decides the
// arguments, the working folder and the environment (apps/server/src/agent-runner.mjs).
import { spawn } from 'node:child_process';

/** Kill a child and everything it started (sub-agents, the style checker). @param {import('node:child_process').ChildProcess} child */
function killTree(child) {
  if (child.exitCode !== null || child.pid === undefined) return;
  if (process.platform === 'win32') {
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', () => {});
  } else {
    child.kill('SIGTERM');
    setTimeout(() => child.kill('SIGKILL'), 3000).unref();
  }
}

/**
 * Run the agent once. Resolves with null when the program exits 0, else a short reason ('stopped' on cancel). Never throws.
 * A `cli` ending .js/.cjs/.mjs runs under this node (the CLI's own cli.js, or a test's fake).
 * @param {{ cli: string, args: string[], cwd: string, env: Record<string, string>, prompt: string, onLine: (line: string) => void, signal?: AbortSignal,
 *   timeoutMs: number, spawnFn?: typeof spawn }} p
 * @returns {Promise<string | null>}
 */
export function runClaudeAgent({ cli, args, cwd, env, prompt, onLine, signal, timeoutMs, spawnFn = spawn }) {
  return new Promise((resolve) => {
    const viaNode = /\.(c?js|mjs)$/i.test(cli);
    /** @type {import('node:child_process').ChildProcess} */
    let child;
    try {
      child = viaNode
        ? spawnFn(process.execPath, [cli, ...args], { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
        : spawnFn(cli, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    } catch {
      resolve('the Claude CLI could not be started');
      return;
    }
    let pending = '';
    let stderr = '';
    let settled = false;
    const finish = (/** @type {string | null} */ v) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      resolve(v);
    };
    const onAbort = () => {
      killTree(child);
      finish('stopped');
    };
    const timer = setTimeout(() => {
      killTree(child);
      finish('the run took too long and was stopped');
    }, timeoutMs);
    if (signal?.aborted) {
      onAbort();
      return;
    }
    signal?.addEventListener('abort', onAbort, { once: true });
    child.on('error', () => finish('the Claude CLI could not be started'));
    child.stdout?.on('data', (chunk) => {
      pending += chunk.toString('utf8');
      let nl;
      while ((nl = pending.indexOf('\n')) !== -1) {
        const line = pending.slice(0, nl).trim();
        pending = pending.slice(nl + 1);
        if (line !== '') onLine(line);
      }
    });
    child.stderr?.on('data', (chunk) => {
      if (stderr.length < 4000) stderr += chunk.toString('utf8');
    });
    child.on('close', (code) => {
      if (pending.trim() !== '') onLine(pending.trim());
      finish(code === 0 ? null : `the Claude CLI stopped (exit ${code})${stderr.trim() ? `: ${stderr.trim().slice(0, 300)}` : ''}`);
    });
    child.stdin?.on('error', () => {});
    child.stdin?.end(prompt);
  });
}
