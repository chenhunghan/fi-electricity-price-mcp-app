# Instructions for agents

An MCP server that says what electricity costs on the exchange in Finland, and when to use it. It runs on the person's own computer, or in their own Cloudflare account, with the same tools and answers. It only reads. Keep it small. Ask the maintainer before changing a rule.

## Never

- Let a price that isn't known look like one: never 0, never "none", never another day's. "Not out yet", "late" and "not known" are three answers, and each says when to ask again.
- Say that a time is the cheapest, or that waiting doesn't pay, without saying in the same sentence when only a part of the time could be looked at. Later prices can be cheaper.
- Give yesterday's prices as today's, whatever the feed does.
- Say a price without its unit. All prices are in cents per kWh with VAT, but the feed has €/MWh without it.
- Put a VAT rate anywhere but in the table in `src/vat.ts`, which has its source. VAT isn't added to a price below zero: `docs/sources.md` says why.
- Count hours or quarters of a day by hand: in Finland one day a year has 92 quarters and one has 100, and an hour comes twice. Everything goes through `src/when.ts`.
- Let two numbers of an answer contradict each other. What's compared is what's shown.
- Keep, send or log anything that somebody asked: not the hours, not the power, not the day.
- Contact the real feed from a test. While developing, fetch it once, keep it outside the project and work from that.
- Pass for a browser, send a cookie, or ask more often than `src/data/volton.ts` lets. A refusal is respected.
- Forbid an assistant to use the tools by itself, in a routine or in a summary. They're told to be proactive. The server itself has no schedule and no background work.
- Tell anyone to run `npx fi-electricity-price-mcp-app`: the name on npm isn't ours.

## How it's built

Shared by both versions:

- `src/when.ts`: days and times in Finland. `src/vat.ts`: from €/MWh to cents per kWh with VAT. `src/prices.ts`: averages, the cheapest time, the cheap and the dear part of a day, against the median: a few very dear hours don't make the others cheap. All of them are pure functions, and a price that isn't known is missing in the map.
- `src/data/volton.ts`: the feed: what's understood of it, and when it's read again: only when something newer could be in it. The feed's day is the market's, an hour later than Finland's, so the first hour of a day is there a day early: `isOut()` says whether a day is.
- `src/data/gate.ts`: the only way to the feed: the limit of an hour, and the pause after a failure. `send.ts` sends.
- `src/asked.ts`: what an assistant may write for a day, a time and an amount. `src/answers.ts`: what the tools say. `src/server.ts`: the tools and the instructions for assistants.
- `src/kept.ts`: what's remembered: values by name, each until its time, in SQLite. Synchronous, so nothing comes between reading and writing.

On a computer, `src/local`: `index.ts` is the command, one process for each assistant. They share a folder (`files.ts`), and a lock lets one process at a time ask the feed.

On Cloudflare, `src/worker`:

- `index.ts`: OAuth, limits, and which page. It passes an assistant's request on to one Durable Object, `object.ts`, which does everything else.
- `relay.ts`: where requests to the feed leave from: the Worker's `fetch` handler, which `placement` runs in Finland. It doesn't apply to Durable Objects, so the object decides what's asked and when, has the handler send it, and reads the answer itself: the handler has little computing time. Every call that may ask the feed goes through `visit()`. Packed answers go on packed, and the object unpacks them. It may send a request again after the handler was lost: they only read. A change of anything would need another way. It's not a way around a refusal.
- `vault.ts`: wrong PINs and disconnected assistants. `keys.ts`: sealing and signing.
- `words.ts`: every text on the pages, in English and Finnish.
- `wrangler.jsonc`: people's copies get resource ids written into it. Never rename a binding, the class or the objects "owner" and "keyring", and only add migrations.
- `docs/update-fi-electricity-price-mcp-app.yml` is the update workflow for people's copies, which don't get `.github/`. The one in `.github/workflows` is the same file. A copy's workflow can't update itself, so its logic is in `scripts/merge-wrangler.mjs`.
- No script named `build`: Cloudflare would run it before each deploy.
- `durable.ts` and `address.ts`: the little that both Workers need.

For everybody, `src/public`: a second Worker, without a sign-in and with the same tools. Nobody's own copy has or needs it.

- It's a Worker, a class and an object of its own (`wrangler.public.jsonc`, with how to deploy it), and never a setting of a person's own server: one mistake would open that. `test/worker/public/apart.test.ts` keeps them apart. The domain and the list that it's in stay out of this repository.
- `public.json` (and `public.schema.json`) says what it is, in English and Finnish. The page, the server card and whoever lists the server take their texts from there.
- `own.ts` has all that's only this project's: the limits' numbers, the source, and what the page says about what's kept. The other files, and their tests but `electricity.test.ts`, name no source, tool or town, so that another project can take them unchanged. Keep it so.
- `index.ts` refuses what isn't JSON, and a list of several questions, before the object hears of it.
- `limits.ts`: requests of a minute from one address, and of an hour from all, only in memory. One address gets half of what the others have left of the hour (`untilShare`). Never write an address to the storage, also not hashed, nor a row for a request: the free plan counts them.
- `sharing.ts` can give each caller a share of a source, and note one of 64 groups for it. Nothing here uses that: the feed is `alike`, the same for everybody, and one reading serves all. It only makes the callers wait in turn.
- What `noted` in `pages.ts`, `KEPT` in `own.ts` and `SECURITY.md` say about who's remembered, what's kept, and for how long, must stay exactly true. `noted` is only for what's true of every public server.

## When VAT changes

Add a row to `RATES` in `src/vat.ts` with the day it begins, change the texts that name it (the README; its tests say which), and release it before that day: people's servers take a new release once a day.

## Work

- `npm run check`, `npm run lint`, `npm test`, `npm run build:local`, `npm run build:check` (both Workers' bundles and their size). `npx playwright install chromium` once.
- `PAGES_OUT=file` saves the pages that the tests see.
- Two tools. Whatever a tool says must be the same in both versions: `test/worker/assistants.test.ts` asks both.
- Answers are about 1,000 characters, and what matters comes first. By the quarter hour only when it's asked.
- The cheapest time is checked against a slow and simple way of counting on thousands of made-up days (`test/prices.test.ts`).
- Tests stay on this computer (`test/support/offline.mjs` for Node.js, `--host-resolver-rules` for the browser), and wait for a result, not for a time.
- Each rule has a test that fails without it.
- Pages: one question, few words, English and Finnish, WCAG 2.2 AA.
- A pressed button says that its answer is on its way (`BUSY_SCRIPT` in `src/worker/html.ts`, on every page with a form). Every form must work without the script.
- Exact versions in package.json, the newest MCP SDK, few packages.
- `server.json` is the entry in the official MCP registry. The job `registry` in the release workflow sends it at each release (GitHub's sign-in, no token). It leads only to the README, and an entry can't be erased.
- Comments only for a why that isn't obvious. Conventional commits: release-please makes the releases from them. A change to only the public server is `fix(public)` or `feat(public)`, so that it's released and whoever runs one can deploy it. People's own copies then get an update that changes nothing for them. `chore`, `refactor`, `test` and `docs` make no release.
