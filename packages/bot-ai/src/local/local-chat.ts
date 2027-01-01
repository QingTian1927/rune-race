import {
  CHAT_HISTORY_LIMIT,
  CHAT_MAX_TEXT_LENGTH,
  type BotProfile,
  type ChatMessage,
  type GameEvent,
  type GameState,
} from '@rune-race/shared'
import { pickChatMessage, shouldChatOnTrigger } from '../chat/templates.js'
import { getAnimationPaddingMs } from '../decide.js'
import type { BotChatTrigger, Rng } from '../types.js'

/**
 * The pretend chat of a game against the computer. Nothing is sent anywhere: bots comment on what
 * happens in the game (same phrases and odds as the server's BotManager) and answer the human with
 * a canned line.
 */

const BOT_CHAT_COOLDOWN_MS = 8_000
const MIN_DELAY_MS = 700
const DELAY_SPREAD_MS = 2_000

export const LOCAL_CHAT_NOTICE = 'Chat giả lập với bot — tin nhắn không gửi đi đâu cả.'

const TRAP_CARDS = ['BACK_3', 'BACK_4', 'BACK_5', 'FREEZE', 'SEND_HOME']

/** First matching pattern wins; the last entry catches everything else. */
const REPLIES: Array<{ pattern: RegExp; lines: string[] }> = [
  {
    pattern: /\b(hi|hello|helo|alo|chao)\b|chào|xin chào/i,
    lines: ['helooo :v', 'chào bạn nha', 'alo alo tui đây', 'hi hi, chơi vui nha', 'chào, đừng đá tui nhé'],
  },
  {
    pattern: /\bgg\b|\bwp\b/i,
    lines: ['gg wp :v', 'gg nha', 'gg, ván hay đó', 'chưa hết mà gg gì :v'],
  },
  {
    pattern: /haha|hihi|hehe|kkk|:v|=\)\)/i,
    lines: ['kkk', 'cười gì đó :v', 'hehe', 'vui ha =))', 'cười trước coi chừng khóc sau nha'],
  },
  {
    pattern: /ngu|gà|noob|dở|tệ/i,
    lines: ['ơ kìa, nặng lời quá :(', 'để rồi coi ai gà :v', 'bot cũng biết buồn đó', 'chơi xong rồi hẵng nói nha'],
  },
  {
    pattern: /\?/,
    lines: ['ai biết đâu :v', 'bí mật nha', 'hỏi khó quá', 'để tui tung xúc xắc rồi tính', 'chắc vậy á'],
  },
  {
    pattern: /./,
    lines: ['ừa ừa', 'ok nha', 'công nhận', 'thiệt luôn :v', 'tới lượt ai rồi ta', 'đang tập trung, đừng dụ tui'],
  },
]

export interface LocalChatBot {
  id: string
  profile: BotProfile
}

export type LocalChatListener = (messages: ChatMessage[]) => void

interface LocalChatOptions {
  gameId: string
  bots: LocalChatBot[]
  rng: Rng
  now: () => number
  /** Current game state, for sender names and colors. */
  getState: () => GameState
}

export class LocalChat {
  private messages: ChatMessage[] = []
  private nextId = 0
  private replyPending = false
  private readonly listeners = new Set<LocalChatListener>()
  private readonly timers = new Set<ReturnType<typeof setTimeout>>()
  private readonly lastBotChatAt = new Map<string, number>()

  constructor(private readonly options: LocalChatOptions) {
    this.append({ playerId: 'system', playerName: '', playerColor: null, text: LOCAL_CHAT_NOTICE, kind: 'system' })
  }

  getMessages(): ChatMessage[] {
    return this.messages
  }

  subscribe(listener: LocalChatListener): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  onGameStart(): void {
    for (const bot of this.options.bots) this.react(bot, 'game_start', 0)
  }

  /** Lets bots comment on the events of one state change. */
  onEvents(events: GameEvent[]): void {
    const padding = getAnimationPaddingMs(events)
    for (const event of events) {
      for (const { botId, trigger } of this.triggersFor(event)) {
        const bot = this.options.bots.find((b) => b.id === botId)
        if (bot) this.react(bot, trigger, padding)
      }
    }
  }

