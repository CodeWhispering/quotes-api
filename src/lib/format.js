/** "“Frase.” — Autor (Fonte)" */
export function quoteLine(q) {
  return `“${q.text}” — ${q.author}${q.source ? ` (${q.source})` : ''}`;
}

/** "paciencia, Trabalho ,, foco" → ["paciencia", "Trabalho", "foco"] (a API normaliza o resto). */
export function parseTags(text) {
  return String(text ?? '')
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
}

export function embedMarkdown(origin, path) {
  return `![Frase do dia](${origin}${path})`;
}
