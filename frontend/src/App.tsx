import { useState } from "react";
import { HudOverlay } from "./components/HudOverlay";
import { IsometricBoard } from "./components/IsometricBoard";
import { useTelemetry } from "./hooks/useTelemetry";
import type { SubsystemId, UtilViewMode } from "./types/telemetry";

export default function App() {
  const {
    frame,
    mode,
    setMode,
    preset,
    setPreset,
    connectionStatus,
    isStale,
    tickCount,
  } = useTelemetry("live");

  const [utilView, setUtilView] = useState<UtilViewMode>("scaled");
  const [selectedId, setSelectedId] = useState<SubsystemId | null>(null);

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#060911] pt-14 pb-12">
      <IsometricBoard
        frame={frame}
        utilView={utilView}
        selectedId={selectedId}
        onSelect={(id) =>
          setSelectedId((prev) => (prev === id ? null : id))
        }
      />
      <HudOverlay
        frame={frame}
        mode={mode}
        onModeChange={setMode}
        utilView={utilView}
        onUtilViewChange={setUtilView}
        preset={preset}
        onPresetChange={setPreset}
        connectionStatus={connectionStatus}
        isStale={isStale}
        tickCount={tickCount}
        selectedId={selectedId}
        onClearSelection={() => setSelectedId(null)}
      />
    </main>
  );
}
