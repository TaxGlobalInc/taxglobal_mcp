import { readFileSync } from "node:fs";

export interface TestEntityList {
  ids: string[];
  names: string[];
  patterns: string[];
}

export const normalizeName = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, "")
    .replace(/\s+/g, " ")
    .trim();

export class TestEntityFilter {
  private readonly ids: Set<string>;
  private readonly names: Set<string>;
  private readonly patterns: RegExp[];

  constructor(list: TestEntityList) {
    this.ids = new Set(list.ids.map(String));
    this.names = new Set(list.names.map(normalizeName));
    this.patterns = list.patterns.map((p) => new RegExp(p, "i"));
  }

  static fromFile(path: string): TestEntityFilter {
    const raw = JSON.parse(readFileSync(path, "utf8")) as Partial<TestEntityList>;
    return new TestEntityFilter({ ids: raw.ids ?? [], names: raw.names ?? [], patterns: raw.patterns ?? [] });
  }

  isTest(p: { id?: unknown; name?: unknown; firm?: unknown }): boolean {
    if (p.id !== undefined && this.ids.has(String(p.id))) return true;
    for (const field of [p.name, p.firm]) {
      if (typeof field !== "string" || !field) continue;
      if (this.names.has(normalizeName(field))) return true;
      if (this.patterns.some((re) => re.test(field))) return true;
    }
    return false;
  }

  /** Removes test entities, then duplicates (same id, or same normalised name and firm). */
  clean<T extends { id?: unknown; name?: unknown; firm?: unknown }>(items: T[]): T[] {
    const seenIds = new Set<string>();
    const seenKeys = new Set<string>();
    const out: T[] = [];
    for (const item of items) {
      if (this.isTest(item)) continue;
      const id = item.id === undefined ? undefined : String(item.id);
      const key = `${normalizeName(String(item.name ?? ""))}|${normalizeName(String(item.firm ?? ""))}`;
      if (id !== undefined && seenIds.has(id)) continue;
      if (key !== "|" && seenKeys.has(key)) continue;
      if (id !== undefined) seenIds.add(id);
      if (key !== "|") seenKeys.add(key);
      out.push(item);
    }
    return out;
  }
}
