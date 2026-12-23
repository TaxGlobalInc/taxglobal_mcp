import { describe, expect, it } from "vitest";
import { toPublicPro, toPublicProDetail, PUBLIC_DETAIL_FIELDS } from "../src/allowlist.js";
import { TtlCache } from "../src/cache.js";
import { cleanClientName, srcForClient } from "../src/clientmap.js";
import { Logger } from "../src/logger.js";
import { RateLimiter } from "../src/ratelimit.js";
import { scrubText } from "../src/scrub.js";
import { SsmKillSwitch } from "../src/killswitch.js";
import { TestEntityFilter } from "../src/testEntities.js";
import { startLink } from "../src/links.js";

describe("scrub", () => {
  it("removes email, phone, SSN and street address", () => {
    const out = scrubText("Call (512) 555-0187 or 512-555-0188, a@b.com, SSN 123-45-6789, at 1200 Congress Avenue today");
    expect(out).not.toMatch(/\d{3}[-) ]\s?\d{3}-\d{4}|@|\d{3}-\d{2}-\d{4}|Congress/);
  });
});

describe("allow-list", () => {
  it("only emits named fields", () => {
    const pro = toPublicProDetail(
      { id: "pro_1", name: "A B", phone: "555", email: "x@y.com", addressLineOne: "1 Main St", zipCode: "1", clients: [1], rating: 0, reviewCount: 0, profilePath: "/profile/user/1" },
      "https://taxglobal.com",
      "mcp_claude",
    )!;
    expect(Object.keys(pro).every((k) => (PUBLIC_DETAIL_FIELDS as readonly string[]).includes(k))).toBe(true);
    expect(pro.profile_url).toBe("https://taxglobal.com/profile/user/1?src=mcp_claude");
    expect(pro.rating).toBeUndefined();
    expect(pro.review_count).toBeUndefined();
  });
  it("drops a pro without id or name, and rejects non-profile paths", () => {
    expect(toPublicPro({ name: "x" }, "https://t.com", "mcp_other")).toBeUndefined();
    expect(toPublicPro({ id: "a", name: "x", profilePath: "https://evil.com" }, "https://t.com", "mcp_other")!.profile_url).toBeUndefined();
  });
  it("links to the public page when the backend sends one (SCRUM-719)", () => {
    const url = (profilePath: string) => toPublicPro({ id: "a", name: "x", profilePath }, "https://t.com", "mcp_claude")!.profile_url;
    expect(url("/cpa/california/san-diego/jane-lee-cpa")).toBe("https://t.com/cpa/california/san-diego/jane-lee-cpa?src=mcp_claude");
    for (const bad of ["/cpa", "/cpa/california", "/cpa/a/b/c/d", "/cpa/a/b/../c", "//evil.com/a/b", "/cpa/a/b/c?x=1"]) {
      expect(url(bad)).toBeUndefined();
    }
  });
  it("cuts about to 600 characters", () => {
    const pro = toPublicProDetail({ id: "a", name: "x", about: "word ".repeat(400) }, "https://t.com", "mcp_other")!;
    expect(pro.about!.length).toBeLessThanOrEqual(600);
  });
});

describe("test entity filter", () => {
  const f = TestEntityFilter.fromFile("config/test-entities.json");
  it("removes named test entities, patterns and duplicates", () => {
    const out = f.clean([
      { id: 1, name: "Zendes Corporation" },
      { id: 2, name: "Ann's Entity" },
      { id: 3, name: "Real Person", firm: "Real LLC" },
      { id: 4, name: "Real Person", firm: "Real LLC" },
      { id: 3, name: "Other" },
      { id: 5, name: "Test Account One" },
    ]);
    expect(out.map((x) => x.id)).toEqual([3]);
  });
});

describe("client mapping", () => {
  it("maps names to src values", () => {
    expect(srcForClient("openai-mcp")).toBe("mcp_chatgpt");
    expect(srcForClient("Claude-User")).toBe("mcp_claude");
    expect(srcForClient("Muse")).toBe("mcp_muse");
    expect(srcForClient("grok-bot")).toBe("mcp_grok");
    expect(srcForClient("instinct")).toBe("mcp_instinct");
    expect(srcForClient("cursor")).toBe("mcp_other");
    expect(srcForClient("unknown")).toBe("mcp_other");
  });
  it("cleans odd names", () => {
    expect(cleanClientName("a\n<script>b")).toBe("ascriptb");
    expect(cleanClientName(undefined)).toBe("unknown");
  });
});

describe("cache and limiter", () => {
  it("expires entries", () => {
    let t = 0;
    const c = new TtlCache<number>(1000, 10, () => t);
    c.set("a", 1);
    expect(c.get("a")).toBe(1);
    t = 1001;
    expect(c.get("a")).toBeUndefined();
  });
  it("limits per minute and resets", () => {
    let t = 0;
    const l = new RateLimiter(2, () => t);
    expect([l.allow("k"), l.allow("k"), l.allow("k")]).toEqual([true, true, false]);
    t = 61_000;
    expect(l.allow("k")).toBe(true);
  });
});

describe("logger", () => {
  it("logs only the allowed fields", () => {
    const lines: string[] = [];
    new Logger((l) => lines.push(l)).tool({
      tool: "find_tax_pros", latency_ms: 5, result_count: 2, client_name: "c", status: "ok", state: "TX; DROP", goal: "x",
      // @ts-expect-error extra field must not be accepted or emitted
      need: "my SSN is 123-45-6789",
    });
    const rec = JSON.parse(lines[0]!);
    expect(Object.keys(rec).sort()).toEqual(["client_name", "event", "latency_ms", "result_count", "status", "tool", "ts"]);
  });
});

describe("kill switch (SSM)", () => {
  it("caches for the interval and keeps the last value on failure", async () => {
    let t = 0;
    let value = "true";
    let fail = false;
    const client = { send: async () => { if (fail) throw new Error("x"); return { Parameter: { Value: value } }; } };
    const ks = new SsmKillSwitch("/p", 30_000, client as never, () => t);
    expect(await ks.isEnabled()).toBe(true);
    value = "false";
    t = 10_000;
    expect(await ks.isEnabled()).toBe(true); // cached
    t = 31_000;
    expect(await ks.isEnabled()).toBe(false);
    fail = true;
    value = "true";
    t = 70_000;
    expect(await ks.isEnabled()).toBe(false); // read failed, last value kept
  });
});

describe("links", () => {
  it("builds the self-file link in the confirmed format", () => {
    expect(startLink("https://taxglobal.com", "self_file", "mcp_claude")).toBe("https://taxglobal.com/file?intent=selffile&src=mcp_claude");
    expect(startLink("https://taxglobal.com", "basic_filing", "mcp_grok")).toBe("https://taxglobal.com/get-started?option=wefile&src=mcp_grok");
    expect(startLink("https://taxglobal.com", "get_matched", "mcp_muse")).toBe("https://taxglobal.com/get-started?option=match&src=mcp_muse");
  });
});
