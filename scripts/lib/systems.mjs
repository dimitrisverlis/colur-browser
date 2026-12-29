// The systems for which there is a browser. What was made for one of them is nothing for another, so each has updates of its own. All Macs get the same
// program, whatever processor they have. The same names stand in patches/update-address.patch, where each browser gets the address of its note.
export const systems = ['win-x64', 'linux-x64', 'mac']

/** The one on which this runs. */
export const systemHere = process.platform === 'darwin' ? 'mac' : `${process.platform === 'win32' ? 'win' : process.platform}-${process.arch}`

/** The note that says what the newest version for a system is, and where. */
export const noteOf = system => `update-${system}.xml`
