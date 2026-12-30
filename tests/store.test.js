import { describe, expect, it } from 'vitest';
import { escapeXml, quoteCard, wrapText } from '../server/card.js';
import { createQuoteStore, dayIndex, validateQuote } from '../server/quotes.js';
import { SEED } from '../server/seed-data.js';
import { cleanText, fold, slugTag } from '../server/text.js';

describe('texto', () => {
  it('normaliza para busca, tags e exibição', () => {
    expect(fold('  ÁGUA   Mole ')).toBe('agua mole');
    expect(slugTag(' Persistência & Foco ')).toBe('persistencia-foco');
    expect(cleanText('  “Frase entre aspas”\u0007  ')).toBe('Frase entre aspas');
  });
});

describe('validação', () => {
  it('aceita, completa padrões e normaliza tags', () => {
    expect(validateQuote({ text: 'Uma frase', tags: ['Paciência', 'paciencia', ' Foco '] })).toEqual({
      text: 'Uma frase', author: 'Autor desconhecido', source: '', language: 'pt', tags: ['paciencia', 'foco'],
    });
  });

  it('aponta cada campo inválido', () => {
    try {
      validateQuote({ text: 'a', author: 5, language: 'fr', tags: 'x', extra: 1 });
      throw new Error('deveria falhar');
    } catch (error) {
      expect(error.status).toBe(422);
      expect(Object.keys(error.details.fields).sort()).toEqual(['_unknown', 'author', 'language', 'tags', 'text']);
    }
    expect(() => validateQuote({ text: 'x'.repeat(401) })).toThrow();
    expect(() => validateQuote({ text: 'ok ok', tags: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] })).toThrow();
    expect(() => validateQuote({}, { partial: true })).toThrow();
    expect(validateQuote({ author: 'Novo' }, { partial: true })).toEqual({ author: 'Novo' });
  });
});

describe('repositório SQLite', () => {
  const store = createQuoteStore(':memory:', { now: () => new Date('2026-12-03T15:00:00Z') });
  store.seed(SEED);

  it('insere as frases iniciais uma única vez', () => {
    expect(store.count()).toBe(50);
    expect(store.seed(SEED)).toBe(0);
    expect(store.count({ language: 'en' })).toBe(8);
  });

  it('busca sem diferenciar acentos, filtra por tag, autor e idioma', () => {
    expect(store.list({ q: 'AGUA', sort: 'oldest' }).data.map((q) => q.text)).toEqual(['Água mole em pedra dura, tanto bate até que fura.', 'Gato escaldado tem medo de água fria.', 'Águas passadas não movem moinhos.']);
    expect(store.list({ q: '100%_' }).total).toBe(0);
    expect(store.list({ tag: 'Persistência' }).total).toBe(5);
    expect(store.list({ author: 'provérbio popular em inglês' }).total).toBe(8);
    const page = store.list({ page: 2, limit: 20, sort: 'oldest' });
    expect(page).toMatchObject({ page: 2, limit: 20, total: 50, pages: 3 });
    expect(page.data[0].id).toBe(21);
  });

  it('sorteia respeitando filtros e evita repetir', () => {
    for (let i = 0; i < 10; i += 1) expect(store.random({ language: 'es' }).language).toBe('es');
    const only = store.list({ tag: 'gratidao' }).data[0];
    expect(store.random({ tag: 'gratidao' }, { exclude: only.id }).id).toBe(only.id);
    const other = store.random({}, { exclude: 1 });
    expect(other.id).not.toBe(1);
    expect(store.random({ tag: 'inexistente' })).toBeNull();
  });

  it('frase do dia é estável no dia e muda entre dias', () => {
    const a = store.today({}, new Date('2026-12-03T10:00:00-03:00'));
    const b = store.today({}, new Date('2026-12-03T23:59:00-03:00'));
    expect(a.date).toBe('2026-12-03');
    expect(a.quote.id).toBe(b.quote.id);
    const week = new Set(['04', '05', '06', '07', '08', '09'].map((d) => store.today({}, new Date(`2026-12-${d}T12:00:00-03:00`)).quote.id));
    expect(week.size).toBeGreaterThan(3);
    expect(dayIndex('2026-12-03', 0)).toBe(0);
  });

  it('cria, impede duplicata, edita e remove', () => {
    const q = store.create({ text: 'Teste de frase nova', author: 'Equipe', tags: ['teste'] });
    expect(q).toMatchObject({ id: 51, tags: ['teste'], createdAt: '2026-12-03T15:00:00.000Z' });
    expect(() => store.create({ text: '  teste DE frase nova ' })).toThrow(/já está cadastrada/);
    expect(store.update(51, { author: 'Outra equipe', tags: ['a', 'b'] }, { partial: true })).toMatchObject({ author: 'Outra equipe', text: 'Teste de frase nova', tags: ['a', 'b'] });
    expect(() => store.update(51, { text: 'Água mole em pedra dura, tanto bate até que fura.' }, { partial: true })).toThrow(/já está/);
    expect(() => store.update(999, { text: 'xxx' })).toThrow(/não encontrada/);
    expect(store.remove(51)).toBe(true);
    expect(store.remove(51)).toBe(false);
    expect(store.db.prepare('SELECT COUNT(*) AS n FROM quote_tags WHERE quote_id = 51').get().n).toBe(0);
  });

  it('contagem de tags e autores', () => {
    expect(store.tags()[0]).toEqual({ tag: 'trabalho', count: 11 });
    expect(store.authors()[0]).toEqual({ author: 'Provérbio popular brasileiro', count: 38 });
  });
});

describe('cartão SVG', () => {
  it('quebra linhas sem cortar palavras e escapa XML', () => {
    expect(wrapText('um dois três quatro', 9)).toEqual(['um dois', 'três', 'quatro']);
    expect(wrapText('supercalifragilistico', 8)).toEqual(['superca-', 'lifragi-', 'listico']);
    expect(escapeXml('<a href="x">&\'')).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&apos;');
    const svg = quoteCard({ text: 'Frase <script>alert(1)</script>', author: 'A & B', source: '' }, { theme: 'dark' });
    expect(svg).toContain('&lt;script&gt;');
    expect(svg).not.toContain('<script>');
    expect(svg).toContain('fill="#1c1714"');
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="600" height="\d+"/);
  });
});
