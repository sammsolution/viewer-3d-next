"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";

const GlbViewer = dynamic(() => import("./components/GlbViewer"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full items-center justify-center text-sm text-slate-500">
      Starting 3D viewer...
    </div>
  ),
});

export default function Home() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const modelUrlRef = useRef<string | null>(null);
  const [modelUrl, setModelUrl] = useState<string | null>(null);
  const [modelName, setModelName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  useEffect(
    () => () => {
      if (modelUrlRef.current) {
        URL.revokeObjectURL(modelUrlRef.current);
      }
    },
    [],
  );

  function loadModel(file: File | undefined) {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".glb")) {
      setError("Choose a .glb file. Convert the DWG to binary glTF first.");
      return;
    }

    if (modelUrlRef.current) {
      URL.revokeObjectURL(modelUrlRef.current);
    }

    const url = URL.createObjectURL(file);
    modelUrlRef.current = url;
    setModelUrl(url);
    setModelName(file.name);
    setError(null);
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

  return (
    <main className="min-h-screen bg-[#080d18] px-4 py-6 text-slate-100 sm:px-8 sm:py-10">
      <div className="mx-auto flex w-full max-w-[1500px] flex-col gap-6">
        <header className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
          <div>
            <p className="mb-2 text-xs font-semibold tracking-[0.24em] text-cyan-300 uppercase">
              Interactive 3D viewer
            </p>
            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
              Road model
            </h1>
            <p className="mt-2 max-w-2xl text-sm text-slate-400">
              For complete 3D geometry, convert the DWG to a binary glTF (.glb)
              with your CAD software, then open the exported file here.
            </p>
          </div>

          <div className="flex flex-wrap gap-3">
            <button
              className="rounded-lg bg-cyan-300 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-cyan-200"
              onClick={() => fileInputRef.current?.click()}
              type="button"
            >
              {modelUrl ? "Open another GLB" : "Open GLB"}
            </button>
            <input
              ref={fileInputRef}
              accept=".glb,model/gltf-binary"
              className="hidden"
              onChange={handleFileChange}
              type="file"
            />
          </div>
        </header>

        <section
          aria-label="3D model viewer"
          className={`relative h-[70vh] min-h-[420px] overflow-hidden rounded-2xl border bg-[#eef2f6] shadow-2xl shadow-black/30 ${
            isDragging ? "border-cyan-300" : "border-slate-800"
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
            <GlbViewer key={modelUrl} url={modelUrl} />
          ) : (
            <div className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
              <div className="mb-4 grid size-14 place-items-center rounded-2xl border border-slate-300 bg-white text-2xl text-slate-500 shadow-sm">
                3D
              </div>
              <h2 className="text-lg font-semibold text-slate-800">
                No GLB model loaded
              </h2>
              <p className="mt-2 max-w-lg text-sm leading-6 text-slate-500">
                The DWG preview parser cannot reproduce all the 3D objects in
                this drawing. Export the model as a .glb file, then choose it
                above or drag it into this viewer.
              </p>
              <p className="mt-4 text-xs text-slate-400">
                Left-drag to rotate · right-drag to pan · scroll to zoom
              </p>
            </div>
          )}

          {error && (
            <div
              className="absolute inset-x-4 top-4 rounded-lg border border-rose-300 bg-rose-50 px-4 py-3 text-sm text-rose-800 shadow-lg sm:inset-x-5"
              role="alert"
            >
              {error}
            </div>
          )}

          {modelName && (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between border-t border-slate-300/70 bg-white/80 px-4 py-3 text-xs text-slate-600 backdrop-blur sm:px-5">
              <span className="truncate">{modelName}</span>
              <span className="ml-4 shrink-0">
                Left-drag rotate · right-drag pan · scroll zoom
              </span>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
