"use client";

import type {
  AcApDocManager,
  AcApOpenDatabaseOptions,
  AcEdViewMode,
} from "@mlightcad/cad-simple-viewer";
import { useEffect, useRef, useState } from "react";

const workerFiles = {
  dwgParser: "/cad-assets/libredwg-parser-worker.js",
  mtextRender: "/cad-assets/mtext-renderer-worker.js",
};

interface ViewerContext {
  manager: AcApDocManager;
  openOptions: AcApOpenDatabaseOptions;
  panMode: AcEdViewMode;
  selectionMode: AcEdViewMode;
}

let viewerInitialization: Promise<ViewerContext> | null = null;

function initializeViewer(container: HTMLDivElement): Promise<ViewerContext> {
  if (!viewerInitialization) {
    viewerInitialization = Promise.all([
      import("@mlightcad/cad-simple-viewer"),
      import("@mlightcad/data-model"),
      import("@mlightcad/libredwg-converter"),
    ]).then(([viewer, dataModel, dwgParser]) => {
      if (!dataModel.AcDbDatabaseConverterManager.instance.get(dataModel.AcDbFileType.DWG)) {
        const converter = new dwgParser.AcDbLibreDwgConverter({
          convertByEntityType: false,
          parserWorkerUrl: workerFiles.dwgParser,
          useWorker: true,
        });
        dataModel.AcDbDatabaseConverterManager.instance.register(
          dataModel.AcDbFileType.DWG,
          converter,
        );
      }

      const manager = viewer.AcApDocManager.createInstance({
        autoResize: true,
        checkWorkersOnInit: true,
        container,
        webworkerFileUrls: workerFiles,
      });

      if (!manager) {
        throw new Error("The CAD viewer could not be initialized.");
      }

      return {
        manager,
        openOptions: {
          mode: viewer.AcEdOpenMode.Read,
          openViewMode: viewer.AcApOpenViewMode.Extents,
          progressiveRendering: true,
        },
        panMode: viewer.AcEdViewMode.PAN,
        selectionMode: viewer.AcEdViewMode.SELECTION,
      };
    });

    viewerInitialization.catch(() => {
      viewerInitialization = null;
    });
  }

  return viewerInitialization;
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "An unexpected error occurred.";
}

