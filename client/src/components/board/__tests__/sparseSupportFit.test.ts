import { describe, expect, it } from "vitest";
import { COMPACT_SUPPORT_SCALE, sparseSupportScale } from "../sparseSupportFit.ts";

describe("sparse inline support fit", () => {
  it("grows only into measured room and scales down as distinct cards fill it", () => {
    const fit=(count:number)=>sparseSupportScale(180,66,104,88,count,12,false);
    expect(fit(1)).toBeGreaterThan(COMPACT_SUPPORT_SCALE);
    expect(fit(2)).toBeGreaterThan(COMPACT_SUPPORT_SCALE);
    expect(fit(3)).toBeLessThan(fit(2));
    expect(fit(4)).toBe(COMPACT_SUPPORT_SCALE);
  });
  it("holds the baseline for a narrow or shallow wing, or unavailable measurement",()=>{
    expect(sparseSupportScale(65,50,104,88,2,12,false)).toBe(COMPACT_SUPPORT_SCALE);
    expect(sparseSupportScale(180,35,104,88,1,12,false)).toBe(COMPACT_SUPPORT_SCALE);
    expect(sparseSupportScale(NaN,60,104,88,1,12,false)).toBe(COMPACT_SUPPORT_SCALE);
  });
  it("reserves a complete tap sweep and full-face line box, and never grows past cap",()=>{
    const fit=(angle:number,full:boolean)=>sparseSupportScale(240,65,100,full?140:85,2,angle,full);
    expect(fit(12,false)).toBeLessThanOrEqual(fit(8,false));
    expect(fit(12,true)).toBeLessThanOrEqual(fit(12,false));
    expect(sparseSupportScale(1000,1000,100,85,1,8,false)).toBe(.68);
  });
});
