/**
 * Repositório de frases sobre SQLite: validação, busca, filtros, frase
 * aleatória e frase do dia.
 */
import { HttpError } from './http.js';
import { openDatabase, transaction } from './db.js';
import { cleanText, fold, slugTag } from './text.js';

export const LANGUAGES = ['pt', 'en', 'es'];
export const LIMITS = { text: 400, author: 80, source: 120, tags: 6 };

const MIGRATIONS = [
  `CREATE TABLE quotes (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     text TEXT NOT NULL,
     text_norm TEXT NOT NULL UNIQUE,
     author TEXT NOT NULL,
     author_norm TEXT NOT NULL,
     source TEXT NOT NULL DEFAULT '',
     language TEXT NOT NULL DEFAULT 'pt',
     created_at TEXT NOT NULL,
     updated_at TEXT NOT NULL
   );
   CREATE TABLE quote_tags (
     quote_id INTEGER NOT NULL REFERENCES quotes(id) ON DELETE CASCADE,
     tag TEXT NOT NULL,
     PRIMARY KEY (quote_id, tag)
   );
   CREATE INDEX quote_tags_tag ON quote_tags(tag);
   CREATE INDEX quotes_author ON quotes(author_norm);
   CREATE INDEX quotes_language ON quotes(language);`,
];

/**
 * Valida o corpo de criação/edição.
 * @param {object} input
 * @param {{ partial?: boolean }} options PATCH aceita campos parciais
 */
export function validateQuote(input, { partial = false } = {}) {
  const errors = {};
  const out = {};
  const has = (k) => Object.prototype.hasOwnProperty.call(input, k);

  if (!partial || has('text')) {
    const text = typeof input.text === 'string' ? cleanText(input.text) : '';
    if (text.length < 3) errors.text = 'A frase precisa de pelo menos 3 caracteres.';
    else if (text.length > LIMITS.text) errors.text = `A frase pode ter no máximo ${LIMITS.text} caracteres.`;
    else out.text = text;
  }
  if (!partial || has('author')) {
    const author = input.author === undefined || input.author === null ? '' : cleanText(input.author);
    if (typeof input.author !== 'undefined' && input.author !== null && typeof input.author !== 'string') errors.author = 'O autor deve ser um texto.';
    else if (author.length > LIMITS.author) errors.author = `O autor pode ter no máximo ${LIMITS.author} caracteres.`;
    else out.author = author || 'Autor desconhecido';
  }
  if (!partial || has('source')) {
    const source = input.source === undefined || input.source === null ? '' : cleanText(input.source);
    if (input.source !== undefined && input.source !== null && typeof input.source !== 'string') errors.source = 'A fonte deve ser um texto.';
    else if (source.length > LIMITS.source) errors.source = `A fonte pode ter no máximo ${LIMITS.source} caracteres.`;
    else out.source = source;
  }
  if (!partial || has('language')) {
    const language = input.language ?? 'pt';
    if (!LANGUAGES.includes(language)) errors.language = `Idioma deve ser um de: ${LANGUAGES.join(', ')}.`;
    else out.language = language;
  }
  if (!partial || has('tags')) {
    const raw = input.tags ?? [];
    if (!Array.isArray(raw) || raw.some((t) => typeof t !== 'string')) errors.tags = 'As tags devem ser uma lista de textos.';
    else {
      const tags = [...new Set(raw.map(slugTag).filter(Boolean))];
      if (tags.length > LIMITS.tags) errors.tags = `Use no máximo ${LIMITS.tags} tags.`;
      else out.tags = tags;
    }
  }
  const unknown = Object.keys(input).filter((k) => !['text', 'author', 'source', 'language', 'tags'].includes(k));
  if (unknown.length) errors._unknown = `Campos desconhecidos: ${unknown.join(', ')}.`;
  if (partial && Object.keys(out).length === 0 && !Object.keys(errors).length) errors._empty = 'Envie ao menos um campo para alterar.';

  if (Object.keys(errors).length) throw new HttpError(422, 'validation_failed', 'Dados inválidos.', { fields: errors });
  return out;
}

/** Índice determinístico do dia (mesma frase para todos durante o dia). */
export function dayIndex(isoDate, count) {
  let h = 2166136261;
  for (const ch of isoDate) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return count ? h % count : 0;
}

