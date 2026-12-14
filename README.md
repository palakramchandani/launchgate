# Launchgate

Tells a developer what stands between them and a live OAuth app for a given provider: the gates, the approval, the time, and the evidence for each.

Live: https://launchgate-tau.vercel.app · Audit: https://launchgate-tau.vercel.app/audit · Source: https://github.com/palakramchandani/launchgate

## The problem

Creating an OAuth client takes minutes. Getting it allowed to serve other people can take weeks, and the thing that blocks you is usually found late: a review, a verified domain, a security assessment, a cap on unlisted apps. Composio already publishes how to copy a client ID ([example](https://composio.dev/auth/github)), so this project does not. It covers gates, approval, time and proof.

## What it does

- **Guide per app.** Answer first: who will use it and what it will read, then gates, time, steps marked for you or for an agent, warnings, and what to do when blocked. Changing the situation is computed in code, with no model call.
- **Live generation.** Enter any app name or website. An agent finds the official pages, reads them, writes a guide and shows each step as it works. The result has its own address.
- **Audit.** What was tested for real, what the agent got wrong, and what no person has checked.
- **Library.** 100 app names; guides exist for a small, varied set, and the rest generate on request.

## Key decisions, and why

| Decision | Why |
|---|---|
| Login and token addresses, fields and expiry times are read by code | From the page's own HTML, including tables and code samples. These steps are quotes, not model summaries, and are not checked by a second model |
| The model never labels its own claims | A claim is "sourced" only if its quote is on an official page (checked in code) and a second model pass agrees the quote supports it |
| A gate stays "unknown" unless the provider settles it | Silence is not evidence that there is no gate. Ruling one out needs words that deny it |
| A time needs a duration in the quote | Otherwise it shows "Not published" and the question to ask the provider |
| Forums, issue trackers and shared documents are not the provider's word | Anyone can post on them, even on the provider's domain |
| A marketplace listing is optional | It is a gate only when an official page restricts unlisted apps or requires it for people outside your organisation |
| "Tested" comes only from a recorded real attempt | A pass requires a real API call with the new credentials |
| No official sign-in page, no verdict | Second-hand pages are not a basis for saying what a provider requires |
| Flag sign-ins that are not OAuth 2.0 | Ordinary OAuth libraries will not work with them |
| Composio matches must be exact | A close name is reported, never guessed |
| Live checks are read-only | Plain GET to public HTTPS pages on official domains; private addresses refused; no cookies, keys or form posts |

## Tested, sourced, unverified

- **Tested:** GitHub, Notion and Gmail. Each completed sign-in, a token exchange, a real API call and one token refresh, using the developer's own account.
- **Not attempted:** every other app.
- **No provider approval was tested.** Nothing was submitted for review, verification or listing.
- **Sourced:** shown as a link next to the statement. Everything else is marked "Unconfirmed" or "Not from the provider".
- **Hand-chosen:** for Slack, HubSpot, Gmail and GitHub, search and the model missed important facts, so some official pages and statements were picked by hand (`src/pinned.ts`). They pass the same checks, and those guides say so. Other apps get no such help.
- **Hand-checked:** `data/checks.json` lists 30 sourced claims for a person to compare with their quotes. Record a result there; the audit page counts them.

## Limitations

- **Free model quotas are small.** The better Gemini models allow about 20 requests a day each. After that a smaller model, or a Groq backup that reads less of each page, writes the guides, and they are noticeably weaker. The same app can come out differently from one run to the next.
- **Generation is limited** to 5 per visitor and 60 in total per day on the live site, and takes one to four minutes.
- **Quote matching reduces errors but does not remove them.** A real quote can still be misread. The audit page lists cases found so far.
- **Retrieval misses things.** "Not published" means not found in the pages read, not that the provider never says it.
- **Docs on third-party hosts** (for example `name.readme.io`) are labelled as not from the provider.
- **"Official domain" is a best guess** for apps typed by name.
- **Policies change.** Each guide shows the date it was checked.

## What next

- Check the 30 claims by hand and fix what fails.
- A second source of model quota, so quality does not drop during the day.
- Re-check saved guides on a schedule and show what changed.
- Test a real review submission with a provider, which is the part nobody here has done.

## Run it

    npm install
    cp .env.example .env        # add your keys
    npm run dev                 # web app
    npm run guide -- "Calendly" # one guide from the command line
    npm test && npm run typecheck

- **Database:** create a free Supabase project and run `supabase/schema.sql` in its SQL editor. Without it, committed guides still show, but generation is off.
- **Deploy:** `npx vercel --prod`, with the variables from `.env.example` set in the Vercel project.
- **Setup attempt:** `npm run attempt -- github` (also `notion`, `gmail`), with that app's client ID and secret in `.env` and `http://localhost:3000/callback` registered. It never prints or saves a secret or token.

All keys are read on the server only. No credentials are in this repository.

## Credit

The idea of checking for gates and of a clean handoff from agent to human comes from Composio's [Ops Solver write-up](https://x.com/TridhatriV/status/2130102775430426705). Its numbers are about test accounts, not production approval.
