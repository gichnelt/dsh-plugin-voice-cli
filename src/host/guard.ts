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
import type { IncomingMessage } from 'node:http'

function isIPv4Loopback(value: string): boolean {
  const parts = value.split('.')
  return parts.length === 4
    && parts[0] === '127'
    && parts.every(part => /^\d{1,3}$/.test(part) && Number(part) <= 255)
}

export function isLoopbackAddress(address: string | undefined): boolean {
  if (address === undefined) return false
  const normalized = address.toLowerCase()
  if (normalized === '::1') return true
  if (normalized.startsWith('::ffff:')) return isIPv4Loopback(normalized.slice('::ffff:'.length))
  return isIPv4Loopback(normalized)
}

export function isLoopbackHostname(hostname: string): boolean {
  const normalized = hostname.toLowerCase()
  if (normalized === 'localhost' || normalized === '[::1]' || normalized === '::1') return true
  return isIPv4Loopback(normalized)
}

/**
 * Whether one incoming request came from the local machine: the socket
 * peer is a loopback address and the Host header names a loopback host.
 * This is an additional network-origin constraint, never an authentication
 * result; a cross-site fetch signal is rejected as extra CSRF hardening.
 */
export function isLoopbackLocalRequest(request: IncomingMessage): boolean {
  if (!isLoopbackAddress(request.socket.remoteAddress)) return false
  const hostHeader = request.headers.host
  if (typeof hostHeader !== 'string' || hostHeader === '') return false
  let hostUrl: URL
  try {
    hostUrl = new URL('http://' + hostHeader)
  } catch {
    return false
  }
  if (!isLoopbackHostname(hostUrl.hostname)) return false
  if (request.headers['sec-fetch-site'] === 'cross-site') return false
  return true
}
