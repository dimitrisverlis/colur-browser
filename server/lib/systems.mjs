// The systems for which there is a browser. What was made for one of them is nothing for another, so each has updates of its own.

/** Ours, and how the engine calls itself there when it asks for an update (%BUILD_TARGET%). On Windows it adds the processor of the computer. */
const SYSTEMS = { 'win-x64': /^WINNT_x86_64-msvc/, 'linux-x64': /^Linux_x86_64-gcc3/, 'mac-x64': /^Darwin_x86_64-gcc3/, 'mac-arm64': /^Darwin_aarch64-gcc3/ }

export const systemOf = target => Object.keys(SYSTEMS).find(name => SYSTEMS[name].test(target)) ?? null

/** The one on which this runs. */
export const systemHere = `${{ win32: 'win', darwin: 'mac' }[process.platform] ?? process.platform}-${process.arch}`

/** The note that says what the newest version for a system is, and where. */
export const noteOf = system => `update-${system}.xml`
