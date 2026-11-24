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
import {
  memo,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  MOUSE,
  Mesh,
  OrthographicCamera as ThreeOrthographicCamera,
  Vector3,
  type Material,
  type Object3D,
} from "three";
import { GLTFLoader, type GLTF } from "three/addons/loaders/GLTFLoader.js";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import type {
  FilterModel,
  FilterRegionType,
} from "../lib/model-storage";

interface FilterModelActions {
  createFilterModel: (name: string) => string | null;
  deleteFilterModel: (id: string) => void;
  setActiveFilterModel: (id: string | null) => void;
  createRegion: (
    filterId: string,
    name: string,
    type: FilterRegionType,
    tags: string[],
  ) => string | null;
  deleteRegion: (filterId: string, regionId: string) => void;
  addRegionElement: (
    filterId: string,
    regionId: string,
    stableId: string,
    name: string,
  ) => void;
  removeRegionElement: (
    filterId: string,
    regionId: string,
    stableId: string,
  ) => void;
}

interface GlbViewerProps {
  url: string;
  modelName: string;
  renamedElements: Record<string, string>;
  onRename: (stableId: string, name: string) => void;
  filterModels: FilterModel[];
  activeFilterId: string | null;
  filterActions: FilterModelActions;
}

interface ModelTreeNode {
  id: string;
  stableId: string;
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

const MIN_SPLIT_COMPONENTS = 32;
const MAX_SPLIT_COMPONENTS = 1000;
const COLUMN_MATCH_DISTANCE = 0.1;
const MAX_COLUMN_WIDTH = 2;
const MIN_COLUMN_HEIGHT = 3;

function findDisconnectedTriangleComponents(
  geometry: BufferGeometry,
  minimumComponents = MIN_SPLIT_COMPONENTS,
): number[][] | null {
  const index = geometry.index;
  const position = geometry.getAttribute("position");
  if (
    !index ||
    !position ||
    index.count % 3 !== 0 ||
    geometry.groups.length > 0
  ) {
    return null;
  }

  const parents = Uint32Array.from(
    { length: position.count },
    (_, vertex) => vertex,
  );
  const ranks = new Uint8Array(position.count);

  function find(vertex: number): number {
    let root = vertex;
    while (parents[root] !== root) {
      parents[root] = parents[parents[root]];
      root = parents[root];
    }
    return root;
  }

  function join(first: number, second: number) {
    let firstRoot = find(first);
    let secondRoot = find(second);
    if (firstRoot === secondRoot) return;
    if (ranks[firstRoot] < ranks[secondRoot]) {
      [firstRoot, secondRoot] = [secondRoot, firstRoot];
    }
    parents[secondRoot] = firstRoot;
    if (ranks[firstRoot] === ranks[secondRoot]) ranks[firstRoot] += 1;
  }

  for (let offset = 0; offset < index.count; offset += 3) {
    const first = index.getX(offset);
    const second = index.getX(offset + 1);
    const third = index.getX(offset + 2);
    if (
      first >= position.count ||
      second >= position.count ||
      third >= position.count
    ) {
      return null;
    }
    join(first, second);
    join(first, third);
  }

  const verticesByPosition = new Map<string, number>();
  // CAD exports may give matching vertices on adjacent surfaces different indices.
  for (let vertex = 0; vertex < position.count; vertex += 1) {
    const key = `${position.getX(vertex)},${position.getY(vertex)},${position.getZ(vertex)}`;
    const matchingVertex = verticesByPosition.get(key);
    if (matchingVertex === undefined) verticesByPosition.set(key, vertex);
    else join(vertex, matchingVertex);
  }

  const components = new Map<number, number[]>();
  for (let offset = 0; offset < index.count; offset += 3) {
    const root = find(index.getX(offset));
    const triangles = components.get(root) ?? [];
    triangles.push(
      index.getX(offset),
      index.getX(offset + 1),
      index.getX(offset + 2),
    );
    components.set(root, triangles);
    if (components.size > MAX_SPLIT_COMPONENTS) return null;
  }

  if (components.size < minimumComponents) return null;
  return [...components.values()];
}

function createComponentGeometry(
  source: BufferGeometry,
  componentIndices: number[],
): BufferGeometry {
  const vertexMap = new Map<number, number>();
  const sourceVertices: number[] = [];
  const indices: number[] = [];

  for (const sourceIndex of componentIndices) {
    let targetIndex = vertexMap.get(sourceIndex);
    if (targetIndex === undefined) {
      targetIndex = sourceVertices.length;
      vertexMap.set(sourceIndex, targetIndex);
      sourceVertices.push(sourceIndex);
    }
    indices.push(targetIndex);
  }

  const geometry = new BufferGeometry();
  for (const [name, sourceAttribute] of Object.entries(source.attributes)) {
    const values = new Float32Array(
      sourceVertices.length * sourceAttribute.itemSize,
    );
    for (let vertex = 0; vertex < sourceVertices.length; vertex += 1) {
      for (let component = 0; component < sourceAttribute.itemSize; component += 1) {
        values[vertex * sourceAttribute.itemSize + component] =
          sourceAttribute.getComponent(sourceVertices[vertex], component);
      }
    }
    const attribute = new BufferAttribute(values, sourceAttribute.itemSize);
    attribute.name = sourceAttribute.name;
    geometry.setAttribute(name, attribute);
  }

  const IndexArray =
    sourceVertices.length > 65535 ? Uint32Array : Uint16Array;
  geometry.setIndex(new BufferAttribute(new IndexArray(indices), 1));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

function getComponentMeasurements(mesh: Mesh, geometry: BufferGeometry) {
  const bounds = geometry.boundingBox;
  if (!bounds) {
    throw new Error("Unable to determine the bounds of a model component.");
  }

  const center = bounds.getCenter(new Vector3());
  mesh.localToWorld(center);
  return { center, size: bounds.getSize(new Vector3()) };
}

function createComponentMesh(
  source: Mesh,
  geometry: BufferGeometry,
  hideFromModelTree = true,
) {
  const component = new Mesh(geometry, source.material);
  component.castShadow = source.castShadow;
  component.receiveShadow = source.receiveShadow;
  component.renderOrder = source.renderOrder;
  component.userData.hideFromModelTree = hideFromModelTree;
  return component;
}

function isStandaloneColumn(geometry: BufferGeometry) {
  const bounds = geometry.boundingBox;
  if (!bounds) {
    throw new Error("Unable to determine the bounds of a model component.");
  }

  const size = bounds.getSize(new Vector3());
  return (
    size.x <= MAX_COLUMN_WIDTH &&
    size.y <= MAX_COLUMN_WIDTH &&
    size.z >= MIN_COLUMN_HEIGHT
  );
}

function splitMergedColumnMeshes(scene: Object3D) {
  const meshes: Mesh[] = [];
  scene.traverse((object) => {
    if (object instanceof Mesh) meshes.push(object);
  });

  scene.updateMatrixWorld(true);
  const candidates: { mesh: Mesh; components: number[][] }[] = [];
  for (const mesh of meshes) {
    if (
      mesh.type !== "Mesh" ||
      Array.isArray(mesh.material) ||
      Object.keys(mesh.geometry.morphAttributes).length > 0
    ) {
      continue;
    }

    const components = findDisconnectedTriangleComponents(
      mesh.geometry,
      mesh.name === "mesh_1373" ? 2 : MIN_SPLIT_COMPONENTS,
    );
    if (!components) continue;

    if (mesh.name === "mesh_1373" && components.length === 2) {
      const sourceGeometry = mesh.geometry;
      mesh.geometry = new BufferGeometry();
      components.forEach((componentIndices, index) => {
        const part = createComponentMesh(
          mesh,
          createComponentGeometry(sourceGeometry, componentIndices),
          false,
        );
        part.name = `Part ${index + 1}`;
        mesh.add(part);
      });
      continue;
    }

    if (components.length >= MIN_SPLIT_COMPONENTS) {
      candidates.push({ mesh, components });
    }
  }

  if (!candidates.length) return;

  const primary = candidates.reduce((largest, candidate) =>
    candidate.components.length > largest.components.length
      ? candidate
      : largest,
  );
  const columns: { group: Group; center: Vector3 }[] = [];
  const primaryGeometry = primary.mesh.geometry;
  primary.mesh.geometry = new BufferGeometry();
  primary.mesh.name = "Columns";

  for (const [index, componentIndices] of primary.components.entries()) {
    const geometry = createComponentGeometry(primaryGeometry, componentIndices);
    const { center } = getComponentMeasurements(primary.mesh, geometry);
    const column = new Group();
    column.name = `Column ${index + 1}`;
    column.userData.isColumnGroup = true;
    primary.mesh.add(column);
    column.add(createComponentMesh(primary.mesh, geometry));
    columns.push({ group: column, center });
  }

  for (const candidate of candidates) {
    if (candidate === primary) continue;

    const sourceGeometry = candidate.mesh.geometry;
    candidate.mesh.geometry = new BufferGeometry();
    let otherGeometry: Group | null = null;

    for (const componentIndices of candidate.components) {
      const geometry = createComponentGeometry(sourceGeometry, componentIndices);
      const { center } = getComponentMeasurements(candidate.mesh, geometry);
      let closestColumn: (typeof columns)[number] | null = null;
      let closestDistance = Infinity;

      for (const column of columns) {
        const distance = column.center.distanceTo(center);
        if (distance < closestDistance) {
          closestColumn = column;
          closestDistance = distance;
        }
      }

      if (closestColumn && closestDistance <= COLUMN_MATCH_DISTANCE) {
        const component = createComponentMesh(candidate.mesh, geometry);
        candidate.mesh.add(component);
        closestColumn.group.attach(component);
      } else if (isStandaloneColumn(geometry)) {
        const column = new Group();
        column.name = `Column ${columns.length + 1}`;
        column.userData.isColumnGroup = true;
        primary.mesh.add(column);
        const component = createComponentMesh(candidate.mesh, geometry);
        candidate.mesh.add(component);
        column.attach(component);
        columns.push({ group: column, center });
      } else {
        if (!otherGeometry) {
          otherGeometry = new Group();
          otherGeometry.name = "Other geometry";
          candidate.mesh.add(otherGeometry);
        }
        const component = createComponentMesh(
          candidate.mesh,
          geometry,
          false,
        );
        component.name = `Part ${otherGeometry.children.length + 1}`;
        otherGeometry.add(component);
      }
    }
  }
}

function createModelTree(
  object: Object3D,
  counts = new Map<string, number>(),
  isRoot = false,
  stableId = "root",
  renamedElements: Record<string, string> = {},
): ModelTreeNode {
  const type = object.type || "Object";
  const count = (counts.get(type) ?? 0) + 1;
  counts.set(type, count);

  return {
    id: object.uuid,
    stableId,
    label:
      renamedElements[stableId] ??
      (object.name.trim() || (isRoot ? "Model" : `${type} ${count}`)),
    object,
    children:
      object.userData.isColumnGroup === true
        ? []
        : object.children
            .map((child, index) => ({ child, index }))
            .filter(({ child }) => child.userData.hideFromModelTree !== true)
            .map(({ child, index }) =>
              createModelTree(
                child,
                counts,
                false,
                `${stableId}.${index}`,
                renamedElements,
              ),
            ),
  };
}

function createSceneTree(
  scene: Object3D,
  renamedElements: Record<string, string>,
): ModelTreeNode {
  const counts = new Map<string, number>();
  const sceneName = scene.name.trim();

  if (
    scene.children.length === 1 &&
    (!sceneName || sceneName === "Scene")
  ) {
    return createModelTree(
      scene.children[0],
      counts,
      true,
      "0",
      renamedElements,
    );
  }

  return createModelTree(scene, counts, true, "root", renamedElements);
}

function getModelStats(
  object: Object3D,
  parentVisible = true,
): ModelStats {
  const isVisible = parentVisible && object.visible;
  const mesh = object instanceof Mesh ? object : null;
  const isTreeElement = object.userData.hideFromModelTree !== true;
  const primitiveCount = mesh
    ? (mesh.geometry.index?.count ??
      mesh.geometry.attributes.position?.count ??
      0)
    : 0;
  const stats: ModelStats = {
    elements: isTreeElement ? 1 : 0,
    visibleElements: isTreeElement && isVisible ? 1 : 0,
    meshes: mesh ? 1 : 0,
    triangles: mesh ? Math.floor(primitiveCount / 3) : 0,
  };

  for (const child of object.children) {
    const childStats = getModelStats(child, isVisible);
    stats.elements += childStats.elements;
    stats.visibleElements += childStats.visibleElements;
    stats.meshes += childStats.meshes;
    stats.triangles += childStats.triangles;
  }

  return stats;
}

function getModelSelectionId(object: Object3D) {
  let current: Object3D | null = object;
  while (current) {
    if (current.userData.isColumnGroup === true) return current.uuid;
    current = current.parent;
  }
  return object.uuid;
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

function ElementIcon({ isGroup }: { isGroup: boolean }) {
  return (
    <svg
      aria-hidden="true"
      className="size-4 shrink-0"
      fill="none"
      viewBox="0 0 24 24"
    >
      <path
        d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z"
        stroke="currentColor"
        strokeLinejoin="round"
        strokeWidth="1.7"
      />
      <path
        d="m4.3 7.7 7.7 4.4 7.7-4.4M12 12.1v8.6"
        stroke="currentColor"
        strokeLinejoin="round"
        strokeWidth="1.5"
      />
      {isGroup && (
        <path
          d="m8 5.2 7.7 4.4"
          stroke="currentColor"
          strokeLinecap="round"
          strokeWidth="1.2"
        />
      )}
    </svg>
  );
}

function DisclosureIcon({ expanded }: { expanded: boolean }) {
  return (
    <svg
      aria-hidden="true"
      className={`size-3.5 shrink-0 transition-transform ${
        expanded ? "rotate-90" : ""
      }`}
      fill="none"
      viewBox="0 0 20 20"
    >
      <path
        d="m7 4 6 6-6 6"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2"
      />
    </svg>
  );
}

function RenameIcon() {
  return (
    <svg
      aria-hidden="true"
      className="size-3.5"
      fill="none"
      viewBox="0 0 24 24"
    >
      <path
        d="m14 6 4 4M4 20l4-.8L19 8a2.1 2.1 0 0 0-3-3L5 16l-1 4Z"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.7"
      />
    </svg>
  );
}

function getExpandableIds(node: ModelTreeNode): string[] {
  return node.children.length > 0
    ? [
        node.id,
        ...node.children.flatMap((child) => getExpandableIds(child)),
      ]
    : [];
}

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

const SceneTreeRows = memo(function SceneTreeRows({
  tree,
  query,
  selectedIds,
  expandedIds,
  onRename,
  onSelect,
  onToggle,
  onToggleExpanded,
}: {
  tree: ModelTreeNode;
  query: string;
  selectedIds: Set<string>;
  expandedIds: Set<string>;
  onRename: (stableId: string, name: string) => void;
  onSelect: (
    id: string,
    additive: boolean,
    assignToRegion?: boolean,
  ) => void;
  onToggle: (object: Object3D) => void;
  onToggleExpanded: (id: string) => void;
}) {
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const cancelRenameRef = useRef(false);
  const rowRefs = useRef(new Map<string, HTMLDivElement>());

  function beginRename(node: ModelTreeNode, label: string) {
    onSelect(node.id, false, false);
    setRenamingId(node.id);
    setRenameValue(label);
  }

  function finishRename(node: ModelTreeNode, save: boolean) {
    const nextLabel = renameValue.trim();
    if (save && nextLabel) {
      node.object.name = nextLabel;
      onRename(node.stableId, nextLabel);
    }
    setRenamingId(null);
  }

  useEffect(() => {
    const selectedId = [...selectedIds].pop();
    if (selectedId) {
      rowRefs.current.get(selectedId)?.scrollIntoView({ block: "nearest" });
    }
  }, [expandedIds, selectedIds]);

  function renderNode(
    node: ModelTreeNode,
    depth = 0,
    parentVisible = true,
  ): ReactNode {
    const label = node.label;
    const matches =
      !query ||
      label.toLowerCase().includes(query) ||
      node.object.type.toLowerCase().includes(query);
    const children = node.children
      .map((child) =>
        renderNode(child, depth + 1, parentVisible && node.object.visible),
      )
      .filter(Boolean);

    if (!matches && children.length === 0) return null;

    const expanded = Boolean(query) || expandedIds.has(node.id);
    const isSelected = selectedIds.has(node.id);
    const isVisible = parentVisible && node.object.visible;
    const hasChildren = node.children.length > 0;
    const isEditing = renamingId === node.id;

    return (
      <div
        key={node.id}
        ref={(element) => {
          if (element) rowRefs.current.set(node.id, element);
          else rowRefs.current.delete(node.id);
        }}
        role="treeitem"
        aria-expanded={hasChildren ? expanded : undefined}
        aria-selected={isSelected}
      >
        <div
          className={`group flex h-10 min-w-0 items-center gap-1 rounded-r-md pr-2 text-[13px] transition-colors ${
            isSelected
              ? "bg-[#e7f4f1] text-[#148e82]"
              : isVisible
                ? "text-slate-700 hover:bg-slate-50"
                : "text-slate-400"
          }`}
          style={{ paddingLeft: `${8 + Math.min(depth, 7) * 24}px` }}
          onClick={(event) => onSelect(node.id, event.ctrlKey || event.metaKey)}
          onDoubleClick={() => beginRename(node, label)}
        >
          {hasChildren ? (
            <button
              aria-label={`${expanded ? "Collapse" : "Expand"} ${label}`}
              className="grid size-5 shrink-0 place-items-center rounded text-slate-500 hover:bg-black/5"
              onClick={(event) => {
                event.stopPropagation();
                onToggleExpanded(node.id);
              }}
              type="button"
            >
              <DisclosureIcon expanded={expanded} />
            </button>
          ) : (
            <span className="size-5 shrink-0" />
          )}
          <ElementIcon isGroup={hasChildren} />
          {isEditing ? (
            <input
              aria-label={`Rename ${label}`}
              autoFocus
              className="min-w-0 flex-1 rounded border border-teal-500 bg-white px-1.5 py-0.5 text-[13px] text-slate-800 outline-none"
              onBlur={() => {
                finishRename(node, !cancelRenameRef.current);
                cancelRenameRef.current = false;
              }}
              onChange={(event) => setRenameValue(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") finishRename(node, true);
                if (event.key === "Escape") {
                  cancelRenameRef.current = true;
                  finishRename(node, false);
                  event.currentTarget.blur();
                }
              }}
              onClick={(event) => event.stopPropagation()}
              value={renameValue}
            />
          ) : (
            <span className="min-w-0 flex-1 truncate" title={label}>
              {label}
            </span>
          )}
          {isSelected && !isEditing && (
            <button
              aria-label={`Rename ${label}`}
              className="grid size-6 shrink-0 place-items-center rounded text-teal-700 hover:bg-white/70"
              onClick={(event) => {
                event.stopPropagation();
                beginRename(node, label);
              }}
              title="Rename element"
              type="button"
            >
              <RenameIcon />
            </button>
          )}
          <button
            aria-label={`${node.object.visible ? "Hide" : "Show"} ${label}`}
            className={`grid size-6 shrink-0 place-items-center rounded transition ${
              isSelected
                ? "text-teal-700 hover:bg-white/70"
                : "text-slate-400 hover:bg-white hover:text-teal-700"
            } focus-visible:outline-2 focus-visible:outline-teal-600`}
            onClick={(event) => {
              event.stopPropagation();
              onToggle(node.object);
            }}
            title={node.object.visible ? "Hide element" : "Show element"}
            type="button"
          >
            <VisibilityIcon visible={node.object.visible} />
          </button>
        </div>
        {expanded && children.length > 0 && (
          <div role="group">{children}</div>
        )}
      </div>
    );
  }

  return <div role="tree">{renderNode(tree)}</div>;
});

function ModelElements({
  tree,
  stats,
  selectedIds,
  expandedIds,
  filterModels,
  activeFilterId,
  filterActions,
  addingToRegion,
  onSetAddingToRegion,
  onSelectStableElement,
  filterPanelHost,
  onRename,
  onSelect,
  onToggle,
  onSetAllVisible,
  onToggleExpanded,
  onSetAllExpanded,
}: {
  tree: ModelTreeNode;
  stats: ModelStats;
  selectedIds: Set<string>;
  expandedIds: Set<string>;
  filterModels: FilterModel[];
  activeFilterId: string | null;
  filterActions: FilterModelActions;
  addingToRegion: { filterId: string; regionId: string } | null;
  onSetAddingToRegion: (
    target: { filterId: string; regionId: string } | null,
  ) => void;
  onSelectStableElement: (stableId: string) => void;
  filterPanelHost: HTMLDivElement | null;
  onRename: (stableId: string, name: string) => void;
  onSelect: (
    id: string,
    additive: boolean,
    assignToRegion?: boolean,
  ) => void;
  onToggle: (object: Object3D) => void;
  onSetAllVisible: (visible: boolean) => void;
  onToggleExpanded: (id: string) => void;
  onSetAllExpanded: (expanded: boolean) => void;
}) {
  const [search, setSearch] = useState("");
  const [isCreatingFilter, setIsCreatingFilter] = useState(false);
  const [newFilterName, setNewFilterName] = useState("");
  const [isCreatingRegion, setIsCreatingRegion] = useState(false);
  const [newRegionName, setNewRegionName] = useState("");
  const [newRegionType, setNewRegionType] =
    useState<FilterRegionType>("sensor");
  const [newRegionTags, setNewRegionTags] = useState("");
  const query = useDeferredValue(search.trim().toLowerCase());
  const activeFilter =
    filterModels.find((filter) => filter.id === activeFilterId) ?? null;
  const activeAddingRegionId =
    activeFilterId && addingToRegion?.filterId === activeFilterId
      ? addingToRegion.regionId
      : null;
  const allVisible = stats.visibleElements === stats.elements;
  const expandableIds = useMemo(() => getExpandableIds(tree), [tree]);
  const allExpanded =
    expandableIds.length > 0 &&
    expandableIds.every((id) => expandedIds.has(id));

  function createFilter(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = newFilterName.trim();
    if (!name) return;
    if (filterActions.createFilterModel(name)) {
      onSetAddingToRegion(null);
      setNewFilterName("");
      setIsCreatingFilter(false);
    }
  }

  function createRegion(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = newRegionName.trim();
    if (!activeFilter || !name) return;
    const tags = newRegionTags
      .split(",")
      .map((tag) => tag.trim())
      .filter(Boolean);
    if (
      filterActions.createRegion(
        activeFilter.id,
        name,
        newRegionType,
        tags,
      )
    ) {
      setNewRegionName("");
      setNewRegionTags("");
      setNewRegionType("sensor");
      setIsCreatingRegion(false);
    }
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
      {filterPanelHost &&
        createPortal(
          <>
            <div
        aria-label="Visible model"
        className="flex shrink-0 gap-1 overflow-x-auto border-b border-slate-100 px-2 py-2"
      >
        <button
          aria-pressed={activeFilterId === null}
          className={`shrink-0 rounded px-2 py-1 text-[10px] font-medium ${
            activeFilterId === null
              ? "bg-teal-700 text-white"
              : "bg-slate-100 text-slate-600 hover:bg-slate-200"
          }`}
          onClick={() => {
            onSetAddingToRegion(null);
            filterActions.setActiveFilterModel(null);
          }}
          type="button"
        >
          Base model
        </button>
        {filterModels.map((filter) => (
          <button
            aria-pressed={activeFilterId === filter.id}
            className={`max-w-28 shrink-0 truncate rounded px-2 py-1 text-[10px] font-medium ${
              activeFilterId === filter.id
                ? "bg-teal-700 text-white"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200"
            }`}
            key={filter.id}
            onClick={() => {
              onSetAddingToRegion(null);
              filterActions.setActiveFilterModel(filter.id);
            }}
            title={filter.model_name}
            type="button"
          >
            {filter.model_name}
          </button>
        ))}
        <button
          aria-label="Create filter model"
          className="grid size-6 shrink-0 place-items-center rounded border border-dashed border-slate-300 text-slate-500 hover:border-teal-500 hover:text-teal-700"
          onClick={() => setIsCreatingFilter((creating) => !creating)}
          title="Create filter model"
          type="button"
        >
          +
        </button>
      </div>
      {isCreatingFilter && (
        <form
          className="flex shrink-0 gap-1 border-b border-slate-100 p-2"
          onSubmit={createFilter}
        >
          <input
            aria-label="Filter model name"
            autoFocus
            className="min-w-0 flex-1 rounded border border-slate-200 px-2 py-1 text-xs outline-none focus:border-teal-500"
            onChange={(event) => setNewFilterName(event.currentTarget.value)}
            placeholder="Filter model name"
            value={newFilterName}
          />
          <button
            className="rounded bg-teal-700 px-2 py-1 text-[10px] font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
            disabled={!newFilterName.trim()}
            type="submit"
          >
            Create
          </button>
        </form>
      )}
      {activeFilter && (
        <section className="min-h-0 flex-1 overflow-y-auto border-b border-slate-100 px-3 py-2">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="truncate text-xs font-semibold text-slate-700">
                {activeFilter.model_name}
              </h3>
              <p className="mt-0.5 text-[10px] leading-4 text-slate-400">
                Base stays visible; filter elements are highlighted in teal.
              </p>
            </div>
            <button
              aria-label={`Delete filter model ${activeFilter.model_name}`}
              className="shrink-0 rounded px-1.5 py-1 text-[10px] font-medium text-rose-600 hover:bg-rose-50"
              onClick={() => {
                onSetAddingToRegion(null);
                filterActions.deleteFilterModel(activeFilter.id);
              }}
              type="button"
            >
              Delete
            </button>
          </div>
          <div className="mt-2 flex items-center justify-between">
            <h4 className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              Regions ({activeFilter.sensor_lists.length})
            </h4>
            <button
              className="rounded px-1.5 py-1 text-[10px] font-medium text-teal-700 hover:bg-teal-50"
              onClick={() => setIsCreatingRegion((creating) => !creating)}
              type="button"
            >
              + Add region
            </button>
          </div>
          {isCreatingRegion && (
            <form
              className="mt-2 grid gap-1.5 rounded-md border border-slate-200 bg-slate-50 p-2"
              onSubmit={createRegion}
            >
              <input
                aria-label="Region name"
                autoFocus
                className="h-7 rounded border border-slate-200 bg-white px-2 text-xs outline-none focus:border-teal-500"
                onChange={(event) =>
                  setNewRegionName(event.currentTarget.value)
                }
                placeholder="Region name"
                value={newRegionName}
              />
              <select
                aria-label="Region type"
                className="h-7 rounded border border-slate-200 bg-white px-2 text-xs text-slate-700 outline-none focus:border-teal-500"
                onChange={(event) =>
                  setNewRegionType(event.currentTarget.value as FilterRegionType)
                }
                value={newRegionType}
              >
                <option value="sensor">Sensor</option>
                <option value="target">Target</option>
              </select>
              <input
                aria-label="Region tags"
                className="h-7 rounded border border-slate-200 bg-white px-2 text-xs outline-none focus:border-teal-500"
                onChange={(event) =>
                  setNewRegionTags(event.currentTarget.value)
                }
                placeholder="Tags, comma separated"
                value={newRegionTags}
              />
              <button
                className="h-7 rounded bg-teal-700 text-[10px] font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                disabled={!newRegionName.trim()}
                type="submit"
              >
                Create region
              </button>
            </form>
          )}
          {activeFilter.sensor_lists.length === 0 ? (
            <p className="py-2 text-[10px] text-slate-400">
              Create a region, then add elements from the scene list or model.
            </p>
          ) : (
            <div className="mt-1.5 space-y-1.5">
              {activeFilter.sensor_lists.map((region) => {
                const isAdding = activeAddingRegionId === region.id;
                return (
                  <article
                    className="rounded-md border border-slate-200 bg-white p-2"
                    key={region.id}
                  >
                    <div className="flex items-start gap-1">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-[11px] font-medium text-slate-700">
                            {region.region_name}
                          </span>
                          <span className="shrink-0 rounded bg-slate-100 px-1 py-0.5 text-[9px] uppercase text-slate-500">
                            {region.type}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[9px] text-slate-400">
                          {region.element_ids.length} element
                          {region.element_ids.length === 1 ? "" : "s"}
                          {region.tags.length > 0
                            ? ` · ${region.tags.join(", ")}`
                            : ""}
                        </p>
                      </div>
                      <button
                        aria-pressed={isAdding}
                        className={`shrink-0 rounded px-1.5 py-1 text-[9px] font-semibold ${
                          isAdding
                            ? "bg-teal-700 text-white"
                            : "bg-teal-50 text-teal-700 hover:bg-teal-100"
                        }`}
                        onClick={() =>
                          onSetAddingToRegion(
                            isAdding
                              ? null
                              : {
                                  filterId: activeFilter.id,
                                  regionId: region.id,
                                },
                          )
                        }
                        type="button"
                      >
                        {isAdding ? "Adding…" : "Add elements"}
                      </button>
                      <button
                        aria-label={`Delete region ${region.region_name}`}
                        className="shrink-0 rounded px-1 py-1 text-[9px] text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        onClick={() => {
                          if (isAdding) onSetAddingToRegion(null);
                          filterActions.deleteRegion(activeFilter.id, region.id);
                        }}
                        type="button"
                      >
                        ×
                      </button>
                    </div>
                    {region.tags.length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {region.tags.map((tag) => (
                          <span
                            className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[9px] text-slate-500"
                            key={tag}
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    )}
                    {region.element_ids.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {region.element_ids.map((stableId, index) => {
                          const elementName = region.elements[index] ?? stableId;
                          return (
                            <span
                              className="inline-flex max-w-full items-center rounded-full bg-teal-50 text-[9px] text-teal-800"
                              key={stableId}
                            >
                              <button
                                className="max-w-32 truncate px-2 py-1 text-left hover:underline"
                                onClick={() =>
                                  onSelectStableElement(stableId)
                                }
                                title={elementName}
                                type="button"
                              >
                                {elementName}
                              </button>
                              <button
                                aria-label={`Remove ${elementName} from ${region.region_name}`}
                                className="px-1 text-teal-600 hover:text-rose-600"
                                onClick={() =>
                                  filterActions.removeRegionElement(
                                    activeFilter.id,
                                    region.id,
                                    stableId,
                                  )
                                }
                                type="button"
                              >
                                ×
                              </button>
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}
          </>,
          filterPanelHost,
        )}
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
        <div className="mt-2 flex flex-wrap items-center justify-between gap-x-2 text-[10px]">
          <span className="text-slate-400">
            {stats.visibleElements} of {stats.elements} visible
          </span>
          <div className="ml-auto flex shrink-0 items-center gap-3">
            <button
              className="whitespace-nowrap font-medium text-slate-500 hover:text-teal-700"
              disabled={!expandableIds.length}
              onClick={() => onSetAllExpanded(!allExpanded)}
              type="button"
            >
              {allExpanded ? "Collapse all" : "Expand all"}
            </button>
            <button
              className="whitespace-nowrap font-medium text-teal-700 hover:text-teal-900"
              onClick={() => onSetAllVisible(!allVisible)}
              type="button"
            >
              {allVisible ? "Hide all" : "Show all"}
            </button>
          </div>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto py-1">
        <SceneTreeRows
          expandedIds={expandedIds}
          onRename={onRename}
          onSelect={onSelect}
          onToggle={onToggle}
          onToggleExpanded={onToggleExpanded}
          query={query}
          selectedIds={selectedIds}
          tree={tree}
        />
      </div>
      <div className="shrink-0 border-t border-slate-100 px-3 py-2 text-[10px] text-slate-400">
        {selectedIds.size > 0 ? (
          <div className="flex items-center justify-between gap-2">
            <span>{selectedIds.size} selected · Ctrl/Cmd-click to add</span>
            <button
              className="shrink-0 font-medium text-teal-700 hover:text-teal-900"
              onClick={() => onSelect("", false)}
              type="button"
            >
              Clear
            </button>
          </div>
        ) : (
          <span>Ctrl/Cmd-click to multi-select · double-click to rename</span>
        )}
      </div>
    </aside>
  );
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
  const [viewMode, setViewMode] = useState<"3d" | "2d">("3d");
  const [filterPanelHost, setFilterPanelHost] =
    useState<HTMLDivElement | null>(null);
  const [isFilterPanelCollapsed, setIsFilterPanelCollapsed] = useState(false);
  const [addingToRegion, setAddingToRegion] = useState<{
    filterId: string;
    regionId: string;
  } | null>(null);
  const [expandedModel, setExpandedModel] = useState<{
    treeId: string;
    ids: Set<string>;
  } | null>(null);
  const boundsRef = useRef<BoundsApi | null>(null);
  const controlsRef = useRef<OrbitControlsImpl | null>(null);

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
    function indexNode(node: ModelTreeNode) {
      byId.set(node.id, node);
      byStableId.set(node.stableId, node);
      node.children.forEach(indexNode);
    }
    if (tree) indexNode(tree);
    return { byId, byStableId };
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

  return (
    <div className="absolute inset-0 flex">
      {gltf && tree && stats ? (
        <>
          <ModelElements
            onRename={onRename}
            onSetAllVisible={setAllVisible}
            onSetAllExpanded={setAllExpanded}
            onSelect={selectElement}
            onSelectStableElement={(stableId) => {
              const node = treeNodeIndexes.byStableId.get(stableId);
              if (node) selectElement(node.id, false, false);
            }}
            onSetAddingToRegion={setAddingToRegion}
            onToggle={toggleVisibility}
            onToggleExpanded={toggleExpanded}
            activeFilterId={activeFilterId}
            addingToRegion={addingToRegion}
            expandedIds={expandedIds}
            filterActions={filterActions}
            filterModels={filterModels}
            filterPanelHost={filterPanelHost}
            selectedIds={selectedIds}
            stats={stats}
            tree={tree}
          />
          <aside
            aria-label="Filter models"
            className={`flex shrink-0 flex-col overflow-hidden border-r border-slate-200 bg-white transition-all duration-200 ${
              isFilterPanelCollapsed
                ? "w-10"
                : "w-[clamp(14rem,22vw,18rem)]"
            }`}
          >
            <header
              className={`flex h-12 shrink-0 items-center border-b border-slate-100 ${
                isFilterPanelCollapsed
                  ? "justify-center px-1"
                  : "justify-between px-3"
              }`}
            >
              {!isFilterPanelCollapsed && (
                <h2 className="truncate text-xs font-semibold text-slate-700">
                  Filter models
                </h2>
              )}
              <button
                aria-controls="filter-model-panel"
                aria-expanded={!isFilterPanelCollapsed}
                aria-label={
                  isFilterPanelCollapsed
                    ? "Expand filter models panel"
                    : "Collapse filter models panel"
                }
                className="grid size-7 shrink-0 place-items-center rounded text-slate-500 hover:bg-slate-100 hover:text-teal-700"
                onClick={() =>
                  setIsFilterPanelCollapsed((collapsed) => !collapsed)
                }
                title={
                  isFilterPanelCollapsed
                    ? "Expand filter models panel"
                    : "Collapse filter models panel"
                }
                type="button"
              >
                <svg
                  aria-hidden="true"
                  className="size-4"
                  fill="none"
                  viewBox="0 0 20 20"
                >
                  <path
                    d={
                      isFilterPanelCollapsed
                        ? "m7 4 6 6-6 6"
                        : "m13 4-6 6 6 6"
                    }
                    stroke="currentColor"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="1.8"
                  />
                </svg>
              </button>
            </header>
            <div
              className={
                isFilterPanelCollapsed
                  ? "hidden"
                  : "flex min-h-0 flex-1 flex-col overflow-y-auto"
              }
              id="filter-model-panel"
              ref={setFilterPanelHost}
            />
          </aside>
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
      <div className="relative flex min-w-0 flex-1 flex-col">
        <div className="relative min-h-0 flex-1 bg-[#f1f4f7]">
        {gltf && (
          <Canvas
            className="absolute inset-0 h-full w-full"
            gl={{ antialias: true }}
          >
            {viewMode === "3d" ? (
              <PerspectiveCamera
                fov={45}
                makeDefault
                position={[6, 5, 8]}
              />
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
                      selectElement(
                        getModelSelectionId(event.object),
                        event.nativeEvent.ctrlKey || event.nativeEvent.metaKey,
                        true,
                        event.object,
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
                  <span>{viewMode === "3d" ? "Perspective" : "Orthographic"}</span>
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
                {viewMode === "3d" ? "Y ↑" : "TOP"}
              </div>
              <span className="mt-1">{viewMode === "3d" ? "UP AXIS" : "PLAN"}</span>
            </div>
            <div className="absolute bottom-3 left-4 z-10 rounded bg-white/70 px-2 py-1 text-[9px] text-slate-400">
              {viewMode === "3d"
                ? "Drag to orbit · right-drag to pan · scroll to zoom"
                : "Drag to pan · scroll to zoom"}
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
