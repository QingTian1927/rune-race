/** Server-issued account ids are UUIDs; local guest ids use the `anon-` prefix and bots use `bot-`. */
const ACCOUNT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export function isLikelyUserId(id: string): boolean {
  return ACCOUNT_ID.test(id) && !id.startsWith('anon-')
}
