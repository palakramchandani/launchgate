import type { Attempt, Guide } from "../../../src/schema.ts";
import { guideView } from "../../../src/view.ts";
import type { Who } from "../../../src/words.ts";
import { Wizard } from "./Wizard.tsx";

export function GuideView({ guide, attempt, who = "me" }: { guide: Guide; attempt: Attempt | null; who?: Who }) {
  const view = guideView(guide, attempt);
  // Without the provider's docs there is no verdict and no second-hand error report to show.
  if (!view.found)
    return (
      <>
        <div className="top"><b>Connect your app to {guide.app}</b><span><a className="navbtn" href="/">Search</a></span></div>
        <main>
          <div className="card">
            <a className="src" href="/">← Back to search</a>
            <h1>{guide.app}</h1>
            <h2 className="verdict">{view[who].plan.difficulty.label}</h2>
            <p className="mut">{view[who].plan.difficulty.reason} We will not guess at approval or timing.</p>
            <div className="row">
              <a className="btn pri" href={`/generate?app=${encodeURIComponent(guide.app)}`}>Try again</a>
            </div>
            <p className="small mut">Entering the company&apos;s website or developer documentation address helps.</p>
          </div>
        </main>
      </>
    );
  return <Wizard view={view} initialWho={who} />;
}
