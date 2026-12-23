// The ONE public-field allow-list. Every provider response goes through toPublicPro/toPublicProDetail.
// A field that is not named here never leaves the connector. Phone, email, street address, ZIP and anything about a
// pro's clients are not named anywhere in this file, on purpose.
import { scrubText } from "./scrub.js";

export const PUBLIC_LIST_FIELDS = [
  "id",
  "name",
  "firm",
  "credentials",
  "location",
  "remote",
  "specialties",
  "languages",
  "verified",
  "rating",
  "review_count",
  "states_served",
  "about",
  "profile_url",
] as const;

export const PUBLIC_DETAIL_FIELDS = [...PUBLIC_LIST_FIELDS, "industries", "starting_price"] as const;

export interface PublicPro {
  id: string;
  name: string;
  firm?: string;
  credentials?: string[];
  location?: string;
  remote?: boolean;
  specialties?: string[];
  languages?: string[];
  verified?: boolean;
  rating?: number;
  review_count?: number;
  profile_url?: string;
  about?: string;
  states_served?: string[];
  industries?: string[];
  starting_price?: number;
}

const ABOUT_MAX = 600;
// A short bio in search results; the profile (get_tax_pro) gives up to ABOUT_MAX
const LIST_ABOUT_MAX = 240;
// The signed-in profile, or the pro's public page (SCRUM-719): /cpa/{state}/{city}/{pro}, which opens without an account
const PROFILE_PATH = /^\/(?:profile\/(?:business|user)\/[A-Za-z0-9._~-]{1,120}|cpa(?:\/[a-z0-9-]{1,120}){3})$/;
const ID = /^[A-Za-z0-9_-]{1,64}$/;

const str = (v: unknown, max = 200): string | undefined => {
  if (typeof v !== "string") return undefined;
  const s = scrubText(v).slice(0, max).trim();
  return s || undefined;
};

const strList = (v: unknown, maxItems = 20): string[] | undefined => {
  if (!Array.isArray(v)) return undefined;
  const out = v.map((x) => str(x, 160)).filter((x): x is string => !!x);
  return out.length ? [...new Set(out)].slice(0, maxItems) : undefined;
};

const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

type Raw = Record<string, unknown>;

export function toPublicPro(raw: unknown, siteBaseUrl: string, src: string): PublicPro | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Raw;
  const id = typeof r.id === "string" || typeof r.id === "number" ? String(r.id) : "";
  const name = str(r.name, 120);
  if (!ID.test(id) || !name) return undefined;

  const city = str(r.city, 80);
  const state = typeof r.state === "string" && /^[A-Z]{2}$/.test(r.state) ? r.state : undefined;
  // A city is only shown with its state ("Austin, TX"): a city alone (for example "New York" for a pro who serves only
  // California) misleads, so it is left out and the states served speak for the pro
  const location = city && state ? `${city}, ${state}` : state;

  const rating = num(r.rating);
  const reviewCount = num(r.reviewCount);
  const path = typeof r.profilePath === "string" && PROFILE_PATH.test(r.profilePath) ? r.profilePath : undefined;

  const pro: PublicPro = { id, name };
  const set = <K extends keyof PublicPro>(k: K, v: PublicPro[K] | undefined) => {
    if (v !== undefined) pro[k] = v;
  };
  set("firm", str(r.firm, 120));
  set("credentials", strList(r.credentials));
  set("location", location);
  set("remote", typeof r.remote === "boolean" ? r.remote : undefined);
  set("specialties", strList(r.specialties));
  set("languages", strList(r.languages));
  set("verified", r.verified === true ? true : undefined);
  set("rating", rating !== undefined && rating > 0 ? Math.round(rating * 10) / 10 : undefined);
  set("review_count", reviewCount !== undefined && reviewCount > 0 ? Math.floor(reviewCount) : undefined);
  // States served: a pro can live in one state and serve another, so the assistant needs both to judge the fit
  const states = strList(r.statesServed, 60)?.filter((x) => /^[A-Z]{2}$/.test(x));
  set("states_served", states?.length ? states : undefined);
  set("about", str(r.about, 4000)?.slice(0, LIST_ABOUT_MAX).trim() || undefined);
  set("profile_url", path ? `${siteBaseUrl}${path}?src=${encodeURIComponent(src)}` : undefined);
  return pro;
}

export function toPublicProDetail(raw: unknown, siteBaseUrl: string, src: string): PublicPro | undefined {
  const pro = toPublicPro(raw, siteBaseUrl, src);
  if (!pro) return undefined;
  const r = raw as Raw;
  const about = str(r.about, 4000)?.slice(0, ABOUT_MAX).trim();
  if (about) pro.about = about;
  else delete pro.about;
  const industries = strList(r.industries);
  if (industries) pro.industries = industries;
  // Only when the pro shows a price publicly: the backend sends startingPrice only in that case.
  const price = num(r.startingPrice);
  if (price !== undefined && price > 0) pro.starting_price = price;
  return pro;
}
