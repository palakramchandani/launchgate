import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { request } from "node:https";
import { BlockList, isIP } from "node:net";
import { host, onDomain } from "./verify.ts";

// Live checks only ever send a plain GET to a provider's own public HTTPS pages:
// no cookies, keys or passwords, and nothing is submitted.

const privateRanges = new BlockList();
for (const [net, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 4], ["240.0.0.0", 4]] as const)
  privateRanges.addSubnet(net, bits, "ipv4");
for (const [net, bits] of [["::", 128], ["::1", 128], ["64:ff9b::", 96], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8]] as const)
  privateRanges.addSubnet(net, bits, "ipv6");

export const isPrivateAddress = (ip: string) => {
  const family = isIP(ip);
  return family === 0 || privateRanges.check(ip, family === 4 ? "ipv4" : "ipv6");
};

/** Returns why an address must not be fetched, or null when it is allowed. */
export function refusal(url: string, domains: string[]): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return "not a web address";
  }
  if (u.protocol !== "https:") return "not HTTPS";
  if (u.username || u.password) return "contains a user name or password";
  if (u.port) return "uses an unusual port";
  if (isIP(u.hostname.replace(/^\[|\]$/g, ""))) return "is a bare IP address";
  if (!onDomain(url, domains)) return "not on an official domain";
  return null;
}

// Checked at the moment of connecting, so a name cannot change address between check and request.
const publicLookup = (name: string, options: any, done: (...a: any[]) => void) =>
  dnsLookup(name, { ...options, all: true }, (error, found) => {
    const list = found as unknown as LookupAddress[];
    if (error) return done(error);
    if (!list.length || list.some((a) => isPrivateAddress(a.address))) return done(new Error("resolves to a private address"));
    return options.all ? done(null, list) : done(null, list[0].address, list[0].family);
  });

export type Get = (url: string) => Promise<{ status: number; location?: string }>;

const get: Get = (url) =>
  new Promise((resolve, reject) => {
    const req = request(url, { method: "GET", lookup: publicLookup, headers: { "User-Agent": "launchgate-link-check", Accept: "text/html" }, signal: AbortSignal.timeout(8000) }, (res) => {
      resolve({ status: res.statusCode ?? 0, location: res.headers.location });
      res.destroy(); // the status is all we need
    });
    req.on("error", reject);
    req.end();
  });

export type LiveCheck = { url: string; ok: boolean; detail: string };

export async function checkLink(url: string, domains: string[], fetchStatus: Get = get): Promise<LiveCheck> {
  let next = url;
  for (let hop = 0; hop < 4; hop++) {
    const no = refusal(next, domains);
    if (no) return { url, ok: false, detail: `not checked: ${hop ? "redirects to an address that " : ""}${no}` };
    try {
      const res = await fetchStatus(next);
      if (res.status >= 300 && res.status < 400 && res.location) {
        next = new URL(res.location, next).href;
        continue;
      }
      return { url, ok: res.status === 200, detail: res.status === 200 ? "page is live" : `page answered ${res.status}` };
    } catch (e) {
      return { url, ok: false, detail: (e as Error).message.includes("private address") ? "not checked: resolves to a private address" : "did not answer" };
    }
  }
  return { url, ok: false, detail: "too many redirects" };
}

const MAX_BYTES = 2_000_000;
export type Fetched = { status: number; location?: string; type: string; body: string };
export type GetBody = (url: string) => Promise<Fetched>;

const getBody: GetBody = (url) =>
  new Promise((resolve, reject) => {
    const req = request(url, { method: "GET", lookup: publicLookup, headers: { "User-Agent": "launchgate-link-check", Accept: "text/html" }, signal: AbortSignal.timeout(12_000) }, (res) => {
      const chunks: Buffer[] = [];
      let size = 0;
      const done = () => resolve({ status: res.statusCode ?? 0, location: res.headers.location, type: String(res.headers["content-type"] ?? ""), body: Buffer.concat(chunks).toString("utf8") });
      res.on("data", (c: Buffer) => {
        size += c.length;
        if (size > MAX_BYTES) return void (done(), res.destroy());
        chunks.push(c);
      });
      res.on("end", done);
      res.on("error", reject);
    });
    req.on("error", reject);
    req.end();
  });

/** Reads one official page under the same rules as a link check. Null when it may not or cannot be read. */
export async function readPage(url: string, domains: string[], fetchBody: GetBody = getBody): Promise<string | null> {
  let next = url;
  for (let hop = 0; hop < 4; hop++) {
    if (refusal(next, domains)) return null;
    const res = await fetchBody(next).catch(() => null);
    if (!res) return null;
    if (res.status >= 300 && res.status < 400 && res.location) {
      next = new URL(res.location, next).href;
      continue;
    }
    return res.status === 200 && /html|text\/plain|markdown/.test(res.type) ? res.body : null;
  }
  return null;
}
