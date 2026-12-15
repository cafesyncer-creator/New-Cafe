import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT_DIR = process.cwd();
const nextBin = path.join(ROOT_DIR, 'node_modules', 'next', 'dist', 'bin', 'next');

const APPS = [
  { name: 'master', port: '3000', tag: '[master:3000]' },
  { name: 'admin', port: '3001', tag: '[admin:3001]' },
  { name: 'shop', port: '3002', tag: '[shop:3002]' },
];

const SHARED_ENV = {
  ...process.env,
  TOKIO_WORKER_THREADS: process.env.TOKIO_WORKER_THREADS || '2',
  RAYON_NUM_THREADS: process.env.RAYON_NUM_THREADS || '2',
  UV_THREADPOOL_SIZE: process.env.UV_THREADPOOL_SIZE || '2',
  NODE_OPTIONS: process.env.NODE_OPTIONS || '--max-old-space-size=1024',
};

const children = [];
let shuttingDown = false;

function pipePrefixed(stream, prefix, target) {
  let buf = '';
  stream.on('data', (chunk) => {
    buf += chunk.toString();
    const lines = buf.split(/\r?\n/);
    buf = lines.pop() ?? '';
    for (const line of lines) {
      if (line.trim().length > 0) {
        target.write(`${prefix} ${line}\n`);
      }
    }
  });
  stream.on('end', () => {
    if (buf.trim().length > 0) {
      target.write(`${prefix} ${buf}\n`);
    }
  });
}

function startApp(app) {
  return new Promise((resolve) => {
    const appDir = path.join(ROOT_DIR, 'apps', app.name);
    // Remove oversized webpack pack caches if left from prior crashes
    const webpackCache = path.join(appDir, '.next', 'dev', 'cache', 'webpack');
    if (fs.existsSync(webpackCache)) {
      try {
        fs.rmSync(webpackCache, { recursive: true, force: true });
      } catch {}
    }

    const args = [nextBin, 'dev', '--port', app.port];
    const child = spawn(process.execPath, args, {
      cwd: appDir,
      env: SHARED_ENV,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    children.push(child);
    let settled = false;
    const done = () => {
      if (!settled) {
        settled = true;
        resolve(child);
      }
    };

    child.stdout.on('data', (d) => {
      if (d.toString().includes('Ready in')) done();
    });
    pipePrefixed(child.stdout, app.tag, process.stdout);
    pipePrefixed(child.stderr, app.tag, process.stderr);

    child.on('exit', (code) => {
      done();
      if (!shuttingDown && code !== 0 && code !== null) {
        console.error(`${app.tag} exited with code ${code}`);
      }
    });

    // Advance even if ready message took slightly longer
    setTimeout(done, 4000);
  });
}

function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (!child.killed) {
      try {
        child.kill('SIGTERM');
      } catch {}
    }
  }
  setTimeout(() => process.exit(0), 300);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

async function main() {
  for (const app of APPS) {
    if (shuttingDown) break;
    await startApp(app);
  }
}

main();
