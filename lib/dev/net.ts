// IPv4 and IPv6 parsing, conversion, and subnet math. IPv4 uses plain numbers (fits in 2^32);
// IPv6 uses BigInt.

export function parseIPv4(text: string): number {
  const value = text.trim();
  // Also accept a single integer, hex (0xC0A80001), and binary dotted forms.
  if (/^\d+$/.test(value) && Number(value) <= 0xffffffff && !value.includes(".")) return Number(value);
  if (/^0x[0-9a-f]{1,8}$/i.test(value)) return parseInt(value, 16);
  const parts = value.split(".");
  if (parts.length !== 4) throw new Error(`“${value}” isn’t an IPv4 address.`);
  return parts.reduce((sum, part) => {
    const octet = /^[01]{8}$/.test(part) && part.length === 8 ? parseInt(part, 2) : /^\d{1,3}$/.test(part) ? Number(part) : NaN;
    if (!(octet >= 0 && octet <= 255)) throw new Error(`“${part}” isn’t a valid number from 0 to 255.`);
    return sum * 256 + octet;
  }, 0);
}
const formatIPv4 = (value: number) => [24, 16, 8, 0].map((shift) => Math.floor(value / 2 ** shift) % 256).join(".");
const pad = (value: number, base: number, width: number) => value.toString(base).padStart(width, "0");

export function ipv4Report(input: string) {
  return input.split(/\n/).filter((line) => line.trim()).map((line) => {
    const value = parseIPv4(line);
    const octets = formatIPv4(value).split(".").map(Number);
    return [
      `Address:   ${formatIPv4(value)}`,
      `Integer:   ${value}`,
      `Hex:       0x${pad(value, 16, 8).toUpperCase()}`,
      `Binary:    ${octets.map((octet) => pad(octet, 2, 8)).join(".")}`,
      `Octal:     ${octets.map((octet) => pad(octet, 8, 4)).join(".")}`,
      `IPv6:      ::ffff:${formatIPv4(value)}  (::ffff:${pad(Math.floor(value / 65536), 16, 4)}:${pad(value % 65536, 16, 4)})`,
      `Reverse:   ${[...octets].reverse().join(".")}.in-addr.arpa`,
      `Type:      ${ipv4Type(value)}`,
    ].join("\n");
  }).join("\n\n");
}

export function ipv4Type(value: number) {
  const inRange = (cidr: string) => { const { network, prefix } = parseCidr(cidr); return Math.floor(value / 2 ** (32 - prefix)) === Math.floor(network / 2 ** (32 - prefix)); };
  if (inRange("10.0.0.0/8") || inRange("172.16.0.0/12") || inRange("192.168.0.0/16")) return "Private (RFC 1918)";
  if (inRange("127.0.0.0/8")) return "Loopback";
  if (inRange("169.254.0.0/16")) return "Link-local";
  if (inRange("100.64.0.0/10")) return "Carrier-grade NAT (RFC 6598)";
  if (inRange("224.0.0.0/4")) return "Multicast";
  if (inRange("0.0.0.0/8")) return "This network";
  if (inRange("240.0.0.0/4")) return value === 0xffffffff ? "Broadcast" : "Reserved";
  if (inRange("192.0.2.0/24") || inRange("198.51.100.0/24") || inRange("203.0.113.0/24")) return "Documentation (TEST-NET)";
  return "Public";
}

/** "192.168.1.10/24" or "192.168.1.10 255.255.255.0". The network address is derived from any host in it. */
export function parseCidr(text: string) {
  const [address, mask] = text.trim().split(/\s*\/\s*|\s+/);
  const ip = parseIPv4(address);
  let prefix: number;
  if (mask === undefined) prefix = 32;
  else if (/^\d{1,2}$/.test(mask)) prefix = Number(mask);
  else {
    const value = parseIPv4(mask);
    prefix = value.toString(2).padStart(32, "0").indexOf("0");
    if (prefix < 0) prefix = 32;
    if (value !== (prefix ? (0xffffffff - (2 ** (32 - prefix) - 1)) : 0)) throw new Error("That subnet mask isn’t contiguous (like 255.255.255.0).");
  }
  if (prefix > 32) throw new Error("The prefix must be 0 to 32.");
  const size = 2 ** (32 - prefix);
  return { ip, prefix, network: Math.floor(ip / size) * size, size };
}

