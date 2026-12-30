/** Normalização de texto para busca e comparação (sem acentos, minúsculas, espaços simples). */
export function fold(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** "Persistência " → "persistencia"; só letras, números e hífen. */
export function slugTag(tag) {
  return fold(tag).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30);
}

/** Texto limpo: sem caracteres de controle, espaços normalizados e aspas externas removidas. */
export function cleanText(text) {
  return String(text ?? '')
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^["“”«»']+|["“”«»']+$/g, '')
    .trim();
}
