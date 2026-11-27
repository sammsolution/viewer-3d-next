import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  Group,
  Matrix3,
  Matrix4,
  Mesh,
  Plane,
  Vector3,
  type Material,
  type Object3D,
} from "three";
import type { SplitAxis } from "../../lib/model-storage";

const MIN_SPLIT_COMPONENTS = 32;
const MAX_SPLIT_COMPONENTS = 1000;
const COLUMN_MATCH_DISTANCE = 0.1;
const MAX_COLUMN_WIDTH = 2;
const MIN_COLUMN_HEIGHT = 3;
const IDENTITY_MATRIX = new Matrix4().elements;
const MAX_TEXT_CUTOFF_SAMPLES = 50_000;

function isAuxSceneWrapper(object: Object3D) {
  const keys = Object.keys(object.userData);
  const hasOnlySceneName =
    keys.length === 1 && object.userData.name === "AuxScene";
  const isContainer = object.type === "Group" || object.type === "Object3D";

  if (
    !isContainer ||
    !/^AuxScene(?:_\d+)*$/.test(object.name) ||
    !object.visible ||
    object.children.length !== 1 ||
    (keys.length > 0 && !hasOnlySceneName)
  ) {
    return false;
  }

  if (object.matrixAutoUpdate) object.updateMatrix();
  return object.matrix.elements.every(
    (value, index) => Math.abs(value - IDENTITY_MATRIX[index]) < 1e-10,
  );
}

export function applyAutoTextClipping(scene: Object3D): boolean {
  scene.updateMatrixWorld(true);

  const meshes: Mesh[] = [];
  scene.traverse((object) => {
    if (object instanceof Mesh && object.geometry.attributes.position) {
      meshes.push(object);
    }
  });

  const samples: number[] = [];
  const viewerRotation = new Matrix4().makeRotationX(-Math.PI / 2);
  const samplesPerMesh = Math.max(
    1,
    Math.floor(MAX_TEXT_CUTOFF_SAMPLES / Math.max(meshes.length, 1)),
  );
  const point = new Vector3();

  for (const mesh of meshes) {
    const position = mesh.geometry.attributes.position;
    const step = Math.max(1, Math.ceil(position.count / samplesPerMesh));
    const meshToViewer = viewerRotation.clone().multiply(mesh.matrixWorld);

    for (let index = 0; index < position.count; index += step) {
      const verticalPosition = point
        .fromBufferAttribute(position, index)
        .applyMatrix4(meshToViewer).y;
      if (Number.isFinite(verticalPosition)) samples.push(verticalPosition);
    }
  }

  if (samples.length < 100) return false;
  samples.sort((a, b) => a - b);

  const min = samples[Math.floor((samples.length - 1) * 0.005)];
  const max = samples[Math.ceil((samples.length - 1) * 0.995)];
  const height = max - min;
  if (height <= 1e-8) return false;

  const minimumGap = height * 0.015;
  const minimumLowerSamples = Math.max(5, Math.floor(samples.length * 0.0005));
  const minimumUpperSamples = Math.max(50, Math.floor(samples.length * 0.05));
  const lowestSearchLimit = min + height * 0.3;
  let cutoff: number | null = null;

  for (
    let index = minimumLowerSamples;
    index < samples.length - minimumUpperSamples;
    index += 1
  ) {
    const lower = samples[index - 1];
    if (lower > lowestSearchLimit) break;

    const upper = samples[index];
    if (upper - lower >= minimumGap) {
      cutoff = (lower + upper) / 2;
      break;
    }
  }

  if (cutoff === null) return false;

  const sceneBounds = new Box3()
    .setFromObject(scene)
    .applyMatrix4(viewerRotation);
  const centeredCutoff = cutoff - sceneBounds.getCenter(point).y;
  const clippingPlane = new Plane(new Vector3(0, 1, 0), -centeredCutoff);
  scene.traverse((object) => {
    if (!(object instanceof Mesh)) return;

    const materials = Array.isArray(object.material)
      ? object.material
      : [object.material];
    materials.forEach((material: Material) => {
      material.clippingPlanes = [clippingPlane];
      material.needsUpdate = true;
    });
  });

  return true;
}

