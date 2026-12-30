/** Descrição OpenAPI 3.1 da API (servida em /api/openapi.json). */
const Quote = {
  type: 'object',
  required: ['id', 'text', 'author', 'source', 'language', 'tags', 'createdAt', 'updatedAt'],
  properties: {
    id: { type: 'integer', example: 1 },
    text: { type: 'string', maxLength: 400, example: 'Água mole em pedra dura, tanto bate até que fura.' },
    author: { type: 'string', maxLength: 80, example: 'Provérbio popular brasileiro' },
    source: { type: 'string', maxLength: 120, example: '' },
    language: { type: 'string', enum: ['pt', 'en', 'es'] },
    tags: { type: 'array', items: { type: 'string' }, maxItems: 6, example: ['persistencia', 'paciencia'] },
    createdAt: { type: 'string', format: 'date-time' },
    updatedAt: { type: 'string', format: 'date-time' },
  },
};

const QuoteInput = {
  type: 'object',
  required: ['text'],
  additionalProperties: false,
  properties: {
    text: { type: 'string', minLength: 3, maxLength: 400 },
    author: { type: 'string', maxLength: 80, description: 'Padrão: "Autor desconhecido"' },
    source: { type: 'string', maxLength: 120 },
    language: { type: 'string', enum: ['pt', 'en', 'es'], default: 'pt' },
    tags: { type: 'array', items: { type: 'string' }, maxItems: 6 },
  },
};

const Error = {
  type: 'object',
  properties: {
    error: {
      type: 'object',
      required: ['code', 'message'],
      properties: { code: { type: 'string' }, message: { type: 'string' }, details: { type: 'object' } },
    },
  },
};

const filters = [
  { name: 'tag', in: 'query', schema: { type: 'string' } },
  { name: 'author', in: 'query', schema: { type: 'string' } },
  { name: 'lang', in: 'query', schema: { type: 'string', enum: ['pt', 'en', 'es'] } },
];
const themeParam = { name: 'theme', in: 'query', schema: { type: 'string', enum: ['light', 'dark', 'terracota'], default: 'light' } };
const idParam = { name: 'id', in: 'path', required: true, schema: { type: 'integer' } };
const json = (schema) => ({ 'application/json': { schema } });
const err = (description) => ({ description, content: json({ $ref: '#/components/schemas/Error' }) });
const svg = { description: 'Cartão SVG', content: { 'image/svg+xml': { schema: { type: 'string' } } } };

export const openApiSpec = {
  openapi: '3.1.0',
  info: {
    title: 'API de frases',
    version: '1.0.0',
    description: 'Frases e provérbios com busca, filtros, frase aleatória, frase do dia e cartões SVG. Escrita protegida por chave.',
    license: { name: 'MIT' },
  },
  servers: [{ url: '/' }],
  components: {
    schemas: { Quote, QuoteInput, Error },
    securitySchemes: { apiKey: { type: 'apiKey', in: 'header', name: 'X-Api-Key' } },
  },
  paths: {
    '/api/quotes': {
      get: {
        summary: 'Lista paginada com busca e filtros',
        parameters: [
          { name: 'q', in: 'query', schema: { type: 'string', maxLength: 100 }, description: 'Busca no texto e no autor, sem diferenciar acentos' },
          ...filters,
          { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 50, default: 20 } },
          { name: 'sort', in: 'query', schema: { type: 'string', enum: ['recent', 'oldest', 'author'], default: 'recent' } },
        ],
        responses: {
          200: {
            description: 'Página de frases (total também no cabeçalho X-Total-Count)',
            content: json({
              type: 'object',
              properties: { data: { type: 'array', items: { $ref: '#/components/schemas/Quote' } }, page: { type: 'integer' }, limit: { type: 'integer' }, total: { type: 'integer' }, pages: { type: 'integer' } },
            }),
          },
          400: err('Parâmetro inválido'),
        },
      },
      post: {
        summary: 'Cadastra uma frase',
        security: [{ apiKey: [] }],
        requestBody: { required: true, content: json({ $ref: '#/components/schemas/QuoteInput' }) },
        responses: { 201: { description: 'Criada', content: json({ $ref: '#/components/schemas/Quote' }) }, 401: err('Chave ausente ou inválida'), 409: err('Frase repetida'), 422: err('Dados inválidos') },
      },
    },
    '/api/quotes/random': {
      get: {
        summary: 'Frase aleatória',
        parameters: [...filters, { name: 'exclude', in: 'query', schema: { type: 'integer' }, description: 'Evita repetir a frase atual' }, { name: 'format', in: 'query', schema: { type: 'string', enum: ['json', 'text'] } }],
        responses: { 200: { description: 'Frase', content: json({ $ref: '#/components/schemas/Quote' }) }, 404: err('Nenhuma frase com esses filtros') },
      },
    },
    '/api/quotes/today': {
      get: {
        summary: 'Frase do dia (a mesma para todos no dia, horário de Brasília)',
        parameters: [...filters, { name: 'format', in: 'query', schema: { type: 'string', enum: ['json', 'text'] } }],
        responses: { 200: { description: 'Data e frase', content: json({ type: 'object', properties: { date: { type: 'string', format: 'date' }, quote: { $ref: '#/components/schemas/Quote' } } }) } },
      },
    },
    '/api/quotes/random.svg': { get: { summary: 'Cartão SVG de uma frase aleatória', parameters: [...filters, themeParam], responses: { 200: svg } } },
    '/api/quotes/today.svg': { get: { summary: 'Cartão SVG da frase do dia', parameters: [...filters, themeParam], responses: { 200: svg } } },
    '/api/quotes/{id}/card.svg': { get: { summary: 'Cartão SVG de uma frase', parameters: [idParam, themeParam], responses: { 200: svg, 404: err('Não encontrada') } } },
    '/api/quotes/{id}': {
      get: { summary: 'Uma frase', parameters: [idParam], responses: { 200: { description: 'Frase', content: json({ $ref: '#/components/schemas/Quote' }) }, 404: err('Não encontrada') } },
      put: {
        summary: 'Substitui a frase',
        security: [{ apiKey: [] }],
        parameters: [idParam],
        requestBody: { required: true, content: json({ $ref: '#/components/schemas/QuoteInput' }) },
        responses: { 200: { description: 'Atualizada', content: json({ $ref: '#/components/schemas/Quote' }) }, 404: err('Não encontrada'), 422: err('Dados inválidos') },
      },
      patch: {
        summary: 'Altera campos da frase',
        security: [{ apiKey: [] }],
        parameters: [idParam],
        requestBody: { required: true, content: json({ ...QuoteInput, required: [] }) },
        responses: { 200: { description: 'Atualizada', content: json({ $ref: '#/components/schemas/Quote' }) }, 404: err('Não encontrada'), 422: err('Dados inválidos') },
      },
      delete: { summary: 'Remove a frase', security: [{ apiKey: [] }], parameters: [idParam], responses: { 204: { description: 'Removida' }, 404: err('Não encontrada') } },
    },
    '/api/tags': { get: { summary: 'Tags com contagem', responses: { 200: { description: 'Tags' } } } },
    '/api/authors': { get: { summary: 'Autores com contagem', responses: { 200: { description: 'Autores' } } } },
  },
};
