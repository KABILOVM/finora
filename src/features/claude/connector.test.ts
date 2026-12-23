// @vitest-environment node
import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { handle, type Rpc } from '../../../supabase/functions/claude-connector/index';

const KEY = 'smk_abc';
const HASH = createHash('sha256').update(KEY).digest('hex');

const ok: Rpc = async () => ({ data: { wallets: [] }, error: null });
const post = (body: unknown, auth: string | null = `Bearer ${KEY}`) =>
  new Request('https://x.test/functions/v1/claude-connector', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(auth ? { authorization: auth } : {}) },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
const msg = (method: string, params?: unknown) => ({ jsonrpc: '2.0', id: 1, method, params });
const call = (name: string, args?: unknown) => msg('tools/call', { name, arguments: args });
const body = async (res: Response) => (await res.json()) as any;

describe('коннектор Claude', () => {
  it('без ключа и с неверным ключом — 401', async () => {
    expect((await handle(post(msg('initialize'), null), ok)).status).toBe(401);
    const bad: Rpc = async () => ({ data: null, error: { code: '28000', message: 'Ключ не найден или отозван' } });
    expect((await handle(post(msg('initialize')), bad)).status).toBe(401);
  });

  it('GET — 405, мусор — ошибка разбора, уведомление — 202', async () => {
    expect((await handle(new Request('https://x.test/'), ok)).status).toBe(405);
    expect((await body(await handle(post('{'), ok))).error.code).toBe(-32700);
    expect((await handle(post({ jsonrpc: '2.0', method: 'notifications/initialized' }), ok)).status).toBe(202);
  });

  it('initialize и список инструментов', async () => {
    const init = await body(await handle(post(msg('initialize', { protocolVersion: '2025-06-18' })), ok));
    expect(init.result).toMatchObject({ protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'sumoima' } });
    const list = await body(await handle(post(msg('tools/list')), ok));
    expect(list.result.tools.map((t: any) => t.name)).toEqual(['get_context', 'list_operations', 'get_summary', 'add_operations']);
  });

  it('инструменты вызывают функции базы с хешем ключа, сам ключ не уходит', async () => {
    const rpc = vi.fn(ok);
    await handle(post(call('list_operations', { from: '2026-12-01', limit: 5 })), rpc);
    expect(rpc).toHaveBeenLastCalledWith('api_operations', { p_key_hash: HASH, p_from: '2026-12-01', p_to: null, p_limit: 5, p_offset: 0 });
    await handle(post(call('get_summary', {})), rpc);
    expect(rpc).toHaveBeenLastCalledWith('api_summary', { p_key_hash: HASH, p_from: null, p_to: null });
    await handle(post(call('add_operations', { operations: [{ request_id: 'a' }] })), rpc);
    expect(rpc).toHaveBeenLastCalledWith('api_add', { p_key_hash: HASH, p_ops: [{ request_id: 'a' }] });
    expect(JSON.stringify(rpc.mock.calls)).not.toContain(KEY);
  });

  it('понятные ошибки данных доходят до Claude, внутренние — нет', async () => {
    const failing = (code: string, message: string): Rpc => async (fn) =>
      fn === 'api_context' ? { data: {}, error: null } : { data: null, error: { code, message } };
    const known = await body(await handle(post(call('get_summary')), failing('22023', 'Кошелёк не найден')));
    expect(known.result).toEqual({ isError: true, content: [{ type: 'text', text: 'Кошелёк не найден' }] });
    const secret = await body(await handle(post(call('get_summary')), failing('42P01', 'relation private.x')));
    expect(secret.result.isError).toBe(true);
    expect(JSON.stringify(secret)).not.toContain('private');
  });

  it('неизвестный инструмент и метод', async () => {
    expect((await body(await handle(post(call('drop_all')), ok))).error.code).toBe(-32602);
    expect((await body(await handle(post(msg('resources/list')), ok))).error.code).toBe(-32601);
  });
});
