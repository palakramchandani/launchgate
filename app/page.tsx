import apps from "../data/apps.json";
import reviewed from "../data/reviewed.json";
import { readAttempt } from "../src/deps.ts";
import { slugify } from "../src/generate.ts";
import { allGuides } from "../src/library.ts";
import { storeFromEnv } from "../src/store.ts";
import { answer, DEFAULT_SITUATION } from "../src/words.ts";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q = "" } = await searchParams;
  const want = q.trim().toLowerCase().slice(0, 100);
  const guides = (await allGuides(storeFromEnv())).sort((a, b) => a.app.localeCompare(b.app));
  const made = new Set(guides.map((g) => g.slug));
  const cards = await Promise.all(
    guides
      .filter((g) => g.app.toLowerCase().includes(want))
      .map(async (g) => ({ guide: g, tested: (await readAttempt(g.slug))?.liveCheckPassed })),
  );
  const missing = apps.filter((a) => !made.has(slugify(a)) && a.toLowerCase().includes(want));
  return (
    <main className="mx-auto max-w-3xl px-5 py-10">
      <h1 className="text-3xl font-bold">Launchgate</h1>
      <p className="mt-2 text-neutral-600">What stands between you and a live OAuth app: gates, approval and time, with sources.</p>
      <p className="mt-3">
        <a className="mr-4 text-blue-700 underline" href="/generate">Generate a guide for any app</a>
        <a className="text-blue-700 underline" href="/audit">What we tested and got wrong</a>
      </p>
      <form className="mt-4 flex gap-2">
        <input name="q" defaultValue={q} placeholder="Search apps" aria-label="Search apps" className="flex-1 rounded border border-neutral-300 px-3 py-2" />
        <button className="rounded border border-neutral-300 px-4 py-2">Search</button>
      </form>
      <ul className="mt-6 space-y-2">
        {cards.map(({ guide, tested }) => (
          <li key={guide.slug} className="rounded border border-neutral-300 p-3">
            <a className="font-semibold text-blue-700 underline" href={`/guides/${guide.slug}`}>{guide.app}</a>
            <span className="ml-2 text-sm text-neutral-500">{reviewed.includes(guide.slug as never) ? "Reviewed" : "Agent-generated"}{tested ? ", setup tested" : ""}</span>
            <p>{answer(guide, DEFAULT_SITUATION).title}</p>
            {!!answer(guide, DEFAULT_SITUATION).more.length && <p className="text-sm">More gates when {answer(guide, DEFAULT_SITUATION).more.join(" or ")}.</p>}
            <p className="text-sm text-neutral-500">For customers reading data. Last checked {guide.checkedOn}.</p>
          </li>
        ))}
      </ul>
      {!!missing.length && (
        <>
          <h2 className="mt-8 text-lg font-semibold">Not generated yet ({missing.length})</h2>
          <ul className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-3">
            {missing.map((a) => <li key={a}><a className="text-blue-700 underline" href={`/generate?app=${encodeURIComponent(a)}`}>{a}</a></li>)}
          </ul>
        </>
      )}
      {!cards.length && !missing.length && <p className="mt-6">No match. <a className="text-blue-700 underline" href={`/generate?app=${encodeURIComponent(q)}`}>Generate a guide for it</a>.</p>}
    </main>
  );
}
