/**
 * Locate the running DeepSeek Harness installation, so the two integration
 * checks can import Cordis and the app boot helper from it.
 *
 * The tests that need this are optional: a contributor without DSH installed
 * still gets a clean run, with the integration checks reported as skipped.
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { pathToFileURL } from 'node:url'

/** Program-file roots on every drive letter Windows may have installed to. */
const WINDOWS_DRIVES = ['C', 'D', 'E', 'F']

/** Roots to probe, most specific first. */
const CANDIDATES = [
  process.env.DSH_INSTALL_DIR,
  process.env.DSH_RESOURCES,
  process.env.DSH_RESOURCES === undefined ? undefined : join(process.env.DSH_RESOURCES, 'app', 'dsh'),
  ...WINDOWS_DRIVES.flatMap(drive => [
    `${drive}:/Program Files/DSH/resources/app/dsh`,
    `${drive}:/Program Files (x86)/DSH/resources/app/dsh`,
  ]),
  join(process.env.LOCALAPPDATA ?? '', 'Programs', 'DSH', 'resources', 'app', 'dsh'),
  '/Applications/DeepSeek Harness.app/Contents/Resources/app/dsh',
  '/opt/DeepSeek Harness/resources/app/dsh',
  join(homedir(), '.dsh', 'install', 'app', 'dsh'),
].filter(root => typeof root === 'string' && root !== '')

/** One absolute candidate path, in the platform's own separators. */
const at = (root, relativePath) => join(root, ...relativePath.split('/'))

/**
 * Resolve one module of the installation.
 * @param relativePath - path inside the install, e.g. `node_modules/@deepseek-ai/cordis/lib/index.js`.
 * @returns a `file:` URL, or `null` when no installation carries that module.
 */
export function resolveInDsh(relativePath) {
  for (const root of CANDIDATES) {
    const file = at(root, relativePath)
    if (existsSync(file)) return pathToFileURL(file).href
  }
  return null
}

/**
 * The installation root, or `null` when none was found.
 * @returns absolute path without a trailing separator.
 */
export function dshRoot() {
  for (const root of CANDIDATES) {
    if (existsSync(at(root, 'package.json'))) return root
  }
  return null
}

/** Path to the install's `package.json`, for the boot helper's anchor. */
export function dshAnchor() {
  const root = dshRoot()
  return root === null ? null : at(root, 'package.json').replaceAll('\\', '/')
}
