"use client";

import { useEffect, useMemo, useState } from "react";
import {
  createSceneTree,
  getModelSelectionId,
  getModelStats,
} from "./scene_list/scene-tree";
import { splitMergedColumnMeshes } from "./main_view/model-geometry";
import {
  Color,
  Mesh,
  type Material,
  type Object3D,
} from "three";
import { GLTFLoader, type GLTF } from "three/addons/loaders/GLTFLoader.js";
import { FilterModelsList } from "./filter_models_list/FilterModelsList";
import { MainView } from "./main_view/MainView";
import { getExpandableIds, SceneList } from "./scene_list/SceneList";
import type {
  GlbViewerProps,
  ModelTreeNode,
} from "./viewer-types";

function getAncestorIds(
  node: ModelTreeNode,
  targetId: string,
  ancestors: string[] = [],
): string[] | null {
  if (node.id === targetId) return ancestors;

  for (const child of node.children) {
    const result = getAncestorIds(child, targetId, [...ancestors, node.id]);
    if (result) return result;
  }

  return null;
}

export default function GlbViewer({
  url,
  modelName,
  renamedElements,
  onRename,
  filterModels,
  activeFilterId,
  filterActions,
}: GlbViewerProps) {
  const [loadedModel, setLoadedModel] = useState<{
    url: string;
    gltf: GLTF;
  } | null>(null);
  const [loadFailure, setLoadFailure] = useState<{
    url: string;
    message: string;
  } | null>(null);
  const [, setVisibilityRevision] = useState(0);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [addingToRegion, setAddingToRegion] = useState<{
    filterId: string;
    regionId: string;
  } | null>(null);
  const [expandedModel, setExpandedModel] = useState<{
    treeId: string;
    ids: Set<string>;
  } | null>(null);

  const gltf = loadedModel?.url === url ? loadedModel.gltf : null;
  const error = loadFailure?.url === url ? loadFailure.message : null;
  const loading = !gltf && !error;
  const tree = useMemo(
    () => (gltf ? createSceneTree(gltf.scene, renamedElements) : null),
    [gltf, renamedElements],
  );
  const treeNodeIndexes = useMemo(() => {
    const byId = new Map<string, ModelTreeNode>();
    const byStableId = new Map<string, ModelTreeNode>();
    const byName = new Map<string, ModelTreeNode[]>();
    function indexNode(node: ModelTreeNode) {
      byId.set(node.id, node);
      byStableId.set(node.stableId, node);
      const normalizedName = node.label.trim().toLowerCase();
      if (normalizedName) {
        const nodes = byName.get(normalizedName) ?? [];
        nodes.push(node);
        byName.set(normalizedName, nodes);
      }
      node.children.forEach(indexNode);
    }
    if (tree) indexNode(tree);
    return { byId, byStableId, byName };
  }, [tree]);
  const activeFilterElementIds = useMemo(() => {
    const activeFilter = filterModels.find(
      (filter) => filter.id === activeFilterId,
    );
    return new Set(
      activeFilter?.sensor_lists.flatMap((region) => region.element_ids) ?? [],
    );
  }, [activeFilterId, filterModels]);
  const expandedIds = useMemo(
    () =>
      !tree
        ? new Set<string>()
        : expandedModel?.treeId === tree.id
          ? expandedModel.ids
          : new Set(getExpandableIds(tree)),
    [expandedModel, tree],
  );
  const stats = tree ? getModelStats(tree.object) : null;

  useEffect(() => {
    let cancelled = false;

    new GLTFLoader().load(
      url,
      (loaded) => {
        if (cancelled) return;
        splitMergedColumnMeshes(loaded.scene);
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

  useEffect(() => {
    if (!gltf) return;
    const highlights = new Map<Mesh, string>();
    for (const stableId of activeFilterElementIds) {
      const node = treeNodeIndexes.byStableId.get(stableId);
      node?.object.traverse((object) => {
        if (object instanceof Mesh && !highlights.has(object)) {
          highlights.set(object, "#14b8a6");
        }
      });
    }
    for (const id of selectedIds) {
      const selectedObject = gltf.scene.getObjectByProperty("uuid", id);
      selectedObject?.traverse((object) => {
        if (object instanceof Mesh) highlights.set(object, "#ff3030");
      });
    }
    if (!highlights.size) return;

    const originalMaterials = new Map<Mesh, Material | Material[]>();
    const highlightedMaterials: Material[] = [];

    for (const [object, color] of highlights) {
      const originalMaterial = object.material;
      originalMaterials.set(object, originalMaterial);

      const createHighlightMaterial = (material: Material) => {
        const highlighted = material.clone();
        if ("color" in highlighted && highlighted.color instanceof Color) {
          highlighted.color.set(color);
        }
        if (
          "emissive" in highlighted &&
          highlighted.emissive instanceof Color
        ) {
          highlighted.emissive.set(
            color === "#ff3030" ? "#ff2020" : "#0f766e",
          );
          if ("emissiveIntensity" in highlighted) {
            highlighted.emissiveIntensity = color === "#ff3030" ? 0.35 : 0.2;
          }
        }
        highlightedMaterials.push(highlighted);
        return highlighted;
      };

      object.material = Array.isArray(originalMaterial)
        ? originalMaterial.map(createHighlightMaterial)
        : createHighlightMaterial(originalMaterial);
    }

    return () => {
      for (const [object, material] of originalMaterials) {
        object.material = material;
      }
      for (const material of highlightedMaterials) {
        material.dispose();
      }
    };
  }, [activeFilterElementIds, gltf, selectedIds, treeNodeIndexes]);

  function selectElement(
    id: string,
    additive: boolean,
    assignToRegion = true,
    pickedObject?: Object3D,
  ) {
    if (!id) {
      setSelectedIds(new Set());
      return;
    }

    const isDeselecting = additive && selectedIds.has(id);
    if (!isDeselecting && tree) {
      const ancestors = getAncestorIds(tree, id) ?? [];
      if (ancestors.length) {
        setExpandedModel((current) => {
          const ids =
            current?.treeId === tree.id
              ? current.ids
              : new Set(getExpandableIds(tree));
          const next = new Set(ids);
          for (const ancestor of ancestors) next.add(ancestor);
          return { treeId: tree.id, ids: next };
        });
      }
    }

    setSelectedIds((current) => {
      const next = new Set(additive ? current : []);
      if (additive && next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

    if (
      assignToRegion &&
      addingToRegion &&
      addingToRegion.filterId === activeFilterId
    ) {
      let node = treeNodeIndexes.byId.get(id);
      let currentObject =
        pickedObject ?? gltf?.scene.getObjectByProperty("uuid", id) ?? null;
      while (!node && currentObject) {
        node = treeNodeIndexes.byId.get(currentObject.uuid);
        currentObject = currentObject.parent;
      }
      if (node) {
        filterActions.addRegionElement(
          addingToRegion.filterId,
          addingToRegion.regionId,
          node.stableId,
          node.label,
        );
      }
    }
  }

  function toggleExpanded(id: string) {
    if (!tree) return;
    setExpandedModel((current) => {
      const ids =
        current?.treeId === tree.id
          ? current.ids
          : new Set(getExpandableIds(tree));
      const next = new Set(ids);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return { treeId: tree.id, ids: next };
    });
  }

  function setAllExpanded(expanded: boolean) {
    if (!tree) return;
    setExpandedModel({
      treeId: tree.id,
      ids: new Set(expanded ? getExpandableIds(tree) : []),
    });
  }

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

  return (
    <div className="absolute inset-0 flex">
      {gltf && tree && stats ? (
        <>
          <SceneList
            onRename={onRename}
            onSetAllVisible={setAllVisible}
            onSetAllExpanded={setAllExpanded}
            onSelect={selectElement}
            onToggle={toggleVisibility}
            onToggleExpanded={toggleExpanded}
            expandedIds={expandedIds}
            selectedIds={selectedIds}
            stats={stats}
            tree={tree}
          />
          <FilterModelsList
            activeFilterId={activeFilterId}
            addingToRegion={addingToRegion}
            filterActions={filterActions}
            filterModels={filterModels}
            resolveElementId={(stableId) => {
              const node = treeNodeIndexes.byStableId.get(stableId);
              return node
                ? { stableId: node.stableId, name: node.label }
                : null;
            }}
            resolveElementsByName={(name) =>
              (treeNodeIndexes.byName.get(name.trim().toLowerCase()) ?? []).map(
                (node) => ({ stableId: node.stableId, name: node.label }),
              )
            }
            onSelectStableElement={(stableId) => {
              const node = treeNodeIndexes.byStableId.get(stableId);
              if (node) selectElement(node.id, false, false);
            }}
            onSetAddingToRegion={setAddingToRegion}
          />
        </>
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
      <MainView
        error={error}
        gltf={gltf}
        loading={loading}
        modelName={modelName}
        onPick={(object, additive) =>
          selectElement(getModelSelectionId(object), additive, true, object)
        }
        stats={stats}
      />
    </div>
  );
}
