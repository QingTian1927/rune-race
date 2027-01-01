import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { fetchProfile, updateDisplayName, updateProfile } from '../lib/api'
import { changePassword, refreshSession } from '../lib/authClient'
import { getDisplayName, isAnonUser } from '../lib/authUser'
import { mapAuthError, PASSWORD_MIN_LENGTH } from '../lib/mapAuthError'
import { PROFILE_EMOJIS } from '../lib/profileEmojis'
import { useAuth } from '../hooks/useAuth'
import { usePlayerProfile } from '../hooks/usePlayerProfile'
import {
  ProfileAnonBanner,
  ProfileLockedFieldsGroup,
} from '../components/profile/ProfileAnonBanner'
import { SkyFormStage } from '../components/sky/SkyFormStage'
import { SkyPageLayout } from '../components/sky/SkyPageLayout'
import { useSkyPageName } from '../components/sky/useSkyPageName'

const MAX_BIO_LENGTH = 200

export default function ProfileEditPage() {
  const navigate = useNavigate()
  const { accessToken, user, loading: authLoading } = useAuth()
  const { refetch: refetchProfile } = usePlayerProfile()
  const { name, setName, onNameBlur } = useSkyPageName()
  const [displayName, setDisplayName] = useState('')
  const [phone, setPhone] = useState('')
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [passwordSaving, setPasswordSaving] = useState(false)
  const [bio, setBio] = useState('')
  const [avatarEmoji, setAvatarEmoji] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)

  const isAnon = isAnonUser(user)

  useEffect(() => {
    if (authLoading) return
    if (!accessToken) {
      setLoading(false)
      return
    }
    setLoading(true)
    fetchProfile(accessToken)
      .then((profile) => {
        setDisplayName(profile.display_name ?? getDisplayName(user))
        setPhone(profile.phone ?? '')
        setBio(profile.bio ?? '')
        setAvatarEmoji(profile.avatar_emoji ?? PROFILE_EMOJIS[0])
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load profile'))
      .finally(() => setLoading(false))
  }, [accessToken, authLoading, user])

  const handleSave = async () => {
    if (!accessToken) return
    setSaving(true)
    setError(null)
    setInfo(null)
    try {
      if (isAnon) {
        const trimmed = displayName.trim()
        if (!trimmed) throw new Error('Tên hiển thị không được để trống')
        await updateDisplayName(accessToken, trimmed)
        await refreshSession()
        await refetchProfile()
        navigate(`/profile/${user?.id ?? ''}`)
        return
      }

      await updateProfile(accessToken, {
        displayName: displayName.trim(),
        bio: bio.trim(),
        avatarEmoji,
        phone: phone.trim(),
      })
      await refreshSession()
      await refetchProfile()
      navigate(`/profile/${user?.id ?? ''}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save profile')
    } finally {
      setSaving(false)
    }
  }

  const handleChangePassword = async () => {
    setPasswordSaving(true)
    setError(null)
    setInfo(null)
    try {
      await changePassword(currentPassword, newPassword)
      setCurrentPassword('')
      setNewPassword('')
      setInfo('Đã đổi mật khẩu.')
    } catch (err) {
      setError(mapAuthError(err, 'password'))
    } finally {
      setPasswordSaving(false)
    }
  }

  const cancelHref = user ? `/profile/${user.id}` : '/'
  const displayEmoji = avatarEmoji || PROFILE_EMOJIS[0]

  if (!authLoading && !accessToken) {
    return (
      <SkyPageLayout playerName={name} onPlayerNameChange={setName} onPlayerNameBlur={onNameBlur}>
        <SkyFormStage backTo="/play">
          <div className="panel p-blue">
            <div className="panel-head">
              <div className="panel-icon icon-blue">
                <i className="bi bi-shield-lock-fill" aria-hidden="true" />
              </div>
              <div>
                <div className="panel-title">Cần đăng nhập</div>
                <div className="panel-subtitle">Đăng nhập hoặc chơi ẩn danh để xem profile</div>
              </div>
            </div>
            <div className="panel-body sky-form-stack">
              <Link to="/auth/login" className="game-btn btn-blue">
                <span className="btn-icon">
                  <i className="bi bi-box-arrow-in-right" aria-hidden="true" />
                </span>
                <span>ĐĂNG NHẬP</span>
              </Link>
              <Link to="/play" className="game-btn btn-green">
                <span className="btn-icon">
                  <i className="bi bi-controller" aria-hidden="true" />
                </span>
                <span>CHƠI NGAY</span>
              </Link>
            </div>
          </div>
        </SkyFormStage>
      </SkyPageLayout>
    )
  }

  return (
    <SkyPageLayout playerName={name} onPlayerNameChange={setName} onPlayerNameBlur={onNameBlur}>
      <SkyFormStage backTo={cancelHref} backLabel="Quay lại profile">
        {loading ? (
          <p className="sky-loading-text">Đang tải...</p>
        ) : (
          <div className="profile-page-stack">
            {error ? <div className="sky-alert-error">{error}</div> : null}
            {info ? <div className="sky-alert-success">{info}</div> : null}

            {isAnon ? (
              <>
                <ProfileAnonBanner />
                <div className="panel p-yellow">
                  <div className="panel-head">
                    <div className="panel-icon icon-yellow">
                      <i className="bi bi-pencil-square" aria-hidden="true" />
                    </div>
                    <div>
                      <div className="panel-title">Chỉnh sửa profile</div>
                      <div className="panel-subtitle">Cập nhật tên hiển thị trong game</div>
                    </div>
                  </div>
                  <div className="panel-body sky-form-stack">
                    <div className="field-block">
                      <div className="field-label">Tên hiển thị</div>
                      <div className="input-wrap">
                        <span className="input-icon">
                          <i className="bi bi-person-fill" aria-hidden="true" />
                        </span>
                        <input
                          id="profile-name"
                          value={displayName}
                          onChange={(e) => setDisplayName(e.target.value)}
                          className="game-input"
                          maxLength={50}
                        />
                      </div>
                    </div>

                    <ProfileLockedFieldsGroup />

                    <button
                      type="button"
                      onClick={() => void handleSave()}
                      disabled={saving}
                      className="game-btn btn-green"
                    >
                      <span className="btn-icon">
                        <i className="bi bi-check-circle-fill" aria-hidden="true" />
                      </span>
                      <span>{saving ? 'ĐANG LƯU...' : 'LƯU TÊN'}</span>
                    </button>

                    <Link to={cancelHref} className="game-btn btn-outline">
                      <span className="btn-icon">
                        <i className="bi bi-x-circle" aria-hidden="true" />
                      </span>
                      <span>HỦY</span>
                    </Link>
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="profile-hero">
                  <div className="profile-avatar-lg">{displayEmoji}</div>
                </div>

                <div className="panel p-yellow">
                  <div className="panel-head">
                    <div className="panel-icon icon-yellow">
                      <i className="bi bi-pencil-square" aria-hidden="true" />
                    </div>
                    <div>
                      <div className="panel-title">Chỉnh sửa profile</div>
                      <div className="panel-subtitle">Cập nhật thông tin hiển thị công khai</div>
                    </div>
                  </div>
                  <div className="panel-body sky-form-stack">
                    <div className="field-block">
                      <div className="field-label">Tên hiển thị</div>
                      <div className="input-wrap">
                        <span className="input-icon">
                          <i className="bi bi-person-fill" aria-hidden="true" />
                        </span>
                        <input
                          id="profile-name"
                          value={displayName}
                          onChange={(e) => setDisplayName(e.target.value)}
                          className="game-input"
                          maxLength={50}
                        />
                      </div>
                    </div>

                    <div className="field-block">
                      <div className="field-label">Tên đăng nhập</div>
                      <div className="input-wrap">
                        <span className="input-icon">
                          <i className="bi bi-at" aria-hidden="true" />
                        </span>
                        <input
                          id="profile-username"
                          value={user?.username ?? ''}
                          className="game-input"
                          readOnly
                        />
                      </div>
                      <p className="profile-field-hint">Chỉ bạn thấy; không thể đổi.</p>
                    </div>

                    <div className="field-block">
                      <div className="field-label">SĐT</div>
                      <div className="input-wrap">
                        <span className="input-icon">
                          <i className="bi bi-telephone-fill" aria-hidden="true" />
                        </span>
                        <input
                          id="profile-phone"
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          className="game-input"
                        />
                      </div>
                    </div>

                    <div className="field-block">
                      <div className="field-label">Bio</div>
                      <textarea
                        id="profile-bio"
                        value={bio}
                        onChange={(e) => setBio(e.target.value.slice(0, MAX_BIO_LENGTH))}
                        rows={4}
                        className="game-input game-textarea"
                      />
                      <div className="profile-char-count">
                        {bio.length}/{MAX_BIO_LENGTH}
                      </div>
                    </div>

                    <div className="field-block">
                      <div className="field-label">Avatar</div>
                      <div className="avatar-picker">
                        {PROFILE_EMOJIS.map((emoji) => (
                          <button
                            key={emoji}
                            type="button"
                            onClick={() => setAvatarEmoji(emoji)}
                            className={`avatar-pick-btn${avatarEmoji === emoji ? ' selected' : ''}`}
                            aria-label={`Chọn avatar ${emoji}`}
                          >
                            {emoji}
                          </button>
                        ))}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => void handleSave()}
                      disabled={saving}
                      className="game-btn btn-green"
                    >
                      <span className="btn-icon">
                        <i className="bi bi-check-circle-fill" aria-hidden="true" />
                      </span>
                      <span>{saving ? 'ĐANG LƯU...' : 'LƯU THAY ĐỔI'}</span>
                    </button>

                    <Link to={cancelHref} className="game-btn btn-outline">
                      <span className="btn-icon">
                        <i className="bi bi-x-circle" aria-hidden="true" />
                      </span>
                      <span>HỦY</span>
                    </Link>
                  </div>
                </div>

                <div className="panel p-blue">
                  <div className="panel-head">
                    <div className="panel-icon icon-blue">
                      <i className="bi bi-key-fill" aria-hidden="true" />
                    </div>
                    <div>
                      <div className="panel-title">Đổi mật khẩu</div>
                      <div className="panel-subtitle">Nhập mật khẩu hiện tại để xác nhận</div>
                    </div>
                  </div>
                  <form
                    className="panel-body sky-form-stack"
                    onSubmit={(e) => {
                      e.preventDefault()
                      if (!passwordSaving && currentPassword && newPassword) void handleChangePassword()
                    }}
                  >
                    <div className="field-block">
                      <div className="field-label">Mật khẩu hiện tại</div>
                      <div className="input-wrap">
                        <span className="input-icon">
                          <i className="bi bi-lock-fill" aria-hidden="true" />
                        </span>
                        <input
                          id="profile-current-password"
                          type="password"
                          value={currentPassword}
                          onChange={(e) => setCurrentPassword(e.target.value)}
                          className="game-input"
                          autoComplete="current-password"
                        />
                      </div>
                    </div>
                    <div className="field-block">
                      <div className="field-label">Mật khẩu mới</div>
                      <div className="input-wrap">
                        <span className="input-icon">
                          <i className="bi bi-key-fill" aria-hidden="true" />
                        </span>
                        <input
                          id="profile-new-password"
                          type="password"
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          className="game-input"
                          autoComplete="new-password"
                          placeholder={`Từ ${PASSWORD_MIN_LENGTH} ký tự`}
                        />
                      </div>
                    </div>
                    <button
                      type="submit"
                      disabled={passwordSaving || !currentPassword || newPassword.length < PASSWORD_MIN_LENGTH}
                      className="game-btn btn-blue"
                    >
                      <span className="btn-icon">
                        <i className="bi bi-shield-check" aria-hidden="true" />
                      </span>
                      <span>{passwordSaving ? 'ĐANG ĐỔI...' : 'ĐỔI MẬT KHẨU'}</span>
                    </button>
                  </form>
                </div>
              </>
            )}
          </div>
        )}
      </SkyFormStage>
    </SkyPageLayout>
  )
}
