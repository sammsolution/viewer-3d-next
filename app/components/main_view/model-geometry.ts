import {
  BufferAttribute,
  BufferGeometry,
  Group,
  Mesh,
  Vector3,
  type Object3D,
} from "three";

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

export function splitMergedColumnMeshes(scene: Object3D) {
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

