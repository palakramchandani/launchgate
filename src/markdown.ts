import type { Claim, Guide } from "./schema.ts";
import { host } from "./verify.ts";
import type { Situation } from "./verdict.ts";
import { answer, DATA, GATE_NAMES, WHO } from "./words.ts";

// Text from models and web pages is escaped so it cannot add links, headings or HTML.
const plain = (s: string) => s.replace(/\s+/g, " ").replace(/[\\`*_[\]<>#|]/g, "\\$&");
const link = (url: string) => (host(url) ? ` ([source](${new URL(url).href.replace(/\(/g, "%28").replace(/\)/g, "%29")}))` : "");

const line = (c: Claim) => `[${c.label}] ${plain(c.text)}${c.label !== "unverified" && c.evidence ? link(c.evidence.url) : ""}${c.ask ? ` ${plain(c.ask)}` : ""}`;

export function toMarkdown(guide: Guide, s: Situation): string {
  const a = answer(guide, s);
  return [
    `# ${plain(guide.app)}: connecting your app`,
    `Checked ${guide.checkedOn}. For ${WHO[s.audience]}, ${DATA[s.access]}.`,
    `**${a.title}.** Gates: ${a.gates.join(", ") || "none found"}. Not settled: ${a.open.join(", ") || "nothing"}.`,
    ...(a.more.length ? [`More gates apply when ${a.more.join(" or ")}.`] : []),
    "## Time",
    `- First connection: ${line(guide.timeToFirstConnection)}`,
    `- Production: ${line(guide.timeToProduction)}`,
    ...(guide.gates.some((g) => g.status === "found") ? ["## Warnings", ...guide.gates.filter((g) => g.status === "found").map((g) => `- ${GATE_NAMES[g.kind]}: ${line(g.claim)}`)] : []),
    "## Steps",
    ...guide.steps.map((st, i) => `${i + 1}. **${plain(st.title)}** (${st.actor === "human" ? "you" : "agent"}): ${line(st)} Done when: ${plain(st.doneWhen)}`),
    ...(guide.gotchas.length ? ["## Watch out for", ...guide.gotchas.map((c) => `- ${line(c)}`)] : []),
    ...(guide.blockers.length ? ["## If you get blocked", ...guide.blockers.map((b) => `- **${plain(b.problem)}**: ${line(b.whatToDo)}`)] : []),
  ].join("\n");
}
