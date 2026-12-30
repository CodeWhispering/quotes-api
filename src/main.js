import '@fontsource/dm-serif-display/latin-400';
import '@fontsource/dm-serif-display/latin-400-italic';
import '@fontsource/onest/latin-400';
import '@fontsource/onest/latin-500';
import '@fontsource/onest/latin-600';
import './style.css';

import { createApi } from './lib/api.js';
import { embedMarkdown, parseTags, quoteLine } from './lib/format.js';

const $ = (s) => document.querySelector(s);
const KEY_STORAGE = 'ditado:admin-key';

const state = {
  current: null,
  mode: 'random',
  tag: '',
  lang: '',
  theme: 'light',
  page: 1,
  pages: 1,
  query: '',
  key: sessionStorage.getItem(KEY_STORAGE) ?? '',
};

const api = createApi({ getKey: () => state.key });

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

let toastTimer = 0;
function toast(message) {
  $('#toast').textContent = message;
  $('#toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($('#toast').hidden = true), 2200);
}

function notice(message) {
  $('#notice').textContent = message;
  $('#notice').hidden = !message;
}

async function copy(text, message) {
  try {
    await navigator.clipboard.writeText(text);
    toast(message);
  } catch {
    toast('Não foi possível copiar.');
  }
}

// ---------------------------------------------------------------- frase em destaque

function showQuote(quote, label) {
  state.current = quote;
  $('#hero-label').textContent = label;
  const text = $('#quote-text');
  text.textContent = quote.text;
  text.lang = quote.language === 'pt' ? 'pt-BR' : quote.language;
  text.classList.toggle('is-long', quote.text.length > 90);
  $('#quote-author').textContent = quote.source ? `${quote.author} · ${quote.source}` : quote.author;
  $('#quote').classList.remove('is-fresh');
  void $('#quote').offsetWidth;
  $('#quote').classList.add('is-fresh');
}

async function nextQuote() {
  state.mode = 'random';
  try {
    const quote = await api.random({ tag: state.tag, lang: state.lang, exclude: state.current?.id });
    notice('');
    showQuote(quote, state.tag ? `Frase aleatória · ${state.tag}` : 'Frase aleatória');
  } catch (error) {
    notice(error.message);
  }
}

async function todayQuote() {
  state.mode = 'today';
  try {
    const { date, quote } = await api.today({ lang: state.lang });
    notice('');
    showQuote(quote, `Frase do dia · ${date.split('-').reverse().join('/')}`);
  } catch (error) {
    notice(error.message);
  }
}

$('#next').addEventListener('click', nextQuote);
$('#today').addEventListener('click', todayQuote);
$('#copy').addEventListener('click', () => state.current && copy(quoteLine(state.current), 'Frase copiada'));
$('#lang').addEventListener('change', () => {
  state.lang = $('#lang').value;
  (state.mode === 'today' ? todayQuote : nextQuote)();
  state.page = 1;
  loadList();
  renderEmbed();
});

document.addEventListener('keydown', (event) => {
  if (event.key === ' ' && !event.target.closest('input, textarea, select, button, a')) {
    event.preventDefault();
    nextQuote();
  }
});

async function loadTags() {
  const { tags } = await api.tags();
  const make = (tag, label) => {
    const b = el('button', 'tag', label);
    b.type = 'button';
    b.setAttribute('aria-pressed', String(state.tag === tag));
    b.addEventListener('click', () => {
      state.tag = tag;
      for (const other of document.querySelectorAll('.tag')) other.setAttribute('aria-pressed', String(other === b));
      nextQuote();
    });
    return b;
  };
  $('#tags').replaceChildren(make('', 'todos'), ...tags.slice(0, 14).map((t) => make(t.tag, t.tag.replace(/-/g, ' '))));
}

// ---------------------------------------------------------------- lista

let searchTimer = 0;
$('#search').addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    state.query = $('#search').value.trim();
    state.page = 1;
    loadList();
  }, 250);
});
$('#prev-page').addEventListener('click', () => {
  state.page -= 1;
  loadList();
});
$('#next-page').addEventListener('click', () => {
  state.page += 1;
  loadList();
});

function quoteItem(q) {
  const li = el('li', 'item');
  const body = el('div', 'item__body');
  body.append(el('p', 'item__text', q.text), el('p', 'item__meta', [q.author, q.tags.join(' · ')].filter(Boolean).join(' — ')));
  li.append(body);
  const actions = el('div', 'item__actions');
  const card = el('a', 'item__link', 'SVG');
  card.href = `/api/quotes/${q.id}/card.svg`;
  card.target = '_blank';
  card.rel = 'noopener';
  card.setAttribute('aria-label', `Abrir cartão SVG da frase ${q.id}`);
  actions.append(card);
  if (state.key) {
    const edit = el('button', 'item__btn', 'Editar');
    edit.type = 'button';
    edit.addEventListener('click', () => startEdit(q));
    const del = el('button', 'item__btn item__btn--danger', 'Apagar');
    del.type = 'button';
    del.addEventListener('click', () => removeQuote(q));
    actions.append(edit, del);
  }
  li.append(actions);
  return li;
}

