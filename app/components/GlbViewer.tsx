"use client";

import {
  Bounds,
  Center,
  Grid,
  OrbitControls,
  useBounds,
  type BoundsApi,
} from "@react-three/drei";
import { Canvas } from "@react-three/fiber";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Mesh, type Object3D } from "three";
import { GLTFLoader, type GLTF } from "three/addons/loaders/GLTFLoader.js";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";

interface GlbViewerProps {
  url: string;
  modelName: string;
}

interface ModelTreeNode {
  id: string;
  label: string;
  object: Object3D;
  children: ModelTreeNode[];
}

interface ModelStats {
  elements: number;
  visibleElements: number;
  meshes: number;
  triangles: number;
}

interface BoundsRef {
  current: BoundsApi | null;
}

function createModelTree(
  object: Object3D,
  counts = new Map<string, number>(),
  isRoot = false,
): ModelTreeNode {
  const type = object.type || "Object";
  const count = (counts.get(type) ?? 0) + 1;
  counts.set(type, count);

  return {
    id: object.uuid,
    label: object.name.trim() || (isRoot ? "Model" : `${type} ${count}`),
    object,
    children: object.children.map((child) =>
      createModelTree(child, counts),
    ),
  };
}

function getModelStats(
  node: ModelTreeNode,
  parentVisible = true,
): ModelStats {
  const isVisible = parentVisible && node.object.visible;
  const mesh = node.object instanceof Mesh ? node.object : null;
  const primitiveCount = mesh
    ? (mesh.geometry.index?.count ??
      mesh.geometry.attributes.position?.count ??
      0)
    : 0;
  const stats: ModelStats = {
    elements: 1,
    visibleElements: isVisible ? 1 : 0,
    meshes: mesh ? 1 : 0,
    triangles: mesh ? Math.floor(primitiveCount / 3) : 0,
  };

  for (const child of node.children) {
    const childStats = getModelStats(child, isVisible);
    stats.elements += childStats.elements;
    stats.visibleElements += childStats.visibleElements;
    stats.meshes += childStats.meshes;
    stats.triangles += childStats.triangles;
  }

  return stats;
}

function BoundsBridge({ boundsRef }: { boundsRef: BoundsRef }) {
  const bounds = useBounds();

  useEffect(() => {
    boundsRef.current = bounds;
    return () => {
      boundsRef.current = null;
    };
  }, [bounds, boundsRef]);

  return null;
}

function VisibilityIcon({ visible }: { visible: boolean }) {
  return (
    <svg
      aria-hidden="true"
      className="size-4"
      fill="none"
      viewBox="0 0 24 24"
    >
      <path
        d="M2.5 12s3.2-6 9.5-6 9.5 6 9.5 6-3.2 6-9.5 6-9.5-6-9.5-6Z"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.6"
      />
      <circle
        cx="12"
        cy="12"
        r="2.5"
        stroke="currentColor"
        strokeWidth="1.6"
      />
      {!visible && (
        <path
          d="m4 4 16 16"
          stroke="currentColor"
          strokeLinecap="round"
          strokeWidth="1.6"
        />
      )}
    </svg>
  );
}

