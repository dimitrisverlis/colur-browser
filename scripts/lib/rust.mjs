// Finds the Rust that Mozilla used for this release, on Linux and on a Mac. On Windows windows-tools.mjs does it, together with the other compilers.
import { execFileSync } from 'node:child_process'

export function rustTools(version, target = null) {
  const rustup = (...words) => execFileSync('rustup', words, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  const place = name => rustup('which', '--toolchain', version, name)
  let tools
  try {
    tools = { RUSTC: place('rustc'), CARGO: place('cargo') }
  } catch {
    throw new Error(`Rust ${version} is missing: rustup toolchain install ${version} --profile minimal`)
  }
  if (target && !rustup('target', 'list', '--installed', '--toolchain', version).split('\n').includes(target)) throw new Error(`Rust ${version} for ${target} is missing: rustup target add ${target} --toolchain ${version}`)
  return tools
}
