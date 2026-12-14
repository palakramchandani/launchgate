# Launchgate (working name)

Tells a developer what stands between them and a live OAuth app for a given provider.

## Run
    npm install
    cp .env.example .env      # add your keys
    npm run guide -- "Calendly"
    npm test

## How evidence works
- **tested**: recorded by hand in `data/attempts/<slug>.json` after a real setup attempt.
- **sourced**: the quote is on a provider page (checked in code) and a second model pass agrees it supports the claim.
- **community**: same, from a page that is not the provider's.
- **unverified**: everything else. A gate stays "unknown" unless the provider's own words settle it.

## Limits
- A matching quote and a second model pass reduce errors; they do not remove them.
- "Official domain" is a best guess for apps typed by name.
- The agent reads pages and writes guidance. It does not submit anything to providers.
- One real run so far (Calendly). Gemini's free tier allows about 20 requests a day per Flash model, so backups are often used.
