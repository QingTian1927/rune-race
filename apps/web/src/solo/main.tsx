/**
 * Entry point of the solo-only build (`pnpm build:solo`): a static site where you only play against
 * the computer. No API, no Socket.IO, no accounts. `vite.solo.config.mts` swaps this file in for
 * `src/main.tsx`.
 */
import React from 'react'
import ReactDOM from 'react-dom/client'
import { HelmetProvider } from 'react-helmet-async'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import '../appAssets'
import { SkyRouteLayout } from '../components/sky/SkyRouteLayout'
import { AuthProvider } from '../hooks/useAuth'
import { PlayerProfileProvider } from '../hooks/usePlayerProfile'
import { useUiSoundEffects } from '../hooks/useUiSoundEffects'
import LocalGamePage from '../pages/LocalGamePage'
import SoloGuidePage from './SoloGuidePage'
import SoloHomePage from './SoloHomePage'

function SoloApp() {
  useUiSoundEffects()

  return (
    <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes>
        <Route element={<SkyRouteLayout />}>
          <Route path="/" element={<SoloHomePage />} />
        </Route>
        <Route path="/local" element={<LocalGamePage />} />
        <Route path="/guide" element={<SoloGuidePage />} />
        {/* Includes /play, where leaving a game and the guide's button lead. */}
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
