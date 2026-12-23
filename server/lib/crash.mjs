// Turns the technical trace of a crash into something that can be compared and read.
import { createHash } from 'node:crypto'

/** The only fields that are kept. The browser sends no others (OurReportFields.txt), but anybody can send anything. */
const FIELDS = [
  'MozCrashReason', 'CrashTime', 'UptimeTS', 'SecondsSinceLastCrash', 'StartupCrash', 'ShutdownProgress', 'ShutdownReason', 'Hang', 'ProcessType', 'OOMAllocationSize',
  'ProductName', 'Version', 'BuildID', 'ReleaseChannel', 'SafeMode', 'OS', 'OSVersion', 'CPUArchitecture', 'CPUInfo', 'TotalPhysicalMemory', 'AvailablePhysicalMemory',
  'AvailablePageFile', 'SystemMemoryUsePercentage', 'AdapterVendorID', 'AdapterDeviceID', 'AdapterDriverVersion', 'GPUProcessStatus', 'GPUProcessLaunchCount', 'DeviceResetReason', 'Comments',
]
const LONGEST = 4000
/** As many steps of the trace as one looks at, and as many as decide whether two crashes are the same one. */
const SHOWN = 12
const SAME = 4

function steps(trace) {
  const { threads, modules, crash_thread: at } = trace
  return (threads?.[at ?? 0]?.frames ?? []).slice(0, SHOWN).map(({ module_index: index, ip }) => {
    const module = modules?.[index]
    if (!module) return 'unknown'
    const offset = BigInt(ip) - BigInt(module.base_address)
    return `${String(module.filename).slice(0, 80)}+0x${offset.toString(16)}`
  })
}

/** `extra` is what came from a browser, already read as JSON. */
export function readCrash(extra) {
  const facts = {}
  for (const name of FIELDS) if (extra[name] !== undefined && extra[name] !== '') facts[name] = String(extra[name]).slice(0, LONGEST)
  const version = /^\d+(\.\d+){1,3}$/.test(facts.Version) ? facts.Version : 'unknown'

  let trace = {}
  try {
    trace = typeof extra.StackTraces === 'string' ? JSON.parse(extra.StackTraces) : (extra.StackTraces ?? {})
    facts.trace = steps(trace)
  } catch {
    facts.trace = []
  }
  const kind = String(trace.crash_type ?? 'crash').slice(0, 80)
  const [first] = facts.trace
  // Places in the code move with every version, so for now each version has groups of its own.
  const key = createHash('sha256').update(JSON.stringify([version, facts.ProcessType, facts.MozCrashReason, kind, facts.trace.slice(0, SAME)])).digest('hex')
  return { key, version, facts, title: [facts.MozCrashReason ?? kind, first].filter(Boolean).join(' · ').slice(0, 300) }
}
