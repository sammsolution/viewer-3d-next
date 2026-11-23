import { create } from "zustand";
import {
  loadActiveModel,
  saveActiveModel,
  type StoredModel,
} from "../lib/model-storage";

interface ModelStore {
  model: (StoredModel & { url: string }) | null;
  isRestoring: boolean;
  isSaving: boolean;
  error: string | null;
  restoreModel: () => Promise<void>;
  saveModel: (file: File) => Promise<void>;
  renameElement: (stableId: string, name: string) => void;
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

export const useModelStore = create<ModelStore>((set, get) => ({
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
      await saveActiveModel({
        name: file.name,
        blob: file,
        lastModified: file.lastModified,
        renamedElements: {},
      });
      const previousModel = get().model;
      set({
        model: {
          name: file.name,
          blob: file,
          lastModified: file.lastModified,
          renamedElements: {},
          url: URL.createObjectURL(file),
        },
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

    const updatedModel = {
      ...currentModel,
      renamedElements: {
        ...currentModel.renamedElements,
        [stableId]: name,
      },
    };
    set({ model: updatedModel, error: null });

    void saveActiveModel({
      name: updatedModel.name,
      blob: updatedModel.blob,
      lastModified: updatedModel.lastModified,
      renamedElements: updatedModel.renamedElements,
    }).catch((error: unknown) => {
      set({
        error: getStorageError(error, "Could not save the element name."),
      });
    });
  },
}));
