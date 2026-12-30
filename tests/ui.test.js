// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { embedMarkdown, parseTags, quoteLine } from '../src/lib/format.js';
import { spawnTestServer } from './helpers/spawn-server.js';

const KEY = 'chave-de-teste-com-24-caracteres';
let server;
let base;
const getQuote = async (id) => {
  const res = await nodeFetch(`${base}/api/quotes/${id}`);
  return res.ok ? res.json() : null;
};
const nodeFetch = globalThis.fetch;
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

beforeAll(async () => {
  server = await spawnTestServer(path.resolve(__dirname, 'helpers/test-server.mjs'), { ADMIN_KEY: KEY });
  base = server.base;
  globalThis.fetch = (p, init) => nodeFetch(base + p, init);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn(async () => {}) }, configurable: true });
  window.confirm = vi.fn(() => true);
  document.documentElement.innerHTML = readFileSync(path.resolve(__dirname, '../index.html'), 'utf8').replace(/<script[\s\S]*?<\/script>/g, '');
  await import('../src/main.js');
  await vi.waitFor(() => expect($('#app').dataset.state).toBe('ready'), { timeout: 4000 });
});
afterAll(() => server.stop());

describe('formatação', () => {
  it('linha da frase, tags e markdown', () => {
    expect(quoteLine({ text: 'A', author: 'B', source: 'C' })).toBe('“A” — B (C)');
    expect(parseTags(' a, B ,, c ')).toEqual(['a', 'B', 'c']);
    expect(embedMarkdown('https://x.dev', '/api/quotes/today.svg')).toBe('![Frase do dia](https://x.dev/api/quotes/today.svg)');
  });
});

describe('página', () => {
  it('mostra uma frase, tags, lista e a documentação gerada do OpenAPI', () => {
    expect($('#quote-text').textContent.length).toBeGreaterThan(5);
    expect($('#quote-author').textContent).toMatch(/Provérbio|Refrão/);
    expect($$('.tag')[0].textContent).toBe('todos');
    expect($$('#list .item')).toHaveLength(8);
    expect($('#list-count').textContent).toBe('50 frases');
    expect($$('#endpoints tr').length).toBeGreaterThan(10);
    expect($('#embed-code').value).toMatch(/^!\[Frase do dia\]\(http.+\/api\/quotes\/today\.svg\?theme=light\)$/);
  });

  it('sorteia outra frase sem repetir e filtra por tema', async () => {
    const before = $('#quote-text').textContent;
    $('#next').click();
    await vi.waitFor(() => expect($('#quote-text').textContent).not.toBe(before));
    $$('.tag').find((t) => t.textContent === 'coragem').click();
    await vi.waitFor(() => expect($('#quote-text').textContent).toBe('Quem não arrisca não petisca.'));
    expect($('#hero-label').textContent).toBe('Frase aleatória · coragem');
  });

  it('frase do dia, cópia e tema do cartão', async () => {
    $('#today').click();
    await vi.waitFor(() => expect($('#hero-label').textContent).toMatch(/^Frase do dia · \d{2}\/\d{2}\/\d{4}$/));
    $('#copy').click();
    await vi.waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledWith(expect.stringMatching(/^“.+” — .+$/)));
    $('[data-theme="dark"]').click();
    expect($('#embed-img').getAttribute('src')).toBe('/api/quotes/today.svg?theme=dark');
  });

  it('busca e pagina a lista', async () => {
    $('#search').value = 'agua';
    $('#search').dispatchEvent(new Event('input'));
    await vi.waitFor(() => expect($('#list-count').textContent).toBe('3 frases para “agua”'));
    expect($('#prev-page').disabled).toBe(true);
    $('#search').value = '';
    $('#search').dispatchEvent(new Event('input'));
    await vi.waitFor(() => expect($('#page-info').textContent).toBe('1 de 7'));
    $('#next-page').click();
    await vi.waitFor(() => expect($('#page-info').textContent).toBe('2 de 7'));
  });

  it('administração: cadastra, mostra erros por campo, edita e apaga', async () => {
    expect($('#quote-form').hidden).toBe(true);
    $('#admin-key').value = KEY;
    $('#key-form').dispatchEvent(new Event('submit', { cancelable: true }));
    expect($('#quote-form').hidden).toBe(false);
    expect(sessionStorage.getItem('ditado:admin-key')).toBe(KEY);

    $('#f-text').value = 'x';
    $('#quote-form').dispatchEvent(new Event('submit', { cancelable: true }));
    await vi.waitFor(() => expect($('[data-for="text"]').textContent).toBe('A frase precisa de pelo menos 3 caracteres.'));

    $('#f-text').value = 'Código bom é código lido duas vezes.';
    $('#f-author').value = 'Equipe';
    $('#f-tags').value = 'Programação, trabalho';
    $('#quote-form').dispatchEvent(new Event('submit', { cancelable: true }));
    await vi.waitFor(() => expect($('#form-status').textContent).toBe('Frase 51 cadastrada.'));
    expect((await getQuote(51)).tags).toEqual(['programacao', 'trabalho']);

    $('#search').value = 'codigo bom';
    $('#search').dispatchEvent(new Event('input'));
    await vi.waitFor(() => expect($$('#list .item')).toHaveLength(1));
    $$('#list .item__btn').find((b) => b.textContent === 'Editar').click();
    expect($('#form-title').textContent).toBe('Editando a frase 51');
    $('#f-source').value = 'Teste';
    $('#quote-form').dispatchEvent(new Event('submit', { cancelable: true }));
    await vi.waitFor(() => expect($('#form-status').textContent).toBe('Frase 51 atualizada.'));
    expect((await getQuote(51)).source).toBe('Teste');

    await vi.waitFor(() => expect($$('#list .item__btn').length).toBeGreaterThan(0));
    $$('#list .item__btn').find((b) => b.textContent === 'Apagar').click();
    await vi.waitFor(async () => expect(await getQuote(51)).toBeNull());
  });

  it('chave errada é descartada', async () => {
    $('#forget-key').click();
    $('#admin-key').value = 'chave-errada-qualquer';
    $('#key-form').dispatchEvent(new Event('submit', { cancelable: true }));
    $('#f-text').value = 'Frase com chave errada';
    $('#quote-form').dispatchEvent(new Event('submit', { cancelable: true }));
    await vi.waitFor(() => expect($('#form-status').textContent).toBe('Chave de administração inválida.'));
    expect($('#quote-form').hidden).toBe(true);
    expect(sessionStorage.getItem('ditado:admin-key')).toBeNull();
  });
});
