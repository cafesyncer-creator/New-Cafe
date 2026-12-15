import { spawnSync } from 'node:child_process';
import path from 'node:path';

const ROOT_DIR = process.cwd();
const nextBin = path.join(ROOT_DIR, 'node_modules', 'next', 'dist', 'bin', 'next');
const useWebpack = process.argv.includes('--webpack');

const APPS = ['master', 'admin', 'shop'];

for (const app of APPS) {
  const appDir = path.join(ROOT_DIR, 'apps', app);
  console.log(`\n=== Building ${app} (${useWebpack ? 'webpack' : 'turbopack'}) ===`);
  const args = [nextBin, 'build', ...(useWebpack ? ['--webpack'] : [])];
  const res = spawnSync(process.execPath, args, {
    cwd: appDir,
    stdio: 'inherit',
    env: {
      ...process.env,
      TOKIO_WORKER_THREADS: process.env.TOKIO_WORKER_THREADS || '2',
      RAYON_NUM_THREADS: process.env.RAYON_NUM_THREADS || '2',
      UV_THREADPOOL_SIZE: process.env.UV_THREADPOOL_SIZE || '2',
      NODE_OPTIONS: process.env.NODE_OPTIONS || '--max-old-space-size=1536',
    },
  });

  if (res.status !== 0) {
    console.error(`Build failed for apps/${app} with exit code ${res.status}`);
    process.exit(res.status || 1);
  }
}

console.log('\n✓ All 3 panels (master, admin, shop) built cleanly into apps/*/out/');
