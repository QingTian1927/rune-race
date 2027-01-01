import { useCallback, useMemo } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { RoomChatPanel } from '../components/chat/RoomChatPanel'
import GameView from '../components/GameView'
import { useLocalGame } from '../hooks/useLocalGame'
import { usePlayerIdentity } from '../hooks/usePlayerIdentity'
import { parseLocalBotCount, parseLocalRunes } from '../lib/localGamePath'

function GameLoadingScreen({ message }: { message: string }) {
  return (
    <div className="game-hud-loading-screen">
      <div className="game-hud-loading-card">
        <div className="game-hud-loading-spinner" aria-hidden />
        <p className="game-hud-loading-text">{message}</p>
      </div>
    </div>
  )
}

/**
 * Play against the computer. Everything runs in the browser (see `useLocalGame`), so it needs no
 * server connection and records no coins or stats. Reloading the page starts a fresh game.
 */
export default function LocalGamePage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const { playerId, playerName, avatarEmoji } = usePlayerIdentity()

  const botCount = parseLocalBotCount(searchParams.get('bots'))
  const runesEnabled = parseLocalRunes(searchParams.get('runes'))

  const config = useMemo(
    () =>
      playerId
        ? { humanId: playerId, humanName: playerName || 'Bạn', botCount, runesEnabled }
        : null,
    [botCount, playerId, playerName, runesEnabled],
  )

  const {
    gameState,
    runeView,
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
    isPresentingDice,
    chatMessages,
    sendChat,
  } = useLocalGame(config)

  const handleLeave = useCallback(() => navigate('/play'), [navigate])

  const canRoll = useMemo(() => {
    if (!gameState || isPresentingDice || gameState.status !== 'playing') return false
    if (gameState.turn.currentPlayerId !== playerId) return false
    const phase = gameState.turn.phase
    return phase === 'waiting_roll' || phase === 'leave_stable_phase'
  }, [gameState, isPresentingDice, playerId])

  if (!gameState) return <GameLoadingScreen message="Đang chuẩn bị ván chơi…" />

  return (
    <GameView
      gameState={gameState}
      rollTrigger={rollTrigger}
      onRoll={roll}
      onSelectMove={chooseMove}
      backHref="/play"
      canRoll={canRoll}
      isPresentingDice={isPresentingDice}
      localPlayerId={playerId}
      localAvatarEmoji={avatarEmoji}
      onLeave={handleLeave}
      runeView={runeView}
      onDrawCards={drawCards}
      onConfirmDraw={confirmDraw}
      onFinishDraw={finishDraw}
      onPlaceMarker={placeMarker}
      onConfirmPlacementReady={confirmPlacementReady}
      onUseLeaveStable={useLeaveStable}
      onSelectHonestyReward={selectHonestyReward}
      onChooseSwap={chooseSwap}
      gameActionError={error}
      coinsEnabled={false}
      leaveWarning="Bạn sẽ bỏ ván đang chơi và quay về trang chơi. Ván này không được lưu lại."
      roomChat={
        <RoomChatPanel
          messages={chatMessages}
          localPlayerId={playerId}
          onSend={sendChat}
          sendError={null}
          placement="game"
        />
      }
    />
  )
}