  onGameFinished(): void {
    const { winnerId } = this.options.getState()
    for (const bot of this.options.bots) this.react(bot, winnerId === bot.id ? 'bot_won' : 'bot_lost', 0)
  }

  /** A message typed by the human. One bot answers, unless an answer is already on its way. */
  send(humanId: string, rawText: string): void {
    const text = rawText.trim().slice(0, CHAT_MAX_TEXT_LENGTH)
    if (!text) return
    this.appendFromPlayer(humanId, text)

    if (this.replyPending) return
    const bot = this.pick(this.options.bots)
    const reply = REPLIES.find((entry) => entry.pattern.test(text))
    if (!bot || !reply) return
    const line = this.pick(reply.lines)!
    this.replyPending = true
    this.later(0, () => {
      this.replyPending = false
      this.appendFromPlayer(bot.id, line)
    })
  }

  stop(): void {
    for (const timer of this.timers) clearTimeout(timer)
    this.timers.clear()
    this.listeners.clear()
  }

  private react(bot: LocalChatBot, trigger: BotChatTrigger, paddingMs: number): void {
    if (!shouldChatOnTrigger(trigger, bot.profile, this.options.rng)) return

    const now = this.options.now()
    const lastAt = this.lastBotChatAt.get(bot.id)
    if (lastAt !== undefined && now - lastAt < BOT_CHAT_COOLDOWN_MS) return
    this.lastBotChatAt.set(bot.id, now)

    const text = pickChatMessage(trigger, bot.profile, this.options.rng)
    // The padding keeps a comment from spoiling a dice roll that is still animating.
    this.later(paddingMs, () => this.appendFromPlayer(bot.id, text))
  }

  private triggersFor(event: GameEvent): Array<{ botId: string; trigger: BotChatTrigger }> {
    const isBot = (id: string) => this.options.bots.some((b) => b.id === id)
    const own = (trigger: BotChatTrigger) =>
      isBot(event.playerId) ? [{ botId: event.playerId, trigger }] : []

    switch (event.type) {
      case 'dice_roll':
        return event.details.result === 6 ? own('bot_rolled_six') : []
      case 'token_captured': {
        const tokenId = String(event.details.capturedTokenId ?? '')
        const victimId = tokenId.slice(0, tokenId.lastIndexOf(':'))
        const result = own('bot_captured_enemy')
        if (victimId !== event.playerId && isBot(victimId)) {
          result.push({ botId: victimId, trigger: 'bot_was_captured' })
        }
        return result
      }
      case 'token_finished': {
        if (isBot(event.playerId)) return own('bot_token_finished')
        // One bot may comment on the human finishing.
        const witness = this.pick(this.options.bots)
        return witness ? [{ botId: witness.id, trigger: 'enemy_token_finished' }] : []
      }
      case 'leave_stable_used':
        return event.details.outcome === 'spawned' ? own('bot_spawned') : []
      case 'marker_triggered':
        return TRAP_CARDS.includes(String(event.details.cardType ?? '')) ? own('bot_hit_trap') : []
      default:
        return []
    }
  }

  private pick<T>(items: T[]): T | undefined {
    return items[Math.floor(this.options.rng() * items.length)]
  }

  private later(extraMs: number, run: () => void): void {
    const delay = extraMs + MIN_DELAY_MS + this.options.rng() * DELAY_SPREAD_MS
    const timer = setTimeout(() => {
      this.timers.delete(timer)
      run()
    }, delay)
    this.timers.add(timer)
  }

  private appendFromPlayer(playerId: string, text: string): void {
    const player = this.options.getState().players.find((p) => p.id === playerId)
    if (!player) return
    this.append({ playerId, playerName: player.name, playerColor: player.color, text, kind: 'user' })
  }

  private append(message: Omit<ChatMessage, 'id' | 'lobbyId' | 'sentAt'>): void {
    this.nextId += 1
    this.messages = [
      ...this.messages,
      {
        ...message,
        id: `${this.options.gameId}-chat-${this.nextId}`,
        lobbyId: this.options.gameId,
        sentAt: new Date(this.options.now()).toISOString(),
      },
    ].slice(-CHAT_HISTORY_LIMIT)
    for (const listener of [...this.listeners]) listener(this.messages)
  }
}
