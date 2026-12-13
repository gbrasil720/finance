import { expect, it } from "vitest";
import { daysLeft } from "./model";

it("conta frações de dia e não mostra dias negativos", () => {
  expect(daysLeft(new Date(86400001), 0)).toBe(2);
  expect(daysLeft(new Date(86400000), 0)).toBe(1);
  expect(daysLeft(new Date(0), 1)).toBe(0);
  expect(daysLeft(null)).toBe(0);
});
