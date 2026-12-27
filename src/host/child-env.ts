/**
 * Environment allowlist for child processes started by the plugin.
 *
 * Children (audiocpp_cli, audiocpp_server, the model manager and the native
 * file picker) only need a small set of non-secret variables to run. The
 * plugin intentionally copies an allowlist instead of expanding the full
 * host environment, so DSH, Node, npm, cloud and other credential-bearing
 * variables never reach those children.
 */
export const ALLOWED_CHILD_ENV_KEYS: readonly string[] = [
  // Common POSIX / macOS
  'PATH', 'HOME', 'USER', 'LOGNAME', 'SHELL', 'TMPDIR', 'TMP', 'TEMP', 'LANG', 'LC_ALL', 'LC_CTYPE', 'TZ',
  // Windows (several variables exist in both casings depending on the parent)
  'Path', 'PATHEXT', 'SYSTEMROOT', 'SystemRoot', 'WINDIR', 'windir', 'COMSPEC', 'ComSpec',
  'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'PROGRAMFILES', 'PROGRAMFILES(X86)', 'PROGRAMDATA',
  'OS', 'PROCESSOR_ARCHITECTURE', 'NUMBER_OF_PROCESSORS', 'USERNAME', 'HOMEDRIVE', 'HOMEPATH',
  // Local GPU / dynamic library lookup, non-secret
  'CUDA_PATH', 'CUDA_HOME', 'LD_LIBRARY_PATH', 'DYLD_LIBRARY_PATH', 'VK_ICD_FILENAMES', 'VK_LAYER_PATH',
  'HIP_PATH', 'ROCM_PATH',
  // Local desktop dialogs on Linux (native file picker)
  'DISPLAY', 'WAYLAND_DISPLAY', 'XAUTHORITY',
] as const

const ALLOWED_CHILD_ENV_SET: ReadonlySet<string> = new Set(ALLOWED_CHILD_ENV_KEYS)

/** Names that must never be forwarded to a child, even as an override. */
const FORBIDDEN_ENV_PATTERN = /^(?:DSH_|ELECTRON_|NPM_|npm_config_|NODE_OPTIONS$|NODE_PATH$)/i
const SECRET_ENV_PATTERN = /(?:^|_)(?:TOKEN|KEY|SECRET|PASSWORD|PASSWD|CREDENTIALS?)$/i

export function isForbiddenChildEnvKey(key: string): boolean {
  return FORBIDDEN_ENV_PATTERN.test(key) || SECRET_ENV_PATTERN.test(key)
}

/**
 * Build the environment for one child process: only allowlisted variables
 * from `source`, plus explicit non-forbidden `overrides` (for example the
 * picker's dialog settings or Python's UTF-8 mode).
 */
export function childEnv(
  overrides: NodeJS.ProcessEnv = {},
  source: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {}
  const seen = new Set<string>()
  for (const key of ALLOWED_CHILD_ENV_KEYS) {
    const value = source[key]
    if (value === undefined) continue
    const folded = key.toLowerCase()
    if (seen.has(folded)) continue
    seen.add(folded)
    env[key] = value
  }
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) continue
    if (!ALLOWED_CHILD_ENV_SET.has(key) && isForbiddenChildEnvKey(key)) continue
    const folded = key.toLowerCase()
    // An override wins over an allowlisted base variable of the same name.
    for (const existing of Object.keys(env)) {
      if (existing.toLowerCase() === folded) delete env[existing]
    }
    env[key] = value
  }
  return env
}