export function createQuoteStore(file = ':memory:', { now = () => new Date() } = {}) {
  const db = openDatabase(file, MIGRATIONS);

  const tagsOf = db.prepare('SELECT tag FROM quote_tags WHERE quote_id = ? ORDER BY tag');
  const byId = db.prepare('SELECT * FROM quotes WHERE id = ?');
  const insertQuote = db.prepare(
    'INSERT INTO quotes (text, text_norm, author, author_norm, source, language, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  );
  const insertTag = db.prepare('INSERT INTO quote_tags (quote_id, tag) VALUES (?, ?)');
  const deleteTags = db.prepare('DELETE FROM quote_tags WHERE quote_id = ?');

  function present(row) {
    if (!row) return null;
    return {
      id: row.id,
      text: row.text,
      author: row.author,
      source: row.source,
      language: row.language,
      tags: tagsOf.all(row.id).map((t) => t.tag),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  /** Monta WHERE a partir dos filtros (sempre com parâmetros, nunca concatenando valores). */
  function where({ q, tag, author, language } = {}) {
    const clauses = [];
    const params = [];
    if (q) {
      clauses.push("(text_norm LIKE ? ESCAPE '\\' OR author_norm LIKE ? ESCAPE '\\')");
      const like = `%${fold(q).replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      params.push(like, like);
    }
    if (tag) {
      clauses.push('id IN (SELECT quote_id FROM quote_tags WHERE tag = ?)');
      params.push(slugTag(tag));
    }
    if (author) {
      clauses.push('author_norm = ?');
      params.push(fold(author));
    }
    if (language) {
      clauses.push('language = ?');
      params.push(language);
    }
    return { sql: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '', params };
  }

  function uniqueError(error) {
    if (/UNIQUE constraint failed: quotes\.text_norm/.test(error.message)) {
      return new HttpError(409, 'duplicate_quote', 'Essa frase já está cadastrada.');
    }
    return error;
  }

  const store = {
    db,

    count(filters) {
      const w = where(filters);
      return db.prepare(`SELECT COUNT(*) AS n FROM quotes ${w.sql}`).get(...w.params).n;
    },

    list({ page = 1, limit = 20, sort = 'recent', ...filters } = {}) {
      const w = where(filters);
      const order = { recent: 'id DESC', oldest: 'id ASC', author: 'author_norm ASC, id ASC' }[sort] ?? 'id DESC';
      const rows = db.prepare(`SELECT * FROM quotes ${w.sql} ORDER BY ${order} LIMIT ? OFFSET ?`).all(...w.params, limit, (page - 1) * limit);
      const total = store.count(filters);
      return { data: rows.map(present), page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) };
    },

    get(id) {
      return present(byId.get(id));
    },

    random(filters, { exclude } = {}) {
      const w = where(filters);
      const extra = exclude ? `${w.sql ? ' AND' : 'WHERE'} id <> ?` : '';
      const params = exclude ? [...w.params, exclude] : w.params;
      let row = db.prepare(`SELECT * FROM quotes ${w.sql}${extra} ORDER BY random() LIMIT 1`).get(...params);
      // Se a única frase do filtro for a excluída, devolve ela mesma.
      if (!row && exclude) row = db.prepare(`SELECT * FROM quotes ${w.sql} ORDER BY random() LIMIT 1`).get(...w.params);
      return present(row);
    },

    today(filters = {}, date = now()) {
      const iso = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
      const w = where(filters);
      const ids = db.prepare(`SELECT id FROM quotes ${w.sql} ORDER BY id`).all(...w.params);
      if (!ids.length) return null;
      return { date: iso, quote: store.get(ids[dayIndex(iso, ids.length)].id) };
    },

    tags() {
      return db.prepare('SELECT tag, COUNT(*) AS count FROM quote_tags GROUP BY tag ORDER BY count DESC, tag ASC').all().map((r) => ({ tag: r.tag, count: r.count }));
    },

    authors() {
      return db
        .prepare('SELECT author, COUNT(*) AS count FROM quotes GROUP BY author_norm ORDER BY count DESC, author_norm ASC')
        .all()
        .map((r) => ({ author: r.author, count: r.count }));
    },

    create(input) {
      const q = validateQuote(input);
      const stamp = now().toISOString();
      try {
        return transaction(db, () => {
          const { lastInsertRowid } = insertQuote.run(q.text, fold(q.text), q.author, fold(q.author), q.source, q.language, stamp, stamp);
          for (const tag of q.tags) insertTag.run(lastInsertRowid, tag);
          return store.get(Number(lastInsertRowid));
        });
      } catch (error) {
        throw uniqueError(error);
      }
    },

    update(id, input, { partial = false } = {}) {
      const current = byId.get(id);
      if (!current) throw new HttpError(404, 'quote_not_found', 'Frase não encontrada.');
      const changes = validateQuote(input, { partial });
      const next = {
        text: changes.text ?? current.text,
        author: changes.author ?? current.author,
        source: changes.source ?? current.source,
        language: changes.language ?? current.language,
      };
      try {
        return transaction(db, () => {
          db.prepare('UPDATE quotes SET text = ?, text_norm = ?, author = ?, author_norm = ?, source = ?, language = ?, updated_at = ? WHERE id = ?').run(
            next.text,
            fold(next.text),
            next.author,
            fold(next.author),
            next.source,
            next.language,
            now().toISOString(),
            id,
          );
          if (changes.tags) {
            deleteTags.run(id);
            for (const tag of changes.tags) insertTag.run(id, tag);
          }
          return store.get(id);
        });
      } catch (error) {
        throw uniqueError(error);
      }
    },

    remove(id) {
      return db.prepare('DELETE FROM quotes WHERE id = ?').run(id).changes > 0;
    },

    /** Insere as frases iniciais se o banco estiver vazio. */
    seed(items) {
      if (store.count() > 0) return 0;
      let n = 0;
      for (const item of items) {
        store.create(item);
        n += 1;
      }
      return n;
    },

    close() {
      db.close();
    },
  };
  return store;
}
