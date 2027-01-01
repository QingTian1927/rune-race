import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { useProgress } from '@react-three/drei'
import type { Player, GameState, RuneCardType, RuneClientView } from '@rune-race/shared'
import {
  captureCoinDeltaFromEvent,
  computeCoinSettlement,
  DEFAULT_HOUSE_ID,
  formatCoinAmount,
  isBoardMarkerCardType,
  isCoinEligiblePlayer,
  isHouseSkinId,
  RUNE_DRAW_HAND_THRESHOLD,
  RUNE_MAX_DRAW_PER_PLAYER,
  type HeldCard,
} from '@rune-race/shared'
import {
  areOnlyStableExitMoves,
  canSpawnFromLeaveStable,
  listValidPlacementCellIds,
  pickAutoSpawnMove,
} from '@rune-race/game-engine'
import { placementRejectMessage } from '../lib/runeMarkerDisplay'
import { RUNE_CARD_LABELS } from '../lib/runeAssets'
import { HandArrayPanel } from './hud/HandArrayPanel'
import { HonestyRewardOverlay } from './hud/HonestyRewardOverlay'
import { RuneCardPreviewOverlay } from './hud/RuneCardPreviewOverlay'
import { RuneDrawRevealOverlay } from './hud/RuneDrawRevealOverlay'
import { RuneTriggerFlashOverlay } from './hud/RuneTriggerFlashOverlay'
import { RuneTriggerFlashProvider } from '../contexts/RuneTriggerFlashContext'
import { useBoardImpactFeedback } from '../hooks/useBoardImpactFeedback'
import BoardScene from '../scenes/BoardScene'
import type { CameraDebugInfo } from '../config/cameraConfig'
import CameraDevMenu from './dev/CameraDevMenu'
import { BoardLayoutData, createInitialEditorState, EditorMode } from '../utils/boardEditorState'
import { BoardEditorControls } from '../components/BoardEditor'
import type { BoardImpactFeedback } from '../lib/boardImpact'
import { CurrentTurnPanel } from './hud/CurrentTurnPanel'
import { MyPlayerPanel } from './hud/MyPlayerPanel'
import { FinishOrderPanel } from './hud/FinishOrderPanel'
import { GameEndOverlay } from './hud/GameEndOverlay'
import { YourTurnBanner } from './hud/YourTurnBanner'
import { RollDiceButton } from './hud/RollDiceButton'
import { PhaseCountdownBar } from './hud/PhaseCountdownBar'
import { usePhaseCountdown } from '../hooks/usePhaseCountdown'
import { usePlayerAvatars } from '../hooks/usePlayerAvatars'
import { usePlayerHouseSkins } from '../hooks/usePlayerHouseSkins'
import { usePlayerProfile } from '../hooks/usePlayerProfile'
import { ConfirmDialog } from './ui/ConfirmDialog'
import { GameSettingsOverlay } from './hud/GameSettingsOverlay'
import { LandscapeHintOverlay } from './hud/LandscapeHintOverlay'
import { useAudioSettings } from '../hooks/useAudioSettings'
import { useGraphicsQuality } from '../hooks/useGraphicsQuality'
import { useLandscapeHint } from '../hooks/useLandscapeHint'
import { useFullscreen } from '../hooks/useFullscreen'

const TURN_ROLL_TIMEOUT_MS = 10_000
const TURN_MOVE_CHOICE_TIMEOUT_MS = 20_000

function LoadingOverlay({ active, progress }: { active: boolean; progress: number }) {
  if (!active) return null
  return (
    <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
      <div className="game-hud-backdrop" aria-hidden />
      <div className="game-hud-loading-card">
        <div className="game-hud-loading-spinner" aria-hidden />
        <p className="game-hud-loading-text">Đang tải bàn cờ… {Math.round(progress)}%</p>
      </div>
    </div>
  )
}

export type GameViewProps = {
  gameState: GameState
  rollTrigger: number
  onRoll: () => void
  onSelectMove: (moveId: string) => void
  /** Navigate here when leaving or auto-returning if `onLeave` is not set (local mock). */
  backHref?: string
  canRoll?: boolean
  /** Local mock: auto-resolve after dice animation */
  autoResolveRolled?: boolean
  isPresentingDice?: boolean
  /** When set, move-selection arrows only show for this player (online). */
  localPlayerId?: string
  localAvatarEmoji?: string | null
  /** Online: leave game + lobby after user confirms exit. */
  onLeave?: () => void
  /** Board land/spawn SFX + reduced motion (optional override). */
  boardImpactFeedback?: BoardImpactFeedback
  /** Optional lobby chat overlay (online). */
  roomChat?: ReactNode
  runeView?: RuneClientView | null
  onDrawCards?: (count: number) => void
  onConfirmDraw?: () => void
  onFinishDraw?: () => void
  onPlaceMarker?: (heldCardId: string, cellId: number, displayedIdentityId: string) => void
  onConfirmPlacementReady?: () => void
  onUseLeaveStable?: (heldCardId: string) => void
  /** Claim the honesty-streak reward with the chosen support card. */
  onSelectHonestyReward?: (cardType: RuneCardType) => void
  onChooseSwap?: (targetTokenId: string) => void
  /** Socket / server action errors (online). */
  gameActionError?: string | null
  /** Show coin rewards. Off for games against the computer, which are not recorded anywhere. */
  coinsEnabled?: boolean
  /** Replaces the warning shown when leaving an unfinished game through `onLeave`. */
  leaveWarning?: string
}

