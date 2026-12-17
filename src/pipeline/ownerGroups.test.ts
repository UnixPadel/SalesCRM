import { describe, expect, it } from "vitest";
import { groupOwners } from "./ownerGroups";

describe("groupOwners", () => {
  it("satışçılar önce, yöneticiler ayrı; sıra korunur", () => {
    const team = [
      { id: "21", role: "admin" as const },
      { id: "47", role: "rep" as const },
      { id: "55", role: "admin" as const },
      { id: "51", role: "rep" as const },
    ];
    const { reps, managers } = groupOwners(team);
    expect(reps.map((m) => m.id)).toEqual(["47", "51"]);
    expect(managers.map((m) => m.id)).toEqual(["21", "55"]);
  });

  it("yönetici yoksa yönetici grubu boş", () => {
    expect(groupOwners([{ role: "rep" as const }]).managers).toEqual([]);
  });
});
