// IPv4, IPv6, IPv4-mapped IPv6, and hostname SSRF address classification utilities.
import { isIP } from 'node:net';

const BLOCKED_HOST_SUFFIXES = ['.localhost', '.local', '.internal'] as const;

export function stripHostDecorations(rawHost: string): string {
  const trimmed = rawHost.trim().toLowerCase();
  const unbracketed =
    trimmed.startsWith('[') && trimmed.endsWith(']') ? trimmed.slice(1, -1) : trimmed;
  const zoneIndex = unbracketed.indexOf('%');
  const withoutZone = zoneIndex >= 0 ? unbracketed.slice(0, zoneIndex) : unbracketed;
  return withoutZone.replace(/\.+$/, '');
}

export function isBlockedHostname(rawHost: string): boolean {
  const host = stripHostDecorations(rawHost);
  if (host.length === 0 || host === 'localhost') {
    return true;
  }
  return BLOCKED_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix));
}

export function isIpLiteral(rawHost: string): boolean {
  const cleaned = stripHostDecorations(rawHost);
  return cleaned.length > 0 && isIP(cleaned) !== 0;
}

function parseIpv4Octets(ip: string): [number, number, number, number] | null {
  const parts = ip.split('.');
  if (parts.length !== 4) {
    return null;
  }
  const octets: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) {
      return null;
    }
    const value = Number(part);
    if (!Number.isInteger(value) || value < 0 || value > 255) {
      return null;
    }
    octets.push(value);
  }
  const [a, b, c, d] = octets;
  if (a === undefined || b === undefined || c === undefined || d === undefined) {
    return null;
  }
  return [a, b, c, d];
}

function isBlockedIpv4Octets(a: number, b: number): boolean {
  if (a === 0 || a === 10 || a === 127) {
    return true;
  }
  if (a === 100 && b >= 64 && b <= 127) {
    return true;
  }
  if (a === 169 && b === 254) {
    return true;
  }
  if (a === 172 && b >= 16 && b <= 31) {
    return true;
  }
  if (a === 192 && b === 168) {
    return true;
  }
  return a >= 224;
}

function expandIpv6Side(segment: string): number[] | null {
  if (segment.length === 0) {
    return [];
  }
  const tokens = segment.split(':');
  const groups: number[] = [];
  for (let idx = 0; idx < tokens.length; idx += 1) {
    const token = tokens[idx];
    if (token === undefined || token.length === 0) {
      return null;
    }
    if (token.includes('.')) {
      if (idx !== tokens.length - 1) {
        return null;
      }
      const ipv4 = parseIpv4Octets(token);
      if (ipv4 === null) {
        return null;
      }
      groups.push((ipv4[0] << 8) | ipv4[1], (ipv4[2] << 8) | ipv4[3]);
      continue;
    }
    if (!/^[0-9a-f]{1,4}$/i.test(token)) {
      return null;
    }
    groups.push(Number.parseInt(token, 16));
  }
  return groups;
}

function parseIpv6Groups(ip: string): number[] | null {
  const halves = ip.split('::');
  if (halves.length > 2) {
    return null;
  }
  if (halves.length === 1) {
    const full = expandIpv6Side(halves[0] ?? '');
    return full !== null && full.length === 8 ? full : null;
  }
  const left = expandIpv6Side(halves[0] ?? '');
  const right = expandIpv6Side(halves[1] ?? '');
  if (left === null || right === null) {
    return null;
  }
  const missing = 8 - (left.length + right.length);
  if (missing < 1) {
    return null;
  }
  return [...left, ...Array<number>(missing).fill(0), ...right];
}

function isBlockedIpv6Groups(groups: readonly number[]): boolean {
  const [g0, g1, g2, g3, g4, g5, g6, g7] = groups;
  if (
    g0 === undefined || g1 === undefined || g2 === undefined || g3 === undefined ||
    g4 === undefined || g5 === undefined || g6 === undefined || g7 === undefined
  ) {
    return true;
  }
  const allZeroPrefix = g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0;
  if (allZeroPrefix && g5 === 0 && g6 === 0 && (g7 === 0 || g7 === 1)) {
    return true;
  }
  if ((g0 & 0xfe00) === 0xfc00 || (g0 & 0xffc0) === 0xfe80 || (g0 & 0xffc0) === 0xfec0 || (g0 & 0xff00) === 0xff00) {
    return true;
  }
  if (allZeroPrefix && (g5 === 0xffff || g5 === 0)) {
    return isBlockedIpv4Octets(g6 >> 8, g6 & 0xff);
  }
  if (g0 === 0x0064 && g1 === 0xff9b && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) {
    return isBlockedIpv4Octets(g6 >> 8, g6 & 0xff);
  }
  if (g0 === 0x2002) {
    return isBlockedIpv4Octets(g1 >> 8, g1 & 0xff);
  }
  return false;
}

export function isBlockedIpAddress(ip: string): boolean {
  const cleaned = stripHostDecorations(ip);
  const version = isIP(cleaned);
  if (version === 4) {
    const octets = parseIpv4Octets(cleaned);
    return octets === null ? true : isBlockedIpv4Octets(octets[0], octets[1]);
  }
  if (version === 6) {
    const groups = parseIpv6Groups(cleaned);
    return groups === null ? true : isBlockedIpv6Groups(groups);
  }
  return true;
}
