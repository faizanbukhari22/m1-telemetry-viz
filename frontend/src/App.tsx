import { useEffect, useState } from "react";
import { BottomHud, TopHud } from "./components/HudOverlay";
import { InspectorDrawer } from "./components/InspectorDrawer";
import { IsometricBoard } from "./components/IsometricBoard";
import { useTelemetry } from "./hooks/useTelemetry";
import { SIMULATOR_PRESETS } from "./simulator/presets";
import type { DrawerTab, SubsystemId, UtilViewMode } from "./types/telemetry";

export default function App() {
  const {
    frame,
    history,
    anomalies,
    clearAnomalies,
    mode,
    setMode,
    preset,
    setPreset,
    paused,
    togglePaused,
    isPageHidden,
    connectionStatus,
    isStale,
    tickCount,
  } = useTelemetry("live");

  const [utilView, setUtilView] = useState<UtilViewMode>("scaled");
  const [selectedId, setSelectedId] = useState<SubsystemId>("gpu");
  const [drawerOpen, setDrawerOpen] = useState<boolean>(true);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>("inspector");

  // Keyboard shortcuts: Space (Pause), S (Scaled/Active), 1-4 (Presets), Esc (Close Drawer)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) {
        return;
      }
      if (e.code === "Space") {
        e.preventDefault();
        togglePaused();
      } else if (e.key.toLowerCase() === "s") {
        setUtilView((v) => (v === "scaled" ? "active" : "scaled"));
      } else if (e.key === "Escape") {
        setDrawerOpen(false);
      } else if (["1", "2", "3", "4"].includes(e.key) && mode === "simulated") {
        const idx = Number(e.key) - 1;
        if (SIMULATOR_PRESETS[idx]) {
          setPreset(SIMULATOR_PRESETS[idx].id);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mode, setPreset, togglePaused]);

  const handleSelectBlock = (id: SubsystemId) => {
    setSelectedId(id);
    setDrawerOpen(true);
    setDrawerTab("inspector");
  };

  return (
    <div
      className={`flex h-screen w-screen flex-col overflow-hidden bg-[#090d16] text-slate-100 ${
        paused || isPageHidden ? "animations-paused" : ""
      }`}
    >
      <TopHud
        frame={frame}
        mode={mode}
        onModeChange={setMode}
        utilView={utilView}
        onUtilViewChange={setUtilView}
        paused={paused}
        onTogglePaused={togglePaused}
        drawerOpen={drawerOpen}
        onToggleDrawer={() => setDrawerOpen((o) => !o)}
        connectionStatus={connectionStatus}
        isStale={isStale}
      />

      <main className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
        <section className="min-h-0 flex-1 overflow-hidden">
          <IsometricBoard
            frame={frame}
            utilView={utilView}
            selectedId={selectedId}
            onSelect={handleSelectBlock}
          />
        </section>

        <InspectorDrawer
          open={drawerOpen}
          onClose={() => setDrawerOpen(false)}
          tab={drawerTab}
          onTabChange={setDrawerTab}
          selectedId={selectedId}
          frame={frame}
          history={history}
          anomalies={anomalies}
          onClearAnomalies={clearAnomalies}
        />
      </main>

      <BottomHud
        mode={mode}
        preset={preset}
        onPresetChange={setPreset}
        tickCount={tickCount}
      />
    </div>
  );
}
