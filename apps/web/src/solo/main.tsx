/**
 * Entry point of the solo-only build (`pnpm build:solo`): a static site that preserves the project.
 * It has the intro, guide and legal pages, and you play against the computer. No API, no Socket.IO,
 * no accounts. `vite.solo.config.mts` swaps this file in for `src/main.tsx`.
 */
import React from 'react'
import ReactDOM from 'react-dom/client'
import { HelmetProvider } from 'react-helmet-async'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import '../appAssets'
import { MarketingLayout } from '../components/marketing/MarketingLayout'
import { SkyRouteLayout } from '../components/sky/SkyRouteLayout'
import { AuthProvider } from '../hooks/useAuth'
import { PlayerProfileProvider } from '../hooks/usePlayerProfile'
import { useUiSoundEffects } from '../hooks/useUiSoundEffects'
import LocalGamePage from '../pages/LocalGamePage'
import AboutPage from '../pages/marketing/AboutPage'
import GuidePage from '../pages/marketing/GuidePage'
import LandingPage from '../pages/marketing/LandingPage'
import LegalPage from '../pages/marketing/LegalPage'
import SoloPlayPage from './SoloPlayPage'

function SoloApp() {
  useUiSoundEffects()

  return (
    <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes>
        <Route element={<MarketingLayout />}>
          <Route path="/" element={<LandingPage />} />
          <Route path="/about" element={<AboutPage />} />
          <Route path="/guide" element={<GuidePage />} />
          <Route path="/privacy" element={<LegalPage kind="privacy" lang="vi" />} />
          <Route path="/privacy/en" element={<LegalPage kind="privacy" lang="en" />} />
          <Route path="/terms" element={<LegalPage kind="terms" lang="vi" />} />
          <Route path="/terms/en" element={<LegalPage kind="terms" lang="en" />} />
        </Route>
        <Route element={<SkyRouteLayout />}>
          <Route path="/play" element={<SoloPlayPage />} />
        </Route>
        <Route path="/local" element={<LocalGamePage />} />
        {/* Accounts, shop, lobbies and online games do not exist here. */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  )
}

// The providers find no stored account here, so they never call a server.
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <HelmetProvider>
      <AuthProvider>
        <PlayerProfileProvider>
          <SoloApp />
        </PlayerProfileProvider>
      </AuthProvider>
    </HelmetProvider>
  </React.StrictMode>,
)
