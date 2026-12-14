# Launchgate

What stands between a developer and a live OAuth app: how hard it is, how long it takes, what is required, and what a coding agent can do.

Live: https://launchgate-tau.vercel.app · Audit: https://launchgate-tau.vercel.app/audit · Source: https://github.com/palakramchandani/launchgate

## Scope, and why

Creating an OAuth client takes minutes. Being allowed to serve other people can take weeks, and the blocker (a review, a verified domain, an install cap) is usually found late. Composio already publishes how to copy a client ID ([example](https://composio.dev/auth/github)), so this covers gates, approval, time and proof.

Each guide answers, separately for your own use and for customers:

- **A plain headline**, such as "You can start right away". That one is only ever said about your own use, where no gate was found and either a step is confirmed by the provider's docs or our real test passed.
- **Steps and time:** one list marked for you or your agent, with an estimated total; each step screen shows its own range.
- **Approval wait:** the provider's published figure with its source, or "Not published" when a review was found.
- **Requirements**, each linked to its source or marked unconfirmed, and any setup stage the docs did not give us.
- **Who does what**, with a prompt for your coding agent.

These are worked out in code from the saved guide. Changing the audience calls no model.

## How agents are used, and where a person took over

- **Writing a guide:** an agent searches, reads official pages and drafts. Code checks that each quote is on the page, and a second model pass checks that it supports the claim. Code reads endpoints and expiry times itself.
- **Building the integration:** the guide gives your coding agent a prompt, and tells it which steps to stop at.
- **A person, in the three real tests:** signed in, created the app, accepted terms, copied the secret into `.env` and approved the consent screen. For Gmail also created the Cloud project, enabled the API, filled in the consent screen and added a test user.
- **A person, on quality:** where search and the model missed important facts (Slack, HubSpot, Gmail, GitHub), official pages and statements were picked by hand (`src/pinned.ts`). Those guides say so.
- **AI pre-check of 30 claims:** 26 supported, 3 overstated, 1 not found. Claims checked by a person: **0 of 30**.

## Learned and corrected

The full list is in `data/audit.json` and on the audit page.

1. **A general sentence is not an answer.** "Publisher verification applies to Marketplace apps only" was read as "no review needed" (GitHub), and "agents cost nothing" as "no payment" (Linear). Neither settles a gate now.
2. **A real quote can be stretched.** HubSpot's 25-install cap is for marketplace-distribution apps only, and Slack's 1 request a minute is for two history methods on new commercial installs outside the Marketplace.
3. **Search misses what matters.** Gmail's yearly security assessment and HubSpot's install cap were absent until their pages were added.
4. **A time needs a duration.** "Can be installed immediately" and similar guesses now show as "Not published", with the question to ask.

## Tested and not tested

GitHub, Notion and Gmail each completed sign-in, token exchange, a real API call and one refresh on the developer's own account. No other app was attempted. **No provider approval was tested:** nothing was submitted for review, verification or listing.

## Limitations

- **Time figures are our estimates**, a fixed range per type of step, not measurements or provider figures. A guide missing a setup stage shows no total; each step screen still has its own range.
- **Missing setup stages** in the committed guides:
  - Outlook: keys, redirect URL, sign-in code, test call
  - Calendly: keys, redirect URL, test call
  - Slack: register, test call
  - HubSpot, Notion: test call
- **Unconfirmed steps** (no checked official quote):
  - All steps: HubSpot, Typeform
  - Some steps: Asana (API call), Calendly (sandbox app), Gmail (consent screen), Notion (create integration), Outlook (register app; permissions is not from the provider)
- **Generated guides** vary between runs, are weaker when free model quotas run out, and are not listed above. Generation is limited to 15 per visitor and 60 a day.
- **Quote matching does not remove errors**, and "Not published" means not found in the pages read.
- **Policies change.** Each guide shows the date it was checked.

## Future scope

- A full gate check: payment, sales call, ID check, CAPTCHA and domain verification, each settled or ruled out with evidence.
- Filling the incomplete guides.
- A person checking the claims; none has been checked yet.

## Run it

    npm install
    cp .env.example .env        # add your keys
    npm run dev
    npm test && npm run typecheck

For generation, create a Supabase project and run `supabase/schema.sql`. Deploy with `npx vercel --prod`. `npm run attempt -- github` (or `notion`, `gmail`) repeats a setup test and never prints a secret or token. No credentials are in this repository.

## Credit

The idea of checking for gates and of a clean handoff from agent to human comes from Composio's [Ops Solver write-up](https://x.com/TridhatriV/status/2130102775430426705).
