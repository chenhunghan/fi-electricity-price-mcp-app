/** Volton's price feed, imitated: each request is led here under the name it asked for. All prices are invented. */
import { createHash } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { gzipSync } from "node:zlib";
import { addDays, dateOf, HOUR, momentAt, QUARTER, startOf } from "../../src/when.ts";

export const VOLTON = "public-data.volton.energy";
const MINUTE = 60_000;

export interface Heard {
  method: string;
  host: string;
  path: string;
  headers: IncomingMessage["headers"];
}
export interface Instead {
  status?: number;
  headers?: Record<string, string>;
  body?: string | Buffer;
}
type Other = Instead | "hang up" | undefined;

/**
 * €/MWh without VAT, by the hour that a Finnish clock shows: cheap in the night,
 * dear in the evening. Each quarter is one more than the one before it, so an
 * hour's average is 1.5 more than its first.
 */
const HOURS = [20, 16, 12, 10, 10, 20, 60, 100, 120, 90, 70, 60, 50, 50, 60, 80, 110, 160, 180, 140, 100, 70, 50, 30];
export const usual = (at: number): number => {
  const from = startOf(dateOf(at));
  return HOURS[Math.floor((at - from) / HOUR) % 24]! + ((at - from) % HOUR) / QUARTER;
};

export class FakeHosts {
  heard: Heard[] = [];
  now: () => number;
  /** €/MWh at the start of a quarter. Undefined: no row. Null: a row without a price */
  price: (at: number) => number | null | undefined = usual;
  /** When tomorrow's prices are out, in Finnish time */
  out = "13:57";
  /** The feed is made at this minute of each hour, and isn't any more after `stopped` */
  minute = 26;
  stopped = Infinity;
  /** Another answer than the usual, for the tests of what goes wrong */
  instead: (heard: Heard) => Other | Promise<Other> = () => undefined;
  private server: Server | undefined;
  url = "";

  constructor(now: () => number = Date.now) {
    this.now = now;
  }

  /** What it was asked, in order: "feed", or "feed again" with the tag of the last one */
  get asked(): string[] {
    return this.heard.map(({ host, path, headers }) => (host === VOLTON && path === "/v1/day-ahead-spot-fi/latest.json" ? `feed${headers["if-none-match"] ? " again" : ""}` : `${host}${path}`));
  }

  async start(): Promise<this> {
    this.server = createServer(this.handle).listen(0, "127.0.0.1");
    await new Promise((done) => this.server!.once("listening", done));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    return this;
  }
  stop(): void {
    this.server?.close();
    this.server?.closeAllConnections();
  }

  handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const heard: Heard = { method: String(req.method), host: String(req.headers["x-meant-for"] ?? req.headers.host), path: String(req.url), headers: req.headers };
    this.heard.push(heard);
    const other = await this.instead(heard);
    if (other === "hang up") return void req.socket.destroy();
    const { status = 200, headers = {}, body = "" } = other ?? this.usual(heard);
    const packed = status !== 304 && /\bgzip\b/.test(String(req.headers["accept-encoding"]));
    res.writeHead(status, { ...(packed && { "Content-Encoding": "gzip" }), ...headers }).end(packed ? gzipSync(body) : body);
  };

  usual({ method, host, path, headers }: Heard): Instead {
    if (method !== "GET" || host !== VOLTON || path !== "/v1/day-ahead-spot-fi/latest.json") return { status: 403, headers: { "Content-Type": "application/xml" }, body: "<Error><Code>AccessDenied</Code></Error>" };
    const body = JSON.stringify(this.feed());
    const tag = `"${createHash("md5").update(body).digest("hex")}"`;
    const about = { "Content-Type": "application/json", ETag: tag, "Cache-Control": "public, max-age=60, s-maxage=60" };
    return headers["if-none-match"] === tag ? { status: 304, headers: about } : { headers: about, body };
  }

  /** When the newest one was made */
  made(): number {
    const now = Math.min(this.now(), this.stopped);
    const hour = now - (now % HOUR);
    const at = hour + this.minute * MINUTE;
    return at <= now ? at : at - HOUR;
  }

  /** Seven days back, and to the end of the market's day, which is an hour after Finland's */
  feed(): { generated_at: string; meta: Record<string, unknown>; rows: unknown[]; schema_version: string } {
    const made = this.made();
    const today = dateOf(made);
    const [from, to] = [startOf(addDays(today, -7)), startOf(addDays(today, made >= momentAt(today, this.out) ? 2 : 1)) + HOUR];
    const rows: unknown[] = [];
    for (let at = from; at < to; at += QUARTER) {
      const price = this.price(at);
      if (price !== undefined) rows.push({ mtu_start: new Date(at).toISOString().replace(".000", ""), price_eur_mwh: price });
    }
    return {
      generated_at: new Date(made).toISOString().replace(".000Z", ".000001Z"),
      meta: { dataset: "day-ahead-spot-fi", source: "Nord Pool / ENTSO-E Transparency Platform", unit: "EUR/MWh", resolution_minutes: 15 },
      rows,
      schema_version: "1.0",
    };
  }
}