export function subnetReport(input: string) {
  return input.split(/\n/).filter((line) => line.trim()).map((line) => {
    const { ip, prefix, network, size } = parseCidr(line);
    const mask = 0xffffffff - (size - 1), broadcast = network + size - 1;
    const usable = prefix >= 31 ? size : size - 2;
    const first = prefix >= 31 ? network : network + 1, last = prefix >= 31 ? broadcast : broadcast - 1;
    return [
      `Network:      ${formatIPv4(network)}/${prefix}`,
      `Address:      ${formatIPv4(ip)}`,
      `Subnet mask:  ${formatIPv4(mask)}`,
      `Wildcard:     ${formatIPv4(size - 1)}`,
      `Broadcast:    ${prefix >= 31 ? "none (point-to-point)" : formatIPv4(broadcast)}`,
      `Host range:   ${formatIPv4(first)} – ${formatIPv4(last)}`,
      `Usable hosts: ${usable.toLocaleString("en")}`,
      `Total:        ${size.toLocaleString("en")} addresses`,
      `Type:         ${ipv4Type(network)}`,
      `Binary mask:  ${formatIPv4(mask).split(".").map((octet) => pad(Number(octet), 2, 8)).join(".")}`,
    ].join("\n");
  }).join("\n\n");
}

/** Splits a network into equal subnets of a longer prefix, or into a number of parts. */
export function splitCidr(input: string, by: "prefix" | "count", amount: number) {
  const { prefix, network } = parseCidr(input);
  const target = by === "prefix" ? amount : prefix + Math.ceil(Math.log2(Math.max(1, amount)));
  if (target < prefix || target > 32) throw new Error(`Choose a prefix from /${prefix} to /32.`);
  const count = 2 ** (target - prefix), step = 2 ** (32 - target);
  if (count > 4096) throw new Error(`That makes ${count.toLocaleString("en")} subnets. Choose a shorter prefix (at most 4,096 subnets).`);
  return Array.from({ length: count }, (_, index) => {
    const start = network + index * step;
    return `${formatIPv4(start)}/${target}`.padEnd(20) + `${formatIPv4(start)} – ${formatIPv4(start + step - 1)}`;
  }).join("\n");
}

/** The smallest list of CIDR blocks exactly covering a range of addresses. */
export function rangeToCidrs(start: number, end: number) {
  if (end < start) [start, end] = [end, start];
  const blocks: string[] = [];
  let current = start;
  while (current <= end) {
    let size = 1;
    // Grow the block while it stays aligned and inside the range.
    while (current % (size * 2) === 0 && current + size * 2 - 1 <= end && size < 2 ** 32) size *= 2;
    blocks.push(`${formatIPv4(current)}/${32 - Math.log2(size)}`);
    current += size;
  }
  return blocks;
}
export function rangeReport(input: string) {
  const match = /^\s*([^\s–-]+)\s*(?:-|–|to|\s)\s*([^\s]+)\s*$/i.exec(input.trim());
  if (!match) throw new Error("Enter a range like 10.0.0.5 - 10.0.0.20.");
  return rangeToCidrs(parseIPv4(match[1]), parseIPv4(match[2])).join("\n");
}

// ---------- IPv6 ----------

