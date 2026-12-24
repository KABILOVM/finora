import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getDefaultClient } from '@/auth/supabaseClient';
import { readCloudConfig } from '@/auth/config';
import { Button } from '@/components/Button';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Field, inputClasses } from '@/components/Field';
import { Notice } from '@/components/Notice';
import { copyText } from '@/features/settings/copyText';
import { SettingsSection } from '@/features/settings/SettingsSection';
import { useSyncEnabled } from '@/sync/syncContext';
import { connectorUrl, hashKey, newKey, type KeyScope } from './apiKeys';

interface KeyRow {
  id: string;
  name: string;
  scope: KeyScope;
  created_at: string;
  last_used_at: string | null;
}

const day = (iso: string): string => new Date(iso).toLocaleDateString('ru-RU');
const FAILED = 'Не получилось. Проверьте интернет; если повторяется, обновите таблицы в Supabase (supabase/schema.sql).';

/** Раздел «Claude»: ключи, по которым Claude читает данные и добавляет операции. Только в облачном режиме. */
export function ClaudeSection() {
  const cloud = useSyncEnabled();
  const client = getDefaultClient();
  const config = readCloudConfig(import.meta.env as Record<string, unknown>);
  if (!cloud || !client || !config) return null;
  return <ClaudeKeys client={client} url={connectorUrl(config.url)} />;
}

export function ClaudeKeys({ client, url }: { client: SupabaseClient; url: string }) {
  const [keys, setKeys] = useState<KeyRow[]>([]);
  const [name, setName] = useState('Claude');
  const [scope, setScope] = useState<KeyScope>('write');
  const [created, setCreated] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<KeyRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error: e } = await client
      .from('api_keys')
      .select('id,name,scope,created_at,last_used_at')
      .is('revoked_at', null)
      .order('created_at');
    if (!e) setKeys((data ?? []) as KeyRow[]);
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  const create = async () => {
    setBusy(true);
    setError(null);
    setCreated(null);
    const key = newKey();
    const { error: e } = await client.from('api_keys').insert({ name: name.trim() || 'Claude', scope, key_hash: await hashKey(key) });
    if (e) setError(FAILED);
    else {
      setCreated(key);
      await load();
    }
    setBusy(false);
  };

  const revoke = async () => {
    if (!revoking) return;
    setBusy(true);
    setError(null);
    const { error: e } = await client.from('api_keys').update({ revoked_at: new Date().toISOString() }).eq('id', revoking.id);
    if (e) setError(FAILED);
    else {
      setCreated(null);
      await load();
    }
    setRevoking(null);
    setBusy(false);
  };

  const copy = async (what: string, text: string) => setCopied((await copyText(text)) ? what : null);

  return (
    <SettingsSection
      title="Claude"
      info="Claude сможет читать ваши операции и, если разрешите, добавлять новые. Менять и удалять записи он не может. Всё, что он прочитает, получает компания Anthropic."
    >
      <div className="flex flex-col gap-1">
        <p className="text-sm font-semibold">Адрес коннектора</p>
        <p className="break-all text-sm text-muted">{url}</p>
        <Button variant="secondary" onClick={() => void copy('url', url)}>
          {copied === 'url' ? 'Адрес скопирован' : 'Скопировать адрес'}
        </Button>
      </div>

      <Field id="claude-key-name" label="Название ключа">
        <input id="claude-key-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} className={inputClasses(false)} />
      </Field>
      <Field id="claude-key-scope" label="Что разрешено">
        <select id="claude-key-scope" value={scope} onChange={(e) => setScope(e.target.value as KeyScope)} className={`${inputClasses(false)} min-h-[48px]`}>
          <option value="write">Читать и добавлять операции</option>
          <option value="read">Только читать</option>
        </select>
      </Field>
      <Button loading={busy && !revoking} disabled={busy} onClick={() => void create()}>
        Создать ключ
      </Button>

      {error && <Notice tone="danger">{error}</Notice>}
      {created && (
        <Notice tone="warning">
          <p className="font-semibold">Скопируйте ключ сейчас: второй раз он не покажется.</p>
          <p data-testid="claude-new-key" className="my-2 break-all font-mono text-sm">
            {created}
          </p>
          <Button variant="secondary" onClick={() => void copy(created, created)}>
            {copied === created ? 'Ключ скопирован' : 'Скопировать ключ'}
          </Button>
        </Notice>
      )}

      {keys.length > 0 && (
        <ul className="flex flex-col divide-y divide-border border-t border-border">
          {keys.map((k) => (
            <li key={k.id} className="flex items-center gap-3 py-2">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{k.name}</span>
                <span className="block text-sm text-muted">
                  {k.scope === 'write' ? 'чтение и добавление' : 'только чтение'} · создан {day(k.created_at)}
                  {k.last_used_at ? ` · был в деле ${day(k.last_used_at)}` : ''}
                </span>
              </span>
              <Button variant="ghost" disabled={busy} onClick={() => setRevoking(k)} aria-label={`Отозвать ключ «${k.name}»`}>
                Отозвать
              </Button>
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={revoking !== null}
        title="Отозвать ключ?"
        message="Claude сразу потеряет доступ по этому ключу."
        confirmLabel="Отозвать"
        danger
        loading={busy}
        onConfirm={() => void revoke()}
        onCancel={() => setRevoking(null)}
      />
    </SettingsSection>
  );
}
