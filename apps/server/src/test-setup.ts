import { beforeEach } from 'vitest'
import { resetAuthSecretCache } from './lib/auth-secret'
import { setStorage, SqliteStorage } from './storage'

// Tests must never touch the real database or secret file in DATA_DIR.
process.env.AUTH_SECRET = 'test-secret-test-secret-test-secret-0123456789'

beforeEach(() => {
  resetAuthSecretCache()
  setStorage(new SqliteStorage(':memory:'))
})
