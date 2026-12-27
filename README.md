# fi-electricity-price-mcp-app: Finland's electricity exchange price

Ask Claude, ChatGPT, Muse or another AI assistant when electricity is cheap in Finland. For example:

- When is electricity cheap today, and when is it dear?
- When should the dishwasher start, and what does waiting save?
- The car needs 30 kWh by seven in the morning, and charges with 11 kW. When?
- Every afternoon, tell me if tomorrow has a dear evening or hours below zero.

Suomeksi: kysy tekoälyavustajalta, milloin pörssisähkö on halpaa tai kallista tänään ja huomenna ja milloin astianpesukone, sauna tai auton lataus kannattaa käynnistää. Hinnat ovat sentteinä kilowattitunnilta, arvonlisävero mukana. Voit kysyä suomeksi. [Ohje suomeksi](#suomeksi). Epävirallinen: Volton, Nord Pool tai sähköyhtiöt eivät ole tehneet tätä.

> **Unofficial.** Volton, Nord Pool and the electricity companies didn't make, check or approve it.

## What it knows

The day-ahead exchange price for Finland, for each quarter hour: today, tomorrow once it's out, and the last 7 days. An answer looks like this (the numbers are invented, and the end is left out):

> Now, 18:15–18:30: 22.72 c/kWh with VAT. The hour from 18:00: 22.78.
> Today, Wednesday 10 February: average 8.91, lowest 1.25 (03:00–03:15 (over), 04:00–04:15 (over)), highest 22.97 (18:45–19:00).
> Cheap: 00:00–06:00 (over), 23:00–24:00, on average 2.30. Dear: 17:00–20:00, on average 20.27. The other hours: 6.46 to 15.25 (08:00–09:00 (over)).

- **The price is in cents per kWh with VAT**, 25.5 % since September 2024.
- **It isn't your whole bill.** Your seller's margin, transfer and electricity tax come on top.
- **With a fixed price, waiting saves nothing.** This is for contracts that follow the exchange price (pörssisähkö).
- **Some contracts are billed by the hour, others by the quarter.** An hour's price is the average of its four quarters. The cheapest time goes by the quarters, so for a contract billed by the hour the best start can differ.
- **Prices below zero are real.** They're shown without VAT, because then the seller charges nothing that VAT could be counted on. Some price sites add VAT there too, and show a little more below zero. Your seller's bill decides.
- **Tomorrow's prices usually come at about 14:00,** sometimes hours late, and are here by about 14:30. Until then the answer says that they aren't out yet, never that there are none.

## Two ways to run it

Both do the same, and are free.

| | [On Cloudflare](#on-cloudflare) | [On your own computer](#on-your-own-computer) |
| --- | --- | --- |
| Works with | any assistant, also on your phone and the web | assistants on that computer |
| Works while | always | the computer is on |
| You need | a Cloudflare and a GitHub account | [Node.js](https://nodejs.org) 22.19 or newer |

## On Cloudflare

You need a free [Cloudflare](https://dash.cloudflare.com/sign-up) account and a free [GitHub](https://github.com/signup) account. Cloudflare puts your own copy of this program on GitHub, and runs your server from it.

It hasn't been tried on Cloudflare yet.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/chenhunghan/fi-electricity-price-mcp-app)

1. Press **Deploy to Cloudflare**, log in, and connect GitHub when it asks. Tick **Create private Git repository**.
2. Enter **OWNER_PIN**: a new PIN that only you know, at least 4 characters. Leave everything else as it is, and press **Deploy**.
3. Open your server's address, `https://fi-electricity-price.<you>.workers.dev`. It shows how to add it to your assistant.
4. On the same page, open **Settings**, then **Updates**, and follow the steps.

Never type your PIN into a chat: your server asks for it on its own page.

### Updates

Your copy looks for a new version every day, and Cloudflare then updates your server. Your PIN and assistants stay. To update at once: your copy on GitHub, then *Actions* → **Update fi-electricity-price-mcp-app** → *Run workflow*.

Whoever controls this repository can then change what your server does. Turn updates on only if you trust that. Without them your server stays as it is, also when the VAT changes, or when the source does and it stops working.

### Removing it

1. In Cloudflare, open the Worker's **Bindings**, and note the name of the KV namespace behind `OAUTH_KV`. It holds which assistants are connected.
2. Delete the Worker, and then that namespace, under **Storage & databases → KV**: it isn't deleted with the Worker.
3. Delete your copy on GitHub.

## On your own computer

For assistants that run on that computer, such as Claude Code and Claude Desktop. It isn't on npm, so you build it yourself, with [Git](https://git-scm.com) and Node.js:

```sh
git clone https://github.com/chenhunghan/fi-electricity-price-mcp-app.git
cd fi-electricity-price-mcp-app
npm ci && npm run build:local
```

For Claude Code, then run this in the same folder:

```sh
claude mcp add --scope user electricity -- node "$PWD/dist/index.js"
```

For another assistant, add a local (stdio) MCP server there, with the command `node` and the full path of `dist/index.js`.

**To update,** run `git pull && npm ci && npm run build:local` in the folder, and restart your assistant.

**To delete it,** run `node dist/index.js reset` in the folder, which deletes what it kept. Then remove the server from your assistant, and delete the folder.

## A server for everybody

The code also has a public server, which anyone can use without a PIN. Your own copy isn't one, and no setting makes it one. What's different there: there's nothing to sign in to and nothing to set, and everybody shares its limits. Its answers are the same as your own server's. It doesn't keep who asks or what: [SECURITY.md](SECURITY.md#the-public-server).

How to run one is in [wrangler.public.jsonc](wrangler.public.jsonc).

## Suomeksi

Palvelin kertoo Suomen pörssisähkön hinnan vartin tarkkuudella: tänään, huomenna, kun hinnat on julkaistu, ja seitsemän viime päivän ajalta. Lisäksi se etsii halvimman ajan esimerkiksi pyykinpesulle tai auton lataukselle ja laskee, paljonko odottaminen säästää.

- **Hinnat ovat sentteinä kilowattitunnilta, ja niissä on mukana 25,5 prosentin arvonlisävero.** Päälle tulevat myyjän marginaali, sähkönsiirto ja sähkövero. Jos sähkösi on kiinteähintaista, odottaminen ei säästä mitään.
- **Miinushinta näytetään ilman arvonlisäveroa.** Jotkin hintasivustot lisäävät veron siihenkin. Lopullisen hinnan näet laskustasi.
- **Huomisen hinnat julkaistaan yleensä noin kello 14,** ja täällä ne ovat noin kello 14.30.
- Hinnat ovat Voltonin avoimesta aineistosta (CC BY 4.0). Ei ole varmaa, saako niitä jakaa vapaasti eteenpäin.

**Käyttöönotto Cloudflaressa** onnistuu puhelimellakin ja on ilmaista. Tarvitset Cloudflare- ja GitHub-tilin.

1. Paina [Deploy to Cloudflare](https://deploy.workers.cloudflare.com/?url=https://github.com/chenhunghan/fi-electricity-price-mcp-app), kirjaudu sisään ja yhdistä GitHub. Valitse **Create private Git repository**.
2. Keksi uusi PIN-koodi, vähintään 4 merkkiä, ja kirjoita se kohtaan **OWNER_PIN**. Jätä muut kohdat ennalleen ja paina **Deploy**.
3. Avaa palvelimesi osoite, `https://fi-electricity-price.<sinä>.workers.dev`. Sivu neuvoo suomeksi, miten yhdistät avustajasi.
4. Avaa samalta sivulta **Asetukset** ja **Päivitykset**, ja ota päivitykset käyttöön.

Älä koskaan kirjoita PIN-koodia keskusteluun. Palvelin kysyy sitä vain omalla sivullaan.

## Who learns what

- **Volton learns only that somebody wants the prices:** everybody gets the same file. It never learns what you asked.
- **What you ask isn't kept:** not your hours, not your devices, not when. Only the prices are, and there's no log.
- **The server does nothing by itself.** It asks only when your assistant does, and that can be a routine you've set up.
- **The company behind your assistant sees everything** you ask and the answers.

Details: [SECURITY.md](SECURITY.md).

## When something is wrong

- **"Aren't out yet"** or **"are late"**: the exchange or the feed doesn't have tomorrow's prices yet. Ask again after the time that the answer names.
- **"Aren't known"**: the feed couldn't be read, or has stopped. Yesterday's prices are never given as today's.
- **"NOT ALL"**: the feed has no price for some quarters. The rest is there. The answer says when to ask again.
- **"Among the prices known until"**: later prices aren't out yet, and could be cheaper.
- **The price isn't the one on your bill**: see [what it knows](#what-it-knows). Prices are rounded to hundredths of a cent, and savings are estimates.
- **You forgot your PIN**: in Cloudflare, open your Worker, then *Settings* → *Variables and Secrets*, and change `OWNER_PIN`.

## Development

```sh
npm ci
npx playwright install chromium
npm run check && npm run lint && npm test
npm run dev                    # the Worker on this computer; put OWNER_PIN in .dev.vars first
```

The tests never reach the real feed: [test/emulator](test/emulator) imitates it, with invented prices. [AGENTS.md](AGENTS.md) says how the program is built, and [docs/sources.md](docs/sources.md) what was seen of the feed, and how VAT is counted.

## Licence

The program: [MIT](LICENSE).

The prices: from [Volton Technology OÜ](https://public-data.volton.energy), which gives them as CC BY 4.0 and says that they're based on Elering, the Baltic Transparency Dashboard and ENTSO-E. Each answer names it. VAT and averages were added here. The prices are made at the exchange, and whether everybody may pass them on isn't settled: ask Nord Pool before you sell them on.

The program asks when an assistant does, a few requests a day, and says who it is. Whether you want to use it is your decision.
