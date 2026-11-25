"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import { useModelStore } from "./stores/model-store";

const GlbViewer = dynamic(() => import("./components/GlbViewer"), {
  ssr: false,
  loading: () => (
    <div className="absolute inset-0 grid place-items-center bg-[#f1f4f7] text-sm text-slate-500">
      Starting 3D viewer...
    </div>
  ),
});

const EMPTY_RENAMED_ELEMENTS: Record<string, string> = {};

export default function Home() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const model = useModelStore((state) => state.model);
  const isRestoring = useModelStore((state) => state.isRestoring);
  const isSaving = useModelStore((state) => state.isSaving);
  const storageError = useModelStore((state) => state.error);
  const restoreModel = useModelStore((state) => state.restoreModel);
  const saveModel = useModelStore((state) => state.saveModel);
  const renameElement = useModelStore((state) => state.renameElement);
  const addElementSeparation = useModelStore(
    (state) => state.addElementSeparation,
  );
  const restoreElementSeparation = useModelStore(
    (state) => state.restoreElementSeparation,
  );
  const removeAuxSceneLayers = useModelStore(
    (state) => state.removeAuxSceneLayers,
  );
  const createFilterModel = useModelStore((state) => state.createFilterModel);
  const importFilterModel = useModelStore((state) => state.importFilterModel);
  const deleteFilterModel = useModelStore((state) => state.deleteFilterModel);
  const setActiveFilterModel = useModelStore(
    (state) => state.setActiveFilterModel,
  );
  const createRegion = useModelStore((state) => state.createRegion);
  const updateRegion = useModelStore((state) => state.updateRegion);
  const setRegionAble = useModelStore((state) => state.setRegionAble);
  const deleteRegion = useModelStore((state) => state.deleteRegion);
  const addRegionElement = useModelStore((state) => state.addRegionElement);
  const removeRegionElement = useModelStore(
    (state) => state.removeRegionElement,
  );
  const error = validationError ?? storageError;
  const modelUrl = model?.url ?? null;
  const modelName = model?.name ?? null;
  const renamedElements = model?.renamedElements ?? EMPTY_RENAMED_ELEMENTS;
  const elementSeparations = model?.elementSeparations ?? [];
  const removedSceneLayers = model?.removedSceneLayers ?? 0;
  const filterModels = model?.filterModels ?? [];
  const activeFilterId = model?.activeFilterId ?? null;
  const filterActions = useMemo(
    () => ({
      createFilterModel,
      importFilterModel,
      deleteFilterModel,
      setActiveFilterModel,
      createRegion,
      updateRegion,
      setRegionAble,
      deleteRegion,
      addRegionElement,
      removeRegionElement,
    }),
    [
      addRegionElement,
      createFilterModel,
      importFilterModel,
      createRegion,
      deleteFilterModel,
      deleteRegion,
      removeRegionElement,
      setRegionAble,
      setActiveFilterModel,
      updateRegion,
    ],
  );

  useEffect(() => {
    void restoreModel();
  }, [restoreModel]);

  function loadModel(file: File | undefined) {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".glb")) {
      setValidationError(
        "Choose a .glb file. Convert the DWG to binary glTF first.",
      );
      return;
    }

    setValidationError(null);
    void saveModel(file);
  }

  function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    loadModel(file);
  }

  function handleDrop(event: React.DragEvent<HTMLElement>) {
    event.preventDefault();
    setIsDragging(false);
    loadModel(event.dataTransfer.files[0]);
  }

  const displayName =
    modelName?.replace(/\.glb$/i, "") ||
    (isRestoring ? "Restoring model" : "Road model");

  return (
    <main className="flex h-dvh flex-col overflow-hidden bg-[#f4f6f9] font-sans text-slate-800">
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <div className="grid size-7 shrink-0 place-items-center rounded-md bg-teal-700 text-white">
            <svg
              aria-hidden="true"
              className="size-4"
              fill="none"
              viewBox="0 0 24 24"
            >
              <path
                d="m12 2.8 8 4.6v9.2l-8 4.6-8-4.6V7.4l8-4.6Z"
                stroke="currentColor"
                strokeLinejoin="round"
                strokeWidth="1.7"
              />
              <path
                d="m4.4 7.6 7.6 4.5 7.6-4.5M12 12.1v8.7"
                stroke="currentColor"
                strokeLinejoin="round"
                strokeWidth="1.5"
              />
            </svg>
          </div>
          <span className="text-sm font-bold tracking-tight text-slate-800">
            Model workspace
          </span>
          <span className="hidden h-5 w-px bg-slate-200 sm:block" />
          <nav
            aria-label="Breadcrumb"
            className="hidden min-w-0 items-center gap-2 text-xs text-slate-500 sm:flex"
          >
            <span>Workspace</span>
            <span aria-hidden="true">/</span>
            <span className="truncate text-slate-700">{displayName}</span>
          </nav>
        </div>
        <div className="flex shrink-0 items-center gap-2 text-xs text-slate-500">
          <span className="size-1.5 rounded-full bg-emerald-500" />
          <span className="hidden sm:inline">Local preview</span>
        </div>
      </header>

      <section className="flex h-16 shrink-0 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <div className="grid size-9 shrink-0 place-items-center rounded-lg border border-slate-200 bg-slate-50 text-slate-500">
            <svg
              aria-hidden="true"
              className="size-4"
              fill="none"
              viewBox="0 0 24 24"
            >
              <path
                d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z"
                stroke="currentColor"
                strokeLinejoin="round"
                strokeWidth="1.6"
              />
              <path
                d="m4.3 7.7 7.7 4.4 7.7-4.4M12 12.1v8.6"
                stroke="currentColor"
                strokeLinejoin="round"
                strokeWidth="1.4"
              />
            </svg>
          </div>
          <div className="min-w-0">
            <h1 className="truncate text-sm font-semibold text-slate-800">
              {displayName}
            </h1>
            <p className="truncate text-xs text-slate-500">
              {modelName ?? "Import a GLB model to begin"}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            className="inline-flex items-center gap-2 rounded-md bg-teal-700 px-3 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-teal-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 disabled:cursor-wait disabled:opacity-60"
            disabled={isRestoring || isSaving}
            onClick={() => fileInputRef.current?.click()}
            type="button"
          >
            <svg
              aria-hidden="true"
              className="size-4"
              fill="none"
              viewBox="0 0 24 24"
            >
              <path
                d="M12 15V4m0 0L8 8m4-4 4 4M5 14v5h14v-5"
                stroke="currentColor"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="1.8"
              />
            </svg>
            <span>
              {isSaving
                ? "Saving model…"
                : modelUrl
                  ? "Upload another model"
                  : "Upload model"}
            </span>
          </button>
          <input
            ref={fileInputRef}
            accept=".glb,model/gltf-binary"
            className="hidden"
            disabled={isRestoring || isSaving}
            onChange={handleFileChange}
            type="file"
          />
        </div>
      </section>

      <section
        aria-label="3D model workspace"
        className={`relative flex min-h-0 flex-1 overflow-hidden border-b ${
          isDragging
            ? "border-teal-500 ring-2 ring-inset ring-teal-500/30"
            : "border-slate-200"
        }`}
        onDragEnter={(event) => {
          event.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={(event) => {
          event.preventDefault();
          setIsDragging(false);
        }}
        onDragOver={(event) => event.preventDefault()}
        onDrop={handleDrop}
      >
        {modelUrl ? (
          <GlbViewer
            key={modelUrl}
            modelName={modelName ?? "Model"}
            onRename={renameElement}
            elementSeparations={elementSeparations}
            onSeparateElement={addElementSeparation}
            onRestoreElementSeparation={restoreElementSeparation}
            onRemoveAuxSceneLayers={removeAuxSceneLayers}
            removedSceneLayers={removedSceneLayers}
            renamedElements={renamedElements}
            url={modelUrl}
            filterModels={filterModels}
            activeFilterId={activeFilterId}
            filterActions={filterActions}
          />
        ) : (
          <>
            <aside className="hidden w-[clamp(13rem,20vw,17rem)] shrink-0 flex-col border-r border-slate-200 bg-white md:flex">
              <div className="flex h-12 items-center justify-between border-b border-slate-100 px-4">
                <h2 className="text-xs font-semibold text-slate-700">Scene</h2>
                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500">
                  0
                </span>
              </div>
              <p className="px-4 py-4 text-xs leading-5 text-slate-400">
                Upload a GLB to browse and control its elements.
              </p>
            </aside>
            <div className="flex min-w-0 flex-1 items-center justify-center bg-[#f1f4f7] p-6">
              <div className="max-w-md rounded-xl border border-slate-200 bg-white px-8 py-9 text-center shadow-sm">
                <div className="mx-auto mb-4 grid size-12 place-items-center rounded-xl bg-teal-50 text-sm font-bold text-teal-700">
                  3D
                </div>
                <h2 className="text-base font-semibold text-slate-800">
                  {isRestoring ? "Restoring saved model" : "No model loaded"}
                </h2>
                <p className="mt-2 text-sm leading-6 text-slate-500">
                  {isRestoring
                    ? "Loading your saved GLB from this browser..."
                    : "Choose a GLB exported from your CAD software, or drag one into this workspace."}
                </p>
                <p className="mt-4 text-xs text-slate-400">
                  Left-drag to orbit · right-drag to pan · scroll to zoom
                </p>
              </div>
            </div>
          </>
        )}

        {error && (
          <div
            className="absolute left-4 top-4 z-30 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 shadow-lg"
            role="alert"
          >
            {error}
          </div>
        )}
      </section>

      <footer className="flex h-7 shrink-0 items-center justify-between bg-white px-4 text-[10px] text-slate-500 sm:px-6">
        <span>
          {modelUrl
            ? "Saved in this browser"
            : isRestoring
              ? "Restoring saved model"
              : "Ready to load a model"}
        </span>
        <span className="hidden sm:inline">
          {modelUrl
            ? "GLB · IndexedDB"
            : "DWG files must be converted to GLB"}
        </span>
      </footer>
    </main>
  );
}
