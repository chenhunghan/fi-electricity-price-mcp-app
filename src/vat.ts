/** From the exchange's €/MWh without VAT to what people pay with: cents per kWh with VAT. */
import type { Day } from "./when.ts";

/**
 * Finland's general VAT rate, which electricity has, and the day it began.
 * Verohallinto, Arvonlisäverovelvollisen opas, 5.1: "Yleistä 25,5 prosentin
 * verokantaa on sovellettu 1.9.2024 alkaen." When it changes, add a row:
 * https://www.vero.fi/syventavat-vero-ohjeet/ohje-hakusivu/335806/arvonlis%C3%A4verovelvollisen-opas/
 */
export const RATES: { from: Day; percent: number }[] = [{ from: "2024-09-01", percent: 25.5 }];

export function percentOn(day: Day, rates = RATES): number {
  const rate = rates.findLast(({ from }) => from <= day);
  if (!rate) throw new Error("No VAT rate is known for that day");
  return rate.percent;
}

/**
 * VAT is counted on what the seller charges (the same guide, 9.1), and at a price
 * below zero it charges nothing. So such a price stays as it is. docs/sources.md
 */
export const centsOf = (eurPerMwh: number, percent: number): number => (eurPerMwh / 10) * (eurPerMwh > 0 ? 1 + percent / 100 : 1);