export function parseIPv6(text: string): bigint {
  let value = text.trim().replace(/^\[|\]$/g, "").replace(/%.*$/, "");
  // An embedded IPv4 tail (::ffff:192.0.2.1).
  const v4 = /(\d+\.\d+\.\d+\.\d+)$/.exec(value);
  if (v4) { const n = parseIPv4(v4[1]); value = value.slice(0, -v4[1].length) + (Math.floor(n / 65536)).toString(16) + ":" + (n % 65536).toString(16); }
  const halves = value.split("::");
  if (halves.length > 2) throw new Error("An IPv6 address can contain “::” only once.");
  const head = halves[0] ? halves[0].split(":") : [], tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 ? head.length !== 8 : missing < 1) throw new Error("An IPv6 address has eight groups of up to four hex digits.");
  const groups = [...head, ...Array(halves.length === 2 ? missing : 0).fill("0"), ...tail];
  return groups.reduce((sum, group) => {
    if (!/^[0-9a-f]{1,4}$/i.test(group)) throw new Error(`“${group}” isn’t a valid group (1–4 hex digits).`);
    return (sum << 16n) | BigInt(parseInt(group, 16));
  }, 0n);
}
const groupsOf = (value: bigint) => Array.from({ length: 8 }, (_, index) => Number((value >> BigInt((7 - index) * 16)) & 0xffffn));
export const expandIPv6 = (value: bigint) => groupsOf(value).map((group) => group.toString(16).padStart(4, "0")).join(":");
/** RFC 5952 canonical form: lowercase, no leading zeros, the longest run of zero groups (2+) as "::". */
export function compressIPv6(value: bigint) {
  const groups = groupsOf(value);
  let best = { start: -1, length: 0 };
  for (let index = 0; index < 8;) {
    if (groups[index] !== 0) { index++; continue; }
    let end = index; while (end < 8 && groups[end] === 0) end++;
    if (end - index > best.length && end - index > 1) best = { start: index, length: end - index };
    index = end;
  }
  const hex = groups.map((group) => group.toString(16));
  if (best.start < 0) return hex.join(":");
  return hex.slice(0, best.start).join(":") + "::" + hex.slice(best.start + best.length).join(":");
}
export function ipv6Report(input: string) {
  return input.split(/\n/).filter((line) => line.trim()).map((line) => {
    const [address, prefixText] = line.trim().split("/");
    const value = parseIPv6(address);
    const prefix = prefixText === undefined ? 128 : Number(prefixText);
    if (!(prefix >= 0 && prefix <= 128)) throw new Error("The prefix must be 0 to 128.");
    const hostBits = BigInt(128 - prefix), mask = ((1n << 128n) - 1n) ^ ((1n << hostBits) - 1n);
    const network = value & mask, last = network | ((1n << hostBits) - 1n);
    const type = (value >> 96n) === 0xffffn ? "IPv4-mapped" : value === 1n ? "Loopback" : value === 0n ? "Unspecified" : (value >> 118n) === 0x3fan ? "Link-local" : (value >> 121n) === 0x7en ? "Unique local (private)" : (value >> 120n) === 0xffn ? "Multicast" : (value >> 112n) === 0x2001n && ((value >> 96n) & 0xffffn) === 0xdb8n ? "Documentation" : (value >> 125n) === 1n ? "Global unicast" : "Other";
    return [
      `Compressed: ${compressIPv6(value)}${prefixText !== undefined ? "/" + prefix : ""}`,
      `Expanded:   ${expandIPv6(value)}`,
      ...(prefixText !== undefined ? [`Network:    ${compressIPv6(network)}/${prefix}`, `Range:      ${compressIPv6(network)} – ${compressIPv6(last)}`, `Addresses:  2^${128 - prefix}${128 - prefix <= 64 ? " (" + (1n << hostBits).toLocaleString("en") + ")" : ""}`] : []),
      `Type:       ${type}`,
      `Reverse:    ${expandIPv6(value).replace(/:/g, "").split("").reverse().join(".")}.ip6.arpa`,
    ].join("\n");
  }).join("\n\n");
}
