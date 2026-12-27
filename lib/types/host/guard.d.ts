/**
 * Loopback-only network fence for the plugin's HTTP routes.
 *
 * This module restricts where a request may come from. It does NOT
 * authenticate: authentication is enforced by DSH WebServer `auth:
 * 'required'` and by the owner check in routes.ts, which trusts only the
 * DSH-supplied peer with `principal.kind === 'owner'`. Host, Origin,
 * Sec-Fetch-Site and Cookie headers are caller-controlled and are never
 * treated as credentials here.
 */
import type { IncomingMessage } from 'node:http';
export declare function isLoopbackAddress(address: string | undefined): boolean;
export declare function isLoopbackHostname(hostname: string): boolean;
/**
 * Whether one incoming request came from the local machine: the socket
 * peer is a loopback address and the Host header names a loopback host.
 * This is an additional network-origin constraint, never an authentication
 * result; a cross-site fetch signal is rejected as extra CSRF hardening.
 */
export declare function isLoopbackLocalRequest(request: IncomingMessage): boolean;
