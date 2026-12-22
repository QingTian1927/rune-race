/** Comma-separated env values → unique origin list (no trailing slash). */
function parseOriginList(raw: string | undefined): string[] {
  if (!raw?.trim()) return []
  return [
    ...new Set(
      raw
        .split(',')
        .map((o) => o.trim().replace(/\/$/, ''))
        .filter(Boolean),
    ),
  ]
}

/**
 * Allowed browser origins for Fastify CORS and Socket.IO.
 *
 * Not needed when the server serves the web app itself (same origin). Set `CLIENT_ORIGIN` only when
 * the web app is hosted elsewhere, e.g. the Vite dev server on another port. Unset = any origin
 * (safe here: requests authenticate with a Bearer header, never with cookies).
 */
export function resolveCorsOrigins(): string[] | true {
  const origins = parseOriginList(process.env.CLIENT_ORIGIN)
  return origins.length > 0 ? origins : true
}