function ModelElements({
  tree,
  stats,
  onToggle,
  onSetAllVisible,
}: {
  tree: ModelTreeNode;
  stats: ModelStats;
  onToggle: (object: Object3D) => void;
  onSetAllVisible: (visible: boolean) => void;
}) {
  const [search, setSearch] = useState("");
  const query = search.trim().toLowerCase();
  const allVisible = stats.visibleElements === stats.elements;

  function renderNode(node: ModelTreeNode, depth = 0): ReactNode {
    const children = node.children.map((child) =>
      renderNode(child, depth + 1),
    );
    const matches =
      !query ||
      node.label.toLowerCase().includes(query) ||
      node.object.type.toLowerCase().includes(query);

    if (!matches && !children.some(Boolean)) return null;

    return (
      <div key={node.id}>
        <div
          className="group flex min-w-0 items-center gap-1 rounded-md py-1.5 pr-2 text-xs text-slate-700 hover:bg-slate-100"
          style={{ paddingLeft: `${8 + Math.min(depth, 7) * 12}px` }}
        >
          <span
            aria-hidden="true"
            className={`size-2 shrink-0 rounded-sm border ${
              node.object instanceof Mesh
                ? "border-teal-600 bg-teal-500"
                : "border-slate-400 bg-slate-300"
            }`}
          />
          <span className="min-w-0 flex-1 truncate" title={node.label}>
            {node.label}
          </span>
          <span className="hidden shrink-0 text-[10px] text-slate-400 group-hover:inline">
            {node.object.type}
          </span>
          <button
            aria-label={`${node.object.visible ? "Hide" : "Show"} ${node.label}`}
            className="grid size-6 shrink-0 place-items-center rounded text-slate-400 transition hover:bg-white hover:text-teal-700 focus-visible:outline-2 focus-visible:outline-teal-600"
            onClick={() => onToggle(node.object)}
            title={node.object.visible ? "Hide element" : "Show element"}
            type="button"
          >
            <VisibilityIcon visible={node.object.visible} />
          </button>
        </div>
        {children}
      </div>
    );
  }

  return (
    <aside
      aria-label="Scene elements"
      className="flex w-[clamp(13rem,20vw,17rem)] shrink-0 flex-col border-r border-slate-200 bg-white"
    >
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-slate-100 px-4">
        <h2 className="text-xs font-semibold text-slate-700">Scene</h2>
        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500">
          {stats.elements}
        </span>
      </header>
      <div className="shrink-0 border-b border-slate-100 px-3 py-3">
        <label className="flex h-8 items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-2.5 text-slate-400 focus-within:border-teal-500 focus-within:ring-2 focus-within:ring-teal-500/10">
          <svg
            aria-hidden="true"
            className="size-3.5 shrink-0"
            fill="none"
            viewBox="0 0 24 24"
          >
            <circle
              cx="10.8"
              cy="10.8"
              r="6.8"
              stroke="currentColor"
              strokeWidth="1.8"
            />
            <path
              d="m16 16 4.5 4.5"
              stroke="currentColor"
              strokeLinecap="round"
              strokeWidth="1.8"
            />
          </svg>
          <input
            aria-label="Search elements"
            className="min-w-0 flex-1 bg-transparent text-xs text-slate-700 outline-none placeholder:text-slate-400"
            onChange={(event) => setSearch(event.currentTarget.value)}
            placeholder="Search elements..."
            value={search}
          />
        </label>
        <div className="mt-2 flex items-center justify-between text-[10px]">
          <span className="text-slate-400">
            {stats.visibleElements} of {stats.elements} visible
          </span>
          <button
            className="font-medium text-teal-700 hover:text-teal-900"
            onClick={() => onSetAllVisible(!allVisible)}
            type="button"
          >
            {allVisible ? "Hide all" : "Show all"}
          </button>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
        {renderNode(tree)}
      </div>
      <div className="shrink-0 border-t border-slate-100 px-3 py-2 text-[10px] text-slate-400">
        Click the eye to toggle visibility
      </div>
    </aside>
  );
}