export function getAuxSceneWrapperLayerCount(scene: Object3D) {
  let current = scene;
  let count = 0;
  while (
    current.children.length === 1 &&
    isAuxSceneWrapper(current.children[0])
  ) {
    current = current.children[0];
    count += 1;
  }
  return count;
}

export function removeAuxSceneWrapperLayers(
  scene: Object3D,
  maxLayers = Number.POSITIVE_INFINITY,
) {
  const parent = scene;
  let removed = 0;
  while (removed < maxLayers && parent.children.length === 1) {
    const wrapper = parent.children[0];
    if (!isAuxSceneWrapper(wrapper)) break;
    const child = wrapper.children[0];
    wrapper.remove(child);
    parent.remove(wrapper);
    parent.add(child);
    removed += 1;
  }
  return removed;
}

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
      for (
        let component = 0;
        component < sourceAttribute.itemSize;
        component += 1
      ) {
        values[vertex * sourceAttribute.itemSize + component] =
          sourceAttribute.getComponent(sourceVertices[vertex], component);
      }
    }
    const attribute = new BufferAttribute(values, sourceAttribute.itemSize);
    attribute.name = sourceAttribute.name;
    geometry.setAttribute(name, attribute);
  }

  const IndexArray = sourceVertices.length > 65535 ? Uint32Array : Uint16Array;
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

    const components = findDisconnectedTriangleComponents(mesh.geometry, 2);
    if (!components) continue;

    if (components.length < MIN_SPLIT_COMPONENTS) {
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

    candidates.push({ mesh, components });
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
      const geometry = createComponentGeometry(
        sourceGeometry,
        componentIndices,
      );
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
        const component = createComponentMesh(candidate.mesh, geometry, false);
        component.name = `Part ${otherGeometry.children.length + 1}`;
        otherGeometry.add(component);
      }
    }
  }
}

interface SplitVertex {
  position: Vector3;
  attributes: Map<string, number[]>;
}

interface SplitGeometryBuffer {
  attributes: Map<string, number[]>;
  itemSizes: Map<string, number>;
}

function getMeshes(object: Object3D): Mesh[] {
  const meshes: Mesh[] = [];
  object.traverse((child) => {
    if (
      child instanceof Mesh &&
      child.geometry.getAttribute("position")?.count
    ) {
      meshes.push(child);
    }
  });
  return meshes;
}

function getRelativeMatrix(root: Object3D, mesh: Mesh): Matrix4 {
  return new Matrix4()
    .copy(root.matrixWorld)
    .invert()
    .multiply(mesh.matrixWorld);
}

function getSplitBounds(object: Object3D, meshes: Mesh[]) {
  object.updateMatrixWorld(true);
  const bounds = new Box3().makeEmpty();
  const point = new Vector3();

  for (const mesh of meshes) {
    const position = mesh.geometry.getAttribute("position");
    const relativeMatrix = getRelativeMatrix(object, mesh);
    for (let vertex = 0; vertex < position.count; vertex += 1) {
      bounds.expandByPoint(
        point
          .fromBufferAttribute(position, vertex)
          .applyMatrix4(relativeMatrix),
      );
    }
  }

  if (bounds.isEmpty()) {
    throw new Error("The selected element has no splittable geometry.");
  }
  return bounds;
}

export function getDefaultSplitAxis(object: Object3D): SplitAxis {
  const bounds = getSplitBounds(object, getMeshes(object));
  const size = bounds.getSize(new Vector3());
  if (size.x >= size.y && size.x >= size.z) return "x";
  return size.y >= size.z ? "y" : "z";
}

function cloneVertex(vertex: SplitVertex): SplitVertex {
  return {
    position: vertex.position.clone(),
    attributes: new Map(
      [...vertex.attributes].map(([name, values]) => [name, [...values]]),
    ),
  };
}

function interpolateVertex(
  first: SplitVertex,
  second: SplitVertex,
  amount: number,
): SplitVertex {
  const attributes = new Map<string, number[]>();
  for (const [name, firstValues] of first.attributes) {
    const secondValues = second.attributes.get(name);
    if (!secondValues) continue;
    attributes.set(
      name,
      firstValues.map(
        (value, index) => value + (secondValues[index] - value) * amount,
      ),
    );
  }

  const result: SplitVertex = {
    position: first.position.clone().lerp(second.position, amount),
    attributes,
  };
  for (const name of ["normal", "tangent"]) {
    const values = result.attributes.get(name);
    if (values && values.length >= 3) {
      const direction = new Vector3(
        values[0],
        values[1],
        values[2],
      ).normalize();
      values[0] = direction.x;
      values[1] = direction.y;
      values[2] = direction.z;
    }
  }
  return result;
}

