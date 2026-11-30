import type { BoundsApi } from "@react-three/drei";
import type { Object3D } from "three";
import type {
  ElementSeparation,
  FilterModel,
  FilterRegionType,
} from "../lib/model-storage";

export interface FilterModelActions {
  createFilterModel: (name: string) => string | null;
  importFilterModel: (filter: Omit<FilterModel, "id">) => string | null;
  deleteFilterModel: (id: string) => void;
  setActiveFilterModel: (id: string | null) => void;
  createRegion: (
    filterId: string,
    name: string,
    type: FilterRegionType,
    tags: string[],
  ) => string | null;
  updateRegion: (
    filterId: string,
    regionId: string,
    name: string,
    type: FilterRegionType,
    tags: string[],
  ) => void;
  setRegionAble: (
    filterId: string,
    regionId: string,
    isDisplay: boolean,
  ) => void;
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

export interface ModelTreeNode {
  id: string;
  stableId: string;
  label: string;
  object: Object3D;
  children: ModelTreeNode[];
}

export interface ModelStats {
  elements: number;
  visibleElements: number;
  meshes: number;
  triangles: number;
}

export interface BoundsRef {
  current: BoundsApi | null;
}

export interface GlbViewerProps {
  url: string;
  modelName: string;
  renamedElements: Record<string, string>;
  elementSeparations: ElementSeparation[];
  removedSceneLayers: number;
  onSeparateElement: (separation: ElementSeparation) => void;
  onRestoreElementSeparation: (stableId: string) => void;
  onRemoveAuxSceneLayers: (
    stableIdMap: Record<string, string>,
    removedCount: number,
  ) => void;
  onRename: (stableId: string, name: string) => void;
  filterModels: FilterModel[];
  activeFilterId: string | null;
  filterActions: FilterModelActions;
}
