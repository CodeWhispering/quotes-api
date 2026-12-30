/**
 * Sobe a API real com banco em memória para os testes de interface (jsdom).
 * Roda em processo separado porque o ambiente jsdom não carrega node:sqlite.
 * Escreve a porta na saída padrão.
 */
process.emitWarning = () => {};
const { createQuoteStore } = await import('../../server/quotes.js');
const { createQuotesServer } = await import('../../server/app.js');
const { SEED } = await import('../../server/seed-data.js');

const store = createQuoteStore(':memory:');
store.seed(SEED);
const server = createQuotesServer({ store, adminKey: process.env.ADMIN_KEY, rateLimit: { limit: 10_000, windowMs: 60_000 } });
server.listen(0, '127.0.0.1', () => console.log(`PORT=${server.address().port}`));
process.on('SIGTERM', () => server.close(() => process.exit(0)));
