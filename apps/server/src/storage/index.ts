import path from 'node:path'
import { SqliteStorage } from './sqlite-storage'
import type { Storage } from './types'

export type {
  GameOutcome,
  GameResultInput,
  ProfilePatch,
  ProfileRow,
  PurchaseResult,
  RegisterAccountInput,
  RegisterAccountResult,
  Storage,
  UserRecord,
  UserSeed,
} from './types'
export { SqliteStorage } from './sqlite-storage'

/** `DATA_DIR` holds `rune-race.db`. Defaults to `<repo root>/data` (this file lives at apps/server/{src,dist}/storage). */
export function resolveDataDir(): string {
  const configured = process.env.DATA_DIR?.trim()
  return configured ? path.resolve(configured) : path.resolve(__dirname, '../../../../data')
}

let instance: Storage | null = null

export function getStorage(): Storage {
  if (!instance) {
    instance = new SqliteStorage(path.join(resolveDataDir(), 'rune-race.db'))
  }
  return instance
}

/** Tests inject an in-memory storage here. */
export function setStorage(storage: Storage | null): void {
  instance = storage
}

export function closeStorage(): void {
  instance?.close()
  instance = null
}