function clipTriangle(
  triangle: SplitVertex[],
  axisIndex: number,
  plane: number,
  keepLess: boolean,
  epsilon: number,
): SplitVertex[] {
  const isInside = (vertex: SplitVertex) =>
    keepLess
      ? vertex.position.getComponent(axisIndex) <= plane + epsilon
      : vertex.position.getComponent(axisIndex) >= plane - epsilon;
  const output: SplitVertex[] = [];
  let previous = triangle[triangle.length - 1];
  let previousInside = isInside(previous);

  for (const current of triangle) {
    const currentInside = isInside(current);
    if (currentInside !== previousInside) {
      const previousPosition = previous.position.getComponent(axisIndex);
      const currentPosition = current.position.getComponent(axisIndex);
      const amount =
        (plane - previousPosition) / (currentPosition - previousPosition);
      output.push(interpolateVertex(previous, current, amount));
    }
    if (currentInside) output.push(cloneVertex(current));
    previous = current;
    previousInside = currentInside;
  }

  return output;
}

function appendPolygon(buffer: SplitGeometryBuffer, polygon: SplitVertex[]) {
  if (polygon.length < 3) return;

  for (let triangle = 1; triangle < polygon.length - 1; triangle += 1) {
    for (const vertex of [
      polygon[0],
      polygon[triangle],
      polygon[triangle + 1],
    ]) {
      const position = buffer.attributes.get("position");
      if (!position)
        throw new Error("The split geometry has no position data.");
      position.push(vertex.position.x, vertex.position.y, vertex.position.z);
      for (const [name, values] of vertex.attributes) {
        buffer.attributes.get(name)?.push(...values);
      }
    }
  }
}

