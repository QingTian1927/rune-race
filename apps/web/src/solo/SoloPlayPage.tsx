import { useState } from 'react'
import { Helmet } from 'react-helmet-async'
import { Link } from 'react-router-dom'
import { SkyPageLayout } from '../components/sky/SkyPageLayout'
import { SoloGamePanel } from '../components/sky/SoloGamePanel'
import { getPlayerName, setPlayerName } from '../lib/playerSession'

/** `/play` in the solo-only build: type a name, pick the bots, play. */
export default function SoloPlayPage() {
  const [name, setName] = useState(getPlayerName)
  const saveName = () => setPlayerName(name)

  return (
    <SkyPageLayout
      playerName={name}
      onPlayerNameChange={setName}
      onPlayerNameBlur={saveName}
      topNavExtra={
        <Link to="/" className="nav-btn" onClick={saveName}>
          Trang chủ
        </Link>
      }
    >
      <Helmet>
        <title>Chơi với máy | Rune Race</title>
      </Helmet>
      <div className="screen active home-screen" data-home-state="form">
        <div className="home-forms">
          <div className="home-form-stage">
            <div className="home-form-card">
              <SoloGamePanel active onStart={saveName} />
            </div>
            <Link className="guide-link" to="/guide">
              <i className="bi bi-question-circle-fill" aria-hidden="true" />
              <span>Hướng dẫn chơi</span>
            </Link>
          </div>
        </div>
      </div>
    </SkyPageLayout>
  )
}
