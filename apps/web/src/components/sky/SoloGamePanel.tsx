import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { buildLocalGamePath, LOCAL_MAX_BOTS, LOCAL_MIN_BOTS } from '../../lib/localGamePath'
import { SOLO_ONLY } from '../../lib/soloMode'

const BOT_COUNTS = Array.from(
  { length: LOCAL_MAX_BOTS - LOCAL_MIN_BOTS + 1 },
  (_, i) => LOCAL_MIN_BOTS + i,
)

type SoloGamePanelProps = {
  active: boolean
  /** Runs right before leaving for the game, e.g. to save the typed player name. */
  onStart: () => void
}

/**
 * Setup form for a game against the computer. The game runs in the tab, so starting it needs no
 * account and no server round trip. Used by the Play page and by the solo-only build.
 */
export function SoloGamePanel({ active, onStart }: SoloGamePanelProps) {
  const navigate = useNavigate()
  const [botCount, setBotCount] = useState(LOCAL_MAX_BOTS)
  const [runes, setRunes] = useState(true)

  const handleStart = () => {
    onStart()
    navigate(buildLocalGamePath(botCount, runes))
  }

  return (
    <div
      id="home-form-solo"
      className={`panel p-teal home-form-panel${active ? ' active' : ''}`}
    >
      <div className="panel-head">
        <div className="panel-icon icon-teal">
          <i className="bi bi-robot" aria-hidden="true" />
        </div>
        <div>
          <div className="panel-title">Chơi với máy</div>
          <div className="panel-subtitle">
            {SOLO_ONLY ? 'Chạy ngay trên trình duyệt' : 'Chạy ngay trên trình duyệt — không cần mạng'}
          </div>
        </div>
      </div>
      <div className="panel-body">
        <div className="field-block">
          <label className="field-label" htmlFor="solo-bot-count">
            Số bot đối thủ
          </label>
          <select
            id="solo-bot-count"
            className="game-input"
            style={{ paddingLeft: '16px' }}
            value={botCount}
            onChange={(e) => setBotCount(Number(e.target.value))}
          >
            {BOT_COUNTS.map((count) => (
              <option key={count} value={count}>
                {count} bot
              </option>
            ))}
          </select>
        </div>
        <div className="field-block">
          <div className="field-label">Hệ thống Rune</div>
          <label className={['lobby-rune-toggle', runes ? 'lobby-rune-toggle--on' : ''].join(' ')}>
            <input
              type="checkbox"
              className="lobby-rune-toggle-input"
              checked={runes}
              onChange={(e) => setRunes(e.target.checked)}
            />
            <span className="lobby-rune-toggle-field">
              <span className="lobby-rune-toggle-icon" aria-hidden="true">
                <i className="bi bi-stars" />
              </span>
              <span className="lobby-rune-toggle-label">Bật cho ván này</span>
              <span className="lobby-rune-toggle-track" aria-hidden="true">
                <span className="lobby-rune-toggle-thumb" />
              </span>
            </span>
          </label>
        </div>
        <p className="muted">
          {SOLO_ONLY ? 'Ván chơi không được lưu lại.' : 'Ván chơi với máy không tính xu và không được lưu lại.'}{' '}
          Tải lại trang sẽ bắt đầu ván mới.
        </p>
        <button type="button" className="game-btn btn-teal" onClick={handleStart}>
          <span className="btn-icon">
            <i className="bi bi-play-fill" aria-hidden="true" />
          </span>
          <span>BẮT ĐẦU</span>
        </button>
      </div>
    </div>
  )
}
