import type { Src } from "./constants.js";

export type Goal = "self_file" | "basic_filing" | "get_matched";

// Link formats, checked against frontend `development` (10 Dec):
// - self_file: the express lane /file?intent=selffile (SCRUM-381). Fires "Lane Entered" with lane and src.
// - basic_filing and get_matched: the start screen /get-started?option=wefile|match (SCRUM-627, live on staging with
//   NEXT_PUBLIC_ONBOARDING_2027). Fires "Onboarding Started" with option and src. Sign-in there is by phone too.
// The start screen cannot preselect a pro, so pro_id is accepted (the tool schema is fixed) but not put in the link.
const LANES: Record<Goal, { path: string; params: Record<string, string> }> = {
  self_file: { path: "/file", params: { intent: "selffile" } },
  basic_filing: { path: "/get-started", params: { option: "wefile" } },
  get_matched: { path: "/get-started", params: { option: "match" } },
};

export function startLink(site: string, goal: Goal, src: Src): string {
  const lane = LANES[goal];
  const q = new URLSearchParams({ ...lane.params, src });
  return `${site}${lane.path}?${q.toString()}`;
}

/** "See more" goes to the free matching start, which works signed out (/discover needs an account). */
export function seeMoreLink(site: string, src: Src): string {
  return startLink(site, "get_matched", src);
}
