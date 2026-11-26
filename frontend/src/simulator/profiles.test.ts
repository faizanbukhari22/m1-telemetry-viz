import { describe, expect, it } from "vitest";
import { SIM_PROFILES, generateProfileSnapshot } from "./profiles";

describe("SIM_PROFILES", () => {
  it("provides 4 distinct cross-platform hardware profiles with valid snapshots", () => {
    expect(SIM_PROFILES.map((p) => p.id)).toEqual([
      "apple-m1",
      "apple-m4-max",
      "linux-dual-4090",
      "cloud-cpu-32",
    ]);

    for (const profile of SIM_PROFILES) {
      const snap = generateProfileSnapshot(profile.id, 5);
      expect(snap.schema_version).toBe("1.0");
      for (const node of profile.manifest.nodes) {
        expect(snap.nodes[node.id]).toBeDefined();
      }
      for (const edge of profile.manifest.edges) {
        expect(snap.edges[edge.id]).toBeDefined();
      }
    }
  });

  it("falls back to apple-m1 for unknown profile ids and preserves profile-specific fields", () => {
    const fallback = generateProfileSnapshot("unknown-profile", 0);
    expect(fallback.schema_version).toBe("1.0");
    expect(Object.keys(fallback.nodes)).toEqual(
      SIM_PROFILES[0].manifest.nodes.map((n) => n.id),
    );

    const dual4090 = generateProfileSnapshot("linux-dual-4090", 3);
    expect(dual4090.sys_power_watts).toBe(685.0);
    expect(dual4090.nodes["mem.vram.0"].swap_used_gb).toBeNull();

    const cloud = generateProfileSnapshot("cloud-cpu-32", 3);
    expect(cloud.fan_rpm).toBeNull();
  });
});
