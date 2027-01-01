import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Fastify, { type FastifyInstance } from 'fastify'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { findPrerenderedPage, hasWebBuild, registerWebApp } from './web-app'

let sandbox: string
let dist: string
let app: FastifyInstance

beforeAll(() => {
  sandbox = mkdtempSync(path.join(os.tmpdir(), 'rune-race-web-'))
  dist = path.join(sandbox, 'dist')
  mkdirSync(path.join(dist, 'assets'), { recursive: true })
  mkdirSync(path.join(dist, 'about'), { recursive: true })
  writeFileSync(path.join(dist, 'index.html'), '<html>SHELL</html>')
  writeFileSync(path.join(dist, 'about', 'index.html'), '<html>ABOUT</html>')
  writeFileSync(path.join(dist, 'assets', 'app.abc123.js'), 'console.log(1)')
  writeFileSync(path.join(sandbox, 'secret.txt'), 'TOP-SECRET')
})

afterAll(() => {
  rmSync(sandbox, { recursive: true, force: true })
})

beforeEach(async () => {
  app = Fastify()
  app.get('/api/ping', async () => ({ pong: true }))
  app.get('/health', async () => ({ status: 'ok' }))
  await registerWebApp(app, dist)
  await app.ready()
})

afterEach(async () => {
  await app.close()
})

describe('web app serving', () => {
  it('serves the app shell at / and revalidates it', async () => {
    const res = await app.inject({ url: '/' })
    expect(res.statusCode).toBe(200)
    expect(res.body).toContain('SHELL')
    expect(res.headers['cache-control']).toBe('no-cache')
  })

  it('serves prerendered pages for their own routes, with or without a trailing slash', async () => {
    for (const url of ['/about', '/about/']) {
      const res = await app.inject({ url })
      expect(res.statusCode).toBe(200)
      expect(res.body).toContain('ABOUT')
    }
  })

  it('falls back to the app shell for client-side routes', async () => {
    for (const url of ['/play', '/lobby/abc-123', '/profile/edit', '/auth/login?next=/play']) {
      const res = await app.inject({ url })
      expect(res.statusCode).toBe(200)
      expect(res.body).toContain('SHELL')
      expect(res.headers['content-type']).toContain('text/html')
    }
  })

  it('caches fingerprinted assets forever', async () => {
    const res = await app.inject({ url: '/assets/app.abc123.js' })
    expect(res.statusCode).toBe(200)
    expect(res.headers['cache-control']).toContain('immutable')
  })

  it('answers 404 JSON (not the shell) for missing assets, files and unknown API paths', async () => {
    for (const url of ['/assets/missing.js', '/favicon.ico', '/api/nope', '/socket.io/x']) {
      const res = await app.inject({ url })
      expect(res.statusCode).toBe(404)
      expect(res.headers['content-type']).toContain('application/json')
    }
  })

  it('does not turn non-GET requests into pages', async () => {
    const res = await app.inject({ method: 'POST', url: '/play', payload: {} })
    expect(res.statusCode).toBe(404)
  })

  it('keeps API and health routes ahead of the fallback', async () => {
    expect((await app.inject({ url: '/api/ping' })).json()).toEqual({ pong: true })
    expect((await app.inject({ url: '/health' })).json()).toEqual({ status: 'ok' })
  })

  it('never serves files outside the build folder', async () => {
    for (const url of ['/..%2fsecret.txt', '/%2e%2e/secret.txt', '/..%5csecret.txt', '/%00']) {
      const res = await app.inject({ url })
      expect(res.body).not.toContain('TOP-SECRET')
    }
  })
})

describe('cache headers do not depend on where the build lives', () => {
  it('keeps index.html revalidated even when the build folder sits under a folder named "assets"', async () => {
    const nested = path.join(sandbox, 'assets', 'site')
    mkdirSync(path.join(nested, 'assets'), { recursive: true })
    writeFileSync(path.join(nested, 'index.html'), '<html>NESTED</html>')
    writeFileSync(path.join(nested, 'assets', 'app.js'), 'console.log(2)')

    const nestedApp = Fastify()
    await registerWebApp(nestedApp, nested)
    await nestedApp.ready()
    try {
      const page = await nestedApp.inject({ url: '/' })
      expect(page.body).toContain('NESTED')
      expect(page.headers['cache-control']).toBe('no-cache')
      const asset = await nestedApp.inject({ url: '/assets/app.js' })
      expect(asset.headers['cache-control']).toContain('immutable')
    } finally {
      await nestedApp.close()
    }
  })
})

describe('helpers', () => {
  it('finds prerendered pages only inside the build folder', () => {
    expect(findPrerenderedPage(dist, '/about')).toBe(path.join('about', 'index.html'))
    expect(findPrerenderedPage(dist, '/nope')).toBeNull()
    expect(findPrerenderedPage(dist, '/')).toBeNull()
    expect(findPrerenderedPage(dist, '/../')).toBeNull()
  })

  it('detects whether a build exists', () => {
    expect(hasWebBuild(dist)).toBe(true)
    expect(hasWebBuild(path.join(sandbox, 'missing'))).toBe(false)
  })
})
