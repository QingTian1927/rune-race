import { config } from 'dotenv'
import { existsSync } from 'node:fs'
import path from 'node:path'

/**
 * Load the repo-root `.env` (see `.env.example`) when running from a source checkout.
 *
 * Only when that folder really is the workspace root: in a Docker image or the portable package this
 * path points at `/` or at the folder the package was extracted into, and an unrelated `.env` there
 * must not silently change AUTH_SECRET, PORT, HOST...
 */
const repoRoot = path.resolve(__dirname, '../../..')
if (existsSync(path.join(repoRoot, 'pnpm-workspace.yaml'))) {
  config({ path: path.join(repoRoot, '.env') })
}
