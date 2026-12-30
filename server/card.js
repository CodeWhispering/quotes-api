/**
 * Cartão SVG de uma frase, para incorporar em READMEs, sites e e-mails:
 *   ![Frase do dia](https://seu-servidor/api/quotes/today.svg?theme=dark)
 * Usa fontes do sistema (um SVG externo não carrega fontes web).
 */

export const THEMES = {
  light: { bg: '#fbf6ee', ink: '#2a1d16', muted: '#8a7466', accent: '#d2512a' },
  dark: { bg: '#1c1714', ink: '#f6ede3', muted: '#a8968a', accent: '#f08a5d' },
  terracota: { bg: '#c9532c', ink: '#fff6ec', muted: '#f6d2bd', accent: '#2a1d16' },
};

export function escapeXml(text) {
  return String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]);
}

/** Quebra o texto em linhas de até `max` caracteres, sem cortar palavras (palavras enormes são partidas). */
export function wrapText(text, max) {
  const lines = [];
  let line = '';
  for (let word of String(text).split(/\s+/).filter(Boolean)) {
    while (word.length > max) {
      if (line) {
        lines.push(line);
        line = '';
      }
      lines.push(word.slice(0, max - 1) + '-');
      word = word.slice(max - 1);
    }
    if (!line) line = word;
    else if (line.length + 1 + word.length <= max) line += ` ${word}`;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export function quoteCard(quote, { theme = 'light', width = 600 } = {}) {
  const t = THEMES[theme] ?? THEMES.light;
  const fontSize = quote.text.length > 160 ? 20 : quote.text.length > 90 ? 24 : 28;
  const maxChars = Math.floor((width - 96) / (fontSize * 0.5));
  const lines = wrapText(quote.text, maxChars);
  const lineHeight = Math.round(fontSize * 1.35);
  const top = 86;
  const textBottom = top + (lines.length - 1) * lineHeight;
  const height = textBottom + 82;
  const author = quote.source ? `${quote.author} · ${quote.source}` : quote.author;
  const tspans = lines
    .map((l, i) => `<tspan x="48" y="${top + i * lineHeight}">${escapeXml(l)}</tspan>`)
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeXml(`“${quote.text}” — ${author}`)}">
  <rect width="${width}" height="${height}" rx="18" fill="${t.bg}"/>
  <text x="40" y="70" font-family="Georgia, 'Times New Roman', serif" font-size="72" fill="${t.accent}" opacity="0.9">“</text>
  <text font-family="Georgia, 'Times New Roman', serif" font-size="${fontSize}" fill="${t.ink}">${tspans}</text>
  <rect x="48" y="${textBottom + 28}" width="28" height="3" fill="${t.accent}"/>
  <text x="88" y="${textBottom + 34}" font-family="-apple-system, 'Segoe UI', Helvetica, Arial, sans-serif" font-size="15" fill="${t.muted}">${escapeXml(author)}</text>
</svg>
`;
}
