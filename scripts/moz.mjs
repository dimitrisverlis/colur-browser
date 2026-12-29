// Runs a command in the Firefox source folder, inside Mozilla's build shell on Windows.
// Usage: node scripts/moz.mjs "./mach build"
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const engine = path.join(root, 'engine')

const windows = process.platform === 'win32'

const windowsEnv = () => ({
  MOZILLABUILD: 'C:\\mozilla-build\\',
  MSYSTEM: 'MSYS',
  CHERE_INVOKING: '1',
  // Without this the shell starts its own ssh-agent and asks for the user's SSH key.
  EXTERNAL_TO_MOZILLABUILD_SSH_DIR: path.join(process.env.SystemRoot, 'System32', 'OpenSSH') + '\\',
})

export function moz(command, { env = {}, stdio = ['ignore', 'inherit', 'inherit'] } = {}) {
  const shell = windows ? 'C:\\mozilla-build\\msys2\\usr\\bin\\bash.exe' : 'bash'
  const fullEnv = { ...process.env, ...(windows ? windowsEnv() : {}), ...env }
  // Mozilla's tools hide most messages when an AI assistant runs them. Our log must be complete.
  delete fullEnv.CLAUDECODE
  // Mozilla's shell for Windows finds its own tools only when somebody signs in to it. On a Mac that would put other tools before those that were chosen.
  const result = spawnSync(shell, [windows ? '-lc' : '-c', command], { cwd: engine, env: fullEnv, stdio })
  if (result.error) throw result.error
  return result.status ?? 1
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const command = process.argv.slice(2).join(' ')
  if (!command) {
    console.error('Usage: node scripts/moz.mjs "<command>"')
    process.exit(2)
  }
  process.exit(moz(command))
}
