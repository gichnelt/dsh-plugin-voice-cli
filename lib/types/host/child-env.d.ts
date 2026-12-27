/**
 * Environment allowlist for child processes started by the plugin.
 *
 * Children (audiocpp_cli, audiocpp_server, the model manager and the native
 * file picker) only need a small set of non-secret variables to run. The
 * plugin intentionally copies an allowlist instead of expanding the full
 * host environment, so DSH, Node, npm, cloud and other credential-bearing
 * variables never reach those children.
 */
export declare const ALLOWED_CHILD_ENV_KEYS: readonly string[];
export declare function isForbiddenChildEnvKey(key: string): boolean;
/**
 * Build the environment for one child process: only allowlisted variables
 * from `source`, plus explicit non-forbidden `overrides` (for example the
 * picker's dialog settings or Python's UTF-8 mode).
 */
export declare function childEnv(overrides?: NodeJS.ProcessEnv, source?: NodeJS.ProcessEnv): NodeJS.ProcessEnv;
