import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const ROOT_DIR = process.cwd();

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

const ALL_APPS = [
  { key: 'master', name: 'Master Portal', port: Number(process.env.MASTER_PORT || 3000), dir: path.join(ROOT_DIR, 'apps', 'master', 'out') },
  { key: 'admin', name: 'Brand Admin Portal', port: Number(process.env.ADMIN_PORT || 3001), dir: path.join(ROOT_DIR, 'apps', 'admin', 'out') },
  { key: 'shop', name: 'Shop Manager Portal', port: Number(process.env.SHOP_PORT || 3002), dir: path.join(ROOT_DIR, 'apps', 'shop', 'out') },
];

const appFlag = process.argv.find((arg) => arg.startsWith('--app='))?.split('=')[1]?.toLowerCase();
const APPS = appFlag ? ALL_APPS.filter((a) => a.key === appFlag) : ALL_APPS;
if (APPS.length === 0) {
  console.error(`Unknown --app=${appFlag}. Expected one of: master, admin, shop.`);
  process.exit(1);
}

function resolveStaticFile(outDir, reqUrl) {
  let cleanPath = '/';
  try {
    cleanPath = decodeURIComponent((reqUrl || '/').split('?')[0]);
  } catch {
    cleanPath = '/';
  }

  // Prevent directory traversal outside outDir
  const normalized = path.posix.normalize(cleanPath).replace(/^(\.\.[/\\])+/, '');
  const rel = normalized.replace(/^\/+/, '');
  const candidate = path.join(outDir, rel);

  const candidates = [];
  if (rel === '') {
    candidates.push(path.join(outDir, 'index.html'));
  } else {
    candidates.push(candidate);
    candidates.push(path.join(candidate, 'index.html'));
    candidates.push(`${candidate}.html`);
  }

  // Dynamic route SPA fallbacks for runtime slugs/IDs
  if (/^login\/[^/]+\/?$/.test(rel) && !rel.startsWith('login/_placeholder')) {
    candidates.push(path.join(outDir, 'login', '_placeholder', 'index.html'));
  }
  if (/^admin\/shops\/[^/]+\/?$/.test(rel) && !rel.startsWith('admin/shops/detail')) {
    candidates.push(path.join(outDir, 'admin', 'shops', 'detail', 'index.html'));
  }
  if (/^master\/brands\/[^/]+\/theme\/?$/.test(rel)) {
    candidates.push(path.join(outDir, 'master', 'brands', 'theme', 'index.html'));
  }
  if (/^master\/brands\/[^/]+\/?$/.test(rel) && !rel.startsWith('master/brands/detail')) {
    candidates.push(path.join(outDir, 'master', 'brands', 'detail', 'index.html'));
  }

  for (const file of candidates) {
    if (!file.startsWith(outDir)) continue;
    try {
      const stat = fs.statSync(file);
      if (stat.isFile()) {
        return { file, status: 200 };
      }
    } catch {
      // ignore missing path
    }
  }

  const notFound = path.join(outDir, '404.html');
  if (fs.existsSync(notFound)) {
    return { file: notFound, status: 404 };
  }
  return null;
}

for (const app of APPS) {
  if (!fs.existsSync(app.dir)) {
    console.error(`[${app.name}] Missing build directory: ${app.dir}. Run "npm run build:seq" first.`);
    process.exit(1);
  }
}

const servers = APPS.map((app) => {
  const server = http.createServer((req, res) => {
    const resolved = resolveStaticFile(app.dir, req.url || '/');
    if (!resolved) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }

    const ext = path.extname(resolved.file).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const isImmutable = resolved.file.includes(`${path.sep}_next${path.sep}static${path.sep}`);

    res.writeHead(resolved.status, {
      'Content-Type': contentType,
      'Cache-Control': isImmutable ? 'public, max-age=31536000, immutable' : 'no-cache',
    });

    fs.createReadStream(resolved.file).pipe(res);
  });

  server.listen(app.port, () => {
    console.log(`✓ ${app.name} running at http://localhost:${app.port}`);
  });
  return server;
});

function shutdown() {
  for (const s of servers) {
    s.close();
  }
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
