/**
 * API de frases.
 *
 * Leitura (pública):
 *   GET  /api/quotes?q=&tag=&author=&lang=&page=&limit=&sort=
 *   GET  /api/quotes/random?tag=&author=&lang=&exclude=&format=text
 *   GET  /api/quotes/today?lang=&format=text
 *   GET  /api/quotes/random.svg | /api/quotes/today.svg | /api/quotes/:id/card.svg   (?theme=light|dark|terracota)
 *   GET  /api/quotes/:id
 *   GET  /api/tags · GET /api/authors · GET /api/openapi.json · GET /api/health
 *
 * Escrita (exige a chave ADMIN_KEY no cabeçalho X-Api-Key ou Authorization: Bearer):
 *   POST /api/quotes · PUT|PATCH|DELETE /api/quotes/:id
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import { THEMES, quoteCard } from './card.js';
import { HttpError, createHttpServer, createRouter, intParam, readJson, sendJson, sendText } from './http.js';
import { openApiSpec } from './openapi.js';
import { LANGUAGES } from './quotes.js';

const SVG_HEADERS = { 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'" };

function filtersFrom(query) {
  const lang = query.get('lang') || '';
  if (lang && !LANGUAGES.includes(lang)) {
    throw new HttpError(400, 'invalid_parameter', `"lang" deve ser um de: ${LANGUAGES.join(', ')}.`, { parameter: 'lang' });
  }
  const q = (query.get('q') ?? '').trim();
  if (q.length > 100) throw new HttpError(400, 'invalid_parameter', '"q" pode ter no máximo 100 caracteres.', { parameter: 'q' });
  return { q, tag: (query.get('tag') ?? '').trim(), author: (query.get('author') ?? '').trim(), language: lang };
}

function parseId(raw) {
  if (!/^\d{1,9}$/.test(raw)) throw new HttpError(400, 'invalid_id', 'O id deve ser um número inteiro.');
  return Number(raw);
}

function theme(query) {
  const t = query.get('theme') || 'light';
  if (!THEMES[t]) throw new HttpError(400, 'invalid_parameter', `"theme" deve ser um de: ${Object.keys(THEMES).join(', ')}.`, { parameter: 'theme' });
  return t;
}

const digest = (s) => createHash('sha256').update(String(s)).digest();

/** Compara a chave enviada com ADMIN_KEY em tempo constante. */
export function createAdminGuard(adminKey) {
  const expected = adminKey ? digest(adminKey) : null;
  return (req) => {
    if (!expected) throw new HttpError(403, 'writes_disabled', 'Escrita desativada: defina ADMIN_KEY no servidor para cadastrar frases.');
    const header = req.headers['x-api-key'] ?? String(req.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
    if (!header) throw new HttpError(401, 'missing_api_key', 'Envie a chave de administração no cabeçalho X-Api-Key.');
    if (!timingSafeEqual(digest(header), expected)) throw new HttpError(401, 'invalid_api_key', 'Chave de administração inválida.');
  };
}

export function createQuotesServer({ store, adminKey = '', staticDir = null, corsOrigins = ['*'], rateLimit, trustProxy = false, now }) {
  const requireAdmin = createAdminGuard(adminKey);

  function sendQuote(res, quote, query, cache) {
    if (!quote) throw new HttpError(404, 'no_quotes', 'Nenhuma frase encontrada com esses filtros.');
    if (query.get('format') === 'text') {
      return sendText(res, 200, `“${quote.text}” — ${quote.author}\n`, 'text/plain; charset=utf-8', { 'Cache-Control': cache });
    }
    return sendJson(res, 200, quote, { 'Cache-Control': cache });
  }

  const random = ({ query }) => {
    const exclude = query.get('exclude') ? parseId(query.get('exclude')) : undefined;
    return store.random(filtersFrom(query), { exclude });
  };

  const router = createRouter()
    .get('/api/health', ({ res }) => sendJson(res, 200, { status: 'ok', quotes: store.count() }))
    .get('/api/openapi.json', ({ res }) => sendJson(res, 200, openApiSpec, { 'Cache-Control': 'public, max-age=3600' }))
    .get('/api/quotes', ({ res, query }) => {
      const page = intParam(query, 'page', { min: 1, max: 10_000, fallback: 1 });
      const limit = intParam(query, 'limit', { min: 1, max: 50, fallback: 20 });
      const sort = query.get('sort') || 'recent';
      if (!['recent', 'oldest', 'author'].includes(sort)) throw new HttpError(400, 'invalid_parameter', '"sort" deve ser recent, oldest ou author.', { parameter: 'sort' });
      const result = store.list({ ...filtersFrom(query), page, limit, sort });
      sendJson(res, 200, result, { 'X-Total-Count': String(result.total) });
    })
    .post('/api/quotes', async ({ req, res }) => {
      requireAdmin(req);
      const quote = store.create(await readJson(req, { limit: 8 * 1024 }));
      sendJson(res, 201, quote, { Location: `/api/quotes/${quote.id}` });
    })
    .get('/api/quotes/random', (ctx) => sendQuote(ctx.res, random(ctx), ctx.query, 'no-store'))
    .get('/api/quotes/random.svg', (ctx) => {
      const quote = random(ctx);
      if (!quote) throw new HttpError(404, 'no_quotes', 'Nenhuma frase encontrada com esses filtros.');
      sendText(ctx.res, 200, quoteCard(quote, { theme: theme(ctx.query) }), 'image/svg+xml; charset=utf-8', { ...SVG_HEADERS, 'Cache-Control': 'no-store' });
    })
    .get('/api/quotes/today', ({ res, query }) => {
      const today = store.today(filtersFrom(query));
      if (!today) throw new HttpError(404, 'no_quotes', 'Nenhuma frase encontrada com esses filtros.');
      if (query.get('format') === 'text') return sendQuote(res, today.quote, query, 'public, max-age=900');
      return sendJson(res, 200, today, { 'Cache-Control': 'public, max-age=900' });
    })
    .get('/api/quotes/today.svg', ({ res, query }) => {
      const today = store.today(filtersFrom(query));
      if (!today) throw new HttpError(404, 'no_quotes', 'Nenhuma frase encontrada com esses filtros.');
      sendText(res, 200, quoteCard(today.quote, { theme: theme(query) }), 'image/svg+xml; charset=utf-8', { ...SVG_HEADERS, 'Cache-Control': 'public, max-age=900' });
    })
    .get('/api/quotes/:id/card.svg', ({ res, params, query }) => {
      const quote = store.get(parseId(params.id));
      if (!quote) throw new HttpError(404, 'quote_not_found', 'Frase não encontrada.');
      sendText(res, 200, quoteCard(quote, { theme: theme(query) }), 'image/svg+xml; charset=utf-8', { ...SVG_HEADERS, 'Cache-Control': 'public, max-age=300' });
    })
    .get('/api/quotes/:id', ({ res, params }) => {
      const quote = store.get(parseId(params.id));
      if (!quote) throw new HttpError(404, 'quote_not_found', 'Frase não encontrada.');
      sendJson(res, 200, quote);
    })
    .put('/api/quotes/:id', async ({ req, res, params }) => {
      requireAdmin(req);
      sendJson(res, 200, store.update(parseId(params.id), await readJson(req, { limit: 8 * 1024 })));
    })
    .patch('/api/quotes/:id', async ({ req, res, params }) => {
      requireAdmin(req);
      sendJson(res, 200, store.update(parseId(params.id), await readJson(req, { limit: 8 * 1024 }), { partial: true }));
    })
    .delete('/api/quotes/:id', ({ req, res, params }) => {
      requireAdmin(req);
      if (!store.remove(parseId(params.id))) throw new HttpError(404, 'quote_not_found', 'Frase não encontrada.');
      sendJson(res, 204);
    })
    .get('/api/tags', ({ res }) => sendJson(res, 200, { tags: store.tags() }))
    .get('/api/authors', ({ res }) => sendJson(res, 200, { authors: store.authors() }));

  return createHttpServer({ router, staticDir, corsOrigins, rateLimit, trustProxy, now });
}
