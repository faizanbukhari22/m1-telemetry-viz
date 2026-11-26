import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SIM_PROFILES, generateProfileSnapshot } from "../simulator/profiles";
import { ComponentFilterBar } from "./ComponentFilterBar";
import { InspectorDrawer } from "./InspectorDrawer";
import { UniversalBoard } from "./UniversalBoard";

describe("UniversalBoard & ComponentFilterBar", () => {
  it("renders all simulated hardware profiles in board mode without NaN coordinates", () => {
    for (const profile of SIM_PROFILES) {
      const snap = generateProfileSnapshot(profile.id, 3);
      const allIds = new Set(profile.manifest.nodes.map((n) => n.id));
      const historyByNode: Record<string, number[]> = {};
      for (const n of profile.manifest.nodes) {
        historyByNode[n.id] = [20, 40, 60];
      }

      const boardHtml = renderToStaticMarkup(
        <UniversalBoard
          manifest={profile.manifest}
          snapshot={snap}
          selectedIds={allIds}
          inspectedId={profile.manifest.nodes[0].id}
          historyByNode={historyByNode}
          onInspect={() => {}}
        />
      );
      expect(boardHtml).toContain("Universal Hardware Telemetry Board");
      expect(boardHtml).toContain('role="region"');
      expect(boardHtml).not.toContain("NaN");

      const filterHtml = renderToStaticMarkup(
        <ComponentFilterBar
          manifest={profile.manifest}
          snapshot={snap}
          selectedIds={allIds}
          onToggleNode={() => {}}
          onSelectAll={() => {}}
          onSoloNode={() => {}}
          onApplyPreset={() => {}}
        />
      );
      expect(filterHtml).toContain(`All (${profile.manifest.nodes.length})`);

      const drawerHtml = renderToStaticMarkup(
        <InspectorDrawer
          open={true}
          onClose={() => {}}
          tab="inspector"
          onTabChange={() => {}}
          manifest={profile.manifest}
          snapshot={snap}
          inspectedId={profile.manifest.nodes[0].id}
          historyByNode={historyByNode}
          anomalies={[]}
          onClearAnomalies={() => {}}
        />
      );
      expect(drawerHtml).toContain(profile.manifest.nodes[0].label);
    }
  });

  it("renders hero mode sparkline for single-component solo selection", () => {
    const profile = SIM_PROFILES[0];
    const snap = generateProfileSnapshot(profile.id, 5);
    const solo = new Set(["gpu.0"]);

    const html = renderToStaticMarkup(
      <UniversalBoard
        manifest={profile.manifest}
        snapshot={snap}
        selectedIds={solo}
        inspectedId="gpu.0"
        historyByNode={{ "gpu.0": [25, 50, 75, 82] }}
        onInspect={() => {}}
      />
    );
    expect(html).toContain("<polyline");
    expect(html).toContain("M1 8-Core GPU");
  });

  it("scales hero sparkline dynamically for soloed I/O nodes above 100 MB/s", () => {
    const profile = SIM_PROFILES[0];
    const snap = generateProfileSnapshot(profile.id, 5);
    const solo = new Set(["storage.nvme0"]);

    const html = renderToStaticMarkup(
      <UniversalBoard
        manifest={profile.manifest}
        snapshot={snap}
        selectedIds={solo}
        inspectedId="storage.nvme0"
        historyByNode={{ "storage.nvme0": [120, 260, 480] }}
        onInspect={() => {}}
      />
    );
    const match = html.match(/points="([^"]+)"/);
    expect(match).not.toBeNull();
    const ys = match![1].split(" ").map((pt) => Number(pt.split(",")[1]));
    expect(ys).toHaveLength(3);
    expect(new Set(ys).size).toBe(3);
    expect(ys[0]).toBeGreaterThan(ys[1]);
    expect(ys[1]).toBeGreaterThan(ys[2]);
  });

  it("renders bridged communication edges when intermediate memory node is unselected", () => {
    const profile = SIM_PROFILES[0];
    const snap = generateProfileSnapshot(profile.id, 2);
    const subset = new Set(["gpu.0", "storage.nvme0"]);

    const html = renderToStaticMarkup(
      <UniversalBoard
        manifest={profile.manifest}
        snapshot={snap}
        selectedIds={subset}
        inspectedId="gpu.0"
        historyByNode={{}}
        onInspect={() => {}}
      />
    );
    expect(html).toContain("stroke-dasharray=\"8 6\"");
  });

  it("renders compact HH:MM:SS timestamps in InspectorDrawer anomaly log", () => {
    const profile = SIM_PROFILES[0];
    const snap = generateProfileSnapshot(profile.id, 1);
    const html = renderToStaticMarkup(
      <InspectorDrawer
        open={true}
        onClose={() => {}}
        tab="anomalies"
        onTabChange={() => {}}
        manifest={profile.manifest}
        snapshot={snap}
        inspectedId="gpu.0"
        historyByNode={{}}
        anomalies={[
          {
            id: "1",
            timestamp: "2026-11-26T10:21:20.000Z",
            nodeId: "storage.nvme0",
            message: "storage.nvme0 reached critical I/O load (2200 MB/s)",
          },
        ]}
        onClearAnomalies={() => {}}
      />
    );
    expect(html).toContain("2200 MB/s");
    expect(html).not.toContain("2026-11-26T10:21:20.000Z");
  });
});
