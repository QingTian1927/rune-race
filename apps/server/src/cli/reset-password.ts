import '../load-env'
import { randomBytes } from 'node:crypto'
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '../lib/credentials'
import { resetPassword } from '../lib/reset-password'
import { closeStorage, getStorage, resolveDataDir } from '../storage'

function generatePassword(): string {
  // 12 random bytes -> 16 URL-safe characters.
  return randomBytes(12).toString('base64url')
}

async function main(): Promise<void> {
  // `pnpm reset-password -- name` forwards the literal `--`; ignore it.
  const args = process.argv.slice(2).filter((arg, index) => !(index === 0 && arg === '--'))
  const [username, provided] = args
  if (!username) {
    console.error('Usage: reset-password <username> [new-password]')
    console.error('Without a password, a random one is generated and printed once.')
    process.exitCode = 1
    return
  }

  const generated = !provided
  const newPassword = provided ?? generatePassword()
  console.log(`Database folder: ${resolveDataDir()}`)

  const result = await resetPassword(getStorage(), username, newPassword)
  closeStorage()
  if (!result.ok) {
    console.error(
      result.reason === 'unknown_user'
        ? `No registered account named "${username}" (guests have no password).`
        : `Password must be ${PASSWORD_MIN_LENGTH}-${PASSWORD_MAX_LENGTH} characters.`,
    )
    process.exitCode = 1
    return
  }

  console.log(`Password updated for "${result.username}".`)
  if (generated) console.log(`New password: ${newPassword}`)
  console.log('Existing logins stay valid until they expire (up to 30 days).')
}

void main()
