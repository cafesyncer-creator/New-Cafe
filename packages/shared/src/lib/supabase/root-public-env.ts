import fs from 'node:fs';
import path from 'node:path';

function parseEnvFile(filePath: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!fs.existsSync(filePath)) return result;

  const content = fs.readFileSync(filePath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (key) {
      result[key] = val;
    }
  }
  return result;
}

/**
 * Loads ONLY public (`NEXT_PUBLIC_*`) environment variables across the monorepo
 * root and the target app directory so `next dev` and `next build` work cleanly
 * even when credentials are placed in the root `.env.production` or `.env.local`.
 */
export function loadMonorepoPublicEnv(appDir: string): Record<string, string> {
  const rootDir = path.resolve(appDir, '..', '..');
  const candidateFiles = [
    path.join(rootDir, '.env'),
    path.join(rootDir, '.env.production'),
    path.join(appDir, '.env'),
    path.join(appDir, '.env.production'),
    path.join(rootDir, '.env.local'),
    path.join(appDir, '.env.local'),
  ];

  const publicEnv: Record<string, string> = {};

  for (const file of candidateFiles) {
    const parsed = parseEnvFile(file);
    for (const [key, val] of Object.entries(parsed)) {
      if (key.startsWith('NEXT_PUBLIC_') && val !== '') {
        publicEnv[key] = val;
        if (!process.env[key]) {
          process.env[key] = val;
        }
      }
    }
  }

  // Respect explicit process.env overrides if already set cleanly
  for (const [key, val] of Object.entries(process.env)) {
    if (key.startsWith('NEXT_PUBLIC_') && typeof val === 'string' && val !== '') {
      publicEnv[key] = val;
    }
  }

  return publicEnv;
}
