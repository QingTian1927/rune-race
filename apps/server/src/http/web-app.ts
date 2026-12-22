import { existsSync, statSync } from 'node:fs'
import path from 'node:path'
import fastifyStatic from '@fastify/static'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'

/** Paths that belong to the API / realtime layer and must never fall back to the web app. */
const RESERVED_PREFIXES = ['/api/', '/socket.io/', '/dev/', '/assets/']
const RESERVED_EXACT = new Set(['/api', '/socket.io', '/health', '/ready'])

/** `WEB_DIST` or the default build output `apps/web/dist` (this file lives at apps/server/{src,dist}/http). */
export function resolveWebDist(): string {
  const configured = process.env.WEB_DIST?.trim()
  return configured ? path.resolve(configured) : path.resolve(__dirname, '../../../web/dist')
}

export function hasWebBuild(distDir: string): boolean {
  return existsSync(path.join(distDir, 'index.html'))
}

function isReserved(pathname: string): boolean {
  return RESERVED_EXACT.has(pathname) || RESERVED_PREFIXES.some((prefix) => pathname.startsWith(prefix))
}

function pathnameOf(request: FastifyRequest): string | null {
  try {
    const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname)
    return pathname.includes('\0') ? null : pathname
  } catch {
    return null
  }
}

/**
 * The prerendered page for a pathname (e.g. `/about` -> `about/index.html`), if the build has one.
 * Returns a path relative to `distDir`, never one that escapes it.
 */
export function findPrerenderedPage(distDir: string, pathname: string): string | null {
  const relative = pathname.replace(/^\/+|\/+$/g, '')
  if (!relative) return null
  const candidate = path.join(distDir, relative, 'index.html')
  const inside = path.relative(distDir, candidate)
  if (inside.startsWith('..') || path.isAbsolute(inside)) return null
  try {
    return statSync(candidate).isFile() ? path.join(relative, 'index.html') : null
  } catch {
    return null
  }
}

function wantsPage(request: FastifyRequest, pathname: string): boolean {
  if (request.method !== 'GET' && request.method !== 'HEAD') return false
  if (isReserved(pathname)) return false
  // `/favicon.ico`, `/foo.js`: a missing file is a 404, not the app shell.
  return path.posix.extname(pathname) === ''
}

/**
 * Serves the built web app from the API server (same origin: no CORS, no second host).
 * Real files come from `distDir`; prerendered pages are served for their own route; any other
 * browser route (/play, /lobby/:id, ...) gets the app shell and React Router takes over.
 */
export async function registerWebApp(fastify: FastifyInstance, distDir: string): Promise<void> {
  await fastify.register(fastifyStatic, {
    root: distDir,
    // Fingerprinted bundles never change; the HTML entry points must always be revalidated.
    setHeaders(res, filePath) {
      // Decide from the path inside the build folder: the folder itself may live under any name.
      const isAsset = path.relative(distDir, filePath).split(path.sep)[0] === 'assets'
      res.setHeader(
        'Cache-Control',
        isAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
      )
    },
  })

  fastify.setNotFoundHandler((request: FastifyRequest, reply: FastifyReply) => {
    const pathname = pathnameOf(request)
    if (pathname !== null && wantsPage(request, pathname)) {
      const page = findPrerenderedPage(distDir, pathname) ?? 'index.html'
      return reply.header('Cache-Control', 'no-cache').type('text/html; charset=utf-8').sendFile(page)
    }
    return reply.status(404).send({ error: 'Not found' })
  })
}
