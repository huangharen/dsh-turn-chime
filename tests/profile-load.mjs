/**
 * Reproduce profile bundle resolution exactly as the app does, and print the
 * layers plus every skipped bundle with its reason. Read-only: run it when a
 * newly added bundle does not appear in the running window.
 *
 *   node tests/profile-load.mjs [profile-dir]
 *
 * `profile-dir` defaults to $DSH_PROFILE_DIR, then ~/.dsh/profiles/desktop.
 */
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { dshAnchor, resolveInDsh } from './dsh-path.mjs'

const bootUrl = resolveInDsh('node_modules/@deepseek-ai/dsh-app-boot/lib/index.js')
const installAnchor = dshAnchor()
if (bootUrl === null || installAnchor === null) {
  console.log('skip - profile-load: no DeepSeek Harness installation found (set DSH_INSTALL_DIR)')
  process.exit(0)
}

const profileDir = resolve(
  process.argv[2] ?? process.env.DSH_PROFILE_DIR ?? join(homedir(), '.dsh', 'profiles', 'desktop'),
)

const { loadProfileDirectory } = await import(bootUrl)
const profile = loadProfileDirectory('dsh', profileDir, installAnchor, { userLayer: true })

console.log('profile:', profileDir)
console.log('layers:')
for (const layer of profile.layers) console.log(' -', layer.packageName, `patches=${layer.patches.length}`)
console.log('skipped:')
for (const skipped of profile.skippedBundles) console.log(' -', skipped.packageName, '\n   ', skipped.reason)
console.log('user patches:', profile.patches.length)

const mine = profile.layers.find(layer => layer.packageName === 'dsh-turn-chime')
console.log('turn-chime layer:', mine === undefined ? 'MISSING' : JSON.stringify(mine.patches, null, 2))
