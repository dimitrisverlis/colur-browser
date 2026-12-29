// Finds the Rust that Mozilla used for this release, on Linux and on a Mac. On Windows windows-tools.mjs does it, together with the other compilers.
import { execFileSync } from 'node:child_process'

export function rustTools(version) {
  const place = name => execFileSync('rustup', ['which', '--toolchain', version, name], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  try {
    return { RUSTC: place('rustc'), CARGO: place('cargo') }
  } catch {
    throw new Error(`Rust ${version} is missing: rustup toolchain install ${version} --profile minimal`)
  }
}
