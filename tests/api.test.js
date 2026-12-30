import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createQuotesServer } from '../server/app.js';
import { createQuoteStore } from '../server/quotes.js';
import { SEED } from '../server/seed-data.js';

const KEY = 'chave-de-teste-com-24-caracteres';
const store = createQuoteStore(':memory:', { now: () => new Date('2026-12-03T15:00:00Z') });
store.seed(SEED);
const server = createQuotesServer({ store, adminKey: KEY, rateLimit: { limit: 10_000, windowMs: 60_000 } });
let base;

async function call(method, path, { body, key, headers = {} } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(key ? { 'X-Api-Key': key } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const type = res.headers.get('content-type') ?? '';
  return { status: res.status, headers: res.headers, body: type.includes('json') ? await res.json() : await res.text() };
}

beforeAll(() => new Promise((r) => server.listen(0, '127.0.0.1', () => r((base = `http://127.0.0.1:${server.address().port}`)))));
afterAll(() => new Promise((r) => server.close(r)));

describe('leitura pública', () => {
  it('lista paginada com X-Total-Count e CORS aberto', async () => {
    const r = await call('GET', '/api/quotes?limit=5&lang=pt', { headers: { Origin: 'https://qualquer.site' } });
    expect(r.body).toMatchObject({ page: 1, limit: 5, total: 38, pages: 8 });
    expect(r.body.data).toHaveLength(5);
    expect(r.headers.get('x-total-count')).toBe('38');
    expect(r.headers.get('access-control-allow-origin')).toBe('*');
  });

  it('valida parâmetros da lista', async () => {
    expect((await call('GET', '/api/quotes?limit=500')).body.error.code).toBe('invalid_parameter');
    expect((await call('GET', '/api/quotes?lang=fr')).status).toBe(400);
    expect((await call('GET', '/api/quotes?sort=x')).status).toBe(400);
    expect((await call('GET', `/api/quotes?q=${'x'.repeat(101)}`)).status).toBe(400);
  });

  it('frase aleatória em JSON e texto, sem cache', async () => {
    const r = await call('GET', '/api/quotes/random?tag=coragem');
    expect(r.body.text).toBe('Quem não arrisca não petisca.');
    expect(r.headers.get('cache-control')).toBe('no-store');
    const t = await call('GET', '/api/quotes/random?tag=coragem&format=text');
    expect(t.body).toBe('“Quem não arrisca não petisca.” — Provérbio popular brasileiro\n');
    expect((await call('GET', '/api/quotes/random?tag=nada')).status).toBe(404);
  });

  it('frase do dia e cartões SVG', async () => {
    const t = await call('GET', '/api/quotes/today?lang=en');
    expect(t.body.quote.language).toBe('en');
    expect(t.body.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const svg = await call('GET', '/api/quotes/today.svg?theme=terracota');
    expect(svg.headers.get('content-type')).toBe('image/svg+xml; charset=utf-8');
    expect(svg.headers.get('content-security-policy')).toContain("default-src 'none'");
    expect(svg.body).toContain('fill="#c9532c"');
    expect((await call('GET', '/api/quotes/1/card.svg')).body).toContain('Água mole');
    expect((await call('GET', '/api/quotes/random.svg?theme=neon')).status).toBe(400);
    expect((await call('GET', '/api/quotes/999/card.svg')).status).toBe(404);
  });

  it('uma frase, tags, autores, OpenAPI e health', async () => {
    expect((await call('GET', '/api/quotes/1')).body.text).toBe('Água mole em pedra dura, tanto bate até que fura.');
    expect((await call('GET', '/api/quotes/abc')).body.error.code).toBe('invalid_id');
    expect((await call('GET', '/api/quotes/9999')).status).toBe(404);
    expect((await call('GET', '/api/tags')).body.tags.length).toBeGreaterThan(10);
    expect((await call('GET', '/api/authors')).body.authors).toHaveLength(3);
    const spec = (await call('GET', '/api/openapi.json')).body;
    expect(spec.openapi).toBe('3.1.0');
    expect(Object.keys(spec.paths)).toContain('/api/quotes/{id}');
    expect((await call('GET', '/api/health')).body).toEqual({ status: 'ok', quotes: 50 });
  });
});

describe('escrita protegida por chave', () => {
  it('exige a chave e recusa chave errada', async () => {
    const body = { text: 'Frase nova de teste' };
    expect((await call('POST', '/api/quotes', { body })).body.error.code).toBe('missing_api_key');
    expect((await call('POST', '/api/quotes', { body, key: 'errada' })).body.error.code).toBe('invalid_api_key');
    expect((await call('DELETE', '/api/quotes/1')).status).toBe(401);
  });

  it('cria (201 + Location), valida e impede duplicata', async () => {
    const r = await call('POST', '/api/quotes', { key: KEY, body: { text: 'Frase nova de teste', author: 'Equipe', tags: ['Teste'] } });
    expect(r.status).toBe(201);
    expect(r.headers.get('location')).toBe(`/api/quotes/${r.body.id}`);
    expect(r.body.tags).toEqual(['teste']);
    const dup = await call('POST', '/api/quotes', { key: KEY, body: { text: 'frase NOVA de teste' } });
    expect(dup.status).toBe(409);
    const bad = await call('POST', '/api/quotes', { key: KEY, body: { text: 'x', tags: 'a' } });
    expect(bad.status).toBe(422);
    expect(Object.keys(bad.body.error.details.fields)).toEqual(['text', 'tags']);
  });

  it('aceita Authorization: Bearer, edita com PUT/PATCH e remove', async () => {
    const { body: created } = await call('POST', '/api/quotes', { headers: { Authorization: `Bearer ${KEY}` }, body: { text: 'Outra frase de teste' } });
    const patched = await call('PATCH', `/api/quotes/${created.id}`, { key: KEY, body: { source: 'Teste automatizado' } });
    expect(patched.body).toMatchObject({ text: 'Outra frase de teste', source: 'Teste automatizado' });
    const put = await call('PUT', `/api/quotes/${created.id}`, { key: KEY, body: { text: 'Frase substituída' } });
    expect(put.body).toMatchObject({ text: 'Frase substituída', author: 'Autor desconhecido', source: '', tags: [] });
    expect((await call('DELETE', `/api/quotes/${created.id}`, { key: KEY })).status).toBe(204);
    expect((await call('DELETE', `/api/quotes/${created.id}`, { key: KEY })).status).toBe(404);
  });

  it('sem ADMIN_KEY a API fica só de leitura', async () => {
    const s = createQuotesServer({ store, adminKey: '' });
    const b = await new Promise((r) => s.listen(0, '127.0.0.1', () => r(`http://127.0.0.1:${s.address().port}`)));
    const res = await fetch(`${b}/api/quotes`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Api-Key': 'x' }, body: '{"text":"abc"}' });
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe('writes_disabled');
    expect((await fetch(`${b}/api/quotes/random`)).status).toBe(200);
    await new Promise((r) => s.close(r));
  });
});
