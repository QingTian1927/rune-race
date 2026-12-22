import { randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { resolveDataDir } from '../storage'

export const AUTH_SECRET_MIN_LENGTH = 32

let cached: string | null = null

function readSecretFile(file: string): string {
  const secret = readFileSync(file, 'utf8').trim()
  if (secret.length < AUTH_SECRET_MIN_LENGTH) {
    throw new Error(`${file} is corrupted (secret shorter than ${AUTH_SECRET_MIN_LENGTH} characters)`)
  }
  return secret
}

/**
 * Signing secret for access tokens: `AUTH_SECRET` if set, otherwise `<DATA_DIR>/auth-secret`,
 * created on first run. An unreadable or corrupted file is an error and is never regenerated:
 * a new secret would log everyone out and orphan every guest account for good.
 */
export function getAuthSecret(): string {
  if (cached) return cached

  const fromEnv = process.env.AUTH_SECRET?.trim()
  if (fromEnv) {
    if (fromEnv.length < AUTH_SECRET_MIN_LENGTH) {
      throw new Error(`AUTH_SECRET must be at least ${AUTH_SECRET_MIN_LENGTH} characters`)
    }
    cached = fromEnv
    return cached
  }

  const dir = resolveDataDir()
  const file = path.join(dir, 'auth-secret')
  mkdirSync(dir, { recursive: true })
  try {
    // 'wx' fails if the file exists, so two processes starting together cannot overwrite each other.
    writeFileSync(file, randomBytes(32).toString('base64'), { flag: 'wx', mode: 0o600 })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
  }
  cached = readSecretFile(file)
  return cached
}

/** Tests only. */
export function resetAuthSecretCache(): void {
  cached = null
}
