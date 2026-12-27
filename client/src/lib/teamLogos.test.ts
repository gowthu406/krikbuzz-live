import { describe, expect, it } from "vitest";
import {
  buildLogoCandidates,
  resolveInternationalFlag,
  resolveTeamPalette,
} from "./teamLogos";

describe("centralized team logo resolver", () => {
  it("resolves men's, women's, and U19 international teams to accurate SVG flags", () => {
    expect(resolveInternationalFlag("IND", "India")).toBe("india");
    expect(resolveInternationalFlag("IND-W", "India Women")).toBe("india");
    expect(resolveInternationalFlag("AUS", "Australia U19")).toBe("australia");
    expect(resolveInternationalFlag("SL-W", "Sri Lanka Women")).toBe("sri-lanka");
    expect(resolveInternationalFlag("WI", "West Indies")).toBe("west-indies");
    expect(resolveInternationalFlag("THA", "Thailand")).toBe("thailand");
    expect(resolveInternationalFlag("UZB", "Uzbekistan")).toBe("uzbekistan");
  });

  it("never confuses domestic or franchise teams with national flags", () => {
    expect(resolveInternationalFlag("MI", "Mumbai Indians")).toBeNull();
    expect(resolveInternationalFlag("IND", "Karnataka")).toBeNull();
    expect(resolveInternationalFlag("HYD", "Hyderabad")).toBeNull();
    expect(resolveInternationalFlag("JHA", "Jharkhand")).toBeNull();
    expect(resolveInternationalFlag("GT", "Gujarat Titans")).toBeNull();
    expect(resolveInternationalFlag("CS", "Central Stags")).toBeNull();
  });

  it("provides distinct team-colored crests for domestic and franchise teams", () => {
    const hyd = resolveTeamPalette("HYD", "Hyderabad");
    const jha = resolveTeamPalette("JHA", "Jharkhand");
    const gt = resolveTeamPalette("GT", "Gujarat Titans");
    const mi = resolveTeamPalette("MI", "Mumbai Indians");
    expect(hyd.monogram).toBe("HYD");
    expect(jha.monogram).toBe("JHA");
    expect(hyd.primary).not.toBe(jha.primary);
    expect(gt.monogram).toBe("GT");
    expect(mi.monogram).toBe("MI");
    expect(gt.primary).not.toBe(mi.primary);
  });

  it("upgrades small CricketData h=48 thumbnails and keeps original as fallback", () => {
    const candidates = buildLogoCandidates("https://g.cricapi.com/iapi/123-team.png?h=48&w=48");
    expect(candidates[0]).toContain("h=240");
    expect(candidates[0]).toContain("w=240");
    expect(candidates[candidates.length - 1]).toBe("https://g.cricapi.com/iapi/123-team.png?h=48&w=48");
  });

  it("rejects invalid/non-HTTP logo URLs cleanly", () => {
    expect(buildLogoCandidates("")).toEqual([]);
    expect(buildLogoCandidates("javascript:alert(1)")).toEqual([]);
    expect(buildLogoCandidates(undefined)).toEqual([]);
  });
});
