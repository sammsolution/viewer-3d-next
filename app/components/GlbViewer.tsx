"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  createSceneTree,
  getExpandableIds,
  getModelSelectionId,
  getModelStats,
} from "./scene_list/scene-tree";
import {
  applyAutoTextClipping,
  getDefaultSplitAxis,
  getAuxSceneWrapperLayerCount,
  removeAuxSceneWrapperLayers,
  splitMergedColumnMeshes,
  splitObjectAtPlane,
} from "./main_view/model-geometry";
import {
  Color,
  Mesh,
  Scene,
  type Material,
  type Object3D,
} from "three";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { GLTFLoader, type GLTF } from "three/addons/loaders/GLTFLoader.js";
import configs from "../configs/configs";
import { MainView } from "./main_view/MainView";
import type {
  GlbViewerProps,
  ModelTreeNode,
} from "./viewer-types";
import type { ElementSeparation, SplitAxis } from "../lib/model-storage";

const SceneList = dynamic(() =>
  import("./scene_list/SceneList").then((module) => module.SceneList),
);
const FilterModelsList = dynamic(() =>
  import("./filter_models_list/FilterModelsList").then(
    (module) => module.FilterModelsList,
  ),
);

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

function findTreeNodeByStableId(
  node: ModelTreeNode,
  stableId: string,
): ModelTreeNode | null {
  if (node.stableId === stableId) return node;
  for (const child of node.children) {
    const result = findTreeNodeByStableId(child, stableId);
    if (result) return result;
  }
  return null;
}

