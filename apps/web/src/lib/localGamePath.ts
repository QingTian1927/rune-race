import { LOCAL_MAX_BOTS, LOCAL_MIN_BOTS } from '@rune-race/bot-ai'

export { LOCAL_MAX_BOTS, LOCAL_MIN_BOTS }

/** Settings of a game against the computer live in the URL: `/local?bots=3&runes=1`. */
export function buildLocalGamePath(botCount: number, runesEnabled: boolean): string {
  return `/local?bots=${botCount}&runes=${runesEnabled ? 1 : 0}`
}

export function parseLocalBotCount(raw: string | null): number {
  const parsed = Number.parseInt(raw ?? '', 10)
  if (!Number.isFinite(parsed)) return LOCAL_MAX_BOTS
  return Math.min(LOCAL_MAX_BOTS, Math.max(LOCAL_MIN_BOTS, parsed))
}

/** Runes are on unless the URL explicitly turns them off. */
export function parseLocalRunes(raw: string | null): boolean {
  return raw !== '0'
}
