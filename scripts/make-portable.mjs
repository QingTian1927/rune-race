/**
 * Builds a self-contained folder (and zip) that runs Rune Race with no install:
 *
 *   release/rune-race-portable-<platform>-<arch>/
 *     node/        the Node.js binary of the machine that builds this
 *     app/         server build + production node_modules (real folders, no symlinks)
 *     web/         the built web app
 *     start.bat    (start.sh on macOS/Linux)
 *     reset-password.bat
 *
 * Usage: node scripts/make-portable.mjs [--skip-build] [--no-zip]
 * The result only runs on the OS/CPU it was built on (it ships that machine's Node binary).
 */
import { spawnSync } from 'node:child_process'
import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const isWin = process.platform === 'win32'
const skipBuild = process.argv.includes('--skip-build')
const skipZip = process.argv.includes('--no-zip')

const name = `rune-race-portable-${process.platform}-${process.arch}`
const releaseDir = path.join(repo, 'release')
const out = path.join(releaseDir, name)

/** Quotes a shell argument. None of ours contains a quote, so refuse one instead of trying to escape it. */
function quote(arg) {
  if (arg.includes('"')) throw new Error(`Cannot pass an argument containing a quote to the shell: ${arg}`)
  return /\s/.test(arg) ? `"${arg}"` : arg
}

function run(command, args, options = {}) {
  const line = [command, ...args.map(quote)].join(' ')
  console.log(`> ${line}`)
  // One command string (not an args array) so the shell runs it as typed; pnpm is pnpm.cmd on Windows.
  const result = spawnSync(line, { cwd: repo, stdio: 'inherit', shell: true, ...options })
  if (result.status !== 0) throw new Error(`"${command} ${args[0] ?? ''}" failed with exit code ${result.status}`)
}

function requireFile(file, hint) {
  if (!existsSync(file)) throw new Error(`Missing ${path.relative(repo, file)}. ${hint}`)
}

/** Files that hold secrets or real user data: refuse to ship any of them, anywhere in the output. */
const FORBIDDEN_FILE = /^(\.env(\..*)?|auth-secret|.*\.(db|sqlite|sqlite3)(-wal|-shm|-journal)?)$/i

function assertNoSecrets(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) assertNoSecrets(full)
    else if (FORBIDDEN_FILE.test(entry.name)) throw new Error(`Refusing to package ${full}`)
  }
}

function dirSizeMb(dir) {
  let total = 0
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    total += entry.isDirectory() ? dirSizeMb(full) * 1024 * 1024 : statSync(full).size
  }
  return total / 1024 / 1024
}

if (!skipBuild) run('pnpm', ['build:app'])
requireFile(path.join(repo, 'apps/server/dist/index.js'), 'Run without --skip-build.')
requireFile(path.join(repo, 'apps/web/dist/index.html'), 'Run without --skip-build.')

rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })

// Production dependencies as real folders: symlinks/junctions would break when the folder is moved or zipped.
run('pnpm', [
  '--filter', '@rune-race/server', 'deploy', '--prod', '--legacy', '--config.node-linker=hoisted',
  path.join(out, 'app'),
])

// `pnpm deploy` copies the whole apps/server folder, including git-ignored local files (.env, a data/ folder
// with the real database and signing secret...). Keep an allow-list instead of removing a deny-list.
const app = path.join(out, 'app')
const KEEP_IN_APP = new Set(['dist', 'node_modules', 'package.json'])
for (const entry of readdirSync(app)) {
  if (!KEEP_IN_APP.has(entry)) rmSync(path.join(app, entry), { recursive: true, force: true })
}
const scopeDir = path.join(app, 'node_modules', '@rune-race')
if (existsSync(scopeDir)) {
  for (const pkg of readdirSync(scopeDir)) {
    for (const entry of ['src', 'tsconfig.json', 'vitest.config.ts']) {
      rmSync(path.join(scopeDir, pkg, entry), { recursive: true, force: true })
    }
  }
}

// Dependencies ship their own test suites. They are dead weight, and some have fixture names (e.g.
// "snow ☃") that Windows unzip tools refuse to extract.
const TEST_DIR_NAMES = new Set(['test', 'tests', '__tests__'])
function pruneTestDirs(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const full = path.join(dir, entry.name)
    if (TEST_DIR_NAMES.has(entry.name)) rmSync(full, { recursive: true, force: true })
    else pruneTestDirs(full)
  }
}
pruneTestDirs(path.join(app, 'node_modules'))

/** Names every unzip tool on every OS can extract: printable ASCII, none of the characters Windows forbids. */
function assertPortableNames(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!/^[\x20-\x7e]+$/.test(entry.name) || /[<>:"|?*\\]/.test(entry.name) || /[ .]$/.test(entry.name)) {
      throw new Error(`File name that some unzip tools cannot extract: ${path.join(dir, entry.name)}`)
    }
    if (entry.isDirectory()) assertPortableNames(path.join(dir, entry.name))
  }
}

cpSync(path.join(repo, 'apps/web/dist'), path.join(out, 'web'), { recursive: true })

mkdirSync(path.join(out, 'node'))
cpSync(process.execPath, path.join(out, 'node', path.basename(process.execPath)))
// Node.js is MIT-licensed: ship its notice next to the binary when the installation has one.
for (const dir of [path.dirname(process.execPath), path.dirname(path.dirname(process.execPath))]) {
  const license = path.join(dir, 'LICENSE')
  if (existsSync(license)) {
    cpSync(license, path.join(out, 'node', 'LICENSE'))
    break
  }
}

