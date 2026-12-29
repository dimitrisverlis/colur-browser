/* What this computer is: its model, its graphics card, its system, and how the engine draws on it. Nothing in here says whose it is. */

import { ask } from './measure.mjs'

const { appinfo, sysinfo } = Services
const card = Cc['@mozilla.org/gfx/info;1'].getService(Ci.nsIGfxInfo)
/** The lines about graphics cards and screens that say what they can do. Others hold the number of a screen, which belongs to somebody. */
const USEFUL = /^\s*(Chipset Model|Type|Bus|VRAM.*|Vendor|Device ID|Revision ID|Metal.*|Resolution|UI Looks like|Framebuffer Depth|Automatic Graphics Switching|gMux Version|Total Number of Cores):/

export async function describe() {
  const [system, build, model, processor, screens, patcher, { cores }] = await Promise.all([
    ask('/usr/bin/sw_vers', '-productVersion'),
    ask('/usr/bin/sw_vers', '-buildVersion'),
    ask('/usr/sbin/sysctl', '-n', 'hw.model'),
    ask('/usr/sbin/sysctl', '-n', 'machdep.cpu.brand_string'),
    ask('/usr/sbin/system_profiler', 'SPDisplaysDataType'),
    // Whoever has a newer macOS on an old Mac has it from this program, and it writes its number there.
    ask('/usr/sbin/nvram', '4D1FDA02-38C7-4A6A-9CC6-4BCCA8B30102:OCLP-Version'),
    sysinfo.processInfo,
  ])
  const { features } = card.getFeatureLog()
  return [
    `${appinfo.name} ${appinfo.version} (engine ${appinfo.platformVersion}, ${appinfo.platformBuildID}), ${appinfo.XPCOMABI}`,
    `System: ${system.trim() ? `macOS ${system.trim()} (${build.trim()})` : `${appinfo.OS} ${sysinfo.getProperty('version')}`}${patcher ? `, OpenCore Legacy Patcher ${patcher.trim().split(/\s+/).at(-1)}` : ''}`,
    `Computer: ${[model.trim(), processor.trim(), `${cores} cores`, `${Math.round(sysinfo.getProperty('memsize') / 2 ** 30)} GB`, sysinfo.getProperty('hasAVX2') ? 'AVX2' : 'no AVX2'].filter(Boolean).join(', ')}`,
    `Card for the engine: ${[card.adapterDescription, card.adapterVendorID, card.adapterDeviceID, card.adapterDriverVersion].filter(Boolean).join(', ')}`,
    ...screens.split('\n').filter(line => USEFUL.test(line)).map(line => `   ${line.trim()}`),
    `Window: ${innerWidth}x${innerHeight}, ${devicePixelRatio} points for each`,
    'Features:',
    ...features.filter(({ status }) => status !== 'unused').map(({ name, status, log }) => `   ${name}: ${status}${log?.length ? ` (${log.map(({ type, status: is, message, failureId }) => [type, is, message, failureId].filter(Boolean).join(' ')).join('; ')})` : ''}`),
    `Decoders: ${card.CodecSupportInfo.trim().split('\n').join(', ')}`,
  ]
}

/** Who draws at this moment, in the words of the engine. */
export const painter = () => `${card.getFeatures().compositor}, ${window.browsingContext.topChromeWindow.windowUtils.layerManagerType}`
