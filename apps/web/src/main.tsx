import React from 'react'
import ReactDOM from 'react-dom/client'
import { useGLTF } from '@react-three/drei'
import App from './App.tsx'
import { PRERENDER_PATHS } from './lib/prerenderPaths'
// Fonts and icons are bundled (not loaded from a CDN) so the app works on a network without Internet.
// The per-weight files declare unicode-range, so a browser only downloads the subsets it needs.
import '@fontsource/be-vietnam-pro/400.css'
import '@fontsource/be-vietnam-pro/500.css'
import '@fontsource/be-vietnam-pro/600.css'
import '@fontsource/be-vietnam-pro/700.css'
import '@fontsource/be-vietnam-pro/800.css'
import '@fontsource/fredoka-one/400.css'
import 'bootstrap-icons/font/bootstrap-icons.min.css'
import './index.css'
import './styles/rune-race-sky.css'

// drei's default Draco decoder lives on Google's CDN. None of our .glb models use Draco, so it is never
// requested; point it at this server so a Draco model added later cannot silently depend on the Internet
// (it would need a decoder copied to public/draco/).
useGLTF.setDecoderPath('/draco/')

const root = document.getElementById('root')!

const prerenderedPaths = new Set<string>(PRERENDER_PATHS)

/**
 * `index.html` carries the prerendered landing page and is also served for every other route
 * (/play, /lobby/...). Hydrating that markup under another route fails (React #418), so only hydrate
 * when the page really was prerendered for this URL.
 */
function isPrerenderedRoute(): boolean {
  const path = window.location.pathname.replace(/\/+$/, '') || '/'
  return prerenderedPaths.has(path)
}

if (root.hasChildNodes() && isPrerenderedRoute()) {
  ReactDOM.hydrateRoot(
    root,
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  )
} else {
  root.replaceChildren()
  ReactDOM.createRoot(root).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  )
}
