import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { AzuraCastError } from "./errors";

export interface UrlGuardOptions {
  /** Permit RFC 1918, loopback and similar ranges, for AzuraCast on the same host or LAN. */
  allowPrivateNetworks?: boolean;
}

/** Never reachable, even with private networks allowed: metadata services live here. */
const forbidden = new BlockList();
forbidden.addSubnet("0.0.0.0", 8, "ipv4");
forbidden.addSubnet("169.254.0.0", 16, "ipv4");
forbidden.addSubnet("224.0.0.0", 4, "ipv4");
forbidden.addSubnet("240.0.0.0", 4, "ipv4");
forbidden.addAddress("100.100.100.200", "ipv4");
forbidden.addAddress("168.63.129.16", "ipv4");
forbidden.addAddress("::", "ipv6");
forbidden.addSubnet("fe80::", 10, "ipv6");
forbidden.addSubnet("ff00::", 8, "ipv6");
forbidden.addAddress("fd00:ec2::254", "ipv6");

const internal = new BlockList();
internal.addSubnet("10.0.0.0", 8, "ipv4");
internal.addSubnet("100.64.0.0", 10, "ipv4");
internal.addSubnet("127.0.0.0", 8, "ipv4");
internal.addSubnet("172.16.0.0", 12, "ipv4");
internal.addSubnet("192.0.0.0", 24, "ipv4");
internal.addSubnet("192.168.0.0", 16, "ipv4");
internal.addSubnet("198.18.0.0", 15, "ipv4");
internal.addAddress("::1", "ipv6");
internal.addSubnet("fc00::", 7, "ipv6");

/**
 * Unwraps IPv4 addresses embedded in `::ffff:0:0/96`, NAT64 `64:ff9b::/96`, the old IPv4-compatible
 * `::a.b.c.d`, and 6to4 `2002:aabb:ccdd::/48`, so each is checked as the IPv4 address it reaches.
 */
function unwrapIPv4(address: string): string | null {
  const lower = address.toLowerCase();
  const sixToFour = /^2002:([0-9a-f]{1,4}):([0-9a-f]{1,4})(:|$)/.exec(lower);
  if (sixToFour) {
    const high = Number.parseInt(sixToFour[1]!, 16);
    const low = Number.parseInt(sixToFour[2]!, 16);
    return [high >> 8, high & 255, low >> 8, low & 255].join(".");
  }
  const prefix = ["::ffff:", "64:ff9b::", "::"].find((candidate) => lower.startsWith(candidate) && (candidate !== "::" || isIP(lower.slice(2)) === 4));
  if (!prefix) return null;
  const tail = lower.slice(prefix.length);
  if (isIP(tail) === 4) return tail;
  const match = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(tail);
  if (!match) return null;
  const high = Number.parseInt(match[1]!, 16);
  const low = Number.parseInt(match[2]!, 16);
  return [high >> 8, high & 255, low >> 8, low & 255].join(".");
}

export function isAddressAllowed(address: string, options: UrlGuardOptions = {}): boolean {
  const unwrapped = unwrapIPv4(address);
  const target = unwrapped ?? address;
  const family = isIP(target) === 6 ? "ipv6" : "ipv4";
  if (isIP(target) === 0) return false;
  if (forbidden.check(target, family)) return false;
  return options.allowPrivateNetworks === true || !internal.check(target, family);
}

/** Normalizes an administrator-supplied AzuraCast base URL, or throws `blocked_url`. */
export function parseBaseUrl(input: string, options: UrlGuardOptions = {}): URL {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new AzuraCastError("blocked_url", "Enter a full URL, such as https://radio.example.com.");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new AzuraCastError("blocked_url", "The AzuraCast URL must use http or https.");
  }
  if (url.username || url.password) {
    throw new AzuraCastError("blocked_url", "The AzuraCast URL must not contain credentials.");
  }
  assertLiteralHostAllowed(url, options);
  url.hash = "";
  url.search = "";
  url.pathname = url.pathname.replace(/\/+$/, "").replace(/\/api$/, "") || "/";
  return url;
}

/**
 * Checks any other outgoing address, such as a webhook, before a connection is made, or throws `blocked_url`.
 * The guarded lookup below only runs for host names: an address written as an IP is connected to directly.
 */
export function parseTargetUrl(input: string, options: UrlGuardOptions = {}): URL {
  if (!URL.canParse(input)) throw new AzuraCastError("blocked_url", "Enter a full address, such as https://example.com/hook.");
  const url = new URL(input);
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new AzuraCastError("blocked_url", "The address must use http or https.");
  if (url.username || url.password) throw new AzuraCastError("blocked_url", "The address must not contain credentials.");
  assertLiteralHostAllowed(url, options);
  return url;
}

/** The host when it is written as an IP address, unwrapped from its brackets, or null for a host name. */
export function literalHost(url: URL): string | null {
  // The WHATWG parser has already canonicalized decimal and hex IPv4 hosts.
  const host = url.hostname.replace(/^\[|\]$/g, "");
  return isIP(host) === 0 ? null : host;
}

function assertLiteralHostAllowed(url: URL, options: UrlGuardOptions) {
  const host = literalHost(url);
  if (host !== null && !isAddressAllowed(host, options)) throw blocked();
}

function blocked(): AzuraCastError {
  return new AzuraCastError(
    "blocked_url",
    "This address points to a private or reserved network. Set AZURACAST_ALLOW_PRIVATE_NETWORKS=true if AzuraCast runs on your own network.",
  );
}

/**
 * A DNS lookup that rejects disallowed addresses. It runs at connection time on
 * the socket itself, so the address checked is the address connected to and a
 * DNS rebinding answer cannot slip through between a check and the request.
 */
export function createGuardedLookup(options: UrlGuardOptions = {}): LookupFunction {
  return (hostname, lookupOptions, callback) => {
    dnsLookup(hostname, { ...lookupOptions, all: true }, (error, addresses) => {
      if (error) {
        callback(error, "", 0);
        return;
      }
      const results = addresses as LookupAddress[];
      if (results.length === 0 || !results.every(({ address }) => isAddressAllowed(address, options))) {
        callback(blocked() as NodeJS.ErrnoException, "", 0);
        return;
      }
      if (lookupOptions.all) {
        (callback as unknown as (error: null, addresses: LookupAddress[]) => void)(null, results);
        return;
      }
      callback(null, results[0]!.address, results[0]!.family);
    });
  };
}
