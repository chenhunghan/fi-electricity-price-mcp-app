# Security

What this program protects, and what it can't, on [your own computer](#on-your-own-computer) and [on Cloudflare](#on-cloudflare).

## Reporting a problem

Use **Report a vulnerability** on this repository's *Security* tab, not a public issue. Say what you found, how to repeat it, and the version. Never include a PIN.

Problems at Cloudflare, GitHub, an assistant or Volton belong with them.

## What you ask about

When somebody charges a car or runs a sauna says when they're at home. So:

- **Nothing of a question is kept or sent on:** no hours, no times, no power, no day. There's no log and no telemetry.
- **Everybody gets the same prices,** so what's kept and what's asked of Volton say nothing about who asked for what.
- **Your assistant keeps what it was told,** in its chat history and by its company's rules. This program has no say in that.

## Who learns what

Volton (`public-data.volton.energy`) learns that somebody wants the prices. It also sees this program's name and version, and where the request comes from: your own internet address from your computer, or one of Cloudflare's, in Finland as far as Cloudflare keeps to it. Cloudflare adds a header, `CF-Worker`, with the domain your server is on, such as `<you>.workers.dev`. That name is one you chose, so don't choose your own name if you mind.

It only reads, and only when an assistant asks, which can be in a routine. On a usual day that's three requests at most: the first one of the day, one from 13:45 on, and one when the feed has tomorrow's prices. While something is missing that could be there, it asks once in ten minutes at most, and not before the feed can be a new one. It never asks more than 10 times an hour. A request that was on its way when Cloudflare ended that part of your server is sent once more. After a failure Volton is left alone for 2 minutes, and for 10 when it fails again within an hour. After 403 or 429 it's an hour or 15 minutes, or as long as it asks, up to a day.

## What's kept

| What | Until |
| --- | --- |
| The prices of the last 7 days up to the newest | 30 days after they were read. They're only ever told as those of their own day |
| How often Volton was asked, and until when it's left alone | A day at most |
| On Cloudflare: wrong PINs and new connections, with the internet address they came from, and which assistants you disconnected | A day, and 61 days for the last |

What has ended isn't used any more. It's deleted when something new is written, so on a server that nobody asks anything it stays longer. On Cloudflare, whoever can sign in to that account can still restore what was deleted for up to 30 days. That's Cloudflare's own backup, and this program can't shorten it.

## On your own computer

Everything is in `~/.fi-electricity-price-mcp-app` (another folder with `FI_ELECTRICITY_PRICE_MCP_APP_DIR`), mode 700, files mode 600: `data.sqlite`, and an empty `fetch.lock`. Nothing in it is encrypted.

The program has no address of its own: only the assistant that started it can talk to it.

## On Cloudflare

**Who gets in.** Your PIN is asked for before an assistant is connected, and before the settings. After 5 wrong ones an address waits 15 minutes. After 50 in a day, from anywhere, no PIN works until some have aged out or you change it; connected assistants go on. A short PIN is only as good as these limits: somebody who keeps trying for weeks can find one of four digits. What they'd get is the same prices that everybody can read, and the list of your assistants, which they could disconnect. After the PIN, the settings stay open in that browser for 15 minutes, or until you close them.

**Where it's kept.** In a Durable Object inside the EU. The requests leave from another part of your server, which Cloudflare runs in Finland. They and the answers pass through it and aren't kept there. The list of connected assistants is in Cloudflare KV, which is worldwide and holds nothing about you.

- Everything in it is encrypted (AES-256-GCM) with a key that the server makes and keeps in the same Cloudflare account. So this protects against a copy of the storage, not against someone in your account. The names of what's kept aren't encrypted, and one of them holds the internet address of whoever typed a wrong PIN or wanted to add an app.
- Whoever can sign in to your Cloudflare account, or change your copy on GitHub, can change what your server does, and so see what you ask from then on. Use two-factor sign-in on both.
- Cloudflare's logs are off for this Worker, and it writes nothing to them.

**Updates.** With the update workflow, your server takes each new release of this repository. Whoever controls the repository can change what your server does.

## What the feed can do

Only its numbers and times are read, and none of its text is passed on. A feed with another unit, or another length than a quarter hour, isn't used at all. If its prices were wrong, the answers would be too: nothing here can check them.
