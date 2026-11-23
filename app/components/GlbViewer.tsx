"use client";

import {
  Bounds,
  Center,
  OrbitControls,
} from "@react-three/drei";
import { Canvas } from "@react-three/fiber";
import { useEffect, useState } from "react";
import { GLTFLoader, type GLTF } from "three/addons/loaders/GLTFLoader.js";

interface GlbViewerProps {
  url: string;
}

export default function GlbViewer({ url }: GlbViewerProps) {
  const [loadedModel, setLoadedModel] = useState<{
    url: string;
    gltf: GLTF;
  } | null>(null);
  const [loadFailure, setLoadFailure] = useState<{
    url: string;
    message: string;
  } | null>(null);

  const gltf = loadedModel?.url === url ? loadedModel.gltf : null;
  const error = loadFailure?.url === url ? loadFailure.message : null;
  const loading = !gltf && !error;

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

  return (
    <div className="absolute inset-0">
      {gltf && (
        <Canvas
          camera={{ fov: 45, position: [6, 5, 8] }}
          className="h-full w-full"
          gl={{ antialias: true }}
        >
          <color attach="background" args={["#eef2f6"]} />
          <ambientLight intensity={1.1} />
          <directionalLight intensity={2.2} position={[8, 12, 8]} />
          <directionalLight intensity={0.8} position={[-8, 4, -6]} />
          <Bounds fit clip observe margin={1.2}>
            <Center>
              <group rotation={[-Math.PI / 2, 0, 0]}>
                <primitive object={gltf.scene} />
              </group>
            </Center>
          </Bounds>
          <OrbitControls
            dampingFactor={0.12}
            enableDamping
            makeDefault
            maxDistance={1e7}
            minDistance={0.01}
            rotateSpeed={0.25}
          />
        </Canvas>
      )}
      {loading && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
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
  );
}
