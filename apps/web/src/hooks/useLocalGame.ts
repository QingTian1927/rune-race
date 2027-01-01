import { useCallback, useEffect, useRef, useState } from 'react'
import { LocalGame } from '@rune-race/bot-ai'
import type {
  ChatMessage,
  ClientGameSnapshot,
  RuneCardType,
  RuneClientView,
} from '@rune-race/shared'
import { usePresentationGameState } from './usePresentationGameState'

export type LocalGameConfig = {
  humanId: string
  humanName: string
  botCount: number
  runesEnabled: boolean
}

/**
 * A game against the computer that runs entirely in this tab: the game engine and the bots live in
 * `LocalGame`, so no server connection is involved. Mirrors the shape of `useGameSocket` so the same
 * `GameView` can render either. A new game starts whenever the config changes (or the page reloads).
 * Pass `null` to wait, e.g. while the player's identity is still loading.
 */
export function useLocalGame(config: LocalGameConfig | null) {
  const [error, setError] = useState<string | null>(null)
  const [runeView, setRuneView] = useState<RuneClientView | null>(null)
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([])
  const { displayState, isPresentingDice, rollTrigger, applyAuthoritativeState } =
    usePresentationGameState()
  const gameRef = useRef<LocalGame | null>(null)

  const humanId = config?.humanId
  const humanName = config?.humanName
  const botCount = config?.botCount
  const runesEnabled = config?.runesEnabled

  useEffect(() => {
    if (humanId === undefined || humanName === undefined) return
    if (botCount === undefined || runesEnabled === undefined) return

    const game = new LocalGame({ humanId, humanName, botCount, runesEnabled })
    gameRef.current = game

    const apply = (snapshot: ClientGameSnapshot) => {
      applyAuthoritativeState(snapshot.state, { deltaEvents: snapshot.events })
      setRuneView(snapshot.runeView)
    }

    // The first snapshot carries the full event history, so the presentation hook shows it at once.
    apply(game.getSnapshot())
    const unsubscribe = game.subscribe(apply)
    setChatMessages(game.getChatMessages())
    const unsubscribeChat = game.subscribeChat(setChatMessages)
    game.start()

    return () => {
      unsubscribe()
      unsubscribeChat()
      game.stop()
      if (gameRef.current === game) gameRef.current = null
    }
  }, [applyAuthoritativeState, botCount, humanId, humanName, runesEnabled])

  /** Runs a human command; the engine's refusal (not your turn, wrong phase...) is surfaced as `error`. */
  const run = useCallback((command: (game: LocalGame) => void) => {
    const game = gameRef.current
    if (!game) return
    try {
      command(game)
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không thực hiện được thao tác')
    }
  }, [])

  const sendChat = useCallback((text: string) => gameRef.current?.sendChat(text), [])

  const roll = useCallback(() => {
    if (isPresentingDice) return
    run((game) => game.roll())
  }, [isPresentingDice, run])

  const chooseMove = useCallback(
    (moveId: string) => {
      if (isPresentingDice) return
      run((game) => game.chooseMove(moveId))
    },
    [isPresentingDice, run],
  )

  const drawCards = useCallback(
    (count: number) => run((game) => game.drawCards(count)),
    [run],
  )
  const confirmDraw = useCallback(() => run((game) => game.confirmDraw()), [run])
  const finishDraw = useCallback(() => run((game) => game.finishDraw()), [run])
  const placeMarker = useCallback(
    (heldCardId: string, cellId: number, displayedIdentityId: string) =>
      run((game) => game.placeMarker(heldCardId, cellId, displayedIdentityId)),
    [run],
  )
  const confirmPlacementReady = useCallback(
    () => run((game) => game.confirmPlacementReady()),
    [run],
  )
  const useLeaveStable = useCallback(
    (heldCardId: string) => run((game) => game.useLeaveStable(heldCardId)),
    [run],
  )
  const selectHonestyReward = useCallback(
    (cardType: RuneCardType) => run((game) => game.selectHonestyReward(cardType)),
    [run],
  )
  const chooseSwap = useCallback(
    (targetTokenId: string) => run((game) => game.chooseSwap(targetTokenId)),
    [run],
  )

  return {
    gameState: displayState,
    runeView,
    isPresentingDice,
    error,
    rollTrigger,
    roll,
    chooseMove,
    drawCards,
    confirmDraw,
    finishDraw,
    placeMarker,
    confirmPlacementReady,
    useLeaveStable,
    selectHonestyReward,
    chooseSwap,
    chatMessages,
    sendChat,
  }
}
