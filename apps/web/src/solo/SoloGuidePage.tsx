import { Link } from 'react-router-dom'
import { MarketingScenery } from '../components/marketing/MarketingScenery'
import { useMarketingTheme } from '../hooks/useMarketingTheme'
import GuidePage from '../pages/marketing/GuidePage'
import '../styles/marketing-site.css'

/**
 * The rules guide without the marketing header and footer, whose pages (about, legal) describe a
 * hosted server that the solo-only build does not have.
 */
export default function SoloGuidePage() {
  useMarketingTheme()

  return (
    <div className="marketing-site">
      <MarketingScenery />
      <p style={{ textAlign: 'center', padding: '20px 16px 0' }}>
        <Link className="btn btn-primary btn-sm" to="/">
          <i className="bi bi-arrow-left-short" aria-hidden="true" /> Quay về trang chơi
        </Link>
      </p>
      <p style={{ textAlign: 'center', padding: '12px 16px 0' }}>
        Bản này chỉ có chế độ chơi với máy, nên không có phòng online và Xu.
      </p>
      <GuidePage />
    </div>
  )
}
