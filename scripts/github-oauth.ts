// One real setup attempt: npm run github-oauth -- --started "17:01 IST" --step "Clicked Register application" ...
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { parseArgs } from "node:util";
import { authorizeUrl, check, codeFrom, SCOPE } from "../src/oauthCheck.ts";
import { Attempt } from "../src/schema.ts";

const REDIRECT = "http://localhost:3000/callback";
const FILE = "data/attempts/github.json";

const { values } = parseArgs({ options: { started: { type: "string" }, step: { type: "string", multiple: true } } });
const clientId = process.env.GITHUB_CLIENT_ID;
const clientSecret = process.env.GITHUB_CLIENT_SECRET;
if (!clientId || !clientSecret) throw new Error("Set GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET in .env");

const state = randomBytes(16).toString("hex");
const servers: Server[] = [];
const code = await new Promise<{ code: string } | { problem: string }>((resolve) => {
  const handle: Parameters<typeof createServer>[1] = (req, res) => {
    const url = new URL(req.url ?? "/", REDIRECT);
    if (url.pathname !== "/callback") return void res.writeHead(404).end();
    const got = codeFrom(url, state);
    // A request with the wrong state is not ours, so keep waiting for the real one.
    if ("problem" in got && got.problem === "state did not match") return void res.writeHead(400).end("State did not match.");
    res.writeHead(200, { "Content-Type": "text/plain" }).end("Done. You can close this tab and go back to the terminal.");
    resolve(got);
  };
  // Loopback only, on both address families, because "localhost" may mean either.
  for (const host of ["127.0.0.1", "::1"]) {
    const server = createServer(handle).listen(3000, host);
    server.on("error", (e) => resolve({ problem: `could not listen on port 3000: ${e.message}` }));
    servers.push(server);
  }
  const url = authorizeUrl(clientId, REDIRECT, state);
  console.log(`Approve the app in your browser. If it did not open:\n${url}`);
  execFile("open", [url]);
  setTimeout(() => resolve({ problem: "no callback within 5 minutes" }), 300_000).unref();
});

const result =
  "code" in code
    ? await check({ clientId, clientSecret }, code.code, REDIRECT)
    : { apiCallPassed: false, token: undefined, problem: code.problem };
for (const s of servers) s.close();

// Extend what is already recorded. Earlier facts stay.
const before = await readFile(FILE, "utf8")
  .then((t) => Attempt.parse(JSON.parse(t)))
  .catch((e: NodeJS.ErrnoException) => {
    if (e.code === "ENOENT") return null;
    throw e;
  });
const add = (old: string[] = [], more: (string | false)[]) => [...new Set([...old, ...more.filter((m): m is string => !!m)])];
const t = result.token;
const attempt = Attempt.parse({
  ...before,
  date: new Date().toISOString().slice(0, 10),
  done: add(before?.done, [
    "code" in code && `Approved the ${SCOPE} consent screen; the callback came back to ${REDIRECT} with a matching state`,
    !!t && result.apiCallPassed && "Exchanged the code for a token and GET https://api.github.com/user succeeded",
    t?.refreshWorked === "yes" && "Refreshed the token once and GET /user succeeded with the new one",
  ]),
  stoppedAt: result.apiCallPassed ? null : (result.problem ?? "unknown"),
  gate: before?.gate ?? null,
  nextAction: result.apiCallPassed ? "Nothing needed for a working test connection." : "Fix the problem above and run the check again.",
  liveCheckPassed: result.apiCallPassed,
  facts: add(before?.facts, [
    !!t && result.apiCallPassed && `Token response included expires_in: ${t.expiresIn}. Included refresh_token: ${t.refreshToken}.`,
    t?.refreshWorked !== undefined && t.refreshWorked !== "not tried" && `One token refresh worked: ${t.refreshWorked}.`,
    result.apiCallPassed && "No payment, sales call, ID check or provider review appeared for a read:user test connection on the developer's own account.",
  ]),
  startedAt: values.started ?? before?.startedAt,
  humanSteps: add(before?.humanSteps, values.step ?? []),
  token: result.apiCallPassed ? t : before?.token,
});
await mkdir("data/attempts", { recursive: true });
await writeFile(FILE, JSON.stringify(attempt, null, 2) + "\n");
console.log(`API call passed: ${attempt.liveCheckPassed ? "yes" : "no"}`);
if (t) console.log(`expires_in: ${t.expiresIn}, refresh_token: ${t.refreshToken}, refresh worked: ${t.refreshWorked}`);
if (result.problem) console.log(`Problem: ${result.problem}`);
console.log(`Wrote ${FILE}`);
process.exit(0);
