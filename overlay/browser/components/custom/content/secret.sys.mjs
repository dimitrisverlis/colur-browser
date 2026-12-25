/* Keeps a few words in a way that only this person can read, and only on this computer: Windows holds the key to them. Whoever
 * takes a copy of our files away cannot read them. It never asks the person anything. */

const keys = Cc['@mozilla.org/security/oskeystore;1'].getService(Ci.nsIOSKeyStore)

/** The name of the key in the list that Windows shows. It is found only by this name, so it does not change with that of the browser.
 * The engine has another key, for cards. A test uses one of its own. */
const nameOfKey = () => Services.prefs.getStringPref('custom.secret.name', '') || 'Browser secrets'

export async function lock(words) {
  const name = nameOfKey()
  if (!(await keys.asyncSecretAvailable(name))) await keys.asyncGenerateSecret(name)
  return keys.asyncEncryptBytes(name, [...new TextEncoder().encode(words)])
}

/** Throws when the key is gone, as on another computer. Then nobody can read them any more. */
export const unlock = async locked => new TextDecoder().decode(Uint8Array.from(await keys.asyncDecryptBytes(nameOfKey(), locked)))
