/**
 * Inicia a API de frases. Variáveis (veja .env.example):
 *   PORT, HOST, DATABASE_FILE, ADMIN_KEY, CORS_ORIGINS, RATE_LIMIT, TRUST_PROXY, SERVE_STATIC
 */
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// O módulo node:sqlite ainda é marcado como experimental no Node 22: esconde só esse aviso.
const emitWarning = process.emitWarning;
process.emitWarning = (warning, ...args) => (String(warning).includes('SQLite') ? undefined : emitWarning.call(process, warning, ...args));

const { loadEnvFile } = await import('./http.js');
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
await loadEnvFile(resolve(root, '.env'));

const { createQuoteStore } = await import('./quotes.js');
const { createQuotesServer } = await import('./app.js');
const { SEED } = await import('./seed-data.js');

const port = Number(process.env.PORT || 3006);
const host = process.env.HOST || '127.0.0.1';
const dbFile = resolve(root, process.env.DATABASE_FILE || 'data/quotes.db');
const adminKey = (process.env.ADMIN_KEY ?? '').trim();
const dist = resolve(root, 'dist');
const staticDir = process.env.SERVE_STATIC !== 'false' && existsSync(dist) ? dist : null;
const corsOrigins = (process.env.CORS_ORIGINS ?? '*').split(',').map((s) => s.trim()).filter(Boolean);

if (adminKey && adminKey.length < 16) {
  console.error('ADMIN_KEY precisa ter pelo menos 16 caracteres. Gere uma com: node -e "console.log(crypto.randomBytes(24).toString(\'base64url\'))"');
  process.exit(1);
}

const store = createQuoteStore(dbFile);
const seeded = store.seed(SEED);
const server = createQuotesServer({
  store,
  adminKey,
  staticDir,
  corsOrigins,
  trustProxy: process.env.TRUST_PROXY === 'true',
  rateLimit: { limit: Number(process.env.RATE_LIMIT || 120), windowMs: 60_000 },
});

server.listen(port, host, () => {
  const base = `http://${host === '0.0.0.0' ? 'localhost' : host}:${port}`;
  console.log(`API de frases em ${base}/api (${store.count()} frases${seeded ? `, ${seeded} iniciais inseridas agora` : ''})`);
  if (!adminKey) console.log('ADMIN_KEY não definida: a API está só de leitura.');
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () =>
    server.close(() => {
      store.close();
      process.exit(0);
    }),
  );
}
