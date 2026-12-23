/** Edge Function «claude-connector»: MCP-сервер (HTTP) для Claude. Ключ пользователя — в заголовке Authorization: Bearer. «Verify JWT» ОБЯЗАТЕЛЬНО выключить. Подробности в README. */
export type Rpc = (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { code?: string; message: string } | null }>;

const MAX_BODY = 200_000;
const date = { type: 'string', description: 'ГГГГ-ММ-ДД' };
const period = { from: { ...date, description: 'С какой даты, ГГГГ-ММ-ДД' }, to: { ...date, description: 'По какую дату, ГГГГ-ММ-ДД' } };

const TOOLS = [
  {
    name: 'get_context',
    description: 'Кошельки пользователя с остатками, категории и основная валюта. Вызови перед добавлением операций: нужны точные названия.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'list_operations',
    description: 'Операции за период, новые сверху. total — сколько всего; листай через offset.',
    inputSchema: { type: 'object', properties: { ...period, limit: { type: 'integer', minimum: 1, maximum: 200 }, offset: { type: 'integer', minimum: 0 } } },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'get_summary',
    description: 'Доходы и расходы за период в основной валюте: всего, по категориям и по месяцам. Долги и корректировки остатка не считаются. excluded — сколько операций не вошло (другая прежняя основная валюта).',
    inputSchema: { type: 'object', properties: period },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'add_operations',
    description:
      'Добавить расходы, доходы или переводы (до 50, всё или ничего). Названия wallet и category бери из get_context; не выдумывай. request_id — новый уникальный для каждой операции; при повторе после ошибки связи используй тот же, чтобы не задвоить. Если неясны кошелёк или сумма — спроси пользователя.',
    inputSchema: {
      type: 'object',
      required: ['operations'],
      properties: {
        operations: {
          type: 'array',
          minItems: 1,
          maxItems: 50,
          items: {
            type: 'object',
            required: ['request_id', 'kind', 'amount', 'wallet', 'date'],
            properties: {
              request_id: { type: 'string', maxLength: 100 },
              kind: { type: 'string', enum: ['expense', 'income', 'transfer'] },
              amount: { type: 'number', exclusiveMinimum: 0, description: 'Сумма в валюте кошелька' },
              wallet: { type: 'string', description: 'Кошелёк; для перевода — откуда' },
              to_wallet: { type: 'string', description: 'Только перевод: куда' },
              to_amount: { type: 'number', description: 'Только перевод между разными валютами: сколько зачислено' },
              category: { type: 'string', description: 'Для расхода и дохода; можно не указывать' },
              date,
              note: { type: 'string', maxLength: 500 },
            },
          },
        },
      },
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  },
];

const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
const int = (v: unknown, fallback: number): number => (Number.isInteger(v) ? (v as number) : fallback);

const CALLS: Record<string, (a: Record<string, unknown>) => [string, Record<string, unknown>]> = {
  get_context: () => ['api_context', {}],
  list_operations: (a) => ['api_operations', { p_from: str(a.from), p_to: str(a.to), p_limit: int(a.limit, 100), p_offset: int(a.offset, 0) }],
  get_summary: (a) => ['api_summary', { p_from: str(a.from), p_to: str(a.to) }],
  add_operations: (a) => ['api_add', { p_ops: a.operations ?? null }],
};

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8' } });
const result = (id: unknown, value: unknown) => json(200, { jsonrpc: '2.0', id, result: value });
const failure = (id: unknown, code: number, message: string) => json(200, { jsonrpc: '2.0', id, error: { code, message } });

async function sha256(text: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function handle(req: Request, rpc: Rpc): Promise<Response> {
  if (req.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'POST' } });
  const key = /^Bearer\s+(smk_\S{1,100})$/i.exec(req.headers.get('authorization') ?? '')?.[1];
  if (!key) return json(401, { error: 'unauthorized' });
  const raw = await req.text();
  if (raw.length > MAX_BODY) return json(413, { error: 'too_large' });
  let m: { id?: unknown; method?: unknown; params?: Record<string, unknown> };
  try {
    m = JSON.parse(raw);
    if (typeof m !== 'object' || m === null || typeof m.method !== 'string') throw new Error();
  } catch {
    return failure(null, -32700, 'Parse error');
  }

  const p_key_hash = await sha256(key);
  // инструменты проверяют ключ сами; для остальных сообщений проверяем здесь, чтобы отозванный ключ не выглядел рабочим
  if (m.method !== 'tools/call') {
    const check = await rpc('api_context', { p_key_hash });
    if (check.error) return check.error.code === '28000' ? json(401, { error: 'unauthorized' }) : json(500, { error: 'server' });
  }
  if (m.id === undefined) return new Response(null, { status: 202 });

  switch (m.method) {
    case 'initialize':
      return result(m.id, {
        protocolVersion: str(m.params?.protocolVersion) ?? '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: 'sumoima', version: '1.0.0' },
        instructions: 'Личный учёт денег Sumoima. Отвечай по-русски. Изменять и удалять записи нельзя — только читать и добавлять.',
      });
    case 'ping':
      return result(m.id, {});
    case 'tools/list':
      return result(m.id, { tools: TOOLS });
    case 'tools/call': {
      const name = String(m.params?.name ?? '');
      const make = Object.hasOwn(CALLS, name) ? CALLS[name] : undefined;
      if (!make) return failure(m.id, -32602, 'Unknown tool');
      const [fn, args] = make((m.params?.arguments ?? {}) as Record<string, unknown>);
      const { data, error } = await rpc(fn, { p_key_hash, ...args });
      if (!error) return result(m.id, { content: [{ type: 'text', text: JSON.stringify(data) }] });
      if (error.code === '28000') return json(401, { error: 'unauthorized' });
      // 22xxx — наши понятные сообщения и неверные значения от клиента; остальное не раскрываем
      if (!error.code?.startsWith('22')) console.error(`${fn}: ${error.code} ${error.message}`);
      const text = error.code?.startsWith('22') ? error.message : 'Не получилось выполнить запрос. Попробуйте позже.';
      return result(m.id, { isError: true, content: [{ type: 'text', text }] });
    }
    default:
      return failure(m.id, -32601, 'Method not found');
  }
}

/* c8 ignore start -- точка входа в Supabase */
declare const Deno: { env: { get(name: string): string | undefined }; serve(handler: (req: Request) => Promise<Response>): void };

const rpcOverRest: Rpc = async (fn, args) => {
  const base = (Deno.env.get('SUPABASE_URL') ?? '').replace(/\/+$/, ''), service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  try {
    const res = await fetch(`${base}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: { apikey: service, authorization: `Bearer ${service}`, 'content-type': 'application/json' },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(20_000),
    });
    const body = await res.json();
    return res.ok ? { data: body, error: null } : { data: null, error: body as { code?: string; message: string } };
  } catch (e) {
    return { data: null, error: { message: String(e) } };
  }
};

if (typeof Deno !== 'undefined') Deno.serve((req) => handle(req, rpcOverRest));
