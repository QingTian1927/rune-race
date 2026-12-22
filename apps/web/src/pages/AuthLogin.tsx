import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import { mapAuthError } from '../lib/mapAuthError'
import { SkyFormStage } from '../components/sky/SkyFormStage'
import { SkyPageLayout } from '../components/sky/SkyPageLayout'
import { AUTH_FORM_PLACEHOLDERS } from '../lib/authFormPlaceholders'
import { useSkyPageName } from '../components/sky/useSkyPageName'

export default function AuthLoginPage() {
  const navigate = useNavigate()
  const { user, loading, signIn, signOut, isRegistered } = useAuth()
  const { name, setName, onNameBlur } = useSkyPageName()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const handleLogin = async () => {
    setBusy(true)
    setError(null)
    try {
      await signIn({ username: username.trim(), password })
      navigate('/play')
    } catch (err) {
      setError(mapAuthError(err, 'login'))
    } finally {
      setBusy(false)
    }
  }

  if (loading) {
    return (
      <SkyPageLayout playerName={name} onPlayerNameChange={setName} onPlayerNameBlur={onNameBlur}>
        <p className="sky-loading-text">Đang tải...</p>
      </SkyPageLayout>
    )
  }

  if (user && isRegistered) {
    return (
      <SkyPageLayout playerName={name} onPlayerNameChange={setName} onPlayerNameBlur={onNameBlur}>
        <SkyFormStage backTo="/" className="sky-auth-form">
          <div className="panel p-blue">
            <div className="panel-head">
              <div className="panel-icon icon-blue">
                <i className="bi bi-person-check-fill" aria-hidden="true" />
              </div>
              <div>
                <div className="panel-title">Đã đăng nhập</div>
                <div className="panel-subtitle">{user.username ?? user.id}</div>
              </div>
            </div>
            <div className="panel-body sky-form-stack">
              <button type="button" onClick={() => navigate('/play')} className="game-btn btn-blue">
                <span className="btn-icon">
                  <i className="bi bi-house-door-fill" aria-hidden="true" />
                </span>
                <span>VỀ TRANG CHỦ</span>
              </button>
              <button type="button" onClick={() => void signOut()} className="btn-leave">
                <i className="bi bi-box-arrow-right inline-icon" aria-hidden="true" /> Đăng xuất
              </button>
            </div>
          </div>
        </SkyFormStage>
      </SkyPageLayout>
    )
  }

  return (
    <SkyPageLayout playerName={name} onPlayerNameChange={setName} onPlayerNameBlur={onNameBlur}>
      <SkyFormStage backTo="/" className="sky-auth-form">
        {error ? <div className="sky-alert-error">{error}</div> : null}

        <div className="panel p-blue">
          <div className="panel-head">
            <div className="panel-icon icon-blue">
              <i className="bi bi-box-arrow-in-right" aria-hidden="true" />
            </div>
            <div>
              <div className="panel-title">Đăng nhập</div>
              <div className="panel-subtitle">Lưu profile và thống kê trên tài khoản của bạn</div>
            </div>
          </div>
          <form
            className="panel-body sky-form-stack"
            onSubmit={(e) => {
              e.preventDefault()
              if (!busy && username && password) void handleLogin()
            }}
          >
            <div className="field-block">
              <div className="field-label">Tên đăng nhập</div>
              <div className="input-wrap">
                <span className="input-icon">
                  <i className="bi bi-person-fill" aria-hidden="true" />
                </span>
                <input
                  id="login-username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="game-input"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder={AUTH_FORM_PLACEHOLDERS.username}
                />
              </div>
            </div>
            <div className="field-block">
              <div className="field-label">Mật khẩu</div>
              <div className="input-wrap">
                <span className="input-icon">
                  <i className="bi bi-lock-fill" aria-hidden="true" />
                </span>
                <input
                  id="login-password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="game-input"
                  autoComplete="current-password"
                  placeholder={AUTH_FORM_PLACEHOLDERS.passwordLogin}
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={busy || !username || !password}
              className="game-btn btn-blue"
            >
              <span className="btn-icon">
                <i className="bi bi-box-arrow-in-right" aria-hidden="true" />
              </span>
              <span>{busy ? 'ĐANG ĐĂNG NHẬP...' : 'ĐĂNG NHẬP'}</span>
            </button>
          </form>
        </div>

        <p className="sky-auth-footer">
          Chưa có tài khoản? <Link to="/auth/signup">Đăng ký</Link>
        </p>
      </SkyFormStage>
    </SkyPageLayout>
  )
}
