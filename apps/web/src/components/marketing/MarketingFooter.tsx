import { Link } from 'react-router-dom'
import { SOLO_ONLY } from '../../lib/soloMode'

export function MarketingFooter() {
  return (
    <footer className="site-footer">
      <div className="footer-shell">
        <div className="footer-brand">
          <img src="/marketing/images/rune-race-mark.svg" alt="" width={38} height={38} />
          <div>
            <strong>Rune Race</strong>
            <span>{SOLO_ONLY ? 'Cá ngựa có Rune · bản lưu trữ' : 'Cá ngựa online · đấu trí bằng Rune'}</span>
          </div>
        </div>
        <div className="footer-links">
          <Link to="/guide">Hướng dẫn</Link>
          <Link to="/about">Về đội ngũ</Link>
          <Link to="/privacy">Chính sách quyền riêng tư</Link>
          <Link to="/terms">Điều khoản dịch vụ</Link>
          <a href="mailto:runerace.team@gmail.com">Liên hệ</a>
        </div>
      </div>
    </footer>
  )
}
