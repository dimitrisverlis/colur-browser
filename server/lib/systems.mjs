// The systems for which there is a browser. What was made for one of them is nothing for another, so each has updates of its own.

/** Ours, and how the engine calls itself there when it asks for an update (%BUILD_TARGET%). On Windows it adds the processor of the computer. All Macs get
 * the same program, whatever processor they have (scripts/both-macs.mjs). */
const SYSTEMS = { 'win-x64': /^WINNT_x86_64-msvc/, 'linux-x64': /^Linux_x86_64-gcc3/, mac: /^Darwin_(x86_64|aarch64)-gcc3/ }

export const systemOf = target => Object.keys(SYSTEMS).find(name => SYSTEMS[name].test(target)) ?? null

/** The one on which this runs. */
export const systemHere = process.platform === 'darwin' ? 'mac' : `${process.platform === 'win32' ? 'win' : process.platform}-${process.arch}`

/** The note that says what the newest version for a system is, and where. */
export const noteOf = system => `update-${system}.xml`
