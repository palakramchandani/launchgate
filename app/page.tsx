import apps from "../data/apps.json";
import { readAttempt } from "../src/deps.ts";
import { hasDocs } from "../src/discover.ts";
import { slugify } from "../src/generate.ts";
import { allGuides } from "../src/library.ts";
import { storeFromEnv } from "../src/store.ts";
import { Search } from "./ui/Search.tsx";

export const dynamic = "force-dynamic";

export default async function Page() {
  // A guide without the provider's docs is not offered as a saved one.
  const guides = (await allGuides(storeFromEnv())).filter(hasDocs).sort((a, b) => a.app.localeCompare(b.app));
  const saved = await Promise.all(
    guides.map(async (g) => ({ slug: g.slug, app: g.app, logo: g.composio.toolkit ?? g.slug, tested: !!(await readAttempt(g.slug))?.liveCheckPassed })),
  );
  const made = new Set(guides.map((g) => g.slug));
  return (
    <>
      <div className="top"><b>OAuth setup guides</b><span><a className="navbtn" href="/audit">What we tested and got wrong</a></span></div>
      <main>
        <div className="card">
          <h1 className="center">Which app do you want to connect?</h1>
          <p className="mut center">Get the setup steps, and a prompt for your coding agent.</p>
          <Search saved={saved} more={apps.filter((a) => !made.has(slugify(a)))} />
        </div>
      </main>
    </>
  );
}
