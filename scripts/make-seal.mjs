// Makes the key with which every version for Macs is sealed, and its certificate. Once and never again: a Mac knows the browser by it, and forgets what somebody has allowed
// when another one comes (docs/mac-linux.md).
// Usage: node scripts/make-seal.mjs     the key goes into secrets/, and the certificate, which is for everybody, into configs/
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { brand } from './lib/brand.mjs'
import { ourSeal } from './lib/our-seal.mjs'
import { secretFile } from './lib/secrets.mjs'

const YEARS = 25

/** A key and its certificate as one text, and the certificate alone. */
export function makeSeal() {
  const folder = mkdtempSync(path.join(os.tmpdir(), 'make-seal-'))
  try {
    const [how, key, certificate] = ['how.cnf', 'key.pem', 'certificate.pem'].map(name => path.join(folder, name))
    writeFileSync(how, `[req]
prompt = no
distinguished_name = who
x509_extensions = what
[who]
CN = ${brand.name}
[what]
basicConstraints = critical, CA:false
keyUsage = critical, digitalSignature
extendedKeyUsage = critical, codeSigning
`)
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:3072', '-nodes', '-sha256', '-days', String(YEARS * 365), '-config', how, '-keyout', key, '-out', certificate], { stdio: 'ignore' })
    const alone = readFileSync(certificate, 'utf8').replaceAll('\r\n', '\n')
    return { both: readFileSync(key, 'utf8').replaceAll('\r\n', '\n') + alone, certificate: alone }
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const file = secretFile('mac-seal.pem')
  if (existsSync(file) || existsSync(ourSeal)) throw new Error('There is one already, and every version has to be sealed with the same')
  const { both, certificate } = makeSeal()
  writeFileSync(file, both, { flag: 'wx', mode: 0o600 })
  writeFileSync(ourSeal, certificate)
  console.log(`${file}\n${ourSeal}`)
}
