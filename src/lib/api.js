/** Cliente da API de frases usado pela interface. */
export class ApiError extends Error {
  constructor(message, { status = 0, code = 'network', fields } = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

export function createApi({ fetchImpl = (...a) => globalThis.fetch(...a), getKey = () => '' } = {}) {
  async function request(method, path, body) {
    const headers = { Accept: 'application/json' };
    if (body) headers['Content-Type'] = 'application/json';
    if (method !== 'GET' && getKey()) headers['X-Api-Key'] = getKey();
    let res;
    try {
      res = await fetchImpl(path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    } catch {
      throw new ApiError('Não foi possível falar com a API. Ela está rodando?');
    }
    if (res.status === 204) return null;
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      throw new ApiError(data?.error?.message ?? `Erro ${res.status}.`, { status: res.status, code: data?.error?.code, fields: data?.error?.details?.fields });
    }
    return data;
  }

  const qs = (params) => {
    const s = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== null)).toString();
    return s ? `?${s}` : '';
  };

  return {
    random: (p = {}) => request('GET', `/api/quotes/random${qs(p)}`),
    today: (p = {}) => request('GET', `/api/quotes/today${qs(p)}`),
    list: (p = {}) => request('GET', `/api/quotes${qs(p)}`),
    tags: () => request('GET', '/api/tags'),
    openapi: () => request('GET', '/api/openapi.json'),
    create: (body) => request('POST', '/api/quotes', body),
    replace: (id, body) => request('PUT', `/api/quotes/${id}`, body),
    remove: (id) => request('DELETE', `/api/quotes/${id}`),
  };
}
