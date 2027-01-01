/**
 * True only in the solo-only build (`vite.solo.config.mts`), which is a static site with no server:
 * anything that would call the API has to skip it.
 */
export const SOLO_ONLY = import.meta.env.VITE_SOLO_ONLY === 'true'
