import dns from 'dns';
import net from 'net';
import { AppError } from '../errors/app-error';
import { ErrorCode } from '../errors/error-codes';

export type DnsLookupFn = (
  hostname: string,
  options: { all: true },
) => Promise<Array<{ address: string; family: number }>>;

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata',
  'instance-data',
]);

const BLOCKED_HOSTNAME_SUFFIXES = ['.localhost', '.local', '.internal', '.arpa'];

const HOSTNAME_REGEX =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

function ipv4ToInt(ip: string): number {
  const parts = ip.split('.').map(Number);
  return ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
}

function isInCidr4(ipInt: number, baseIp: string, prefixLen: number): boolean {
  const mask = prefixLen === 0 ? 0 : (~0 << (32 - prefixLen)) >>> 0;
  return (ipInt & mask) === (ipv4ToInt(baseIp) & mask);
}

/**
 * Returns true if an IPv4 address belongs to a private, loopback, link-local,
 * cloud metadata, multicast, or otherwise reserved range.
 */
export function isRestrictedIpv4(ip: string): boolean {
  if (net.isIPv4(ip) === false) {
    return true;
  }
  const ipInt = ipv4ToInt(ip);
  const restrictedRanges: Array<[string, number]> = [
    ['0.0.0.0', 8],       // "This" network
    ['10.0.0.0', 8],      // RFC 1918 private
    ['100.64.0.0', 10],   // Carrier-grade NAT (RFC 6598)
    ['127.0.0.0', 8],     // Loopback
    ['169.254.0.0', 16],  // Link-local & cloud metadata (169.254.169.254)
    ['172.16.0.0', 12],   // RFC 1918 private
    ['192.0.0.0', 24],    // IETF protocol assignments
    ['192.0.2.0', 24],    // TEST-NET-1
    ['192.168.0.0', 16],  // RFC 1918 private
    ['198.18.0.0', 15],   // Benchmarking
    ['198.51.100.0', 24], // TEST-NET-2
    ['203.0.113.0', 24],  // TEST-NET-3
    ['224.0.0.0', 4],     // Multicast
    ['240.0.0.0', 4],     // Reserved / broadcast
  ];

  return restrictedRanges.some(([base, prefix]) => isInCidr4(ipInt, base, prefix));
}

function extractMappedIpv4(ip: string): string | null {
  const normalized = ip.toLowerCase().split('%')[0];
  if (normalized.startsWith('::ffff:')) {
    const tail = normalized.slice(7);
    if (net.isIPv4(tail)) {
      return tail;
    }
    const hexParts = tail.split(':');
    if (hexParts.length === 2) {
      const high = parseInt(hexParts[0], 16);
      const low = parseInt(hexParts[1], 16);
      if (!Number.isNaN(high) && !Number.isNaN(low)) {
        return `${(high >> 8) & 0xff}.${high & 0xff}.${(low >> 8) & 0xff}.${low & 0xff}`;
      }
    }
  }
  return null;
}

/**
 * Returns true if an IPv6 address is loopback, unspecified, link-local,
 * unique local (fc00::/7), multicast, or an IPv4-mapped restricted address.
 */
export function isRestrictedIpv6(ip: string): boolean {
  const normalized = ip.toLowerCase().split('%')[0];
  if (net.isIPv6(normalized) === false) {
    return true;
  }

  const mappedV4 = extractMappedIpv4(normalized);
  if (mappedV4) {
    return isRestrictedIpv4(mappedV4);
  }

  // Unspecified (::) or Loopback (::1)
  if (normalized === '::' || normalized === '::1') {
    return true;
  }

  // Expand first hextet to check prefix
  const firstHextetStr = normalized.split(':')[0];
  const firstHextet = firstHextetStr ? parseInt(firstHextetStr, 16) : 0;

  // Unique local addresses fc00::/7 (0xfc00 - 0xfdff)
  if ((firstHextet & 0xfe00) === 0xfc00) {
    return true;
  }

  // Link-local unicast fe80::/10 (0xfe80 - 0xfebf)
  if ((firstHextet & 0xffc0) === 0xfe80) {
    return true;
  }

  // Multicast ff00::/8
  if ((firstHextet & 0xff00) === 0xff00) {
    return true;
  }

  // Documentation 2001:db8::/32
  if (normalized.startsWith('2001:db8:') || normalized.startsWith('2001:0db8:')) {
    return true;
  }

  return false;
}

/**
 * Returns true if an IP (v4 or v6) is restricted/unsafe for outbound connections.
 */
export function isRestrictedIp(ip: string): boolean {
  const version = net.isIP(ip);
  if (version === 4) {
    return isRestrictedIpv4(ip);
  }
  if (version === 6) {
    return isRestrictedIpv6(ip);
  }
  return true;
}

/**
 * Validates that a host is a safe public hostname (not localhost, not a raw IP
 * in a restricted range, and does not resolve via DNS to a restricted IP).
 * Returns the normalized lowercase hostname.
 */
export async function validatePublicHost(
  rawHost: string,
  lookupFn: DnsLookupFn = (hostname, options) => dns.promises.lookup(hostname, options),
): Promise<string> {
  const host = rawHost.trim().toLowerCase().replace(/\.+$/, '');

  if (!host || host.includes('://') || host.includes('/') || host.includes(':')) {
    throw AppError.badRequest(`Invalid host "${rawHost}"`, ErrorCode.INVALID_HOST);
  }

  if (
    BLOCKED_HOSTNAMES.has(host) ||
    BLOCKED_HOSTNAME_SUFFIXES.some((suffix) => host.endsWith(suffix))
  ) {
    throw AppError.badRequest(`Host "${rawHost}" is not allowed`, ErrorCode.INVALID_HOST);
  }

  if (net.isIP(host) !== 0) {
    if (isRestrictedIp(host)) {
      throw AppError.badRequest(
        `IP address "${rawHost}" is in a restricted range`,
        ErrorCode.INVALID_HOST,
      );
    }
    return host;
  }

  if (!HOSTNAME_REGEX.test(host)) {
    throw AppError.badRequest(`Invalid hostname "${rawHost}"`, ErrorCode.INVALID_HOST);
  }

  let addresses: Array<{ address: string; family: number }>;
  try {
    addresses = await lookupFn(host, { all: true });
  } catch {
    throw AppError.badRequest(
      `Unable to resolve hostname "${rawHost}"`,
      ErrorCode.INVALID_HOST,
    );
  }

  if (!addresses || addresses.length === 0) {
    throw AppError.badRequest(
      `Hostname "${rawHost}" did not resolve to any address`,
      ErrorCode.INVALID_HOST,
    );
  }

  for (const entry of addresses) {
    if (isRestrictedIp(entry.address)) {
      throw AppError.badRequest(
        `Hostname "${rawHost}" resolves to a restricted IP address`,
        ErrorCode.INVALID_HOST,
      );
    }
  }

  return host;
}