if (isWin) {
  const header = '@echo off\r\nsetlocal\r\ncd /d "%~dp0"\r\n'
  writeFileSync(
    path.join(out, 'start.bat'),
    header +
      'set "NODE_ENV=production"\r\n' +
      'set "WEB_DIST=%~dp0web"\r\n' +
      'if not defined DATA_DIR set "DATA_DIR=%~dp0data"\r\n' +
      '"%~dp0node\\node.exe" "%~dp0app\\dist\\index.js"\r\n' +
      'echo.\r\necho Rune Race stopped.\r\npause\r\n',
  )
  writeFileSync(
    path.join(out, 'reset-password.bat'),
    header +
      'if not defined DATA_DIR set "DATA_DIR=%~dp0data"\r\n' +
      '"%~dp0node\\node.exe" "%~dp0app\\dist\\cli\\reset-password.js" %*\r\n' +
      'echo.\r\npause\r\n',
  )
} else {
  const header = '#!/bin/sh\nDIR="$(cd "$(dirname "$0")" && pwd)"\n'
  writeFileSync(
    path.join(out, 'start.sh'),
    header +
      'export NODE_ENV=production\nexport WEB_DIST="$DIR/web"\n: "${DATA_DIR:=$DIR/data}"\nexport DATA_DIR\n' +
      'exec "$DIR/node/node" "$DIR/app/dist/index.js"\n',
  )
  writeFileSync(
    path.join(out, 'reset-password.sh'),
    header +
      ': "${DATA_DIR:=$DIR/data}"\nexport DATA_DIR\nexec "$DIR/node/node" "$DIR/app/dist/cli/reset-password.js" "$@"\n',
  )
  for (const script of ['start.sh', 'reset-password.sh']) chmodSync(path.join(out, script), 0o755)
  chmodSync(path.join(out, 'node', 'node'), 0o755)
}

const launcher = isWin ? 'start.bat' : 'start.sh'
const reset = isWin ? 'reset-password.bat' : 'reset-password.sh'
writeFileSync(
  path.join(out, 'README.txt'),
  [
    'Rune Race - portable',
    '====================',
    '',
    'If Windows says the file is from the Internet: right-click the .zip BEFORE extracting, choose',
    'Properties, tick "Unblock", OK. (Or click "More info" > "Run anyway" when start.bat warns.)',
    '',
    `1. Double-click ${launcher} (keep the window open while playing).`,
    '2. Open the "This computer" address it prints. Friends on the same network use an "Other devices" address.',
    '   If Windows asks about the firewall, allow access on Private networks.',
    '',
    'Your data (accounts, coins, items) is in the "data" folder next to this file.',
    'BACK UP THE WHOLE "data" FOLDER (rune-race.db AND auth-secret). Without auth-secret,',
    'guest accounts can never be reached again.',
    '',
    `Forgot a password? Run ${reset} <username> [new-password]. It prints a new password if you give none.`,
    '',
    'Settings (optional, as environment variables): PORT (default 3000), HOST (127.0.0.1 = this computer only),',
    'DATA_DIR (where data is stored).',
    '',
    'Do not expose this to the Internet without an HTTPS reverse proxy: passwords and tokens travel unencrypted.',
    '',
  ].join('\r\n'),
)

assertNoSecrets(out)
assertPortableNames(out)
console.log(`\nPackaged ${path.relative(repo, out)} (${dirSizeMb(out).toFixed(0)} MB)`)

if (!skipZip) {
  const zip = path.join(releaseDir, `${name}.zip`)
  rmSync(zip, { force: true })
  if (isWin) {
    // Not `tar -a`: Windows' bsdtar crashes (access violation) on this node_modules tree.
    // Not ZipFile.CreateFromDirectory either: Windows PowerShell's .NET writes backslash entry names, which
    // the ZIP spec forbids (non-Windows unzip tools turn them into flat file names). Add entries one by one
    // with forward slashes instead.
    const scriptFile = path.join(releaseDir, '.zip-portable.ps1')
    writeFileSync(
      scriptFile,
      [
        'param([string]$Source, [string]$Zip)',
        "$ErrorActionPreference = 'Stop'",
        'Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem',
        '$base = Split-Path -Parent $Source',
        "$archive = [System.IO.Compression.ZipFile]::Open($Zip, 'Create')",
        'try {',
        '  Get-ChildItem -LiteralPath $Source -Recurse -File -Force | ForEach-Object {',
        "    $entry = $_.FullName.Substring($base.Length + 1).Replace('\\', '/')",
        '    [void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $_.FullName, $entry, [System.IO.Compression.CompressionLevel]::Optimal)',
        '  }',
        '} finally { $archive.Dispose() }',
      ].join('\r\n'),
    )
    try {
      run('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptFile, '-Source', out, '-Zip', zip])
    } finally {
      rmSync(scriptFile, { force: true })
    }
  } else {
    run('tar', ['-a', '-c', '-f', zip, '-C', releaseDir, name])
  }
  console.log(`Zip: ${path.relative(repo, zip)} (${(statSync(zip).size / 1024 / 1024).toFixed(0)} MB)`)
}
