import { Helmet } from 'react-helmet-async'
import { Link } from 'react-router-dom'
import { MarketingScenery } from '../components/marketing/MarketingScenery'
import { useMarketingTheme } from '../hooks/useMarketingTheme'
import GuidePage from '../pages/marketing/GuidePage'
import '../styles/marketing-site.css'

/**
 * The rules guide without the marketing header and footer, whose pages (about, legal) describe a
 * hosted server that the solo-only build does not have. `GuidePage` drops its own online-only parts.
 */
export default function SoloGuidePage() {
  useMarketingTheme()

  return (
    <div className="marketing-site">
      <Helmet>
        <title>Hướng dẫn chơi | Rune Race</title>
      </Helmet>
      <MarketingScenery />
      <p style={{ textAlign: 'center', padding: '20px 16px 0' }}>
        <Link className="btn btn-primary btn-sm" to="/">
          <i className="bi bi-arrow-left-short" aria-hidden="true" /> Quay về trang chơi
        </Link>
      </p>
      <GuidePage />
    </div>
  )
}
