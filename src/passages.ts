import type { Page } from "./providers.ts";

// Words that mark the parts of a page about gates, approval and limits.
const TERMS = [
  /review/i, /verif/i, /approv/i, /publish/i, /submit/i, /marketplace/i, /unverified/i, /restricted|sensitive/i,
  /security assessment|\bCASA\b/i, /\bfee\b|\bpaid\b|pricing|\bplan\b|\$\d/i, /captcha/i, /domain/i,
  /identity|\bID\b/, /contact (our )?sales|partner program/i, /\b\d+[ -](business )?(days?|weeks?|months?)\b/i,
  /limit|up to \d+/i, /scopes?/i, /redirect/i, /oauth/i, /consent/i,
];

const CHUNK = 700;

function chunks(text: string) {
  const out: string[] = [];
  let current = "";
  for (const line of text.split("\n")) {
    if (current && current.length + line.length > CHUNK) {
      out.push(current);
      current = "";
    }
    current += (current ? "\n" : "") + line;
  }
  if (current) out.push(current);
  return out.map((c) => c.slice(0, CHUNK * 2));
}

const score = (chunk: string) => TERMS.reduce((n, t) => n + (t.test(chunk) ? 1 : 0), 0);

/**
 * Fits the pages into the model's budget by keeping the most relevant passages,
 * not just the top of each page. Official pages get a head start.
 */
export function selectPassages(pages: Page[], maxChars: number, preferred: (url: string) => boolean): Page[] {
  const all = pages.flatMap((p, page) =>
    chunks(p.text).map((text, at) => ({ page, at, text, score: score(text) + (preferred(p.url) ? 3 : 0) })),
  );
  const byScore = [...all].sort((a, b) => b.score - a.score || a.at - b.at);
  // Every page gets its best passage first, then the rest compete.
  const best = pages.map((_, i) => byScore.find((c) => c.page === i)).filter((c) => !!c);
  const picked = new Set<(typeof all)[number]>();
  let used = 0;
  for (const c of [...best.sort((a, b) => b.score - a.score), ...byScore]) {
    if (picked.has(c) || used + c.text.length > maxChars) continue;
    picked.add(c);
    used += c.text.length;
  }
  return pages
    .map((p, i) => ({ ...p, text: all.filter((c) => c.page === i && picked.has(c)).map((c) => c.text).join("\n[...]\n") }))
    .filter((p) => p.text);
}
