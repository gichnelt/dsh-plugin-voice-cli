/**
 * Validation of executable and folder paths in a settings patch.
 *
 * The routes require an authenticated DSH owner, but this is defense in
 * depth: saving an executable path makes the Host run that file, so the
 * target must be an absolute, existing regular executable (or a readable
 * Python manager script), and a non-empty cliPath must first pass the same
 * `--version` check the status probe uses. Validation happens before the
 * configuration editor persists anything; a refused save leaves the old
 * value untouched. Paths are canonicalized with realpath before saving.
 *
 * This is not a sandbox: the owner may still choose any real audio.cpp
 * binary. The check rejects mistyped, relative, directory and non-audio.cpp
 * targets rather than trying to confine the owner.
 */
import { accessSync, constants as fsConstants, realpathSync, statSync } from 'node:fs'
import { extname, isAbsolute } from 'node:path'
import type { ConfigSaveRequest } from '../protocol.ts'
import { probeCli, type CliProbe } from './cli.ts'

export type SettingsValidationFailure = 'invalid-path' | 'cli-not-verified'

export type SettingsValidationResult =
  | { ok: true; patch: ConfigSaveRequest }
  | { ok: false; reason: SettingsValidationFailure }

export interface SettingsValidationOptions {
  /** Platform whose executable rules apply; defaults to the Host platform. */
  platform?: NodeJS.Platform
  /** Test seam: the audio.cpp version probe for a canonical cliPath. */
  probeCli?: (cliPath: string) => Promise<CliProbe>
}

const WINDOWS_EXECUTABLE_EXTENSIONS: ReadonlySet<string> = new Set(['.exe', '.cmd', '.bat', '.com'])

function hasControlCharacters(value: string): boolean {
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0
    if (code < 0x20 || code === 0x7f) return true
  }
  return false
}

type ResolvedFile = { ok: true; realPath: string } | { ok: false }

function resolveExistingFile(value: string): ResolvedFile {
  try {
    const realPath = realpathSync(value)
    if (!statSync(realPath).isFile()) return { ok: false }
    return { ok: true, realPath }
  } catch {
    return { ok: false }
  }
}

function isExecutableFile(path: string, platform: NodeJS.Platform): boolean {
  if (platform === 'win32') return WINDOWS_EXECUTABLE_EXTENSIONS.has(extname(path).toLowerCase())
  try {
    accessSync(path, fsConstants.X_OK)
    return true
  } catch {
    return false
  }
}

function isReadableFile(path: string): boolean {
  try {
    accessSync(path, fsConstants.R_OK)
    return true
  } catch {
    return false
  }
}

/**
 * Validate one settings patch and return it with canonicalized executable
 * paths. Empty path fields stay empty (automatic detection semantics).
 */
export async function validateSettingsTargets(
  patch: ConfigSaveRequest,
  options: SettingsValidationOptions = {},
): Promise<SettingsValidationResult> {
  const platform = options.platform ?? process.platform
  const normalized: ConfigSaveRequest = { ...patch }
  const invalid = { ok: false, reason: 'invalid-path' } as const

  if (patch.modelsRoot !== undefined && patch.modelsRoot !== '') {
    if (hasControlCharacters(patch.modelsRoot) || !isAbsolute(patch.modelsRoot)) return invalid
    try {
      if (!statSync(patch.modelsRoot).isDirectory()) return invalid
    } catch (error) {
      // A folder that does not exist yet keeps its existing semantics: the
      // download/scan paths create it later. Any other stat failure (for
      // example a dangling symlink or permission error) is refused.
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') return invalid
    }
  }

  if (patch.pythonPath !== undefined && patch.pythonPath !== '') {
    if (hasControlCharacters(patch.pythonPath) || !isAbsolute(patch.pythonPath)) return invalid
    const resolved = resolveExistingFile(patch.pythonPath)
    if (!resolved.ok || !isExecutableFile(resolved.realPath, platform)) return invalid
    normalized.pythonPath = resolved.realPath
  }

  if (patch.modelManagerPath !== undefined && patch.modelManagerPath !== '') {
    if (hasControlCharacters(patch.modelManagerPath) || !isAbsolute(patch.modelManagerPath)) return invalid
    const resolved = resolveExistingFile(patch.modelManagerPath)
    if (!resolved.ok) return invalid
    if (patch.modelManagerPath.toLowerCase().endsWith('.py')) {
      if (!isReadableFile(resolved.realPath)) return invalid
    } else if (!isExecutableFile(resolved.realPath, platform)) {
      return invalid
    }
    normalized.modelManagerPath = resolved.realPath
  }

  if (patch.cliPath !== undefined && patch.cliPath !== '') {
    if (hasControlCharacters(patch.cliPath) || !isAbsolute(patch.cliPath)) return invalid
    const resolved = resolveExistingFile(patch.cliPath)
    if (!resolved.ok || !isExecutableFile(resolved.realPath, platform)) return invalid
    const probe = options.probeCli ?? probeCli
    let result: CliProbe
    try {
      result = await probe(resolved.realPath)
    } catch {
      return { ok: false, reason: 'cli-not-verified' }
    }
    if (result.state !== 'ready' || result.version === undefined || result.version === '') {
      return { ok: false, reason: 'cli-not-verified' }
    }
    normalized.cliPath = resolved.realPath
  }

  return { ok: true, patch: normalized }
}
