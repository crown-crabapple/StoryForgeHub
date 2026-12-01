// --open: show the running app in the user's browser with the system's own opener. No network, no dependency: the URL is the loopback address of this process.
// --app: show it in its own Edge or Chrome app window (no tabs, no address bar) and let the caller watch that window's process.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { pathExists, userConfigDir } from '@storyforge/store';

/**
 * The command that opens `url` on `platform`. STORYFORGE_OPENER replaces it: a program that takes the URL as its last argument, or a JSON array [program, ...arguments]
 * (the URL is added at the end). That is how the tests observe the call without starting a browser.
 * @param {string} url
 * @param {{ platform?: string, env?: Record<string, string | undefined> }} [o]
 * @returns {{ command: string, args: string[] }}
 */
export function openerCommand(url, { platform = process.platform, env = process.env } = {}) {
  if (env.STORYFORGE_OPENER) {
    if (env.STORYFORGE_OPENER.startsWith('[')) {
      try {
        const [command, ...args] = JSON.parse(env.STORYFORGE_OPENER);
        if (typeof command === 'string') return { command, args: [...args.map(String), url] };
      } catch {
        /* not JSON: use it as a program name */
      }
    }
    return { command: env.STORYFORGE_OPENER, args: [url] };
  }
  if (platform === 'win32') return { command: 'rundll32', args: ['url.dll,FileProtocolHandler', url] };
  if (platform === 'darwin') return { command: 'open', args: [url] };
  return { command: 'xdg-open', args: [url] };
}

/**
 * Start the opener and do not wait for it. Resolves true when it was started, false (never throws) when there is no opener: the caller prints the address anyway.
 * @param {string} url
 * @param {Parameters<typeof openerCommand>[1]} [o]
 * @returns {Promise<boolean>}
 */
export function openBrowser(url, o) {
  const { command, args } = openerCommand(url, o);
  return new Promise((resolve) => {
    try {
      const child = spawn(command, args, { stdio: 'ignore', detached: true, windowsHide: true });
      child.once('error', () => resolve(false));
      child.once('spawn', () => {
        child.unref();
        resolve(true);
      });
    } catch {
      resolve(false);
    }
  });
}

const LINUX_BROWSERS = ['microsoft-edge', 'google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'];
const MAC_BROWSERS = ['/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium'];

/**
 * The Edge or Chrome program that can show the app in its own window, or null. STORYFORGE_APP_BROWSER (an absolute path to a program) comes first: that is the test hook.
 * Then, per platform: Edge before Chrome. On Linux the PATH entries are checked here, no `which` is started.
 * @param {{ platform?: string, env?: Record<string, string | undefined>, exists?: (file: string) => boolean | Promise<boolean> }} [o]
 * @returns {Promise<string | null>}
 */
export async function appBrowserPath({ platform = process.platform, env = process.env, exists = pathExists } = {}) {
  if (env.STORYFORGE_APP_BROWSER) return env.STORYFORGE_APP_BROWSER;
  /** @type {string[]} */
  let candidates = [];
  if (platform === 'win32') {
    const w = path.win32;
    const x86 = env['ProgramFiles(x86)'];
    const pf = env.ProgramFiles;
    const local = env.LOCALAPPDATA;
    const edge = w.join('Microsoft', 'Edge', 'Application', 'msedge.exe');
    const chrome = w.join('Google', 'Chrome', 'Application', 'chrome.exe');
    if (x86) candidates.push(w.join(x86, edge));
    if (pf) candidates.push(w.join(pf, edge));
    if (pf) candidates.push(w.join(pf, chrome));
    if (x86) candidates.push(w.join(x86, chrome));
    if (local) candidates.push(w.join(local, chrome));
  } else if (platform === 'darwin') {
    candidates = MAC_BROWSERS;
  } else {
    const dirs = (env.PATH ?? '').split(':').filter(Boolean);
    for (const name of LINUX_BROWSERS) for (const dir of dirs) candidates.push(path.posix.join(dir, name));
  }
  for (const c of candidates) if (await exists(c)) return c;
  return null;
}

/**
 * The arguments that make a Chromium browser show `url` as an app window, with a profile of its own per port so two StoryForge servers never share one browser process.
 * @param {string} url
 * @param {number} port
 * @param {{ configDir?: string }} [o]
 * @returns {string[]}
 */
export function appWindowArgs(url, port, { configDir = userConfigDir() } = {}) {
  return [`--app=${url}`, `--user-data-dir=${path.join(configDir, 'app-window', String(port))}`, '--no-first-run', '--no-default-browser-check', '--window-size=1400,900'];
}

/**
 * The program and arguments for the app window, or null when no browser is found. STORYFORGE_APP_BROWSER may also be a JSON array [program, ...arguments] (our arguments
 * follow them), like STORYFORGE_OPENER: that is how the tests use a Node script as the fake browser, which Windows cannot start by its path alone.
 * @param {string} url
 * @param {number} port
 * @param {Parameters<typeof appBrowserPath>[0] & { configDir?: string }} [o]
 * @returns {Promise<{ command: string, args: string[] } | null>}
 */
export async function appWindowCommand(url, port, o = {}) {
  const env = o.env ?? process.env;
  const own = appWindowArgs(url, port, o.configDir === undefined ? undefined : { configDir: o.configDir });
  if (env.STORYFORGE_APP_BROWSER?.startsWith('[')) {
    try {
      const [command, ...args] = JSON.parse(env.STORYFORGE_APP_BROWSER);
      if (typeof command === 'string') return { command, args: [...args.map(String), ...own] };
    } catch {
      /* not JSON: use it as a program path */
    }
  }
  const command = await appBrowserPath(o);
  return command ? { command, args: own } : null;
}

/**
 * Start the app window and keep the process: the caller watches it. No shell, not detached, not unref'd. Resolves the child once it started, null (never throws) when there
 * is no browser or it could not be started.
 * @param {string} url
 * @param {number} port
 * @param {Parameters<typeof appWindowCommand>[2]} [o]
 * @returns {Promise<import('node:child_process').ChildProcess | null>}
 */
export async function openAppWindow(url, port, o) {
  const cmd = await appWindowCommand(url, port, o);
  if (!cmd) return null;
  return new Promise((resolve) => {
    try {
      const child = spawn(cmd.command, cmd.args, { stdio: 'ignore', windowsHide: false });
      child.once('error', () => resolve(null));
      child.once('spawn', () => resolve(child));
    } catch {
      resolve(null);
    }
  });
}
