# The source

What was seen on 27 December 2026, with a handful of plain requests by hand.

## Volton's feed

`https://public-data.volton.energy/v1/day-ahead-spot-fi/latest.json`, [documented](https://public-data.volton.energy/day-ahead-spot-fi/), without a key.

- JSON of about 50 KB: `schema_version`, `generated_at`, `meta` with `unit` ("EUR/MWh"), `resolution_minutes` (15), the source and the licence, and `rows` of `mtu_start` (the quarter's start in UTC) and `price_eur_mwh`, without VAT. By its description a price can be `null`.
- It had 868 rows: from Finland's midnight seven days before to the end of what's published.
- **The market's day is that of Central Europe,** an hour later than Finland's. So a Finnish day's first hour comes out with the day before. When the feed has 00:00 to 01:00 of a day, that day isn't out.
- `generated_at` was 16:26:28 UTC, and an hour later 17:25:45. Its page says that it's made anew each hour. So nothing newer is looked for until an hour after that.
- `ETag` works: with `If-None-Match` the same feed is a 304, also packed.
- 0 is a real price: nine quarters of 27 December had it. None was below zero in what was seen, but Finland has such days.
- An archive by day goes back to 2010. It isn't used.
- Fair use by its page is about 10 requests a second. This asks a few times a day.

## When tomorrow comes

The exchange publishes the next day at about 14:00 in Finland, a little before or after, and hours later when something goes wrong. With a feed that's made at about 26 minutes past each hour, a usual day's prices are there by about 14:30. That's what the answers say. The rhythm was seen twice, on one evening. That the feed of about 14:26 has tomorrow's prices wasn't seen.

It's looked for from 13:45 on.

## VAT

- The rate: [Verohallinto, Arvonlisäverovelvollisen opas](https://www.vero.fi/syventavat-vero-ohjeet/ohje-hakusivu/335806/arvonlis%C3%A4verovelvollisen-opas/), given on 1 January 2026, part 5.1: "Yleistä 25,5 prosentin verokantaa on sovellettu 1.9.2024 alkaen." Electricity has the general rate. No change was found for 2027.
- It's added to each quarter, and averages are of the quarters with VAT.
- **Below zero none is added.** By part 9.1 of the same guide, VAT is counted on what the seller charges the buyer. The tax office's pages that were read say nothing of its own about electricity below zero. Price sites differ: porssisahkonhinta.net and porssivartti.fi add none, oikeasahkonhinta.fi does. Sellers can differ too: some take a price below zero off their margin before they count VAT.

## Licence

The feed says CC BY 4.0, and asks for the words "Source: Volton Technology (public-data.volton.energy), based on Elering / Baltic Transparency Dashboard / ENTSO-E public data." and on its page for its name, address and licence. The answers give all of it in one line.

The prices are made at the exchange. Whether Nord Pool or ENTSO-E would let everybody pass them on isn't settled by Volton's licence.