function createSplitGeometry(
  buffer: SplitGeometryBuffer,
  sourceAttributes: Record<string, BufferAttribute>,
): BufferGeometry | null {
  const positions = buffer.attributes.get("position");
  if (!positions?.length) return null;

  const geometry = new BufferGeometry();
  for (const [name, values] of buffer.attributes) {
    const itemSize = buffer.itemSizes.get(name);
    if (!itemSize) continue;
    const attribute = new BufferAttribute(new Float32Array(values), itemSize);
    attribute.name = sourceAttributes[name]?.name ?? name;
    geometry.setAttribute(name, attribute);
  }
  if (!geometry.getAttribute("normal")) geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

function splitMeshAtPlane(
  root: Object3D,
  mesh: Mesh,
  axisIndex: number,
  plane: number,
  epsilon: number,
): [BufferGeometry | null, BufferGeometry | null] {
  const source = mesh.geometry;
  const position = source.getAttribute("position");
  const index = source.index;
  const vertexCount = index?.count ?? position.count;
  if (
    vertexCount < 3 ||
    vertexCount % 3 !== 0 ||
    source.groups.length > 0 ||
    Array.isArray(mesh.material) ||
    Object.keys(source.morphAttributes).length > 0 ||
    mesh.type === "SkinnedMesh" ||
    source.drawRange.start !== 0 ||
    (source.drawRange.count !== Infinity &&
      source.drawRange.count !== vertexCount)
  ) {
    throw new Error(
      `The selected element contains geometry that cannot be split safely (${mesh.name || "unnamed mesh"}).`,
    );
  }
  for (const attribute of Object.values(source.attributes)) {
    if (attribute.count !== position.count) {
      throw new Error(
        "The selected element has incompatible vertex attributes.",
      );
    }
  }

  const relativeMatrix = getRelativeMatrix(root, mesh);
  const normalMatrix = new Matrix3().getNormalMatrix(relativeMatrix);
  const sourceAttributes = source.attributes as Record<string, BufferAttribute>;
  const createBuffer = (): SplitGeometryBuffer => ({
    attributes: new Map(
      Object.entries(sourceAttributes).map(([name]) => [name, []]),
    ),
    itemSizes: new Map(
      Object.entries(sourceAttributes).map(([name, attribute]) => [
        name,
        attribute.itemSize,
      ]),
    ),
  });
  const buffers: [SplitGeometryBuffer, SplitGeometryBuffer] = [
    createBuffer(),
    createBuffer(),
  ];

  function readVertex(vertexIndex: number): SplitVertex {
    const values = new Map<string, number[]>();
    for (const [name, attribute] of Object.entries(sourceAttributes)) {
      if (name === "position") continue;
      const components = Array.from(
        { length: attribute.itemSize },
        (_, component) => attribute.getComponent(vertexIndex, component),
      );
      if (name === "normal" && components.length >= 3) {
        const normal = new Vector3(components[0], components[1], components[2])
          .applyMatrix3(normalMatrix)
          .normalize();
        components[0] = normal.x;
        components[1] = normal.y;
        components[2] = normal.z;
      } else if (name === "tangent" && components.length >= 3) {
        const tangent = new Vector3(
          components[0],
          components[1],
          components[2],
        ).transformDirection(relativeMatrix);
        components[0] = tangent.x;
        components[1] = tangent.y;
        components[2] = tangent.z;
      }
      values.set(name, components);
    }
    return {
      position: new Vector3()
        .fromBufferAttribute(position, vertexIndex)
        .applyMatrix4(relativeMatrix),
      attributes: values,
    };
  }

  for (let offset = 0; offset < vertexCount; offset += 3) {
    const triangle = [0, 1, 2].map((vertex) =>
      readVertex(index ? index.getX(offset + vertex) : offset + vertex),
    );
    const allOnPlane = triangle.every(
      (vertex) =>
        Math.abs(vertex.position.getComponent(axisIndex) - plane) <= epsilon,
    );
    if (allOnPlane) {
      appendPolygon(buffers[0], triangle);
      continue;
    }
    appendPolygon(
      buffers[0],
      clipTriangle(triangle, axisIndex, plane, true, epsilon),
    );
    appendPolygon(
      buffers[1],
      clipTriangle(triangle, axisIndex, plane, false, epsilon),
    );
  }

  return [
    createSplitGeometry(buffers[0], sourceAttributes),
    createSplitGeometry(buffers[1], sourceAttributes),
  ];
}

export function splitObjectAtPlane(
  object: Object3D,
  axis: SplitAxis,
  position: number,
  baseName: string,
): Group[] {
  if (object.userData.isColumnGroup !== true) {
    throw new Error("Select a column element before separating it.");
  }
  if (!Number.isFinite(position) || position <= 0 || position >= 1) {
    throw new Error("The cut position must be between 0 and 100 percent.");
  }

  const meshes = getMeshes(object);
  const bounds = getSplitBounds(object, meshes);
  const axisIndex = axis === "x" ? 0 : axis === "y" ? 1 : 2;
  const minimum = bounds.min.getComponent(axisIndex);
  const size = bounds.max.getComponent(axisIndex) - minimum;
  const plane = minimum + size * position;
  const epsilon = Math.max(size * 1e-7, 1e-9);
  const splitMeshes = meshes.map((mesh) =>
    splitMeshAtPlane(object, mesh, axisIndex, plane, epsilon),
  );
  const hasFirstSide = splitMeshes.some(([first]) => first !== null);
  const hasSecondSide = splitMeshes.some(([, second]) => second !== null);
  if (!hasFirstSide || !hasSecondSide) {
    throw new Error(
      "The cut plane must pass through the selected column and leave geometry on both sides.",
    );
  }

  const parts = [new Group(), new Group()];
  parts.forEach((part, index) => {
    part.name = `${baseName}-${index + 1}`;
    part.userData.isColumnGroup = true;
  });

  for (let meshIndex = 0; meshIndex < meshes.length; meshIndex += 1) {
    for (let side = 0; side < 2; side += 1) {
      const geometry = splitMeshes[meshIndex][side];
      if (!geometry) continue;
      const mesh = createComponentMesh(meshes[meshIndex], geometry);
      mesh.visible = meshes[meshIndex].visible;
      parts[side].add(mesh);
    }
  }

  object.clear();
  if (object instanceof Mesh) object.geometry = new BufferGeometry();
  object.userData.isColumnGroup = false;
  object.add(...parts);
  return parts;
}
