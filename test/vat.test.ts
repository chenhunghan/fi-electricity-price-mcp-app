import { expect, test } from "vitest";
import { centsOf, percentOn, RATES } from "../src/vat.ts";

test("the rate goes by the day, from the day it began", () => {
  const rates = [{ from: "2013-01-01", percent: 24 }, { from: "2024-09-01", percent: 25.5 }, { from: "2028-01-01", percent: 26 }];
  expect(["2024-08-31", "2024-09-01", "2027-12-31", "2028-01-01"].map((day) => percentOn(day, rates))).toEqual([24, 25.5, 25.5, 26]);
  expect(["2026-12-27", "2027-01-01"].map((day) => percentOn(day))).toEqual([25.5, 25.5]);
  expect(() => percentOn("2024-08-31")).toThrow("No VAT rate");
  expect(RATES.map(({ from }) => from).toSorted()).toEqual(RATES.map(({ from }) => from));
});

test("€/MWh becomes cents per kWh with VAT, and a price below zero gets none", () => {
  expect(centsOf(100, 25.5)).toBeCloseTo(12.55, 12);
  expect(centsOf(0.01, 25.5)).toBeCloseTo(0.001255, 12);
  expect(centsOf(0, 25.5)).toBe(0);
  expect(centsOf(-100, 25.5)).toBe(-10);
});
