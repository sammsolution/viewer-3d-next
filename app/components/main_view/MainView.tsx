"use client";

import {
  Bounds,
  Center,
  Grid,
  OrthographicCamera,
  OrbitControls,
  PerspectiveCamera,
  useBounds,
  type BoundsApi,
} from "@react-three/drei";
import { Canvas, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useRef, useState } from "react";
import {
  MOUSE,
  Object3D,
  OrthographicCamera as ThreeOrthographicCamera,
} from "three";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import type { SplitAxis } from "../../lib/model-storage";
import type { ModelStats } from "../viewer-types";
import { ModelOverview } from "../bottom_overview/ModelOverview";

function BoundsBridge({
  boundsRef,
}: {
  boundsRef: { current: BoundsApi | null };
}) {
  const bounds = useBounds();

  useEffect(() => {
    boundsRef.current = bounds;
    return () => {
      boundsRef.current = null;
    };
  }, [bounds, boundsRef]);

  return null;
}

export function MainView({
  gltf,
  loading,
  error,
  hideText,
  hideTextWarning,
  modelName,
  stats,
  onExportModel,
  onRemoveExtraLayers,
  removableSceneLayers,
  onRestoreSeparation,
  restorableSeparation,
  selectedColumn,
  onSeparateColumn,
  onPick,
}: {
  gltf: GLTF | null;
  loading: boolean;
  error: string | null;
  hideText: boolean;
  hideTextWarning: string | null;
  modelName: string;
  stats: ModelStats | null;
  onExportModel: () => Promise<void>;
  onRemoveExtraLayers: () => void;
  removableSceneLayers: number;
  onRestoreSeparation: (stableId: string) => void;
  restorableSeparation: { stableId: string; name: string } | null;
  selectedColumn: {
    stableId: string;
    name: string;
    defaultAxis: SplitAxis;
  } | null;
  onSeparateColumn: (
    stableId: string,
    axis: SplitAxis,
    position: number,
  ) => string | null;
  onPick: (
    object: Object3D,
    additive: boolean,
    scrollToRegion: boolean,
  ) => void;
}) {
  const [viewMode, setViewMode] = useState<"3d" | "2d">("3d");
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [separationDialog, setSeparationDialog] = useState<{
    stableId: string;
    name: string;
    axis: SplitAxis;
    position: number;
    error: string | null;
  } | null>(null);
  const boundsRef = useRef<BoundsApi | null>(null);
  const controlsRef = useRef<OrbitControlsImpl | null>(null);

  function fitView() {
    boundsRef.current?.refresh().fit().clip();
  }

  function resetView() {
    controlsRef.current?.reset();
    fitView();
  }

  async function exportModel() {
    setExporting(true);
    setExportError(null);
    try {
      await onExportModel();
    } catch (exportError: unknown) {
      setExportError(
        exportError instanceof Error
          ? exportError.message
          : "The GLB model could not be exported.",
      );
    } finally {
      setExporting(false);
    }
  }

  function confirmRemoveExtraLayers() {
    if (removableSceneLayers === 0) return;
    const layerLabel =
      removableSceneLayers === 1 ? "layer" : "layers";
    if (
      window.confirm(
        `Remove ${removableSceneLayers} redundant AuxScene ${layerLabel}? Saved names, filter assignments, and split settings will be preserved.`,
      )
    ) {
      onRemoveExtraLayers();
    }
  }

  function zoomBy(factor: number) {
    const controls = controlsRef.current;
    if (!controls) return;

    if (controls.object instanceof ThreeOrthographicCamera) {
      controls.object.zoom = Math.min(
        10000,
        Math.max(0.01, controls.object.zoom / factor),
      );
      controls.object.updateProjectionMatrix();
      controls.update();
      return;
    }

    const offset = controls.object.position
      .clone()
      .sub(controls.target)
      .multiplyScalar(factor);
    controls.object.position.copy(controls.target).add(offset);
    controls.update();
  }

  function confirmSeparation() {
    if (!separationDialog) return;
    const error = onSeparateColumn(
      separationDialog.stableId,
      separationDialog.axis,
      separationDialog.position,
    );
    if (error) {
      setSeparationDialog((current) =>
        current ? { ...current, error } : current,
      );
      return;
    }
    setSeparationDialog(null);
  }

  return (
    <div className="relative flex min-w-0 flex-1 flex-col">
      <div className="relative min-h-0 flex-1 bg-[#f1f4f7]">
        {gltf && (
          <Canvas
            className="absolute inset-0 h-full w-full"
            gl={{ antialias: true }}
            onCreated={({ gl }) => {
              gl.localClippingEnabled = hideText;
            }}
          >
            {viewMode === "3d" ? (
              <PerspectiveCamera fov={45} makeDefault position={[6, 5, 8]} />
            ) : (
              <OrthographicCamera
                makeDefault
                position={[0, 20, 0]}
                rotation={[-Math.PI / 2, 0, 0]}
                up={[0, 0, -1]}
                zoom={40}
              />
            )}
            <color attach="background" args={["#f1f4f7"]} />
            <ambientLight intensity={1.1} />
            <directionalLight intensity={2.2} position={[8, 12, 8]} />
            <directionalLight intensity={0.8} position={[-8, 4, -6]} />
            <Bounds fit clip observe margin={1.2}>
              <BoundsBridge boundsRef={boundsRef} />
              <Center>
                <group rotation={[-Math.PI / 2, 0, 0]}>
                  <primitive
                    object={gltf.scene}
                    onClick={(event: ThreeEvent<MouseEvent>) => {
                      event.stopPropagation();
                      onPick(
                        event.object,
                        event.nativeEvent.ctrlKey ||
                          event.nativeEvent.metaKey,
                        event.nativeEvent.shiftKey,
                      );
                    }}
                  />
                </group>
              </Center>
            </Bounds>
            <Grid
              args={[100, 100]}
              cellColor="#dce3e9"
              cellSize={0.8}
              cellThickness={0.6}
              fadeDistance={45}
              fadeStrength={1.2}
              infiniteGrid
              position={[0, -0.02, 0]}
              sectionColor="#cbd5df"
              sectionSize={4}
              sectionThickness={0.9}
            />
            <OrbitControls
              key={viewMode}
              dampingFactor={0.12}
              enableDamping
              enableRotate={viewMode === "3d"}
              makeDefault
              mouseButtons={{
                LEFT: viewMode === "2d" ? MOUSE.PAN : MOUSE.ROTATE,
                MIDDLE: MOUSE.DOLLY,
                RIGHT: MOUSE.PAN,
              }}
              maxDistance={1e7}
              minDistance={0.01}
              ref={controlsRef}
              rotateSpeed={0.25}
            />
          </Canvas>
        )}
        {gltf && (
          <>
            <div className="absolute inset-x-4 top-4 z-10 flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="flex h-8 items-center gap-2 rounded-md border border-slate-200/80 bg-white/90 px-3 text-[10px] font-medium text-slate-500 shadow-sm backdrop-blur">
                  <span className="size-1.5 rounded-full bg-teal-600" />
                  <span>
                    {viewMode === "3d" ? "Perspective" : "Orthographic"}
                  </span>
                  <span className="text-slate-300">/</span>
                  <span>{viewMode === "3d" ? "Shaded" : "Top plan"}</span>
                </div>
                <div
                  aria-label="View mode"
                  className="flex h-8 items-center rounded-md border border-slate-200 bg-white/90 p-0.5 shadow-sm backdrop-blur"
                  role="group"
                >
                  {(["3d", "2d"] as const).map((mode) => (
                    <button
                      aria-pressed={viewMode === mode}
                      className={`h-7 min-w-12 rounded px-3 text-xs font-medium transition ${
                        viewMode === mode
                          ? "bg-teal-50 text-teal-700 shadow-sm"
                          : "text-slate-500 hover:text-slate-800"
                      }`}
                      key={mode}
                      onClick={() => setViewMode(mode)}
                      type="button"
                    >
                      {mode.toUpperCase()}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex gap-1.5">
                <button
                  className="h-8 rounded-md border border-teal-200 bg-white/95 px-2.5 text-[10px] font-medium text-teal-700 shadow-sm transition hover:bg-teal-50 disabled:cursor-wait disabled:opacity-50 sm:px-3 sm:text-xs"
                  disabled={exporting}
                  onClick={exportModel}
                  title="Download the current model as a GLB file"
                  type="button"
                >
                  {exporting ? "Exporting..." : "Export GLB"}
                </button>
                <button
                  className="h-8 rounded-md border border-amber-200 bg-white/95 px-2.5 text-[10px] font-medium text-amber-700 shadow-sm transition hover:bg-amber-50 disabled:cursor-not-allowed disabled:opacity-40 sm:px-3 sm:text-xs"
                  disabled={exporting || removableSceneLayers === 0}
                  onClick={confirmRemoveExtraLayers}
                  title={
                    removableSceneLayers > 0
                      ? `Remove ${removableSceneLayers} redundant AuxScene layer${removableSceneLayers === 1 ? "" : "s"}`
                      : "No removable AuxScene layers were found"
                  }
                  type="button"
                >
                  Remove layers ({removableSceneLayers})
                </button>
                <button
                  className="h-8 rounded-md border border-slate-200 bg-white/95 px-2.5 text-[10px] font-medium text-slate-600 shadow-sm transition hover:bg-white hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40 sm:px-3 sm:text-xs"
                  disabled={!restorableSeparation}
                  onClick={() =>
                    restorableSeparation &&
                    onRestoreSeparation(restorableSeparation.stableId)
                  }
                  title={
                    restorableSeparation
                      ? `Restore ${restorableSeparation.name} to its unsplit state`
                      : "Select a separated element to restore it"
                  }
                  type="button"
                >
                  Restore
                </button>
                <button
                  className="h-8 rounded-md border border-teal-200 bg-white/95 px-2.5 text-[10px] font-medium text-teal-700 shadow-sm transition hover:bg-teal-50 disabled:cursor-not-allowed disabled:opacity-40 sm:px-3 sm:text-xs"
                  disabled={!selectedColumn}
                  onClick={() =>
                    selectedColumn &&
                    setSeparationDialog({
                      stableId: selectedColumn.stableId,
                      name: selectedColumn.name,
                      axis: selectedColumn.defaultAxis,
                      position: 0.5,
                      error: null,
                    })
                  }
                  title={
                    selectedColumn
                      ? `Separate ${selectedColumn.name} into two elements`
                      : "Select one column to separate"
                  }
                  type="button"
                >
                  Separate
                </button>
                <button
                  className="h-8 rounded-md border border-slate-200 bg-white/95 px-2.5 text-[10px] font-medium text-slate-600 shadow-sm transition hover:bg-white hover:text-slate-900 sm:px-3 sm:text-xs"
                  onClick={resetView}
                  type="button"
                >
                  Reset view
                </button>
                <button
                  className="h-8 rounded-md border border-slate-200 bg-white/95 px-2.5 text-[10px] font-medium text-slate-600 shadow-sm transition hover:bg-white hover:text-slate-900 sm:px-3 sm:text-xs"
                  onClick={fitView}
                  type="button"
                >
                  Fit to screen
                </button>
              </div>
            </div>
            {exportError && (
              <p
                className={`absolute left-4 z-10 max-w-md rounded-md border border-rose-200 bg-rose-50/95 px-3 py-2 text-xs text-rose-800 shadow-sm ${
                  hideTextWarning ? "top-28" : "top-16"
                }`}
                role="alert"
              >
                Could not export GLB: {exportError}
              </p>
            )}
            {hideTextWarning && (
              <p
                className="absolute left-4 top-16 z-10 max-w-md rounded-md border border-amber-200 bg-amber-50/95 px-3 py-2 text-xs text-amber-800 shadow-sm"
                role="status"
              >
                {hideTextWarning}
              </p>
            )}
            <div className="absolute right-4 top-16 z-10 flex flex-col items-center text-[9px] text-slate-400">
              <div className="grid size-10 place-items-center rounded-md border border-slate-200 bg-white/85 text-xs font-semibold text-teal-700 shadow-sm">
                {viewMode === "3d" ? "Y ↑" : "TOP"}
              </div>
              <span className="mt-1">
                {viewMode === "3d" ? "UP AXIS" : "PLAN"}
              </span>
            </div>
            <div className="absolute bottom-3 left-4 z-10 rounded bg-white/70 px-2 py-1 text-[9px] text-slate-400">
              {viewMode === "3d"
                ? "Drag to orbit · right-drag to pan · scroll to zoom · Shift-click to find region"
                : "Drag to pan · scroll to zoom · Shift-click to find region"}
            </div>
            <div className="absolute bottom-3 right-4 z-10 flex h-8 items-center overflow-hidden rounded-md border border-slate-200 bg-white/95 text-slate-600 shadow-sm">
              <button
                aria-label="Zoom out"
                className="grid size-8 place-items-center border-r border-slate-200 text-base hover:bg-slate-50"
                onClick={() => zoomBy(1.2)}
                type="button"
              >
                −
              </button>
              <span className="px-3 text-[10px]">Zoom</span>
              <button
                aria-label="Zoom in"
                className="grid size-8 place-items-center border-l border-slate-200 text-base hover:bg-slate-50"
                onClick={() => zoomBy(0.8)}
                type="button"
              >
                +
              </button>
            </div>
          </>
        )}
        {separationDialog && (
          <div className="absolute inset-0 z-20 grid place-items-center bg-slate-900/20 p-4">
            <section
              aria-labelledby="separate-column-title"
              aria-modal="true"
              className="w-full max-w-sm rounded-lg border border-slate-200 bg-white p-4 shadow-xl"
              role="dialog"
            >
              <h2
                className="text-sm font-semibold text-slate-800"
                id="separate-column-title"
              >
                Separate {separationDialog.name}
              </h2>
              <p className="mt-1 text-xs leading-5 text-slate-500">
                Choose a cut axis and position. The result will be two selectable
                elements.
              </p>
              <label className="mt-3 block text-xs font-medium text-slate-600">
                Axis
                <select
                  className="mt-1 h-8 w-full rounded border border-slate-200 bg-white px-2 text-xs"
                  onChange={(event) => {
                    const axis = event.currentTarget.value;
                    if (axis !== "x" && axis !== "y" && axis !== "z") return;
                    setSeparationDialog((current) =>
                      current
                        ? {
                            ...current,
                            axis,
                            error: null,
                          }
                        : current,
                    );
                  }}
                  value={separationDialog.axis}
                >
                  <option value="x">X</option>
                  <option value="y">Y</option>
                  <option value="z">Z</option>
                </select>
              </label>
              <label className="mt-3 block text-xs font-medium text-slate-600">
                Cut position: {Math.round(separationDialog.position * 100)}%
                <input
                  className="mt-2 block w-full accent-teal-700"
                  max={90}
                  min={10}
                  onChange={(event) => {
                    const position = Number(event.currentTarget.value) / 100;
                    setSeparationDialog((current) =>
                      current
                        ? {
                            ...current,
                            position,
                            error: null,
                          }
                        : current,
                    );
                  }}
                  type="range"
                  value={Math.round(separationDialog.position * 100)}
                />
              </label>
              {separationDialog.error && (
                <p className="mt-2 text-xs text-rose-700" role="alert">
                  {separationDialog.error}
                </p>
              )}
              <div className="mt-4 flex justify-end gap-2">
                <button
                  className="h-8 rounded border border-slate-200 px-3 text-xs text-slate-600 hover:bg-slate-50"
                  onClick={() => setSeparationDialog(null)}
                  type="button"
                >
                  Cancel
                </button>
                <button
                  className="h-8 rounded bg-teal-700 px-3 text-xs font-semibold text-white hover:bg-teal-800"
                  onClick={confirmSeparation}
                  type="button"
                >
                  Separate
                </button>
              </div>
            </section>
          </div>
        )}
        {loading && (
          <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center">
            <div className="rounded-lg bg-white/90 px-4 py-3 text-sm text-slate-600 shadow">
              Loading model...
            </div>
          </div>
        )}
        {error && (
          <div
            className="absolute inset-4 grid place-items-center"
            role="alert"
          >
            <p className="max-w-lg rounded-lg border border-rose-300 bg-rose-50 px-4 py-3 text-sm text-rose-800 shadow-lg">
              Could not load this GLB: {error}
            </p>
          </div>
        )}
      </div>
      {gltf && stats && (
        <ModelOverview modelName={modelName} stats={stats} />
      )}
    </div>
  );
}

