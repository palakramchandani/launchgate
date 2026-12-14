# Launchgate (working name)

Tells a developer what stands between them and a live OAuth app for a given provider.

## Run
    npm install
    cp .env.example .env      # add your keys
    npm run guide -- "Calendly"
    npm test

    npm run dev               # guide pages at /guides/github
    npm run attempt -- github # one real setup attempt, needs that app's client ID and secret in .env

## How evidence works
- **tested**: recorded by hand in `data/attempts/<slug>.json` after a real setup attempt.
- **sourced**: the quote is on a provider page (checked in code) and a second model pass agrees it supports the claim.
- **community**: same, from a page that is not the provider's.
- **unverified**: everything else. A gate stays "unknown" unless the provider's own words settle it.
- Forums, issue trackers and shared documents count as community, even on the provider's domain.
- A gate quote must name the thing it gates, and ruling a gate out needs words that deny it.
- A time whose quote has no duration is shown as not published, with a question to ask the provider.
- Marketplace listing is an optional milestone unless an official page restricts unlisted apps.
- Some official pages and the facts on them are chosen by hand (`src/pinned.ts`). They pass the same quote and checker tests.

## Audit
`data/audit.json` records claims found to be wrong and what changed. None has been hand-checked by a second person yet.

## Limits
- A matching quote and a second model pass reduce errors; they do not remove them.
- "Official domain" is a best guess for apps typed by name.
- The agent reads pages and writes guidance. It does not submit anything to providers.
- Seven apps run so far. Which model writes a guide depends on free quota, and results vary between runs. Gemini's free tier allows about 20 requests a day per Flash model, so backups are often used.
