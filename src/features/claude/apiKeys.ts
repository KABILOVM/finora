/** Ключи коннектора Claude: создаются на устройстве, в базе (public.api_keys) лежит только SHA-256. */
export const CLAUDE_DEVICE_ID = 'claude';

export type KeyScope = 'read' | 'write';

export function newKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return `smk_${btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;
}

export async function hashKey(key: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function connectorUrl(supabaseUrl: string): string {
  return `${supabaseUrl.replace(/\/+$/, '')}/functions/v1/claude-connector`;
}
