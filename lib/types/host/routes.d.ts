/** HTTP routes exposed by the Host plugin under /api/voice-cli. */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { type ConfigSaveRequest } from '../protocol.ts';
import type { VoiceCliService } from './service.ts';
/**
 * Minimal DSH PeerScope shape the routes depend on. Structural on purpose so
 * the plugin carries no runtime or type dependency on DSH packages.
 */
export interface VoicePeer {
    readonly principal?: {
        readonly kind?: string;
    };
}
/**
 * Minimal route shape accepted by the DSH WebServer register() call.
 * `auth: 'required'` makes the DSH WebServer admit only requests backed by a
 * live authenticated Peer before the handler runs.
 */
export interface RouteDefinition {
    kind: 'exact';
    path: string;
    auth: 'required';
    handler: (req: IncomingMessage, res: ServerResponse, peer?: VoicePeer) => void | Promise<void>;
}
/** Persistence callback implemented in the Host entry through ctx.configEditor. */
export type SaveSettings = (patch: ConfigSaveRequest) => Promise<void>;
/** Whether a DSH peer speaks for the authenticated owner. */
export declare function isOwnerPeer(peer: VoicePeer | undefined): boolean;
/**
 * Defense in depth next to DSH's `auth: 'required'` admission: the handler
 * itself requires an owner peer and a loopback-local request. Header values
 * such as Origin, Sec-Fetch-Site or Cookie names never admit a request.
 */
export declare function requireOwner(req: IncomingMessage, res: ServerResponse, peer: VoicePeer | undefined): boolean;
/**
 * Build the exact routes. Every route requires a DSH-authenticated owner;
 * the loopback network fence is an additional local-only constraint, not
 * authentication.
 */
export declare function makeVoiceCliRoutes(service: VoiceCliService, saveSettings: SaveSettings): RouteDefinition[];
