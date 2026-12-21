import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { NOTE } from "./constants.js";

export interface PriceOption {
  id: string;
  name: string;
  price: string;
  billing?: string;
  includes: string[];
  /** What the option does not cover, said plainly so assistants don't guess (Basic Filing scope, SCRUM-673) */
  not_included?: string[];
  not_included_note?: string;
}
export interface Prices {
  version: string;
  options: PriceOption[];
  note: string;
}

/** Loaded once at start-up. Prices live only in prices.yaml. */
export function loadPrices(path = "prices.yaml"): Prices {
  const doc = parse(readFileSync(path, "utf8")) as Prices;
  if (!doc?.version || !Array.isArray(doc.options) || doc.options.length !== 3) {
    throw new Error("prices.yaml must have a version and exactly three options");
  }
  if (doc.note !== NOTE) throw new Error("prices.yaml note must be the standard note");
  for (const o of doc.options) {
    if (o.not_included !== undefined && (!Array.isArray(o.not_included) || o.not_included.some((x) => typeof x !== "string"))) {
      throw new Error(`prices.yaml ${o.id}: not_included must be a list of text`);
    }
  }
  return doc;
}

export function pricesText(p: Prices): string {
  const lines = p.options.map((o) => {
    const head = `${o.name}: ${o.price}${o.billing ? ` (${o.billing})` : ""}`;
    const notIncluded = o.not_included?.length
      ? [`  Not included:`, ...o.not_included.map((i) => `  - ${i}`), ...(o.not_included_note ? [`  ${o.not_included_note}`] : [])]
      : [];
    return [head, ...o.includes.map((i) => `  - ${i}`), ...notIncluded].join("\n");
  });
  return [...lines, p.note].join("\n");
}