export default function GameView({
  gameState,
  rollTrigger,
  onRoll,
  onSelectMove,
  backHref = '/play',
  canRoll = true,
  autoResolveRolled = false,
  isPresentingDice = false,
  localPlayerId,
  localAvatarEmoji,
  onLeave,
  boardImpactFeedback: boardImpactFeedbackProp,
  roomChat,
  runeView = null,
  onDrawCards,
  onConfirmDraw,
  onPlaceMarker,
  onConfirmPlacementReady,
  onUseLeaveStable,
  onSelectHonestyReward,
  onChooseSwap,
  gameActionError = null,
  coinsEnabled = true,
  leaveWarning,
}: GameViewProps) {
  const navigate = useNavigate()
  const { active, progress } = useProgress()
  const landscapeHint = useLandscapeHint()
  const fullscreen = useFullscreen()
  const defaultBoardImpactFeedback = useBoardImpactFeedback()
  const boardImpactFeedback = boardImpactFeedbackProp ?? defaultBoardImpactFeedback
  const { quality: graphicsQuality, setQuality: setGraphicsQuality } = useGraphicsQuality()
  const { volume: audioVolume, setVolume: setAudioVolume } = useAudioSettings()
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [exitConfirmOpen, setExitConfirmOpen] = useState(false)
  const [showDevMenu, setShowDevMenu] = useState(false)
  const [cameraDebugInfo, setCameraDebugInfo] = useState<CameraDebugInfo | null>(null)
  const [isEditorActive, setIsEditorActive] = useState(false)
  const [editorData, setEditorData] = useState<BoardLayoutData>(createInitialEditorState().data)
  const [editorMode, setEditorMode] = useState<EditorMode>('main-track')
  const [editorSelectedPlayer, setEditorSelectedPlayer] = useState(0)
  const [editorMouseMode, setEditorMouseMode] = useState<'draw' | 'camera'>('draw')
  const resolveTimerRef = useRef<ReturnType<typeof window.setTimeout> | null>(null)
  const rollTimeoutRef = useRef<ReturnType<typeof window.setTimeout> | null>(null)
  const moveChoiceTimeoutRef = useRef<ReturnType<typeof window.setTimeout> | null>(null)
  const bannerHideTimerRef = useRef<ReturnType<typeof window.setTimeout> | null>(null)
  const rollShowTimerRef = useRef<ReturnType<typeof window.setTimeout> | null>(null)
  const moveBannerTimerRef = useRef<ReturnType<typeof window.setTimeout> | null>(null)
  const hudCommitTimerRef = useRef<ReturnType<typeof window.setTimeout> | null>(null)
  const endCountdownTimerRef = useRef<ReturnType<typeof window.setInterval> | null>(null)
  const endCountdownTriggeredRef = useRef(false)
  const wasPresentingRef = useRef(isPresentingDice)
  const canRollRef = useRef(canRoll)
  const seenTurnAdvanceRef = useRef<string>('')
  const currentTurnPlayerIdRef = useRef(gameState.turn.currentPlayerId)
  const localPlayerIdRef = useRef(localPlayerId ?? '')
  const hudCursorRef = useRef({ version: -1, eventCount: 0 })
  const hudSkipHistoryRef = useRef(true)
  const [isSequencingRoll, setIsSequencingRoll] = useState(false)
  const [showYourTurnBanner, setShowYourTurnBanner] = useState(false)
  const [bannerText, setBannerText] = useState('✦ ĐẾN LƯỢT CỦA BẠN ✦')
  const [showRollButton, setShowRollButton] = useState(canRoll)
  const [displayedTurnPlayerId, setDisplayedTurnPlayerId] = useState(gameState.turn.currentPlayerId)
  const [displayedFinishOrderIds, setDisplayedFinishOrderIds] = useState<string[]>([])
  const [endCountdownSeconds, setEndCountdownSeconds] = useState(10)
  const [selectedHeldCardId, setSelectedHeldCardId] = useState<string | null>(null)
  const [cardPreviewId, setCardPreviewId] = useState<string | null>(null)
  const [placementConfirmCellId, setPlacementConfirmCellId] = useState<number | null>(null)
  const [placementCellId, setPlacementCellId] = useState<number | null>(null)
  const [hoveredPlacementCellId, setHoveredPlacementCellId] = useState<number | null>(null)
  const [placementNotice, setPlacementNotice] = useState<string | null>(null)
  const pendingPlacementRef = useRef<{ heldCardId: string; cellId: number } | null>(null)
  const placementEventsCursorRef = useRef({ version: -1, eventCount: 0 })
  const [rewardOverlayDismissed, setRewardOverlayDismissed] = useState(false)
  const [rewardNotice, setRewardNotice] = useState<string | null>(null)
  const rewardNoticeTimerRef = useRef<ReturnType<typeof window.setTimeout> | null>(null)
  const rewardEventsCursorRef = useRef({ version: -1, eventCount: 0 })
  const [coinNotice, setCoinNotice] = useState<string | null>(null)
  const coinNoticeTimerRef = useRef<ReturnType<typeof window.setTimeout> | null>(null)
  const coinEventsCursorRef = useRef({ version: -1, eventCount: 0 })

  const finishOrder = useMemo(() => {
    const seen = new Set<string>()
    const order: string[] = []
    gameState.events.forEach((event) => {
      if (event.type !== 'token_finished') return
      const playerId = typeof event.details?.playerId === 'string' ? event.details.playerId : ''
      if (!playerId || seen.has(playerId)) return
      seen.add(playerId)
      order.push(playerId)
    })
    return order
      .map((id) => gameState.players.find((p) => p.id === id))
      .filter((p): p is NonNullable<typeof p> => Boolean(p))
  }, [gameState.events, gameState.players])

  const finishOrderIds = useMemo(() => finishOrder.map((player) => player.id), [finishOrder])

  const coinSettlement = useMemo(
    () => (coinsEnabled && gameState.status === 'finished' ? computeCoinSettlement(gameState) : null),
    [coinsEnabled, gameState],
  )

  const sessionCoinTotal = useMemo(() => {
    if (!coinsEnabled) return null
    if (!localPlayerId || !isCoinEligiblePlayer(localPlayerId)) return null
    if (coinSettlement) return coinSettlement[localPlayerId]?.total ?? 0

    let captureTotal = 0
    for (const event of gameState.events) {
      if (event.type !== 'token_captured' || event.playerId !== localPlayerId) continue
      const delta = captureCoinDeltaFromEvent(event)
      if (delta !== null) captureTotal += delta
    }
    return captureTotal
  }, [coinSettlement, coinsEnabled, gameState.events, localPlayerId])

  const isLocalPlayersTurn =
    localPlayerId === undefined || gameState.turn.currentPlayerId === localPlayerId

  const currentTurnPlayer = gameState.players.find((p) => p.id === gameState.turn.currentPlayerId) ?? null
  const localPlayer: Player | null = localPlayerId
    ? gameState.players.find((p) => p.id === localPlayerId) ?? null
    : gameState.players[0] ?? currentTurnPlayer
  const isMyTurn = localPlayer
    ? gameState.turn.currentPlayerId === localPlayer.id
    : isLocalPlayersTurn

  const runesOn = Boolean(gameState.config?.runesEnabled && gameState.rune)
  const myRune = localPlayerId ? gameState.rune?.players[localPlayerId] : null
  const isPlacementPhase = runesOn && gameState.turn.phase === 'placement_phase'
  const runeWindowOpen =
    runesOn &&
    (isPlacementPhase || gameState.turn.phase === 'waiting_draw')
  const leaveStablePhaseActive = runesOn && gameState.turn.phase === 'leave_stable_phase'
  const placementState = gameState.rune?.placement ?? null
  const iConfirmedPlacement = Boolean(
    localPlayerId && placementState?.readyByPlayer[localPlayerId],
  )
  const [placementClock, setPlacementClock] = useState(() => Date.now())

  useEffect(() => {
    if (!isPlacementPhase || !placementState) return
    setPlacementClock(Date.now())
    const id = window.setInterval(() => setPlacementClock(Date.now()), 250)
    return () => window.clearInterval(id)
  }, [isPlacementPhase, placementState?.phaseId])

  const placementMinWaitMs = placementState
    ? Math.max(0, placementState.minCloseAt - placementClock)
    : 0
  const placementMaxWaitMs = placementState
    ? Math.max(0, placementState.maxCloseAt - placementClock)
    : 0
  const myHandCount = myRune?.hand.length ?? 0
  const myPendingDraw = runeView?.myPendingDraw ?? myRune?.pendingDraw ?? null
  const drawRevealOpen = Boolean(isMyTurn && myPendingDraw && runeWindowOpen)
  /** Spec §3.1 step 3: any player holding cards may place during simultaneous placement. */
  const canPlaceRunes =
    isPlacementPhase &&
    myHandCount > 0 &&
    Boolean(onPlaceMarker) &&
    !iConfirmedPlacement
  const hasLeaveStableInHand = Boolean(
    myRune?.hand.some((card) => card.cardType === 'LEAVE_STABLE'),
  )
  const leaveStableSpawnable = Boolean(
    localPlayerId && canSpawnFromLeaveStable(gameState, localPlayerId),
  )
  /** Spec §3.1 step 4 / §11.5: only during leave_stable_phase after placement closed. */
  const canUseLeaveStable =
    isMyTurn &&
    Boolean(onUseLeaveStable) &&
    hasLeaveStableInHand &&
    leaveStablePhaseActive &&
    leaveStableSpawnable
  const leaveStableCardGreyedOut =
    isMyTurn && hasLeaveStableInHand && leaveStablePhaseActive && !leaveStableSpawnable
  const isHandCardSelectable = useCallback(
    (card: HeldCard) => {
      if (card.cardType === 'LEAVE_STABLE') {
        return canUseLeaveStable
      }
      if (isPlacementPhase && !iConfirmedPlacement && myHandCount > 0 && Boolean(onPlaceMarker)) {
        return isBoardMarkerCardType(card.cardType)
      }
      return false
    },
    [canUseLeaveStable, iConfirmedPlacement, isPlacementPhase, myHandCount, onPlaceMarker],
  )
  const isHandCardPending = useCallback(() => false, [])
  const getHandCardDisabledTitle = useCallback(
    (card: HeldCard) => {
      if (card.cardType !== 'LEAVE_STABLE' || !leaveStableCardGreyedOut) return undefined
      const inBase = gameState.tokens.some(
        (token) => token.playerId === localPlayerId && token.state === 'in_base',
      )
      if (!inBase) return 'Không còn quân trong chuồng'
      return 'Ô xuất phát đã có quân của bạn'
    },
    [gameState.tokens, leaveStableCardGreyedOut, localPlayerId],
  )
  const canSelectHandCards = canPlaceRunes || canUseLeaveStable || leaveStableCardGreyedOut
  const effectiveCanRoll = canRoll
  const placementReadyCount = placementState
    ? gameState.players.filter((player) => placementState.readyByPlayer[player.id]).length
    : 0
  const canDrawDuringTurn =
    isMyTurn &&
    runeWindowOpen &&
    Boolean(onDrawCards) &&
    !myPendingDraw &&
    !(isPlacementPhase && iConfirmedPlacement)
  /** Honesty reward is claimable during the local player's own draw & placement window (spec §4.4). */
  const rewardSelectionOpen =
    isMyTurn &&
    runeWindowOpen &&
    Boolean(myRune?.hasClaimableHonestyReward) &&
    Boolean(onSelectHonestyReward)

  const isSpawnOnlyMoveChoice =
    isLocalPlayersTurn &&
    !isPresentingDice &&
    gameState.status === 'playing' &&
    gameState.turn.phase === 'waiting_choice' &&
    gameState.turn.legalMoves.length > 1 &&
    (gameState.turn.diceResult === 1 || gameState.turn.diceResult === 6) &&
    areOnlyStableExitMoves(gameState, gameState.turn.legalMoves)

  const isWaitingChoice =
    isLocalPlayersTurn &&
    !isPresentingDice &&
    gameState.status === 'playing' &&
    gameState.turn.phase === 'waiting_choice' &&
    gameState.turn.legalMoves.length > 1 &&
    !isSpawnOnlyMoveChoice

  const isSwapChoicePhase =
    gameState.turn.phase === 'waiting_swap_choice' && Boolean(gameState.turn.pendingSwap)

  const canChooseSwapTarget =
    isSwapChoicePhase &&
    isMyTurn &&
    !isPresentingDice &&
    Boolean(onChooseSwap)

  const isWaitingSwap = canChooseSwapTarget

  const swapChoiceTargetIds = useMemo(() => {
    if (!isSwapChoicePhase || !gameState.turn.pendingSwap) return []
    const displayedId = gameState.turn.pendingSwap.displayedIdentityId
    const activatorId = gameState.turn.pendingSwap.activatorTokenId
    return gameState.tokens
      .filter(
        (t) =>
          t.playerId === displayedId &&
          t.state === 'on_track' &&
          t.id !== activatorId,
      )
      .map((t) => t.id)
  }, [gameState.tokens, gameState.turn.pendingSwap, isSwapChoicePhase])

  const swapPreviewTokenIds = useMemo(() => {
    if (!isSwapChoicePhase || !gameState.turn.pendingSwap) return []
    return [gameState.turn.pendingSwap.activatorTokenId, ...swapChoiceTargetIds]
  }, [gameState.turn.pendingSwap, isSwapChoicePhase, swapChoiceTargetIds])

  const selectableTokenIds = useMemo(() => {
    if (isWaitingSwap) {
      return swapChoiceTargetIds
    }
    if (!isWaitingChoice) return []
    const seen = new Set<string>()
    gameState.turn.legalMoves.forEach((m) => seen.add(m.tokenId))
    return Array.from(seen)
  }, [gameState.turn.legalMoves, isWaitingChoice, isWaitingSwap, swapChoiceTargetIds])

  const tokenSelectionMode = isSwapChoicePhase ? 'swap' : 'move'
  const swapActivatorTokenId = gameState.turn.pendingSwap?.activatorTokenId ?? null

  const moveIdByTokenId = useMemo(() => {
    const map = new Map<string, string>()
    gameState.turn.legalMoves.forEach((move) => {
      if (!map.has(move.tokenId)) map.set(move.tokenId, move.id)
    })
    return map
  }, [gameState.turn.legalMoves])

  const displayedTurnPlayer =
    gameState.players.find((p) => p.id === displayedTurnPlayerId) ?? currentTurnPlayer
  const displayedFinishOrder = displayedFinishOrderIds
    .map((id) => gameState.players.find((p) => p.id === id))
    .filter((p): p is NonNullable<typeof p> => Boolean(p))

  const finishOrderReady = useMemo(
    () => finishOrderIds.every((id) => displayedFinishOrderIds.includes(id)),
    [displayedFinishOrderIds, finishOrderIds],
  )

  const endOverlayEntries = useMemo(() => {
    const finishedIds = new Set(displayedFinishOrderIds)
    const remainingPlayers = gameState.players.filter((player) => !finishedIds.has(player.id))
    const orderedPlayers = [...displayedFinishOrder, ...remainingPlayers]
    return orderedPlayers.map((player, index) => ({
      player,
      rank: index + 1,
      isUnfinished: !finishedIds.has(player.id),
      coins: coinSettlement?.[player.id] ?? null,
    }))
  }, [coinSettlement, displayedFinishOrder, displayedFinishOrderIds, gameState.players])

  const playerIds = useMemo(() => gameState.players.map((p) => p.id), [gameState.players])
  const { profile } = usePlayerProfile()
  const localEquippedHouseId =
    profile?.equipped_house_id && isHouseSkinId(profile.equipped_house_id)
      ? profile.equipped_house_id
      : DEFAULT_HOUSE_ID
  const houseSkinsByPlayerId = usePlayerHouseSkins(
    playerIds,
    localPlayerId
      ? { playerId: localPlayerId, houseId: localEquippedHouseId }
      : null,
  )
  const fetchedAvatars = usePlayerAvatars(
    playerIds,
    localPlayerId && localAvatarEmoji
      ? { playerId: localPlayerId, emoji: localAvatarEmoji }
      : undefined,
  )
  const avatarsByPlayerId = fetchedAvatars

  const avatarFor = (playerId: string | undefined) =>
    playerId ? (avatarsByPlayerId[playerId] ?? null) : null

  const returnDestinationLabel = backHref.startsWith('/lobby/')
    ? 'lobby'
    : backHref === '/play' || backHref.startsWith('/play/')
      ? 'trang chơi'
      : 'trang chủ'
  const showEndOverlay =
    gameState.status === 'finished' && !isPresentingDice && finishOrderReady

  const clearEndCountdown = useCallback(() => {
    if (endCountdownTimerRef.current) {
      window.clearInterval(endCountdownTimerRef.current)
      endCountdownTimerRef.current = null
    }
  }, [])

  const handleReturnToLobby = useCallback(() => {
    clearEndCountdown()
    navigate(backHref)
  }, [backHref, clearEndCountdown, navigate])

  const handleLeaveNow = useCallback(() => {
    clearEndCountdown()
    if (onLeave) {
      onLeave()
    } else {
      navigate(backHref)
    }
  }, [backHref, clearEndCountdown, navigate, onLeave])

  useEffect(() => {
    if (!showEndOverlay) {
      clearEndCountdown()
      endCountdownTriggeredRef.current = false
      setEndCountdownSeconds(10)
      return
    }

    if (endCountdownTimerRef.current) return

    endCountdownTriggeredRef.current = false
    setEndCountdownSeconds(10)
    endCountdownTimerRef.current = window.setInterval(() => {
      setEndCountdownSeconds((current) => {
        if (current <= 1) {
          if (!endCountdownTriggeredRef.current) {
            endCountdownTriggeredRef.current = true
            handleReturnToLobby()
          }
          return 0
        }
        return current - 1
      })
    }, 1000)

    return () => {
      clearEndCountdown()
    }
  }, [clearEndCountdown, handleReturnToLobby, showEndOverlay])

  useEffect(() => {
    currentTurnPlayerIdRef.current = gameState.turn.currentPlayerId
    localPlayerIdRef.current = localPlayer?.id ?? ''
  }, [gameState.turn.currentPlayerId, localPlayer])

  useEffect(() => {
    if (hudSkipHistoryRef.current) {
      hudSkipHistoryRef.current = false
      hudCursorRef.current = { version: gameState.version, eventCount: gameState.events.length }
      setDisplayedTurnPlayerId(gameState.turn.currentPlayerId)
      setDisplayedFinishOrderIds(finishOrderIds)
      return
    }

    const hasVersionAdvanced = gameState.version !== hudCursorRef.current.version
    const deltaEvents = hasVersionAdvanced
      ? gameState.events.slice(hudCursorRef.current.eventCount)
      : []

    hudCursorRef.current = { version: gameState.version, eventCount: gameState.events.length }

    const hasMotionAnimation = deltaEvents.some(
      (event) => event.type === 'token_moved' || event.type === 'token_captured',
    )

    if (isPresentingDice) {
      return
    }

    if (!hasMotionAnimation) {
      if (hudCommitTimerRef.current) {
        window.clearTimeout(hudCommitTimerRef.current)
        hudCommitTimerRef.current = null
      }
      setDisplayedTurnPlayerId(gameState.turn.currentPlayerId)
      setDisplayedFinishOrderIds(finishOrderIds)
      return
    }

    const latestMoveEvent = [...deltaEvents]
      .reverse()
      .find((event) => event.type === 'token_moved')
    const pathLength = Array.isArray(latestMoveEvent?.details?.path)
      ? latestMoveEvent.details.path.length
      : 0
    const hasCapture = deltaEvents.some((event) => event.type === 'token_captured')
    const movementDelayMs = Math.max(Math.max(1, pathLength) * 300, hasCapture ? 800 : 0) + 150

    if (hudCommitTimerRef.current) {
      window.clearTimeout(hudCommitTimerRef.current)
      hudCommitTimerRef.current = null
    }

    const nextTurnPlayerId = gameState.turn.currentPlayerId
    const nextFinishOrderIds = [...finishOrderIds]
    hudCommitTimerRef.current = window.setTimeout(() => {
      setDisplayedTurnPlayerId(nextTurnPlayerId)
      setDisplayedFinishOrderIds(nextFinishOrderIds)
      hudCommitTimerRef.current = null
    }, movementDelayMs)
  }, [finishOrderIds, gameState.events, gameState.turn.currentPlayerId, gameState.version, isPresentingDice])

  const showBannerOnce = (text: string, durationMs = 1000) => {
    if (bannerHideTimerRef.current) {
      window.clearTimeout(bannerHideTimerRef.current)
      bannerHideTimerRef.current = null
    }
    setBannerText(text)
    setShowYourTurnBanner(true)
    bannerHideTimerRef.current = window.setTimeout(() => {
      setShowYourTurnBanner(false)
      bannerHideTimerRef.current = null
    }, durationMs)
  }

  const showTurnBannerAndRollSync = (text: string) => {
    showBannerOnce(text)
    if (canRollRef.current) {
      setShowRollButton(true)
    }
  }

  useEffect(() => {
    let mounted = true
    ;(async () => {
      try {
        const mod = await import('../../data/board-layout.json')
        const loaded = (mod && (mod.default ?? mod)) as BoardLayoutData
        if (mounted && loaded?.mainTrack) setEditorData(loaded)
      } catch {
        // ignore
      }
    })()
    return () => {
      mounted = false
    }
  }, [])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F3') {
        e.preventDefault()
        setShowDevMenu((c) => !c)
      }
      if (e.key === 'F4') {
        e.preventDefault()
        setIsEditorActive((c) => !c)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const isWaitingRollPhase =
    gameState.turn.phase === 'waiting_roll' || gameState.turn.phase === 'leave_stable_phase'

  const showRollCountdown =
    isMyTurn &&
    effectiveCanRoll &&
    !isPresentingDice &&
    gameState.status === 'playing' &&
    isWaitingRollPhase

  const rollCountdownPhaseKey = `${gameState.turn.id}:${gameState.turn.phase}:roll`
  const rollCountdown = usePhaseCountdown(
    showRollCountdown,
    rollCountdownPhaseKey,
    TURN_ROLL_TIMEOUT_MS,
  )

  const moveChoiceCountdownPhaseKey = `${gameState.turn.id}:choice`
  const moveChoiceCountdown = usePhaseCountdown(
    isWaitingChoice,
    moveChoiceCountdownPhaseKey,
    TURN_MOVE_CHOICE_TIMEOUT_MS,
  )

  useEffect(() => {
    if (rollTimeoutRef.current) {
      window.clearTimeout(rollTimeoutRef.current)
      rollTimeoutRef.current = null
    }
    if (
      !isMyTurn ||
      !effectiveCanRoll ||
      isPresentingDice ||
      gameState.status !== 'playing' ||
      !isWaitingRollPhase
    ) {
      return
    }

    rollTimeoutRef.current = window.setTimeout(() => {
      rollTimeoutRef.current = null
      onRoll()
    }, TURN_ROLL_TIMEOUT_MS)

    return () => {
      if (rollTimeoutRef.current) {
        window.clearTimeout(rollTimeoutRef.current)
        rollTimeoutRef.current = null
      }
    }
  }, [
    effectiveCanRoll,
    gameState.status,
    gameState.turn.id,
    gameState.turn.phase,
    isMyTurn,
    isPresentingDice,
    isWaitingRollPhase,
    onRoll,
  ])

  useEffect(() => {
    if (!isSpawnOnlyMoveChoice || isPresentingDice) return
    const autoMove = pickAutoSpawnMove(gameState, gameState.turn.legalMoves)
    if (!autoMove) return
    onSelectMove(autoMove.id)
  }, [gameState, isPresentingDice, isSpawnOnlyMoveChoice, onSelectMove])

  useEffect(() => {
    if (moveChoiceTimeoutRef.current) {
      window.clearTimeout(moveChoiceTimeoutRef.current)
      moveChoiceTimeoutRef.current = null
    }
    if (!isWaitingChoice) return

    const firstMove = gameState.turn.legalMoves[0]
    if (!firstMove) return

    moveChoiceTimeoutRef.current = window.setTimeout(() => {
      moveChoiceTimeoutRef.current = null
      onSelectMove(firstMove.id)
    }, TURN_MOVE_CHOICE_TIMEOUT_MS)

    return () => {
      if (moveChoiceTimeoutRef.current) {
        window.clearTimeout(moveChoiceTimeoutRef.current)
        moveChoiceTimeoutRef.current = null
      }
    }
  }, [
    gameState.turn.id,
    gameState.turn.legalMoves,
    isWaitingChoice,
    onSelectMove,
  ])

  useEffect(() => {
    if (!autoResolveRolled || isPresentingDice) return
    if (resolveTimerRef.current) {
      window.clearTimeout(resolveTimerRef.current)
      resolveTimerRef.current = null
    }
    if (gameState.turn.phase !== 'rolled' || gameState.turn.diceResult === null) return

    resolveTimerRef.current = window.setTimeout(() => {
      const first = gameState.turn.legalMoves[0]
      if (first) onSelectMove(first.id)
      else onSelectMove('')
      resolveTimerRef.current = null
    }, 0)

    return () => {
      if (resolveTimerRef.current) {
        window.clearTimeout(resolveTimerRef.current)
      }
    }
  }, [
    autoResolveRolled,
    isPresentingDice,
    gameState.turn.diceResult,
    gameState.turn.phase,
    gameState.turn.legalMoves,
    onSelectMove,
  ])

  useEffect(() => {
    canRollRef.current = effectiveCanRoll
    if (!effectiveCanRoll) {
      setShowRollButton(false)
      return
    }
    if (!isSequencingRoll) {
      setShowRollButton(true)
    }
  }, [effectiveCanRoll, isSequencingRoll])

  useEffect(() => {
    const presentationJustFinished = wasPresentingRef.current && !isPresentingDice
    wasPresentingRef.current = isPresentingDice
    if (!presentationJustFinished) return

    if (bannerHideTimerRef.current) {
      window.clearTimeout(bannerHideTimerRef.current)
      bannerHideTimerRef.current = null
    }
    if (rollShowTimerRef.current) {
      window.clearTimeout(rollShowTimerRef.current)
      rollShowTimerRef.current = null
    }

    const shouldShowBanner = isMyTurn && gameState.status === 'playing'
    if (shouldShowBanner) {
      const isChoosingMove =
        gameState.turn.phase === 'waiting_choice' && gameState.turn.legalMoves.length > 1
      showTurnBannerAndRollSync(isChoosingMove ? '✦ HÃY CHỌN NƯỚC ĐI ✦' : '✦ ĐẾN LƯỢT CỦA BẠN ✦')
    }

    if (isSequencingRoll) {
      const revealDelay = 1000
      rollShowTimerRef.current = window.setTimeout(() => {
        if (canRollRef.current) {
          setShowRollButton(true)
        }
        setIsSequencingRoll(false)
        rollShowTimerRef.current = null
      }, revealDelay)
    }
  }, [
    gameState.status,
    gameState.turn.legalMoves.length,
    gameState.turn.phase,
    isMyTurn,
    isPresentingDice,
    isSequencingRoll,
  ])

  useEffect(() => {
    if (!localPlayer || gameState.status !== 'playing') return

    const latestTurnAdvanced = [...gameState.events]
      .reverse()
      .find((event) => event.type === 'turn_advanced')
    if (!latestTurnAdvanced) return

    const marker = `${latestTurnAdvanced.timestamp}:${gameState.version}`
    if (marker === seenTurnAdvanceRef.current) return
    seenTurnAdvanceRef.current = marker

    const nextPlayerId =
      typeof latestTurnAdvanced.details?.nextPlayerId === 'string'
        ? latestTurnAdvanced.details.nextPlayerId
        : null
    if (nextPlayerId !== localPlayer.id) return
    if (isPresentingDice) return

    const latestMoveEvent = [...gameState.events]
      .reverse()
      .find((event) => event.type === 'token_moved')
    const pathLength = Array.isArray(latestMoveEvent?.details?.path)
      ? latestMoveEvent.details.path.length
      : 0
    const movementDelayMs = Math.max(1, pathLength) * 300 + 150

    if (moveBannerTimerRef.current) {
      window.clearTimeout(moveBannerTimerRef.current)
      moveBannerTimerRef.current = null
    }
    moveBannerTimerRef.current = window.setTimeout(() => {
      if (currentTurnPlayerIdRef.current !== localPlayerIdRef.current) return
      showTurnBannerAndRollSync('✦ ĐẾN LƯỢT CỦA BẠN ✦')
      moveBannerTimerRef.current = null
    }, movementDelayMs)
  }, [gameState.events, gameState.status, gameState.turn.currentPlayerId, gameState.version, isPresentingDice, localPlayer])

  useEffect(
    () => () => {
      if (bannerHideTimerRef.current) window.clearTimeout(bannerHideTimerRef.current)
      if (rollShowTimerRef.current) window.clearTimeout(rollShowTimerRef.current)
      if (moveBannerTimerRef.current) window.clearTimeout(moveBannerTimerRef.current)
      if (hudCommitTimerRef.current) window.clearTimeout(hudCommitTimerRef.current)
      if (endCountdownTimerRef.current) window.clearInterval(endCountdownTimerRef.current)
    },
    [],
  )

  const handleSelectToken = (tokenId: string) => {
    if (isPresentingDice) return
    if (isWaitingSwap) {
      onChooseSwap?.(tokenId)
      return
    }
    if (!isWaitingChoice) return
    const moveId = moveIdByTokenId.get(tokenId)
    if (moveId) onSelectMove(moveId)
  }

  const validPlacementCells = useMemo(() => {
    if (!runesOn || !canPlaceRunes) return []
    return listValidPlacementCellIds(gameState)
  }, [canPlaceRunes, gameState, runesOn])

  const selectedPlacementCard = useMemo(() => {
    if (!myRune || !selectedHeldCardId) return null
    return myRune.hand.find((card) => card.heldCardId === selectedHeldCardId) ?? null
  }, [myRune, selectedHeldCardId])

  const runePlacementActive = Boolean(
    selectedHeldCardId && canPlaceRunes && !isEditorActive,
  )

  const resetPlacementUi = useCallback(() => {
    setPlacementCellId(null)
    setPlacementConfirmCellId(null)
    setHoveredPlacementCellId(null)
  }, [])

  const clearPlacementSelection = useCallback(() => {
    setSelectedHeldCardId(null)
    setCardPreviewId(null)
    resetPlacementUi()
  }, [resetPlacementUi])

  const handleCardSelect = useCallback(
    (heldCardId: string) => {
      const card = myRune?.hand.find((entry) => entry.heldCardId === heldCardId)
      if (card?.cardType === 'LEAVE_STABLE') {
        if (canUseLeaveStable) {
          onUseLeaveStable?.(heldCardId)
          setPlacementNotice(null)
          return
        }
        return
      }

      if (!canPlaceRunes) {
        if (!isPlacementPhase) {
          setPlacementNotice('Chỉ đặt rune trong pha đặt thẻ.')
        } else if (iConfirmedPlacement) {
          setPlacementNotice('Bạn đã xác nhận đặt xong.')
        } else if (myHandCount <= 0) {
          setPlacementNotice('Bạn không còn thẻ trong tay.')
        }
        return
      }

      if (card && !isBoardMarkerCardType(card.cardType)) {
        setPlacementNotice('Thẻ này không đặt lên bàn được.')
        return
      }
      if (selectedHeldCardId === heldCardId && cardPreviewId === null && placementConfirmCellId === null) {
        clearPlacementSelection()
        setPlacementNotice(null)
        return
      }
      setSelectedHeldCardId(heldCardId)
      setCardPreviewId(null)
      setPlacementConfirmCellId(null)
      setPlacementCellId(null)
      setHoveredPlacementCellId(null)
      setPlacementNotice(null)
    },
    [
      canPlaceRunes,
      canUseLeaveStable,
      cardPreviewId,
      clearPlacementSelection,
      isHandCardPending,
      myHandCount,
      myRune?.hand,
      iConfirmedPlacement,
      isPlacementPhase,
      onUseLeaveStable,
      placementConfirmCellId,
      selectedHeldCardId,
    ],
  )

  const handleCardPreview = useCallback(
    (heldCardId: string) => {
      const card = myRune?.hand.find((entry) => entry.heldCardId === heldCardId)
      if (!canPlaceRunes || !card || !isBoardMarkerCardType(card.cardType)) return
      setSelectedHeldCardId(null)
      setCardPreviewId(heldCardId)
      setPlacementConfirmCellId(null)
      setPlacementCellId(null)
      setHoveredPlacementCellId(null)
    },
    [canPlaceRunes, myRune?.hand],
  )

  const handlePreviewPickLocation = useCallback(() => {
    if (!cardPreviewId) return
    setSelectedHeldCardId(cardPreviewId)
    setCardPreviewId(null)
  }, [cardPreviewId])

  const handlePreviewCancel = useCallback(() => {
    if (placementConfirmCellId !== null) {
      setPlacementConfirmCellId(null)
      setPlacementCellId(null)
      setHoveredPlacementCellId(null)
      return
    }
    setCardPreviewId(null)
  }, [placementConfirmCellId])

  const handlePlacementCell = (cellId: number) => {
    if (!canPlaceRunes || !selectedHeldCardId) return
    setPlacementCellId(cellId)
    setPlacementConfirmCellId(cellId)
  }

  const commitPlacement = (displayedIdentityId: string) => {
    if (!canPlaceRunes || !selectedHeldCardId || placementConfirmCellId === null) return
    pendingPlacementRef.current = {
      heldCardId: selectedHeldCardId,
      cellId: placementConfirmCellId,
    }
    onPlaceMarker?.(selectedHeldCardId, placementConfirmCellId, displayedIdentityId)
    setPlacementConfirmCellId(null)
    setPlacementCellId(null)
    setHoveredPlacementCellId(null)
    setPlacementNotice(null)
  }

  const previewOverlayCard = useMemo(() => {
    if (!myRune) return null
    const previewId = cardPreviewId ?? (placementConfirmCellId !== null ? selectedHeldCardId : null)
    if (!previewId) return null
    return myRune.hand.find((card) => card.heldCardId === previewId) ?? null
  }, [cardPreviewId, myRune, placementConfirmCellId, selectedHeldCardId])

  const previewOverlayOpen = cardPreviewId !== null || placementConfirmCellId !== null
  const previewOverlayMode = placementConfirmCellId !== null ? 'confirm' : 'preview'
  const hideRollDuringRunePlacement = previewOverlayOpen || runePlacementActive

  useEffect(() => {
    if (gameState.turn.phase !== 'placement_phase') {
      clearPlacementSelection()
      pendingPlacementRef.current = null
      setPlacementNotice(null)
    }
  }, [clearPlacementSelection, gameState.turn.phase])

  useEffect(() => {
    if (!iConfirmedPlacement) return
    clearPlacementSelection()
    setPlacementNotice(null)
  }, [clearPlacementSelection, iConfirmedPlacement])

  useEffect(() => {
    if (!localPlayerId) return

    const deltaEvents =
      gameState.version !== placementEventsCursorRef.current.version
        ? gameState.events.slice(placementEventsCursorRef.current.eventCount)
        : []
    placementEventsCursorRef.current = {
      version: gameState.version,
      eventCount: gameState.events.length,
    }

    const pending = pendingPlacementRef.current
    for (const event of deltaEvents) {
      if (event.playerId !== localPlayerId) continue

      if (event.type === 'marker_placed') {
        const cellId = event.details?.cellId
        if (pending && cellId === pending.cellId) {
          pendingPlacementRef.current = null
          clearPlacementSelection()
          setPlacementNotice(null)
          continue
        }
      }

      if (event.type === 'marker_place_rejected') {
        const reason = placementRejectMessage(event.details?.reason)
        pendingPlacementRef.current = null
        if (pending) {
          setSelectedHeldCardId(pending.heldCardId)
        }
        setPlacementNotice(reason)
      }
    }
  }, [clearPlacementSelection, gameState.events, gameState.version, localPlayerId])

  useEffect(() => {
    if (!gameActionError) return
    if (/place|marker|rune|cell|thẻ/i.test(gameActionError)) {
      setPlacementNotice(gameActionError)
      pendingPlacementRef.current = null
    }
  }, [gameActionError])

  useEffect(() => {
    if (!rewardSelectionOpen) setRewardOverlayDismissed(false)
  }, [rewardSelectionOpen])

  const showRewardNotice = useCallback((message: string) => {
    setRewardNotice(message)
    if (rewardNoticeTimerRef.current) window.clearTimeout(rewardNoticeTimerRef.current)
    rewardNoticeTimerRef.current = window.setTimeout(() => setRewardNotice(null), 5000)
  }, [])

  const showCoinNotice = useCallback((message: string) => {
    setCoinNotice(message)
    if (coinNoticeTimerRef.current) window.clearTimeout(coinNoticeTimerRef.current)
    coinNoticeTimerRef.current = window.setTimeout(() => setCoinNotice(null), 5000)
  }, [])

  useEffect(
    () => () => {
      if (rewardNoticeTimerRef.current) window.clearTimeout(rewardNoticeTimerRef.current)
      if (coinNoticeTimerRef.current) window.clearTimeout(coinNoticeTimerRef.current)
    },
    [],
  )

  useEffect(() => {
    const cursor = rewardEventsCursorRef.current
    const deltaEvents =
      gameState.version !== cursor.version ? gameState.events.slice(cursor.eventCount) : []
    rewardEventsCursorRef.current = {
      version: gameState.version,
      eventCount: gameState.events.length,
    }

    for (const event of deltaEvents) {
      if (event.type !== 'honesty_reward_granted') continue
      const isMine = Boolean(localPlayerId) && event.playerId === localPlayerId
      if (isMine) {
        const cardType = event.details?.cardType as RuneCardType | undefined
        const label = cardType ? RUNE_CARD_LABELS[cardType] : 'hỗ trợ'
        showRewardNotice(
          event.details?.autoSelected === true
            ? `Hết giờ chọn — bạn nhận ngẫu nhiên thẻ ${label}`
            : `Bạn đã nhận thẻ ${label} từ chuỗi trung thực`,
        )
      } else {
        const playerName =
          gameState.players.find((p) => p.id === event.playerId)?.name ?? 'Người chơi'
        showRewardNotice(`${playerName} nhận 1 thẻ hỗ trợ nhờ chuỗi trung thực`)
      }
    }
  }, [gameState.events, gameState.players, gameState.version, localPlayerId, showRewardNotice])

  useEffect(() => {
    const cursor = coinEventsCursorRef.current
    const deltaEvents =
      gameState.version !== cursor.version ? gameState.events.slice(cursor.eventCount) : []
    coinEventsCursorRef.current = {
      version: gameState.version,
      eventCount: gameState.events.length,
    }

    for (const event of deltaEvents) {
      if (!coinsEnabled) break
      if (event.type !== 'token_captured') continue
      if (!isCoinEligiblePlayer(event.playerId)) continue
      const delta = captureCoinDeltaFromEvent(event)
      if (delta === null) continue

      const isMine = Boolean(localPlayerId) && event.playerId === localPlayerId
      const signedAmount = `${delta >= 0 ? '+' : ''}${formatCoinAmount(delta)}`

      if (isMine) {
        showCoinNotice(
          delta >= 0
            ? `${signedAmount} — đá quân đối thủ`
            : `${signedAmount} — tự đá quân của bạn`,
        )
        continue
      }

      const playerName =
        gameState.players.find((p) => p.id === event.playerId)?.name ?? 'Người chơi'
      showCoinNotice(
        delta >= 0
          ? `${playerName} ${signedAmount} (đá quân)`
          : `${playerName} ${signedAmount} (tự đá quân)`,
      )
    }
  }, [coinsEnabled, gameState.events, gameState.players, gameState.version, localPlayerId, showCoinNotice])

  useEffect(() => {
    if (!runePlacementActive) return
    if (validPlacementCells.length === 0) {
      setPlacementNotice('Không còn ô trống để đặt rune.')
      return
    }
    setPlacementNotice((prev) =>
      prev === 'Không còn ô trống để đặt rune.' ? null : prev,
    )
  }, [runePlacementActive, validPlacementCells.length])

  const handleRollClick = () => {
    setShowRollButton(false)
    setIsSequencingRoll(true)
    onRoll()
  }

  const closeExitConfirm = useCallback(() => setExitConfirmOpen(false), [])

  const handleExitClick = () => setExitConfirmOpen(true)

  const handleExitConfirm = () => {
    setExitConfirmOpen(false)
    clearEndCountdown()
    if (onLeave) {
      onLeave()
    } else {
      navigate(backHref)
    }
  }

  const finished = gameState.status === 'finished'
  const exitDestinationLabel = onLeave ? 'trang chơi' : returnDestinationLabel
  const exitConfirmTitle = onLeave ? 'Rời game?' : 'Thoát game?'
  const exitConfirmMessage = onLeave
    ? finished
      ? `Bạn sẽ rời game và quay về ${exitDestinationLabel}.`
      : (leaveWarning ??
        `Bạn sẽ bỏ cuộc, rời phòng và quay về ${exitDestinationLabel}. Đối thủ có thể thắng nếu bạn thoát giữa chừng.`)
    : finished
      ? `Quay về ${exitDestinationLabel}?`
      : `Rời game thử nghiệm và quay về ${exitDestinationLabel}.`
  const exitConfirmLabel = onLeave ? 'Rời game' : 'Thoát'

  return (
    <RuneTriggerFlashProvider
      gameState={gameState}
      localPlayerId={localPlayerId}
      freezeTokenAnimations={isPresentingDice}
    >
    <div className="game-hud-shell relative h-screen w-full overflow-hidden">
      <BoardScene
        onDebugInfoChange={showDevMenu ? setCameraDebugInfo : undefined}
        isEditorActive={isEditorActive}
        gameState={gameState}
        runeView={runeView}
        localPlayerId={localPlayerId}
        rollTrigger={rollTrigger}
        selectableTokenIds={selectableTokenIds}
        tokenSelectionMode={tokenSelectionMode}
        swapActivatorTokenId={swapActivatorTokenId}
        swapPreviewTokenIds={swapPreviewTokenIds}
        swapChoiceTargetIds={swapChoiceTargetIds}
        swapSelectionEnabled={canChooseSwapTarget}
        onSelectToken={handleSelectToken}
        freezeTokenAnimations={isPresentingDice}
        boardImpactFeedback={boardImpactFeedback}
        graphicsQuality={graphicsQuality}
        editorData={editorData}
        editorMode={editorMode}
        editorSelectedPlayer={editorSelectedPlayer}
        onEditorDataChange={setEditorData}
        editorMouseMode={editorMouseMode}
        setEditorMouseMode={setEditorMouseMode}
        runePlacementActive={runePlacementActive}
        validPlacementCellIds={validPlacementCells}
        hoveredPlacementCellId={hoveredPlacementCellId}
        selectedPlacementCellId={placementCellId}
        selectedPlacementCardType={selectedPlacementCard?.cardType ?? null}
        placementPreviewPlayer={localPlayer}
        placementPreviewAvatar={avatarFor(localPlayer?.id)}
        onHoverPlacementCell={setHoveredPlacementCellId}
        onSelectPlacementCell={handlePlacementCell}
        houseSkinsByPlayerId={houseSkinsByPlayerId}
      />

      <div className="game-hud-overlay">
        {!showEndOverlay ? (
          <>
            <div className="game-hud-slot game-hud-slot--exit">
              <div className="game-hud-exit-row">
                <button type="button" onClick={handleExitClick} className="game-hud-exit-btn">
                  {onLeave ? 'Rời game' : 'Thoát'}
                </button>
                <button
                  type="button"
                  onClick={() => setSettingsOpen(true)}
                  className="game-hud-settings-btn"
                  aria-label="Cài đặt"
                >
                  <i className="bi bi-gear-fill" aria-hidden="true" />
                </button>
                {fullscreen.supported ? (
                  <button
                    type="button"
                    onClick={() => void fullscreen.toggle()}
                    className="game-hud-settings-btn"
                    aria-label={fullscreen.active ? 'Thoát toàn màn hình' : 'Toàn màn hình'}
                    aria-pressed={fullscreen.active}
                  >
                    <i
                      className={
                        fullscreen.active ? 'bi bi-fullscreen-exit' : 'bi bi-fullscreen'
                      }
                      aria-hidden="true"
                    />
                  </button>
                ) : null}
              </div>
            </div>
            <CurrentTurnPanel
              player={displayedTurnPlayer}
              isLocalTurn={isMyTurn}
              avatarEmoji={avatarFor(displayedTurnPlayer?.id)}
            />
            <MyPlayerPanel
              player={localPlayer}
              avatarEmoji={avatarFor(localPlayer?.id)}
              sessionCoinTotal={sessionCoinTotal}
            />
            <FinishOrderPanel
              players={displayedFinishOrder}
              avatarsByPlayerId={avatarsByPlayerId}
            />
            <YourTurnBanner
              visible={showYourTurnBanner}
              color={localPlayer?.color ?? 'red'}
              text={bannerText}
            />
            <div className="game-hud-slot game-hud-slot--roll">
              <RollDiceButton
                visible={
                  showRollButton &&
                  effectiveCanRoll &&
                  gameState.status !== 'finished' &&
                  !hideRollDuringRunePlacement &&
                  !drawRevealOpen
                }
                color={localPlayer?.color ?? 'red'}
                onClick={handleRollClick}
              />
            </div>
            {runesOn && myRune ? (
              <HandArrayPanel
                hand={myRune.hand}
                honestyStreak={myRune.honestPlacementStreak}
                hasClaimableReward={myRune.hasClaimableHonestyReward}
                drawCount={myRune.drawCount}
                selectedCardId={selectedHeldCardId}
                onCardSelect={handleCardSelect}
                onCardPreview={handleCardPreview}
                canSelectCards={canSelectHandCards}
                isCardSelectable={isHandCardSelectable}
                getCardDisabledTitle={getHandCardDisabledTitle}
                isCardPending={isHandCardPending}
                canDraw={
                  canDrawDuringTurn &&
                  myRune.hand.length < RUNE_DRAW_HAND_THRESHOLD &&
                  myRune.drawCount < RUNE_MAX_DRAW_PER_PLAYER
                }
                onDraw={() => onDrawCards?.(1)}
                runeActionActive={Boolean(
                  (isMyTurn && runeWindowOpen && !(isPlacementPhase && iConfirmedPlacement)) ||
                    canPlaceRunes ||
                    canUseLeaveStable ||
                    leaveStableCardGreyedOut ||
                    (isMyTurn && hasLeaveStableInHand && isPlacementPhase && !iConfirmedPlacement),
                )}
                playerColor={localPlayer?.color ?? 'blue'}
                drawDisabledTitle={
                  isPlacementPhase && iConfirmedPlacement
                    ? 'Đã xác nhận đặt xong'
                    : isMyTurn && runeWindowOpen
                      ? myPendingDraw
                        ? 'Xác nhận thẻ đang bốc'
                        : myRune.hand.length >= RUNE_DRAW_HAND_THRESHOLD
                          ? 'Đang giữ đủ 5 thẻ — không thể bốc thường'
                          : myRune.drawCount >= RUNE_MAX_DRAW_PER_PLAYER
                            ? 'Hết lượt bốc'
                            : undefined
                      : undefined
                }
              />
            ) : null}
            {roomChat}
            {isPlacementPhase && placementState ? (
              <div className="game-hud-slot game-hud-slot--placement-hint">
                <PhaseCountdownBar
                  label={
                    placementMinWaitMs > 0 ? 'Đặt thẻ: xác nhận sau' : 'Đặt thẻ: tự đóng sau'
                  }
                  remainingMs={placementMinWaitMs > 0 ? placementMinWaitMs : placementMaxWaitMs}
                  totalMs={
                    placementMinWaitMs > 0
                      ? Math.max(1, placementState.minCloseAt - placementState.openedAt)
                      : Math.max(1, placementState.maxCloseAt - placementState.minCloseAt)
                  }
                  suffix={`${placementReadyCount}/${gameState.players.length} đã xác nhận`}
                >
                  {rewardSelectionOpen && rewardOverlayDismissed ? (
                    <button
                      type="button"
                      className="rune-reward-reopen-btn rune-placement-confirm-btn"
                      onClick={() => setRewardOverlayDismissed(false)}
                    >
                      ★ Chọn thẻ thưởng
                      {placementMaxWaitMs > 0
                        ? ` (${Math.max(1, Math.ceil(placementMaxWaitMs / 1000))}s)`
                        : ''}
                    </button>
                  ) : null}
                  {onConfirmPlacementReady ? (
                    <button
                      type="button"
                      className="game-btn btn-outline rune-placement-confirm-btn"
                      disabled={iConfirmedPlacement}
                      onClick={onConfirmPlacementReady}
                    >
                      <span>{iConfirmedPlacement ? 'Đã xác nhận đặt xong' : 'Xác nhận đặt xong'}</span>
                    </button>
                  ) : null}
                </PhaseCountdownBar>
              </div>
            ) : null}
            {rewardSelectionOpen && rewardOverlayDismissed && !isPlacementPhase ? (
              <div className="game-hud-slot game-hud-slot--placement-hint">
                <button
                  type="button"
                  className="rune-reward-reopen-btn"
                  style={{ pointerEvents: 'auto' }}
                  onClick={() => setRewardOverlayDismissed(false)}
                >
                  ★ Chọn thẻ thưởng
                </button>
              </div>
            ) : null}
            {leaveStablePhaseActive && isMyTurn && hasLeaveStableInHand ? (
              <div className="game-hud-slot game-hud-slot--placement-hint">
                <PhaseCountdownBar
                  label={
                    canUseLeaveStable
                      ? 'Chạm Xuất chuồng hoặc tự tung sau'
                      : 'Tự tung sau (thẻ Xuất chuồng không dùng được)'
                  }
                  remainingMs={rollCountdown.remainingMs}
                  totalMs={TURN_ROLL_TIMEOUT_MS}
                />
              </div>
            ) : null}
            {showRollCountdown && !leaveStablePhaseActive ? (
              <div className="game-hud-slot game-hud-slot--placement-hint">
                <PhaseCountdownBar
                  label="Tự tung sau"
                  remainingMs={rollCountdown.remainingMs}
                  totalMs={TURN_ROLL_TIMEOUT_MS}
                />
              </div>
            ) : null}
            {isWaitingChoice ? (
              <div className="game-hud-slot game-hud-slot--placement-hint">
                <PhaseCountdownBar
                  label="Tự chọn quân sau"
                  remainingMs={moveChoiceCountdown.remainingMs}
                  totalMs={TURN_MOVE_CHOICE_TIMEOUT_MS}
                />
              </div>
            ) : null}
            {placementNotice ? (
              <div className="game-hud-slot game-hud-slot--placement-hint">
                <p className="rune-placement-hint rune-placement-hint--error" role="status" aria-live="polite">
                  {placementNotice}
                </p>
              </div>
            ) : coinNotice ? (
              <div className="game-hud-slot game-hud-slot--placement-hint">
                <p
                  className={[
                    'rune-placement-hint',
                    coinNotice.includes('-') ? 'rune-placement-hint--error' : 'rune-placement-hint--info',
                  ].join(' ')}
                  role="status"
                  aria-live="polite"
                >
                  {coinNotice}
                </p>
              </div>
            ) : rewardNotice ? (
              <div className="game-hud-slot game-hud-slot--placement-hint">
                <p className="rune-placement-hint rune-placement-hint--info" role="status" aria-live="polite">
                  {rewardNotice}
                </p>
              </div>
            ) : null}
            <RuneTriggerFlashOverlay />
          </>
        ) : null}
      </div>

      <RuneDrawRevealOverlay
        open={drawRevealOpen}
        card={myPendingDraw}
        onConfirm={() => onConfirmDraw?.()}
      />

      <HonestyRewardOverlay
        open={rewardSelectionOpen && !rewardOverlayDismissed && !drawRevealOpen}
        autoPickInMs={isPlacementPhase && placementState ? placementMaxWaitMs : null}
        onSelect={(cardType) => {
          setRewardOverlayDismissed(true)
          onSelectHonestyReward?.(cardType)
        }}
        onDismiss={() => setRewardOverlayDismissed(true)}
      />

      <RuneCardPreviewOverlay
        open={previewOverlayOpen && Boolean(previewOverlayCard) && canPlaceRunes}
        mode={previewOverlayMode}
        card={previewOverlayCard}
        localPlayer={localPlayer ?? gameState.players[0]!}
        players={gameState.players}
        avatarsByPlayerId={avatarsByPlayerId}
        onCancel={handlePreviewCancel}
        onPickLocation={handlePreviewPickLocation}
        onPickIdentity={commitPlacement}
      />

      {showDevMenu ? (
        <div className="pointer-events-none absolute right-4 top-4 z-30">
          <CameraDevMenu info={cameraDebugInfo} onClose={() => setShowDevMenu(false)} />
        </div>
      ) : null}

      <BoardEditorControls
        isActive={isEditorActive}
        data={editorData}
        mode={editorMode}
        selectedPlayer={editorSelectedPlayer}
        onModeChange={setEditorMode}
        onPlayerChange={setEditorSelectedPlayer}
        onDataChange={setEditorData}
        onExport={(json) => {
          const blob = new Blob([json], { type: 'application/json' })
          const url = URL.createObjectURL(blob)
          const a = document.createElement('a')
          a.href = url
          a.download = 'board-layout.json'
          a.click()
          URL.revokeObjectURL(url)
        }}
        onClose={() => setIsEditorActive(false)}
        onClear={() => setEditorData(createInitialEditorState().data)}
        editorMouseMode={editorMouseMode}
        setEditorMouseMode={setEditorMouseMode}
      />

      <LoadingOverlay active={active} progress={progress} />

      <GameEndOverlay
        open={showEndOverlay}
        entries={endOverlayEntries}
        countdownSeconds={endCountdownSeconds}
        returnDestinationLabel={returnDestinationLabel}
        avatarsByPlayerId={avatarsByPlayerId}
        localPlayerId={localPlayerId}
        onLeave={handleLeaveNow}
      />

      <GameSettingsOverlay
        open={settingsOpen}
        quality={graphicsQuality}
        onQualityChange={setGraphicsQuality}
        volume={audioVolume}
        onVolumeChange={setAudioVolume}
        onClose={() => setSettingsOpen(false)}
      />

      <ConfirmDialog
        open={exitConfirmOpen}
        title={exitConfirmTitle}
        message={exitConfirmMessage}
        confirmLabel={exitConfirmLabel}
        cancelLabel="Ở lại"
        destructive={Boolean(onLeave)}
        onConfirm={handleExitConfirm}
        onCancel={closeExitConfirm}
      />

      <LandscapeHintOverlay
        open={landscapeHint.visible && !active}
        onDismiss={landscapeHint.dismissForNow}
        onDismissForever={landscapeHint.dismissForever}
      />
    </div>
    </RuneTriggerFlashProvider>
  )
}
