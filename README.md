![Ditado — API de frases e provérbios](.github/banner.png)

# Ditado — API de frases e provérbios

[![Testes](https://github.com/CodeWhispering/quotes-api/actions/workflows/testes.yml/badge.svg)](https://github.com/CodeWhispering/quotes-api/actions/workflows/testes.yml)

API REST em **Node.js** com o **SQLite embutido do Node** (`node:sqlite`, sem dependências): frase aleatória, frase do dia, busca, filtros por tema, autor e idioma, **cartões SVG** para incorporar em READMEs, especificação **OpenAPI** e escrita protegida por chave. Vem com uma página que usa a própria API.

![Ditado — página principal](screenshots/desktop.png)

## O problema

APIs de frases prontas costumam ter dois problemas: frases atribuídas a quem nunca as disse e nenhum controle sobre o conteúdo. O Ditado começa com **50 provérbios e ditados populares** (domínio público, sem autor individual inventado) e deixa você cadastrar as suas frases, com autor e fonte, num banco próprio. Serve para sites, bots, telas de login, *widgets* e READMEs.

## Funcionalidades

- **Frase aleatória** com filtros (tema, autor, idioma) e `exclude` para não repetir a frase atual
- **Frase do dia** determinística: a mesma para todo mundo durante o dia (horário de Brasília)
- **Cartões SVG** em três temas (`light`, `dark`, `terracota`) para usar como imagem: `![Frase do dia](https://seu-servidor/api/quotes/today.svg?theme=dark)`
- Formato **texto puro** (`?format=text`) para terminais, bots e scripts
- **Lista paginada** com busca no texto e no autor **sem diferenciar acentos**, filtros e ordenação; total no cabeçalho `X-Total-Count`
- **Tags normalizadas** (`Persistência` → `persistencia`) e contagem por tag e por autor
- **CRUD protegido** por `ADMIN_KEY` (cabeçalho `X-Api-Key` ou `Authorization: Bearer`), comparada em tempo constante; sem chave configurada, a API fica só de leitura
- **Validação por campo** (422 com o erro de cada campo), frases duplicadas bloqueadas (409, ignorando maiúsculas, acentos e espaços), campos desconhecidos rejeitados
- **OpenAPI 3.1** em `/api/openapi.json`; a página monta a tabela de rotas a partir dele
- SQLite com migrações versionadas, transações, chaves estrangeiras e consultas sempre parametrizadas
- CORS aberto para leitura, limite de requisições por cliente e cabeçalhos de segurança (CSP restrita nos SVGs)

**Página web**: frase em destaque com atalho de teclado (espaço), filtro por tema e idioma, cópia, gerador de Markdown do cartão com pré-visualização, busca e paginação, documentação das rotas e painel de administração (cadastrar, editar, apagar) com a chave guardada só na aba.

## Endpoints

| Método | Rota | Descrição |
|---|---|---|
| GET | `/api/quotes?q=&tag=&author=&lang=&page=&limit=&sort=` | Lista paginada |
| GET | `/api/quotes/random?tag=&lang=&exclude=&format=text` | Frase aleatória |
| GET | `/api/quotes/today?lang=&format=text` | Frase do dia |
| GET | `/api/quotes/random.svg` · `/api/quotes/today.svg` · `/api/quotes/:id/card.svg` | Cartões SVG (`?theme=`) |
| GET | `/api/quotes/:id` | Uma frase |
| GET | `/api/tags` · `/api/authors` | Contagens |
| GET | `/api/openapi.json` · `/api/health` | Especificação e estado |
| POST | `/api/quotes` 🔑 | Cadastra (201 + `Location`) |
| PUT / PATCH | `/api/quotes/:id` 🔑 | Substitui / altera campos |
| DELETE | `/api/quotes/:id` 🔑 | Remove (204) |

Exemplos:

```bash
curl "http://localhost:3006/api/quotes/random?tag=paciencia&format=text"
# “Devagar se vai ao longe.” — Provérbio popular brasileiro

curl -X POST http://localhost:3006/api/quotes \
  -H "Content-Type: application/json" -H "X-Api-Key: $ADMIN_KEY" \
  -d '{"text":"Feito é melhor que perfeito.","author":"Autor desconhecido","tags":["trabalho"]}'
```

Erros seguem sempre o formato `{ "error": { "code", "message", "details" } }`, por exemplo `validation_failed`, `duplicate_quote`, `missing_api_key`, `invalid_api_key`, `writes_disabled`, `quote_not_found`, `no_quotes`, `invalid_parameter`, `rate_limited`.

## Tecnologias

- **Node.js 22.13+**: `node:http` e `node:sqlite` (nenhuma dependência de produção no servidor)
- **JavaScript (ES Modules)** + **Vite** na página
- **Vitest** (com jsdom); fontes DM Serif Display e Onest via `@fontsource`

## Configuração

Copie `.env.example` para `.env`:

| Variável | Padrão | Descrição |
|---|---|---|
| `PORT` / `HOST` | `3006` / `127.0.0.1` | Endereço da API |
| `DATABASE_FILE` | `data/quotes.db` | Banco SQLite (criado e populado na primeira execução) |
| `ADMIN_KEY` | vazio | Chave para escrita (mínimo de 16 caracteres). Vazia = só leitura |
| `CORS_ORIGINS` | `*` | Origens liberadas no navegador |
| `RATE_LIMIT` | `120` | Requisições por minuto por cliente |
| `TRUST_PROXY` | `false` | `true` atrás de proxy reverso |

Gere uma chave forte com:

```bash
node -e "console.log(crypto.randomBytes(24).toString('base64url'))"
```

A pasta `data/` e o `.env` estão no `.gitignore`.

## Instalação e execução

> **No Windows:** dois cliques em `iniciar.bat` instalam as dependências (só na primeira vez) e abrem o projeto.

Requisitos: **Node.js 22.13 ou mais novo** (por causa do `node:sqlite`) e npm. Funciona no Windows, Linux e macOS.

```bash
git clone https://github.com/CodeWhispering/quotes-api.git
cd quotes-api
npm install
npm run dev      # API (3006) + página (5173) — abra http://localhost:5173
```

Produção:

```bash
npm run build
npm start        # API e página em http://localhost:3006
```

O Node 22 marca o `node:sqlite` como experimental; o servidor esconde só esse aviso.

## Estrutura

```
quotes-api/
├── server/
│   ├── index.js       # .env, banco, frases iniciais e servidor
│   ├── app.js         # Rotas, autenticação por chave, formatos JSON/texto/SVG
│   ├── quotes.js      # Repositório SQLite, validação, busca, aleatória e frase do dia
│   ├── db.js          # Abertura do banco, migrações e transações
│   ├── card.js        # Cartão SVG (quebra de linha e escape de XML)
│   ├── openapi.js     # Especificação OpenAPI 3.1
│   ├── seed-data.js   # 50 provérbios populares (pt, en, es)
│   ├── text.js        # Normalização de texto e tags
│   └── http.js        # Roteador, JSON, CORS, limite de requisições, estáticos
├── src/               # Página (main.js, cliente da API)
└── tests/             # Vitest
```

## Testes

```bash
npm test
```

33 testes:

- repositório com SQLite em memória: frases iniciais, busca sem acentos (com `%` e `_` escapados), filtros, paginação, sorteio com exclusão, frase do dia estável, duplicatas, edição parcial e remoção em cascata das tags
- validação por campo e cartão SVG (quebra de linha, escape de `<script>`, temas)
- API real em porta aleatória: CORS, parâmetros, JSON/texto/SVG, OpenAPI, autenticação (`X-Api-Key` e Bearer), 201/204/401/403/404/409/422
- infraestrutura HTTP compartilhada
- página em jsdom contra a API real (rodando num processo separado): sorteio, temas, frase do dia, cartão, busca, paginação e administração completa

## Capturas de tela

| Cartão para README e busca | Administração | Mobile |
|---|---|---|
| ![Incorporar](screenshots/embed.png) | ![Administração](screenshots/admin.png) | ![Mobile](screenshots/mobile.png) |

## Licença

MIT. As frases iniciais são provérbios populares de domínio público.
