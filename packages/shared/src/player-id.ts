/** Client-side fallback ids (`anon-<uuid>`) used before the server creates a guest account. */
export function isLegacyLocalPlayerId(playerId: string): boolean {
  return playerId.startsWith('anon-')
}
