import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { render, screen, user, waitFor } from '@/components/testUtils';
import { connectorUrl, hashKey, newKey } from './apiKeys';
import { ClaudeKeys } from './ClaudeSection';

interface Row { id: string; name: string; scope: string; key_hash: string; created_at: string; last_used_at: null; revoked_at: string | null }

/** Поддельный клиент: только то, что раздел делает с таблицей api_keys. */
function fakeClient(rows: Row[] = [], fail = false) {
  const reply = <T,>(data: T) => Promise.resolve(fail ? { data: null, error: { message: 'x' } } : { data, error: null });
  const from = () => ({
    select: () => ({ is: () => ({ order: () => reply(rows.filter((r) => !r.revoked_at)) }) }),
    insert: (row: Pick<Row, 'name' | 'scope' | 'key_hash'>) => {
      if (!fail) rows.push({ ...row, id: `k${rows.length}`, created_at: '2026-12-23T10:00:00Z', last_used_at: null, revoked_at: null });
      return reply(null);
    },
    update: (patch: { revoked_at: string }) => ({
      eq: (_: string, id: string) => {
        rows.find((r) => r.id === id)!.revoked_at = patch.revoked_at;
        return reply(null);
      },
    }),
  });
  return { client: { from } as unknown as SupabaseClient, rows };
}

const newKeyShown = () => document.querySelector('[data-testid="claude-new-key"]');

describe('ключи', () => {
  it('случайный ключ smk_, хеш — SHA-256, адрес коннектора', async () => {
    expect(newKey()).toMatch(/^smk_[A-Za-z0-9_-]{43}$/);
    expect(newKey()).not.toBe(newKey());
    expect(await hashKey('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(connectorUrl('https://a.supabase.co/')).toBe('https://a.supabase.co/functions/v1/claude-connector');
  });
});

describe('раздел «Claude»', () => {
  it('создаёт ключ, показывает его один раз, в базу уходит только хеш; отзыв убирает из списка', async () => {
    const { client, rows } = fakeClient();
    render(<ClaudeKeys client={client} url="https://a.supabase.co/functions/v1/claude-connector" />);
    await user.click(screen.getByRole('button', { name: 'Создать ключ' }));
    await waitFor(() => expect(newKeyShown()).not.toBeNull());
    const shown = newKeyShown()!.textContent!;
    expect(shown).toMatch(/^smk_/);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ name: 'Claude', scope: 'write', key_hash: await hashKey(shown) });
    expect(JSON.stringify(rows)).not.toContain(shown);
    await user.click(screen.getByRole('button', { name: 'Отозвать ключ «Claude»' }));
    await user.click(screen.getByRole('button', { name: 'Отозвать' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Отозвать ключ «Claude»' })).toBeNull());
    expect(newKeyShown()).toBeNull();
  });

  it('ошибка сервера видна, ключ не показывается', async () => {
    render(<ClaudeKeys client={fakeClient([], true).client} url="u" />);
    await user.click(screen.getByRole('button', { name: 'Создать ключ' }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeNull());
    expect(newKeyShown()).toBeNull();
  });
});
