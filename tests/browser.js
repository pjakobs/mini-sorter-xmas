// Shared by the browser tests: serves the project over http and runs a test page in headless
// Chrome. A test page writes {"ok": true, "result": ...} or {"ok": false, "error": ...} as JSON
// into <pre id="result">. Needs Chrome (or set CHROME_PATH) and an internet connection, because
// Three.js loads from a CDN.
import { createServer } from 'node:http';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CHROME = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].find(p => p && existsSync(p));
// A CHROME_PATH that doesn't exist is a mistake, not a reason to skip (CI sets it so the tests can't silently skip)
if (process.env.CHROME_PATH && CHROME !== process.env.CHROME_PATH) throw new Error('CHROME_PATH not found: ' + process.env.CHROME_PATH);
// Pass as the test's skip option
export const skip = CHROME ? false : 'Chrome not found; set CHROME_PATH to run the browser tests';

/** @type {Record<string, string>} */
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
/** @type {import('node:http').Server | undefined} */
let server;
let base = '', profile = '', runs = 0;

/** Serves the project on a free port, for the browser tests (without Chrome it does nothing) */
export const startServer = () => serve(0, false);
/** Serves the project on a fixed port, Chrome or not (npm run serve) @param {number} port */
export const serveOn = port => serve(port, true);

/** @param {number} port @param {boolean} always */
async function serve(port, always) {
  if (skip && !always) return;
  server = createServer(async (req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
    try {
      const body = await readFile(join(ROOT, path));
      res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'application/octet-stream' });
      res.end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  const s = server;
  await new Promise(r => s.listen(port, '127.0.0.1', () => r(undefined)));
  const addr = s.address();
  if (!addr || typeof addr === 'string') throw new Error('Test server has no port');
  base = `http://127.0.0.1:${addr.port}`;
  profile = await mkdtemp(join(tmpdir(), 'mini-sorter-chrome-'));
}

/** The address startServer serves on */
export const baseUrl = () => base;

export async function stopServer() {
  server?.close();
  if (profile) await rm(profile, { recursive: true, force: true });
}

/**
 * Loads path (e.g. 'tests/sim.html?scenario=flow') and resolves with the page's result.
 * The result is parsed JSON, so T is what the caller expects the page to report.
 * @template T
 * @param {string} path
 * @returns {Promise<T>}
 */
export function runPage(path) {
  const dir = `${profile}-${++runs}`;
  const args = [
    '--headless=new', `--user-data-dir=${dir}`, '--no-first-run', '--no-default-browser-check',
    '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--enable-logging=stderr', '--window-size=1280,800',
    '--virtual-time-budget=20000', '--dump-dom', `${base}/${path}`,
  ];
  return new Promise((resolve, reject) => {
    execFile(/** @type {string} skip is set when Chrome is missing */ (CHROME), args, { timeout: 90_000, maxBuffer: 16 * 1024 * 1024 }, async (err, stdout, stderr) => {
      await rm(dir, { recursive: true, force: true });
      const m = stdout.match(/<pre id="result">([\s\S]*?)<\/pre>/);
      const text = m && m[1].replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
      if (!text) {
        const console = stderr.split('\n').filter(l => l.includes('CONSOLE')).join('\n');
        return reject(new Error(`No result from ${path}${err ? ': ' + err.message : ''}\n${console}`));
      }
      const data = JSON.parse(text);
      if (!data.ok) return reject(new Error(`${path} threw:\n${data.error}`));
      resolve(data.result);
    });
  });
}

/**
 * Opens path in headless Chrome, lets it run for ms of (virtual) time and saves a PNG screenshot
 * @param {string} path e.g. 'index.html?go&seed=20261224'
 * @param {string} out where to save the PNG
 * @param {number} [ms]
 * @param {[number, number]} [size] window width and height
 * @returns {Promise<void>}
 */
export function screenshot(path, out, ms = 8000, size = [1440, 900]) {
  const dir = `${profile}-${++runs}`;
  const args = [
    '--headless=new', `--user-data-dir=${dir}`, '--no-first-run', '--no-default-browser-check',
    '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--hide-scrollbars', `--window-size=${size[0]},${size[1]}`,
    `--virtual-time-budget=${ms}`, `--screenshot=${out}`, `${base}/${path}`,
  ];
  return new Promise((resolve, reject) => {
    execFile(/** @type {string} */ (CHROME), args, { timeout: 120_000 }, async err => {
      await rm(dir, { recursive: true, force: true });
      if (err) reject(err); else resolve();
    });
  });
}
