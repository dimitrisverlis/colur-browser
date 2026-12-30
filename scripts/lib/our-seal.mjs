// The seal of the program for Macs, as everybody may know it: the certificate without its key. As long as this file is missing nobody's name stands in the seal.
import { X509Certificate } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { root } from '../moz.mjs'

export const ourSeal = path.join(root, 'configs', 'mac-seal.crt')

/** The sum by which a Mac tells one certificate from another. */
export const sumOfSeal = text => new X509Certificate(text.slice(text.indexOf('-----BEGIN CERTIFICATE'))).fingerprint.replaceAll(':', '').toLowerCase()

/** That of ours, or null as long as there is none. */
export const sumOfOurs = () => (existsSync(ourSeal) ? sumOfSeal(readFileSync(ourSeal, 'utf8')) : null)