export default function Home() {
  const canvasRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const fontInputRef = useRef<HTMLInputElement>(null);
  const viewerRef = useRef<ViewerContext | null>(null);
  const [isReady, setIsReady] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [currentFile, setCurrentFile] = useState("road_model.dwg");
  const [status, setStatus] = useState("Starting the CAD viewer...");
  const [error, setError] = useState<string | null>(null);
  const [interactionMode, setInteractionMode] = useState<"pan" | "select">(
    "pan",
  );

  async function openDrawing(name: string, content: ArrayBuffer) {
    const viewer = viewerRef.current;
    if (!viewer) {
      throw new Error("The CAD viewer is not ready yet.");
    }

    setError(null);
    setIsLoading(true);
    setStatus(`Opening ${name}...`);

    try {
      const opened = await viewer.manager.openDocument(
        name,
        content,
        viewer.openOptions,
      );
      if (!opened) {
        throw new Error(`The viewer could not open ${name}.`);
      }

      viewer.manager.curView.mode = viewer.panMode;
      setInteractionMode("pan");
      setCurrentFile(name);
      setStatus("Drawing loaded");
    } finally {
      setIsLoading(false);
    }
  }

  useEffect(() => {
    let disposed = false;

    async function loadDefaultDrawing() {
      const container = canvasRef.current;
      if (!container) {
        throw new Error("The drawing canvas is unavailable.");
      }

      const viewer = await initializeViewer(container);
      if (disposed) return;

      viewerRef.current = viewer;
      setIsReady(true);
      setStatus("Loading road_model.dwg...");

      if (!(await viewer.manager.areWorkersReady())) {
        throw new Error("The CAD rendering workers could not be reached.");
      }

      const response = await fetch("/api/road-model");
      if (!response.ok) {
        throw new Error(`Could not load the road model (${response.status}).`);
      }

      const content = await response.arrayBuffer();
      if (disposed) return;
      await openDrawing("road_model.dwg", content);
    }

    void loadDefaultDrawing().catch((loadError: unknown) => {
      if (disposed) return;
      setError(getErrorMessage(loadError));
      setStatus("Unable to load drawing");
      setIsLoading(false);
    });

    return () => {
      disposed = true;
    };
  }, []);

  async function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;

    try {
      await openDrawing(file.name, await file.arrayBuffer());
    } catch (loadError: unknown) {
      setError(getErrorMessage(loadError));
      setStatus("Unable to load drawing");
    }
  }

  async function handleFontFileChange(
    event: React.ChangeEvent<HTMLInputElement>,
  ) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;

    if (!file.name.toLowerCase().endsWith(".shx")) {
      setError("Choose an SHX font file.");
      setStatus("Unable to load SHX font");
      return;
    }

    setError(null);
    setIsLoading(true);
    setStatus(`Loading ${file.name}...`);

    try {
      const { AcApFontUtil } = await import("@mlightcad/cad-simple-viewer");
      const result = await AcApFontUtil.cacheFont(file, undefined, [
        "ENGINEERING",
      ]);
      if (result.status !== "Success") {
        throw new Error(`Could not load ${file.name} (${result.status}).`);
      }

      setStatus("ENGINEERING font loaded; drawing text refreshed");
    } catch (fontError: unknown) {
      setError(getErrorMessage(fontError));
      setStatus("Unable to load SHX font");
    } finally {
      setIsLoading(false);
    }
  }

  function zoomToFit() {
    viewerRef.current?.manager.curView.zoomToFitDrawing();
  }

  function changeInteractionMode(mode: "pan" | "select") {
    const viewer = viewerRef.current;
    if (!viewer) return;

    viewer.manager.curView.mode =
      mode === "pan" ? viewer.panMode : viewer.selectionMode;
    setInteractionMode(mode);
  }

  return (
    <main className="min-h-screen bg-[#080d18] px-4 py-6 text-slate-100 sm:px-8 sm:py-10">
      <div className="mx-auto flex w-full max-w-[1500px] flex-col gap-6">
        <header className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
          <div>
            <p className="mb-2 text-xs font-semibold tracking-[0.24em] text-cyan-300 uppercase">
              Interactive CAD viewer
            </p>
            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
              Road model
            </h1>
            <p className="mt-2 text-sm text-slate-400">
              Drag to pan, scroll to zoom, or switch to Select to inspect
              entities.
            </p>
          </div>

          <div className="flex flex-wrap gap-3">
            <div
              aria-label="Interaction mode"
              className="inline-flex rounded-lg border border-slate-700 bg-slate-900 p-1"
              role="group"
            >
              <button
                aria-pressed={interactionMode === "pan"}
                className={`rounded-md px-3 py-1.5 text-sm font-medium transition ${
                  interactionMode === "pan"
                    ? "bg-cyan-300 text-slate-950"
                    : "text-slate-300 hover:bg-slate-800"
                }`}
                disabled={!isReady || isLoading}
                onClick={() => changeInteractionMode("pan")}
                type="button"
              >
                Pan
              </button>
              <button
                aria-pressed={interactionMode === "select"}
                className={`rounded-md px-3 py-1.5 text-sm font-medium transition ${
                  interactionMode === "select"
                    ? "bg-cyan-300 text-slate-950"
                    : "text-slate-300 hover:bg-slate-800"
                }`}
                disabled={!isReady || isLoading}
                onClick={() => changeInteractionMode("select")}
                type="button"
              >
                Select
              </button>
            </div>
            <button
              className="rounded-lg border border-slate-700 bg-slate-900 px-4 py-2.5 text-sm font-medium transition hover:border-slate-500 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
              disabled={!isReady || isLoading}
              onClick={zoomToFit}
              type="button"
            >
              Zoom to fit
            </button>
            <button
              className="rounded-lg border border-slate-700 bg-slate-900 px-4 py-2.5 text-sm font-medium transition hover:border-slate-500 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
              disabled={!isReady || isLoading}
              onClick={() => fontInputRef.current?.click()}
              type="button"
            >
              Load ENGINEERING.shx
            </button>
            <button
              className="rounded-lg bg-cyan-300 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-cyan-200 disabled:cursor-not-allowed disabled:opacity-50"
              disabled={!isReady || isLoading}
              onClick={() => fileInputRef.current?.click()}
              type="button"
            >
              Open DWG / DXF
            </button>
            <input
              ref={fileInputRef}
              accept=".dwg,.dxf"
              className="hidden"
              onChange={handleFileChange}
              type="file"
            />
            <input
              ref={fontInputRef}
              accept=".shx"
              className="hidden"
              onChange={handleFontFileChange}
              type="file"
            />
          </div>
        </header>

        <section
          aria-label="CAD drawing viewer"
          className="relative h-[70vh] min-h-[420px] overflow-hidden rounded-2xl border border-slate-800 bg-[#111827] shadow-2xl shadow-black/30"
        >
          <div ref={canvasRef} className="absolute inset-0 h-full w-full" />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between gap-4 border-t border-white/10 bg-slate-950/75 px-4 py-3 text-xs backdrop-blur sm:px-5">
            <span className="truncate text-slate-200">{currentFile}</span>
            <span className="shrink-0 text-slate-400">{status}</span>
          </div>
          {error && (
            <div
              className="absolute inset-x-4 top-4 rounded-lg border border-rose-400/30 bg-rose-950/90 px-4 py-3 text-sm text-rose-100 shadow-lg sm:inset-x-5"
              role="alert"
            >
              {error}
            </div>
          )}
          {isLoading && !error && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="rounded-lg border border-slate-700 bg-slate-950/90 px-4 py-3 text-sm text-slate-200 shadow-lg">
                {status}
              </div>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
