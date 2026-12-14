// Turns a documentation page into text that keeps what a text extractor tends to drop:
// addresses, table cells and code samples.
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "-", mdash: "-", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”" };
const decode = (s: string) =>
  s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (all, e: string) => {
    if (e[0] !== "#") return ENTITIES[e.toLowerCase()] ?? all;
    const code = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return code > 0 && code < 0x10ffff ? String.fromCodePoint(code) : all;
  });

export function htmlToText(html: string) {
  const main = html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|svg|noscript|head|nav)\b[\s\S]*?<\/\1>/gi, " ")
    // Code keeps its own line breaks; syntax colouring spans carry no meaning.
    .replace(/<\/?span\b[^>]*>/gi, "");
  return decode(
    main
      .replace(/<a\b[^>]*href="(https?:\/\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href, label) => (label.includes(href) ? label : `${label} (${href})`))
      .replace(/<\/(td|th)>/gi, " | ")
      .replace(/<(br|\/tr|\/p|\/li|\/h[1-6]|\/pre|\/div|\/table|\/ul|\/ol)\b[^>]*>/gi, "\n")
      .replace(/<li\b[^>]*>/gi, "- ")
      .replace(/<\/?[a-z][^>]*>/gi, ""),
  )
    .split("\n")
    .map((l) => l.replace(/[ \t ]+/g, " ").trim())
    .filter((l) => l && l !== "|")
    .join("\n")
    .slice(0, 40_000);
}