export default function GlbViewer({ url, modelName }: GlbViewerProps) {
  const [loadedModel, setLoadedModel] = useState<{
    url: string;
    gltf: GLTF;
  } | null>(null);
  const [loadFailure, setLoadFailure] = useState<{
    url: string;
    message: string;
  } | null>(null);
  const [, setVisibilityRevision] = useState(0);
  const boundsRef = useRef<BoundsApi | null>(null);
  const controlsRef = useRef<OrbitControlsImpl | null>(null);

  const gltf = loadedModel?.url === url ? loadedModel.gltf : null;
  const error = loadFailure?.url === url ? loadFailure.message : null;
  const loading = !gltf && !error;
  const tree = useMemo(
    () => (gltf ? createModelTree(gltf.scene, new Map(), true) : null),
    [gltf],
  );
  const stats = tree ? getModelStats(tree) : null;

  useEffect(() => {
    let cancelled = false;

    new GLTFLoader().load(
      url,
      (loaded) => {
        if (cancelled) return;
        setLoadedModel({ url, gltf: loaded });
      },
      undefined,
      (loadError: unknown) => {
        if (cancelled) return;
        setLoadFailure({
          url,
          message:
            loadError instanceof Error
              ? loadError.message
              : "The GLB file could not be loaded.",
        });
      },
    );

    return () => {
      cancelled = true;
    };
  }, [url]);

  function toggleVisibility(object: Object3D) {
    object.visible = !object.visible;
    setVisibilityRevision((revision) => revision + 1);
  }

  function setAllVisible(visible: boolean) {
    if (!gltf) return;
    let changed = false;
    gltf.scene.traverse((object) => {
      if (object.visible !== visible) {
        object.visible = visible;
        changed = true;
      }
    });
    if (changed) {
      setVisibilityRevision((revision) => revision + 1);
    }
  }

  function fitView() {
    boundsRef.current?.refresh().fit().clip();
  }

  function resetView() {
    controlsRef.current?.reset();
    fitView();
  }

  function zoomBy(factor: number) {
    const controls = controlsRef.current;
    if (!controls) return;

    const offset = controls.object.position
      .clone()
      .sub(controls.target)
      .multiplyScalar(factor);
    controls.object.position.copy(controls.target).add(offset);
    controls.update();
  }

  return (
    <div className="absolute inset-0 flex">
      {gltf && tree && stats ? (
        <ModelElements
          onSetAllVisible={setAllVisible}
          onToggle={toggleVisibility}
          stats={stats}
          tree={tree}
        />
      ) : (
        <aside className="flex w-[clamp(13rem,20vw,17rem)] shrink-0 flex-col border-r border-slate-200 bg-white">
          <div className="flex h-12 items-center border-b border-slate-100 px-4 text-xs font-semibold text-slate-700">
            Scene
          </div>
          <p className="px-4 py-4 text-xs leading-5 text-slate-400">
            {loading ? "Loading model elements..." : "Elements are unavailable."}
          </p>
        </aside>
      )}
      <div className="relative flex min-w-0 flex-1 flex-col">
        <div className="relative min-h-0 flex-1 bg-[#f1f4f7]">
        {gltf && (
          <Canvas
            camera={{ fov: 45, position: [6, 5, 8] }}
            className="absolute inset-0 h-full w-full"
            gl={{ antialias: true }}
          >
            <color attach="background" args={["#f1f4f7"]} />
            <ambientLight intensity={1.1} />
            <directionalLight intensity={2.2} position={[8, 12, 8]} />
            <directionalLight intensity={0.8} position={[-8, 4, -6]} />
            <Bounds fit clip observe margin={1.2}>
              <BoundsBridge boundsRef={boundsRef} />
              <Center>
                <group rotation={[-Math.PI / 2, 0, 0]}>
                  <primitive object={gltf.scene} />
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
              dampingFactor={0.12}
              enableDamping
              makeDefault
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
              <div className="flex h-8 items-center gap-2 rounded-md border border-slate-200/80 bg-white/90 px-3 text-[10px] font-medium text-slate-500 shadow-sm backdrop-blur">
                <span className="size-1.5 rounded-full bg-teal-600" />
                <span>Perspective</span>
                <span className="text-slate-300">/</span>
                <span>Shaded</span>
              </div>
              <div className="flex gap-1.5">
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
            <div className="absolute right-4 top-16 z-10 flex flex-col items-center text-[9px] text-slate-400">
              <div className="grid size-10 place-items-center rounded-md border border-slate-200 bg-white/85 text-xs font-semibold text-teal-700 shadow-sm">
                Y ↑
              </div>
              <span className="mt-1">UP AXIS</span>
            </div>
            <div className="absolute bottom-3 left-4 z-10 rounded bg-white/70 px-2 py-1 text-[9px] text-slate-400">
              Drag to orbit · right-drag to pan · scroll to zoom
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
          <section
            aria-label="Model overview"
            className="shrink-0 border-t border-slate-200 bg-white px-4 py-3 sm:px-5"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold text-slate-700">
                Model overview
              </h2>
              <span className="text-[10px] text-slate-400">{modelName}</span>
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <StatCard label="Elements" value={stats.elements} />
              <StatCard label="Visible" value={stats.visibleElements} />
              <StatCard label="Meshes" value={stats.meshes} />
              <StatCard label="Triangles" value={stats.triangles} />
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

function StatCard({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-md border border-slate-100 bg-slate-50/80 px-3 py-2">
      <p className="text-[10px] text-slate-400">{label}</p>
      <p className="mt-0.5 text-sm font-semibold tabular-nums text-slate-700">
        {new Intl.NumberFormat().format(value)}
      </p>
    </div>
  );
}