async function loadList() {
  try {
    const result = await api.list({ q: state.query, lang: state.lang, page: state.page, limit: 8 });
    state.pages = result.pages;
    $('#list').start = (result.page - 1) * result.limit + 1;
    $('#list').replaceChildren(...result.data.map(quoteItem));
    $('#list-count').textContent = result.total
      ? `${result.total} ${result.total === 1 ? 'frase' : 'frases'}${state.query ? ` para “${state.query}”` : ''}`
      : `Nenhuma frase${state.query ? ` para “${state.query}”` : ''}.`;
    $('#page-info').textContent = `${result.page} de ${result.pages}`;
    $('#prev-page').disabled = result.page <= 1;
    $('#next-page').disabled = result.page >= result.pages;
  } catch (error) {
    notice(error.message);
  }
}

// ---------------------------------------------------------------- incorporar

function renderEmbed() {
  const path = `/api/quotes/today.svg?theme=${state.theme}${state.lang ? `&lang=${state.lang}` : ''}`;
  $('#embed-img').src = path;
  $('#embed-code').value = embedMarkdown(location.origin, path);
}

for (const b of document.querySelectorAll('[data-theme]')) {
  b.addEventListener('click', () => {
    state.theme = b.dataset.theme;
    for (const other of document.querySelectorAll('[data-theme]')) other.setAttribute('aria-checked', String(other === b));
    renderEmbed();
  });
}
$('#copy-embed').addEventListener('click', () => copy($('#embed-code').value, 'Markdown copiado'));

// ---------------------------------------------------------------- documentação

async function renderEndpoints() {
  const spec = await api.openapi();
  const rows = [];
  for (const [path, methods] of Object.entries(spec.paths)) {
    for (const [method, op] of Object.entries(methods)) {
      const tr = el('tr');
      const m = el('td');
      m.append(el('span', `method method--${method}`, method.toUpperCase()));
      const route = el('td');
      route.append(el('code', '', path));
      if (op.security) route.append(el('span', 'lock', ' 🔑'));
      tr.append(m, route, el('td', '', op.summary));
      rows.push(tr);
    }
  }
  $('#endpoints').replaceChildren(...rows);
}

// ---------------------------------------------------------------- administração

function renderAdmin() {
  $('#quote-form').hidden = !state.key;
  $('#forget-key').hidden = !state.key;
  $('#admin-key').value = state.key ? '••••••••••••' : '';
}

$('#key-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const value = $('#admin-key').value.trim();
  if (!value || value.startsWith('••')) return;
  state.key = value;
  sessionStorage.setItem(KEY_STORAGE, value);
  renderAdmin();
  loadList();
  toast('Chave definida para esta aba');
});

$('#forget-key').addEventListener('click', () => {
  state.key = '';
  sessionStorage.removeItem(KEY_STORAGE);
  renderAdmin();
  resetForm();
  loadList();
});

function setFieldErrors(fields = {}) {
  for (const node of document.querySelectorAll('.field-error')) node.textContent = fields[node.dataset.for] ?? '';
}

function resetForm() {
  $('#quote-form').reset();
  $('#f-id').value = '';
  $('#form-title').textContent = 'Nova frase';
  $('#f-submit').textContent = 'Cadastrar';
  $('#f-cancel').hidden = true;
  setFieldErrors();
}

function startEdit(q) {
  $('#f-id').value = String(q.id);
  $('#f-text').value = q.text;
  $('#f-author').value = q.author === 'Autor desconhecido' ? '' : q.author;
  $('#f-source').value = q.source;
  $('#f-language').value = q.language;
  $('#f-tags').value = q.tags.join(', ');
  $('#form-title').textContent = `Editando a frase ${q.id}`;
  $('#f-submit').textContent = 'Salvar alterações';
  $('#f-cancel').hidden = false;
  $('#form-status').textContent = '';
  $('#quote-form').scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  $('#f-text').focus();
}

$('#f-cancel').addEventListener('click', resetForm);

$('#quote-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const id = $('#f-id').value;
  const body = {
    text: $('#f-text').value,
    author: $('#f-author').value,
    source: $('#f-source').value,
    language: $('#f-language').value,
    tags: parseTags($('#f-tags').value),
  };
  setFieldErrors();
  try {
    const saved = id ? await api.replace(id, body) : await api.create(body);
    $('#form-status').textContent = id ? `Frase ${saved.id} atualizada.` : `Frase ${saved.id} cadastrada.`;
    resetForm();
    loadList();
    loadTags();
  } catch (error) {
    setFieldErrors(error.fields);
    $('#form-status').textContent = error.message;
    if (error.status === 401) {
      state.key = '';
      sessionStorage.removeItem(KEY_STORAGE);
      renderAdmin();
    }
  }
});

async function removeQuote(q) {
  if (!window.confirm(`Apagar a frase ${q.id}?\n\n“${q.text}”`)) return;
  try {
    await api.remove(q.id);
    toast(`Frase ${q.id} apagada`);
    loadList();
  } catch (error) {
    notice(error.message);
  }
}

// ---------------------------------------------------------------- início

async function start() {
  renderAdmin();
  renderEmbed();
  try {
    await Promise.all([nextQuote(), loadTags(), loadList(), renderEndpoints()]);
    $('#app').dataset.state = 'ready';
  } catch (error) {
    $('#app').dataset.state = 'error';
    notice(error.message);
  }
}

start();