export default function GlbViewer({
  url,
  modelName,
  renamedElements,
  elementSeparations,
  removedSceneLayers,
  onSeparateElement,
  onRestoreElementSeparation,
  onRemoveAuxSceneLayers,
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
  const [hideTextWarning, setHideTextWarning] = useState<string | null>(null);
  const [sceneRevision, setSceneRevision] = useState(0);
  const [, setVisibilityRevision] = useState(0);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [filterRegionScrollRequest, setFilterRegionScrollRequest] = useState<{
    stableId: string;
    regionId: string;
    requestId: number;
  } | null>(null);
  const [isFilterModelsCollapsed, setIsFilterModelsCollapsed] = useState(false);
  const [addingToRegion, setAddingToRegion] = useState<{
    filterId: string;
    regionId: string;
  } | null>(null);
  const [expandedModel, setExpandedModel] = useState<{
    treeId: string;
    ids: Set<string>;
  } | null>(null);
  const latestModelStructure = useRef({
    renamedElements,
    elementSeparations,
    removedSceneLayers,
  });
  const restoreHighlightsRef = useRef<(() => void) | null>(null);
  const filterRegionScrollRequestId = useRef(0);

  const gltf = loadedModel?.url === url ? loadedModel.gltf : null;
  const error = loadFailure?.url === url ? loadFailure.message : null;
  const loading = !gltf && !error;
  const removableSceneLayers = gltf
    ? getAuxSceneWrapperLayerCount(gltf.scene)
    : 0;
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
  const selectedColumn = useMemo(() => {
    if (selectedIds.size !== 1 || !tree) return null;
    const node = treeNodeIndexes.byId.get([...selectedIds][0]);
    if (!node || node.object.userData.isColumnGroup !== true) return null;
    try {
      return {
        stableId: node.stableId,
        name: node.label,
        defaultAxis: getDefaultSplitAxis(node.object),
      };
    } catch {
      return null;
    }
  }, [selectedIds, tree, treeNodeIndexes]);
  const restorableSeparation = useMemo(() => {
    if (selectedIds.size !== 1 || !tree) return null;
    const selectedNode = treeNodeIndexes.byId.get([...selectedIds][0]);
    if (!selectedNode) return null;

    const ancestors = (getAncestorIds(tree, selectedNode.id) ?? [])
      .reverse()
      .map((id) => treeNodeIndexes.byId.get(id))
      .filter((node): node is ModelTreeNode => node !== undefined);
    const splitNode = [selectedNode, ...ancestors].find((node) =>
      elementSeparations.some(
        (separation) => separation.stableId === node.stableId,
      ),
    );
    return splitNode
      ? { stableId: splitNode.stableId, name: splitNode.label }
      : null;
  }, [elementSeparations, selectedIds, tree, treeNodeIndexes]);

  useEffect(() => {
    latestModelStructure.current = {
      renamedElements,
      elementSeparations,
      removedSceneLayers,
    };
  }, [elementSeparations, removedSceneLayers, renamedElements]);

  useEffect(() => {
    let cancelled = false;

    new GLTFLoader().load(
      url,
      (loaded) => {
        if (cancelled) return;
        try {
          splitMergedColumnMeshes(loaded.scene);
          const removedLayers = removeAuxSceneWrapperLayers(
            loaded.scene,
            latestModelStructure.current.removedSceneLayers,
          );
          if (removedLayers !== latestModelStructure.current.removedSceneLayers) {
            throw new Error(
              "The saved extra scene layers could not be restored.",
            );
          }
          for (const separation of latestModelStructure.current.elementSeparations) {
            const root = createSceneTree(
              loaded.scene,
              latestModelStructure.current.renamedElements,
            );
            const target = findTreeNodeByStableId(
              root,
              separation.stableId,
            );
            if (!target) {
              throw new Error(
                `Could not restore a saved separation for "${separation.stableId}".`,
              );
            }
            splitObjectAtPlane(
              target.object,
              separation.axis,
              separation.position,
              target.label,
            );
          }
          const textClipped =
            !configs.hideText || applyAutoTextClipping(loaded.scene);
          setHideTextWarning(
            textClipped
              ? null
              : "Text hiding is enabled, but no clear lower text layer was detected.",
          );
          setLoadedModel({ url, gltf: loaded });
        } catch (loadError: unknown) {
          setLoadFailure({
            url,
            message:
              loadError instanceof Error
                ? loadError.message
                : "A saved column separation could not be restored.",
          });
        }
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
  }, [sceneRevision, url]);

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

    let restored = false;
    const restoreHighlights = () => {
      if (restored) return;
      restored = true;
      for (const [object, material] of originalMaterials) {
        object.material = material;
      }
      for (const material of highlightedMaterials) {
        material.dispose();
      }
      if (restoreHighlightsRef.current === restoreHighlights) {
        restoreHighlightsRef.current = null;
      }
    };
    restoreHighlightsRef.current = restoreHighlights;
    return restoreHighlights;
  }, [activeFilterElementIds, gltf, selectedIds, treeNodeIndexes]);

  function resolveTreeNode(id: string, pickedObject?: Object3D) {
    let node = treeNodeIndexes.byId.get(id);
    let currentObject =
      pickedObject ?? gltf?.scene.getObjectByProperty("uuid", id) ?? null;
    while (!node && currentObject) {
      node = treeNodeIndexes.byId.get(currentObject.uuid);
      currentObject = currentObject.parent;
    }
    return node ?? null;
  }

  function scrollToElementRegion(stableId: string, preferredRegionId?: string) {
    const activeFilter = filterModels.find(
      (filter) => filter.id === activeFilterId,
    );
    const preferredRegion = activeFilter?.sensor_lists.find(
      (region) => region.id === preferredRegionId,
    );
    const matchingActiveFilter = activeFilter?.sensor_lists.some((region) =>
      region.element_ids.includes(stableId),
    )
      ? activeFilter
      : null;
    const targetFilter =
      (preferredRegion && activeFilter) ||
      matchingActiveFilter ||
      filterModels.find((filter) =>
        filter.sensor_lists.some((region) =>
          region.element_ids.includes(stableId),
        ),
      );
    const targetRegion =
      preferredRegion ??
      targetFilter?.sensor_lists.find((region) =>
        region.element_ids.includes(stableId),
      );
    if (!targetFilter || !targetRegion) {
      setFilterRegionScrollRequest(null);
      return;
    }

    if (targetFilter.id !== activeFilterId) {
      setAddingToRegion(null);
      filterActions.setActiveFilterModel(targetFilter.id);
    }
    setIsFilterModelsCollapsed(false);
    setFilterRegionScrollRequest({
      stableId,
      regionId: targetRegion.id,
      requestId: ++filterRegionScrollRequestId.current,
    });
  }

  function selectElement(
    id: string,
    additive: boolean,
    assignToRegion = true,
    pickedObject?: Object3D,
    scrollToRegion = false,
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

    const shouldAssignToRegion =
      assignToRegion &&
      addingToRegion &&
      addingToRegion.filterId === activeFilterId;
    const node =
      pickedObject || shouldAssignToRegion
        ? resolveTreeNode(id, pickedObject)
        : null;

    if (shouldAssignToRegion && addingToRegion && node) {
      filterActions.addRegionElement(
        addingToRegion.filterId,
        addingToRegion.regionId,
        node.stableId,
        node.label,
      );
    }
    if (pickedObject && node && scrollToRegion) {
      scrollToElementRegion(
        node.stableId,
        shouldAssignToRegion ? addingToRegion?.regionId : undefined,
      );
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

  function separateSelectedColumn(
    stableId: string,
    axis: SplitAxis,
    position: number,
  ): string | null {
    const node = treeNodeIndexes.byStableId.get(stableId);
    if (!node) return "The selected column is no longer available.";

    try {
      restoreHighlightsRef.current?.();
      const parts = splitObjectAtPlane(node.object, axis, position, node.label);
      const separation: ElementSeparation = { stableId, axis, position };
      onSeparateElement(separation);
      if (tree) {
        const ancestors = getAncestorIds(tree, node.id) ?? [];
        setExpandedModel((current) => {
          const next = new Set(
            current?.treeId === tree.id
              ? current.ids
              : getExpandableIds(tree),
          );
          for (const ancestor of ancestors) next.add(ancestor);
          next.add(node.id);
          return { treeId: tree.id, ids: next };
        });
      }
      setLoadedModel((current) =>
        current?.url === url
          ? { ...current, gltf: { ...current.gltf } }
          : current,
      );
      setSelectedIds(new Set(parts.map((part) => part.uuid)));
      return null;
    } catch (error) {
      setSelectedIds((current) => new Set(current));
      return error instanceof Error
        ? error.message
        : "The selected column could not be separated.";
    }
  }

  function restoreSeparation(stableId: string) {
    onRestoreElementSeparation(stableId);
    restoreHighlightsRef.current?.();
    setSelectedIds(new Set());
    setExpandedModel(null);
    setLoadFailure(null);
    setLoadedModel(null);
    setSceneRevision((revision) => revision + 1);
  }

  function removeExtraSceneLayers() {
    if (!gltf || removableSceneLayers === 0 || !tree) return;

    const previousStableIds = new Map(
      [...treeNodeIndexes.byId.values()].map((node) => [
        node.id,
        node.stableId,
      ]),
    );
    restoreHighlightsRef.current?.();
    const removedCount = removeAuxSceneWrapperLayers(
      gltf.scene,
      removableSceneLayers,
    );
    if (removedCount === 0) return;

    const nextTree = createSceneTree(gltf.scene, {});
    const stableIdMap: Record<string, string> = {};
    const remainingNodeIds = new Set<string>();
    function collectStableIds(node: ModelTreeNode) {
      remainingNodeIds.add(node.id);
      const previousStableId = previousStableIds.get(node.id);
      if (previousStableId) stableIdMap[previousStableId] = node.stableId;
      node.children.forEach(collectStableIds);
    }
    collectStableIds(nextTree);

    onRemoveAuxSceneLayers(stableIdMap, removedCount);
    setSelectedIds((current) =>
      new Set([...current].filter((id) => remainingNodeIds.has(id))),
    );
    setExpandedModel(null);
    setFilterRegionScrollRequest(null);
    setLoadedModel((current) =>
      current?.url === url
        ? { ...current, gltf: { ...current.gltf } }
        : current,
    );
  }

  async function exportModel() {
    if (!gltf) throw new Error("No GLB model is loaded.");

    restoreHighlightsRef.current?.();
    try {
      // Avoid serializing GLTFLoader's scene Group as an extra node.
      const exportScene = new Scene();
      exportScene.name = gltf.scene.name;
      exportScene.userData = { ...gltf.scene.userData };
      exportScene.children = [...gltf.scene.children];

      const data = await new GLTFExporter().parseAsync(exportScene, {
        animations: gltf.animations,
        binary: true,
        onlyVisible: false,
      });
      if (!(data instanceof ArrayBuffer)) {
        throw new Error("The GLB exporter returned an unexpected result.");
      }

      const objectUrl = URL.createObjectURL(
        new Blob([data], { type: "model/gltf-binary" }),
      );
      const link = document.createElement("a");
      const fileName = modelName.replace(/\.glb$/i, "").trim() || "model";
      link.href = objectUrl;
      link.download = `${fileName}-export.glb`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    } finally {
      setSelectedIds((current) => new Set(current));
    }
  }

  return (
    <div className="absolute inset-0 flex">
      {!configs.cleanShow &&
        (gltf && tree && stats ? (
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
              isCollapsed={isFilterModelsCollapsed}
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
              onCollapsedChange={setIsFilterModelsCollapsed}
              onSetAddingToRegion={setAddingToRegion}
              regionScrollRequest={filterRegionScrollRequest}
            />
          </>
        ) : (
          <aside className="flex w-[clamp(13rem,20vw,17rem)] shrink-0 flex-col border-r border-slate-200 bg-white">
            <div className="flex h-12 items-center border-b border-slate-100 px-4 text-xs font-semibold text-slate-700">
              Scene
            </div>
            <p className="px-4 py-4 text-xs leading-5 text-slate-400">
              {loading
                ? "Loading model elements..."
                : "Elements are unavailable."}
            </p>
          </aside>
        ))}
      <MainView
        error={error}
        gltf={gltf}
        hideText={configs.hideText}
        hideTextWarning={hideTextWarning}
        loading={loading}
        modelName={modelName}
        onExportModel={exportModel}
        onRemoveExtraLayers={removeExtraSceneLayers}
        onRestoreSeparation={restoreSeparation}
        onSeparateColumn={separateSelectedColumn}
        onPick={(object, additive, scrollToRegion) =>
          selectElement(
            getModelSelectionId(object),
            additive,
            true,
            object,
            scrollToRegion,
          )
        }
        restorableSeparation={restorableSeparation}
        removableSceneLayers={removableSceneLayers}
        selectedColumn={selectedColumn}
        stats={stats}
      />
    </div>
  );
}
