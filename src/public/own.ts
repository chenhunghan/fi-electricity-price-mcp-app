/**
 * All that's only this project's in its public server, beside public.json. The
 * other files in this folder name no source, tool or town, and are the same in
 * every project that has them.
 */
import { Answers } from "../answers.ts";
import type { Gate } from "../data/gate.ts";
import { HOST } from "../data/volton.ts";
import { createServer } from "../server.ts";

/**
 * Requests at most, in a minute from one address, and in an hour from all of them.
 * public.json says them too. Computing doesn't set them: the dearest question takes
 * 0.8 ms, so a minute's 200 hold up everybody for less than a fifth of a second
 * (measured on a computer in December 2026, not on Cloudflare). Nor does the source:
 * one reading serves everybody. The account's day does: this hour, 24 times, is a
 * quarter of what Cloudflare gives for free to all of its servers together.
 */
export const MOST = { inMinute: 200, fromAll: 1_000 };

/** The services that have a limit, by their ids in the storage. The prices are `alike` for everybody: one reading serves all, so nobody needs a share of it */
export const SOURCES: { id: string; name: string; most: number; alike?: boolean }[] = [{ ...HOST, alike: true }];

/** What the page says about what's kept, right after what's true of every public server */
export const KEPT = {
  en: "Here there's only one source, and it's asked the same for everybody, so it never notes a group. It keeps the prices, and when it asked for them. What you ask isn't kept.",
  fi: "Tällä palvelimella on vain yksi lähde, ja haku on kaikille sama, joten osoiteryhmiä ei koskaan merkitä muistiin. Palvelin säilyttää hinnat ja tiedon siitä, milloin ne on haettu. Kysymyksiäsi se ei säilytä.",
};

/** Makes a server for each request, with the same tools as a person's own */
export function serverOver(gate: Gate): () => ReturnType<typeof createServer> {
  const answers = new Answers(gate);
  return () => createServer(answers);
}
