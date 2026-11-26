import { Mesh, type Object3D } from "three";
import type { ModelStats, ModelTreeNode } from "../viewer-types";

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

export function createSceneTree(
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

export function getExpandableIds(node: ModelTreeNode): string[] {
  return node.children.length > 0
    ? [
        node.id,
        ...node.children.flatMap((child) => getExpandableIds(child)),
      ]
    : [];
}

export function getModelStats(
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

export function getModelSelectionId(object: Object3D) {
  let current: Object3D | null = object;
  while (current) {
    if (current.userData.isColumnGroup === true) return current.uuid;
    current = current.parent;
  }
  return object.uuid;
}

