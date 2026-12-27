import type { ConfigSaveRequest } from '../protocol.ts';
import { type CliProbe } from './cli.ts';
export type SettingsValidationFailure = 'invalid-path' | 'cli-not-verified';
export type SettingsValidationResult = {
    ok: true;
    patch: ConfigSaveRequest;
} | {
    ok: false;
    reason: SettingsValidationFailure;
};
export interface SettingsValidationOptions {
    /** Platform whose executable rules apply; defaults to the Host platform. */
    platform?: NodeJS.Platform;
    /** Test seam: the audio.cpp version probe for a canonical cliPath. */
    probeCli?: (cliPath: string) => Promise<CliProbe>;
}
/**
 * Validate one settings patch and return it with canonicalized executable
 * paths. Empty path fields stay empty (automatic detection semantics).
 */
export declare function validateSettingsTargets(patch: ConfigSaveRequest, options?: SettingsValidationOptions): Promise<SettingsValidationResult>;
