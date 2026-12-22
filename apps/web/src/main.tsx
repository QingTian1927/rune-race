import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.tsx'
import { PRERENDER_PATHS } from './lib/prerenderPaths'
import './index.css'
import './styles/rune-race-sky.css'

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
