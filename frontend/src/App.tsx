import { useEffect, useMemo, useState } from "react";
import { ComponentFilterBar } from "./components/ComponentFilterBar";
import { BottomHud, TopHud } from "./components/HudOverlay";
import { type DrawerTab, InspectorDrawer } from "./components/InspectorDrawer";
import { UniversalBoard } from "./components/UniversalBoard";
import { useUniversalTelemetry } from "./hooks/useUniversalTelemetry";

export default function App() {
  const {
    manifest,
    snapshot,
    historyByNode,
    anomalies,
    clearAnomalies,
    mode,
    setMode,
    simProfileId,
    setSimProfileId,
    selectedIds,
    toggleNode,
    selectAll,
    soloNode,
    applyPreset,
    paused,
    togglePaused,
    isPageHidden,
    connectionStatus,
    isOnlineDemoFallback,
  } = useUniversalTelemetry();

  const [inspectedId, setInspectedId] = useState<string>(
    () => manifest.nodes[0]?.id ?? ""
  );
  const [drawerOpen, setDrawerOpen] = useState<boolean>(true);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>("inspector");
  const [bannerDismissed, setBannerDismissed] = useState<boolean>(false);

  const resolvedInspectedId = useMemo(() => {
    if (
      selectedIds.has(inspectedId) &&
      manifest.nodes.some((n) => n.id === inspectedId)
    ) {
      return inspectedId;
    }
    const firstSelected = manifest.nodes.find((n) => selectedIds.has(n.id));
    return firstSelected?.id ?? manifest.nodes[0]?.id ?? "";
  }, [inspectedId, manifest.nodes, selectedIds]);

  // Keyboard shortcuts: Space (Pause/Resume), Esc (Close Inspector)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        tag === "BUTTON" ||
        target?.getAttribute("role") === "button"
      ) {
        if (e.key === "Escape") {
          setDrawerOpen(false);
        }
        return;
      }
      if (e.code === "Space") {
        e.preventDefault();
        togglePaused();
      } else if (e.key === "Escape") {
        setDrawerOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [togglePaused]);

  const handleInspect = (id: string) => {
    setInspectedId(id);
    setDrawerOpen(true);
    setDrawerTab("inspector");
  };

  const handleSoloNode = (id: string) => {
    soloNode(id);
    setInspectedId(id);
  };

  return (
    <div
      className={`flex h-screen w-screen flex-col overflow-hidden bg-[#090d16] text-slate-100 ${
        paused || isPageHidden ? "animations-paused" : ""
      }`}
    >
      {isOnlineDemoFallback && !bannerDismissed && (
        <div
          role="status"
          className="flex shrink-0 items-center justify-between gap-3 border-b border-cyan-500/30 bg-cyan-950/60 px-4 py-1.5 text-xs text-cyan-100"
        >
          <span>
            Viewing simulated hardware · Run{" "}
            <code className="font-mono-tabular rounded bg-slate-900/80 px-1.5 py-0.5 text-cyan-200">
              uvx silicon-viz
            </code>{" "}
            to monitor your machine live
          </span>
          <button
            type="button"
            onClick={() => setBannerDismissed(true)}
            aria-label="Dismiss simulated hardware banner"
            className="cursor-pointer rounded px-2 py-0.5 text-cyan-200 hover:bg-cyan-500/20 focus:outline-none focus:ring-2 focus:ring-cyan-400"
          >
            ✕
          </button>
        </div>
      )}

      <TopHud
        manifest={manifest}
        snapshot={snapshot}
        mode={mode}
        onModeChange={setMode}
        simProfileId={simProfileId}
        onSimProfileChange={setSimProfileId}
        paused={paused}
        onTogglePaused={togglePaused}
        drawerOpen={drawerOpen}
        onToggleDrawer={() => setDrawerOpen((o) => !o)}
        connectionStatus={connectionStatus}
      />

      <ComponentFilterBar
        manifest={manifest}
        snapshot={snapshot}
        selectedIds={selectedIds}
        onToggleNode={toggleNode}
        onSelectAll={selectAll}
        onSoloNode={handleSoloNode}
        onApplyPreset={applyPreset}
      />

      <main className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
        <section className="min-h-0 flex-1 overflow-hidden">
          <UniversalBoard
            manifest={manifest}
            snapshot={snapshot}
            selectedIds={selectedIds}
            inspectedId={resolvedInspectedId}
            historyByNode={historyByNode}
            onInspect={handleInspect}
          />
        </section>

        <InspectorDrawer
          open={drawerOpen}
          onClose={() => setDrawerOpen(false)}
          tab={drawerTab}
          onTabChange={setDrawerTab}
          manifest={manifest}
          snapshot={snapshot}
          inspectedId={resolvedInspectedId}
          historyByNode={historyByNode}
          anomalies={anomalies}
          onClearAnomalies={clearAnomalies}
        />
      </main>

      <BottomHud
        manifest={manifest}
        mode={mode}
        selectedCount={selectedIds.size}
      />
    </div>
  );
}
