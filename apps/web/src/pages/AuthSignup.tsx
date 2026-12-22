import { useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import { mapAuthError, PASSWORD_MIN_LENGTH, USERNAME_HINT } from '../lib/mapAuthError'
import { SkyFormStage } from '../components/sky/SkyFormStage'
import { SkyPageLayout } from '../components/sky/SkyPageLayout'
import { AUTH_FORM_PLACEHOLDERS } from '../lib/authFormPlaceholders'
import { useSkyPageName } from '../components/sky/useSkyPageName'

export default function AuthSignupPage() {
  const navigate = useNavigate()
  const { signUp } = useAuth()
  const { name, setName, onNameBlur } = useSkyPageName()
  const [username, setUsername] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [fullName, setFullName] = useState('')
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const submittingRef = useRef(false)

  const formComplete = Boolean(username.trim() && password.length >= PASSWORD_MIN_LENGTH)
  const submitDisabled = busy || !formComplete

  const handleSignup = async () => {
    if (submittingRef.current || submitDisabled) return

    submittingRef.current = true
    setBusy(true)
    setError(null)

    try {
      await signUp({
        username: username.trim(),
        password,
        displayName: displayName.trim() || undefined,
        fullName: fullName.trim() || undefined,
        phone: phone.trim() || undefined,
      })
      navigate('/play')
    } catch (err) {
      setError(mapAuthError(err, 'signup'))
    } finally {
      setBusy(false)
      submittingRef.current = false
    }
  }

  return (
    <SkyPageLayout playerName={name} onPlayerNameChange={setName} onPlayerNameBlur={onNameBlur}>
      <SkyFormStage backTo="/" className="sky-auth-form">
        {error ? <div className="sky-alert-error">{error}</div> : null}

        <div className="panel p-green">
          <div className="panel-head">
            <div className="panel-icon icon-green">
              <i className="bi bi-person-plus-fill" aria-hidden="true" />
            </div>
            <div>
              <div className="panel-title">Đăng ký</div>
              <div className="panel-subtitle">Tạo tài khoản để lưu profile và thống kê</div>
            </div>
          </div>
          <form
            className="panel-body sky-form-stack"
            onSubmit={(e) => {
              e.preventDefault()
              void handleSignup()
            }}
          >
            <div className="field-block">
              <div className="field-label">Tên đăng nhập</div>
              <div className="input-wrap">
                <span className="input-icon">
                  <i className="bi bi-at" aria-hidden="true" />
                </span>
                <input
                  id="signup-username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="game-input"
                  maxLength={20}
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder={AUTH_FORM_PLACEHOLDERS.username}
                  required
                />
              </div>
              <p className="profile-field-hint">{USERNAME_HINT}. Dùng để đăng nhập, không hiển thị công khai.</p>
            </div>
            <div className="field-block">
              <div className="field-label">Tên hiển thị</div>
              <div className="input-wrap">
                <span className="input-icon">
                  <i className="bi bi-person-fill" aria-hidden="true" />
                </span>
                <input
                  id="signup-name"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="game-input"
                  maxLength={50}
                  placeholder={AUTH_FORM_PLACEHOLDERS.displayName}
                />
              </div>
            </div>
            <div className="field-block">
              <div className="field-label">Họ và tên (tùy chọn)</div>
              <div className="input-wrap">
                <span className="input-icon">
                  <i className="bi bi-person-vcard-fill" aria-hidden="true" />
                </span>
                <input
                  id="signup-full-name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="game-input"
                  maxLength={100}
                  autoComplete="name"
                  placeholder={AUTH_FORM_PLACEHOLDERS.fullName}
                />
              </div>
            </div>
            <div className="field-block">
              <div className="field-label">SĐT (tùy chọn)</div>
              <div className="input-wrap">
                <span className="input-icon">
                  <i className="bi bi-telephone-fill" aria-hidden="true" />
                </span>
                <input
                  id="signup-phone"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="game-input"
                  autoComplete="tel"
                  placeholder={AUTH_FORM_PLACEHOLDERS.phone}
                />
              </div>
            </div>
            <div className="field-block">
              <div className="field-label">Mật khẩu</div>
              <div className="input-wrap">
                <span className="input-icon">
                  <i className="bi bi-key-fill" aria-hidden="true" />
                </span>
                <input
                  id="signup-password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="game-input"
                  autoComplete="new-password"
                  placeholder={AUTH_FORM_PLACEHOLDERS.passwordSignup}
                />
              </div>
              <p className="profile-field-hint">
                Không có email nên không khôi phục được mật khẩu — hãy nhớ kỹ, hoặc nhờ người chạy
                máy chủ đặt lại.
              </p>
            </div>

            <button type="submit" disabled={submitDisabled} className="game-btn btn-green">
              <span className="btn-icon">
                <i className="bi bi-stars" aria-hidden="true" />
              </span>
              <span>{busy ? 'ĐANG TẠO...' : 'TẠO TÀI KHOẢN'}</span>
            </button>
          </form>
        </div>

        <p className="sky-auth-footer">
          Đã có tài khoản? <Link to="/auth/login">Đăng nhập</Link>
        </p>
      </SkyFormStage>
    </SkyPageLayout>
  )
}
