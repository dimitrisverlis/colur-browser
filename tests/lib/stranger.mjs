// A second extension whose page stands as a frame in other pages, as the small window of a password manager does. The one that uses a page must
// learn nothing of it.
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

/** Installs it. `page` is the HTML of its page. `browser` comes from driver(). Gives back the address of that page, and what takes it away. */
export async function stranger({ place, run }, page) {
  const id = 'stranger@example.com'
  const folder = path.join(place, 'stranger')
  mkdirSync(folder, { recursive: true })
  const about = { manifest_version: 2, name: 'Stranger', version: '1', web_accessible_resources: ['page.html'], browser_specific_settings: { gecko: { id } } }
  writeFileSync(path.join(folder, 'manifest.json'), JSON.stringify(about))
  writeFileSync(path.join(folder, 'page.html'), page)
  const install = "await AddonManager.installTemporaryAddon(await IOUtils.getFile(args[1])); return WebExtensionPolicy.getByID(args[2]).getURL('page.html')"
  const address = await run(install, folder, id)
  return { address, remove: () => run('await (await AddonManager.getAddonByID(args[1])).uninstall()', id) }
}
