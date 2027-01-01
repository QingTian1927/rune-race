/**
 * Public origin used for canonical links and Open Graph (build-time `VITE_SITE_URL`, e.g. `https://play.example.com`).
 * Leave it unset for a private server: links stay root-relative and nothing points at someone else's host.
 */
export const SITE_URL = import.meta.env.VITE_SITE_URL?.replace(/\/$/, '') ?? ''

export const SITE_NAME = 'Rune Race'

/** JPEG preview image for link unfurling (Facebook is unreliable with WebP og:image). */
export const DEFAULT_OG_IMAGE = `${SITE_URL}/marketing/images/rune-race-og.jpg`
export const DEFAULT_OG_IMAGE_WIDTH = 1200
export const DEFAULT_OG_IMAGE_HEIGHT = 630
export const DEFAULT_OG_IMAGE_TYPE = 'image/jpeg'

/** Brand mark used as favicon and apple-touch-icon across all routes. */
export const SITE_FAVICON = '/marketing/images/rune-race-mark.svg'
