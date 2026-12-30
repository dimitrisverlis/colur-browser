// Where keys lie on the computer of the owner. They never leave the folder in which they were made, also not for a second copy of this project on the same computer (git worktree).
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { root } from '../moz.mjs'

export const secretFile = name => path.join(path.dirname(execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: root, encoding: 'utf8' }).trim()), 'secrets', name)
