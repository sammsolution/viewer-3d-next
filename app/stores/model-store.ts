import { create } from "zustand";
import {
  type FilterModel,
  type FilterRegion,
  type FilterRegionType,
  type ElementSeparation,
  loadActiveModel,
  saveActiveModel,
  type StoredModel,
} from "../lib/model-storage";

type ActiveModel = StoredModel & { url: string };

interface ModelStore {
  model: ActiveModel | null;
  isRestoring: boolean;
  isSaving: boolean;
  error: string | null;
  restoreModel: () => Promise<void>;
  saveModel: (file: File) => Promise<void>;
  renameElement: (stableId: string, name: string) => void;
  addElementSeparation: (separation: ElementSeparation) => void;
  restoreElementSeparation: (stableId: string) => void;
  removeAuxSceneLayers: (
    stableIdMap: Record<string, string>,
    removedCount: number,
  ) => void;
  createFilterModel: (name: string) => string | null;
  importFilterModel: (filter: Omit<FilterModel, "id">) => string | null;
  renameFilterModel: (id: string, name: string) => void;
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

function getStorageError(error: unknown, fallback: string) {
  if (
    typeof DOMException !== "undefined" &&
    error instanceof DOMException &&
    error.name === "QuotaExceededError"
  ) {
    return "There is not enough browser storage space to save this model.";
  }

  return error instanceof Error ? error.message : fallback;
}

function toStoredModel(model: ActiveModel): StoredModel {
  return {
    name: model.name,
    blob: model.blob,
    lastModified: model.lastModified,
    renamedElements: model.renamedElements,
    elementSeparations: model.elementSeparations,
    removedSceneLayers: model.removedSceneLayers,
    filterModels: model.filterModels,
    activeFilterId: model.activeFilterId,
  };
}

export const useModelStore = create<ModelStore>((set, get) => {
  function persistModelUpdate(model: ActiveModel, errorMessage: string) {
    set({ model, error: null });
    void saveActiveModel(toStoredModel(model)).catch((error: unknown) => {
      set({ error: getStorageError(error, errorMessage) });
    });
  }

  function updateFilter(
    model: ActiveModel,
    filterId: string,
    update: (filter: FilterModel) => FilterModel,
  ) {
    return {
      ...model,
      filterModels: model.filterModels.map((filter) =>
        filter.id === filterId ? update(filter) : filter,
      ),
    };
  }

  return {
    model: null,
    isRestoring: false,
    isSaving: false,
    error: null,
    restoreModel: async () => {
      if (get().isRestoring) return;

      set({ isRestoring: true, error: null });
      try {
        const model = await loadActiveModel();
        if (model) {
          const previousModel = get().model;
          set({ model: { ...model, url: URL.createObjectURL(model.blob) } });
          if (previousModel) URL.revokeObjectURL(previousModel.url);
        }
      } catch (error) {
        set({
          error: getStorageError(error, "Could not restore the saved model."),
        });
      } finally {
        set({ isRestoring: false });
      }
    },
    saveModel: async (file) => {
      set({ isSaving: true, error: null });
      try {
        const model: StoredModel = {
          name: file.name,
          blob: file,
          lastModified: file.lastModified,
          renamedElements: {},
          elementSeparations: [],
          removedSceneLayers: 0,
          filterModels: [],
          activeFilterId: null,
        };
        await saveActiveModel(model);
        const previousModel = get().model;
        set({
          model: { ...model, url: URL.createObjectURL(file) },
        });
        if (previousModel) URL.revokeObjectURL(previousModel.url);
      } catch (error) {
        set({
          error: getStorageError(error, "Could not save the model locally."),
        });
      } finally {
        set({ isSaving: false });
      }
    },
    renameElement: (stableId, name) => {
      const currentModel = get().model;
      if (!currentModel) return;

      const updatedModel: ActiveModel = {
        ...currentModel,
        renamedElements: {
          ...currentModel.renamedElements,
          [stableId]: name,
        },
        filterModels: currentModel.filterModels.map((filter) => ({
          ...filter,
          sensor_lists: filter.sensor_lists.map((region) => {
            const elementIndex = region.element_ids.indexOf(stableId);
            if (elementIndex < 0) return region;

            const elements = [...region.elements];
            elements[elementIndex] = name;
            return { ...region, elements };
          }),
        })),
      };
      persistModelUpdate(updatedModel, "Could not save the element name.");
    },
    addElementSeparation: (separation) => {
      const model = get().model;
      if (
        !model ||
        model.elementSeparations.some(
          (existing) => existing.stableId === separation.stableId,
        )
      ) {
        return;
      }

      persistModelUpdate(
        {
          ...model,
          elementSeparations: [...model.elementSeparations, separation],
        },
        "Could not save the element separation.",
      );
    },
    restoreElementSeparation: (stableId) => {
      const model = get().model;
      if (!model) return;

      const descendantPrefix = `${stableId}.`;
      const isRestoredDescendant = (id: string) =>
        id.startsWith(descendantPrefix);
      const renamedElements = Object.fromEntries(
        Object.entries(model.renamedElements).filter(
          ([id]) => !isRestoredDescendant(id),
        ),
      );
      const filterModels = model.filterModels.map((filter) => ({
        ...filter,
        sensor_lists: filter.sensor_lists.map((region) => {
          const retained = region.element_ids
            .map((id, index) => ({ id, index }))
            .filter(({ id }) => !isRestoredDescendant(id));
          return {
            ...region,
            element_ids: retained.map(({ id }) => id),
            elements: retained.map(({ index }) => region.elements[index]),
          };
        }),
      }));

      persistModelUpdate(
        {
          ...model,
          renamedElements,
          filterModels,
          elementSeparations: model.elementSeparations.filter(
            (separation) =>
              separation.stableId !== stableId &&
              !isRestoredDescendant(separation.stableId),
          ),
        },
        "Could not restore the separated element.",
      );
    },
    removeAuxSceneLayers: (stableIdMap, removedCount) => {
      const model = get().model;
      if (!model || removedCount <= 0) return;

      const renamedElements = Object.fromEntries(
        Object.entries(model.renamedElements).flatMap(([stableId, name]) => {
          const remappedId = stableIdMap[stableId];
          return remappedId ? [[remappedId, name]] : [];
        }),
      );
      const elementSeparations = model.elementSeparations.flatMap(
        (separation) => {
          const stableId = stableIdMap[separation.stableId];
          return stableId ? [{ ...separation, stableId }] : [];
        },
      );
      const filterModels = model.filterModels.map((filter) => ({
        ...filter,
        sensor_lists: filter.sensor_lists.map((region) => {
          const elements = region.element_ids.flatMap((stableId, index) => {
            const remappedId = stableIdMap[stableId];
            return remappedId
              ? [
                  {
                    stableId: remappedId,
                    name: region.elements[index] ?? stableId,
                  },
                ]
              : [];
          });
          return {
            ...region,
            element_ids: elements.map((element) => element.stableId),
            elements: elements.map((element) => element.name),
          };
        }),
      }));

      persistModelUpdate(
        {
          ...model,
          renamedElements,
          elementSeparations,
          removedSceneLayers: model.removedSceneLayers + removedCount,
          filterModels,
        },
        "Could not save the cleaned scene hierarchy.",
      );
    },
    createFilterModel: (name) => {
      const model = get().model;
      if (!model) return null;

      const id = crypto.randomUUID();
      const filter: FilterModel = {
        id,
        model_name: name,
        sensor_lists: [],
      };
      persistModelUpdate(
        {
          ...model,
          filterModels: [...model.filterModels, filter],
          activeFilterId: id,
        },
        "Could not save the filter model.",
      );
      return id;
    },
    importFilterModel: (filter) => {
      const model = get().model;
      if (!model) return null;

      const id = crypto.randomUUID();
      persistModelUpdate(
        {
          ...model,
          filterModels: [...model.filterModels, { ...filter, id }],
          activeFilterId: id,
        },
        "Could not import the filter model.",
      );
      return id;
    },
    renameFilterModel: (id, name) => {
      const model = get().model;
      if (!model) return;
      persistModelUpdate(
        updateFilter(model, id, (filter) => ({ ...filter, model_name: name })),
        "Could not rename the filter model.",
      );
    },
    deleteFilterModel: (id) => {
      const model = get().model;
      if (!model) return;
      persistModelUpdate(
        {
          ...model,
          filterModels: model.filterModels.filter((filter) => filter.id !== id),
          activeFilterId:
            model.activeFilterId === id ? null : model.activeFilterId,
        },
        "Could not delete the filter model.",
      );
    },
    setActiveFilterModel: (id) => {
      const model = get().model;
      if (
        !model ||
        (id !== null && !model.filterModels.some((filter) => filter.id === id))
      ) {
        return;
      }
      persistModelUpdate(
        { ...model, activeFilterId: id },
        "Could not save the active filter model.",
      );
    },
    createRegion: (filterId, name, type, tags) => {
      const model = get().model;
      if (
        !model ||
        !model.filterModels.some((filter) => filter.id === filterId)
      ) {
        return null;
      }

      const id = crypto.randomUUID();
      const region: FilterRegion = {
        id,
        region_name: name,
        type,
        elements: [],
        element_ids: [],
        tags,
        isDisplay: true,
      };
      persistModelUpdate(
        updateFilter(model, filterId, (filter) => ({
          ...filter,
          sensor_lists: [region, ...filter.sensor_lists],
        })),
        "Could not save the region.",
      );
      return id;
    },
    updateRegion: (filterId, regionId, name, type, tags) => {
      const model = get().model;
      const regionExists = model?.filterModels.some(
        (filter) =>
          filter.id === filterId &&
          filter.sensor_lists.some((region) => region.id === regionId),
      );
      if (!model || !regionExists) return;

      persistModelUpdate(
        updateFilter(model, filterId, (filter) => ({
          ...filter,
          sensor_lists: filter.sensor_lists.map((region) =>
            region.id === regionId
              ? { ...region, region_name: name, type, tags }
              : region,
          ),
        })),
        "Could not update the region.",
      );
    },
    setRegionAble: (filterId, regionId, isDisplay) => {
      const model = get().model;
      const regionExists = model?.filterModels.some(
        (filter) =>
          filter.id === filterId &&
          filter.sensor_lists.some((region) => region.id === regionId),
      );
      if (!model || !regionExists) return;

      persistModelUpdate(
        updateFilter(model, filterId, (filter) => ({
          ...filter,
          sensor_lists: filter.sensor_lists.map((region) =>
            region.id === regionId ? { ...region, isDisplay } : region,
          ),
        })),
        "Could not update the region ability.",
      );
    },
    deleteRegion: (filterId, regionId) => {
      const model = get().model;
      if (!model) return;
      persistModelUpdate(
        updateFilter(model, filterId, (filter) => ({
          ...filter,
          sensor_lists: filter.sensor_lists.filter(
            (region) => region.id !== regionId,
          ),
        })),
        "Could not delete the region.",
      );
    },
    addRegionElement: (filterId, regionId, stableId, name) => {
      const model = get().model;
      const region = model?.filterModels
        .find((filter) => filter.id === filterId)
        ?.sensor_lists.find((item) => item.id === regionId);
      if (!model || !region || region.element_ids.includes(stableId)) return;

      persistModelUpdate(
        updateFilter(model, filterId, (filter) => ({
          ...filter,
          sensor_lists: filter.sensor_lists.map((item) =>
            item.id === regionId
              ? {
                  ...item,
                  elements: [...item.elements, name],
                  element_ids: [...item.element_ids, stableId],
                }
              : item,
          ),
        })),
        "Could not add the element to the region.",
      );
    },
    removeRegionElement: (filterId, regionId, stableId) => {
      const model = get().model;
      if (!model) return;
      persistModelUpdate(
        updateFilter(model, filterId, (filter) => ({
          ...filter,
          sensor_lists: filter.sensor_lists.map((region) => {
            if (region.id !== regionId) return region;
            const elementIndex = region.element_ids.indexOf(stableId);
            if (elementIndex < 0) return region;
            return {
              ...region,
              elements: region.elements.filter(
                (_, index) => index !== elementIndex,
              ),
              element_ids: region.element_ids.filter(
                (_, index) => index !== elementIndex,
              ),
            };
          }),
        })),
        "Could not remove the element from the region.",
      );
    },
  };
});
