const DATABASE_NAME = "viewer-3d-next";
const DATABASE_VERSION = 1;
const MODEL_STORE_NAME = "models";
const ACTIVE_MODEL_KEY = "active";

export type FilterRegionType = "sensor" | "target";
export type SplitAxis = "x" | "y" | "z";

export interface ElementSeparation {
  stableId: string;
  axis: SplitAxis;
  position: number;
}

export interface FilterRegion {
  id: string;
  region_name: string;
  type: FilterRegionType;
  elements: string[];
  element_ids: string[];
  tags: string[];
  isDisplay: boolean;
}

export interface FilterModel {
  id: string;
  model_name: string;
  sensor_lists: FilterRegion[];
}

export interface StoredModel {
  name: string;
  blob: Blob;
  lastModified: number;
  renamedElements: Record<string, string>;
  elementSeparations: ElementSeparation[];
  removedSceneLayers: number;
  filterModels: FilterModel[];
  activeFilterId: string | null;
}

interface StoredModelRecord extends StoredModel {
  id: string;
}

function openModelDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(
      new Error("This browser does not support local model storage."),
    );
  }

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(MODEL_STORE_NAME)) {
        database.createObjectStore(MODEL_STORE_NAME, { keyPath: "id" });
      }
    };
    request.onsuccess = () => {
      const database = request.result;
      database.onversionchange = () => database.close();
      resolve(database);
    };
    request.onerror = () => {
      reject(request.error ?? new Error("Could not open local model storage."));
    };
    request.onblocked = () => {
      reject(
        new Error("Local model storage is blocked by another browser tab."),
      );
    };
  });
}

export async function saveActiveModel(model: StoredModel): Promise<void> {
  const database = await openModelDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(MODEL_STORE_NAME, "readwrite");
      transaction.objectStore(MODEL_STORE_NAME).put({
        id: ACTIVE_MODEL_KEY,
        ...model,
      } satisfies StoredModelRecord);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => {
        reject(
          transaction.error ?? new Error("Could not save the model locally."),
        );
      };
      transaction.onabort = () => {
        reject(
          transaction.error ?? new Error("Saving the model was canceled."),
        );
      };
    });
  } finally {
    database.close();
  }
}

export async function loadActiveModel(): Promise<StoredModel | null> {
  const database = await openModelDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(MODEL_STORE_NAME, "readonly");
      const request: IDBRequest<StoredModelRecord | undefined> = transaction
        .objectStore(MODEL_STORE_NAME)
        .get(ACTIVE_MODEL_KEY);
      let record: StoredModelRecord | undefined;

      request.onsuccess = () => {
        record = request.result;
      };
      request.onerror = () => {
        reject(request.error ?? new Error("Could not read the saved model."));
      };
      transaction.oncomplete = () => {
        resolve(
          record
            ? {
                name: record.name,
                blob: record.blob,
                lastModified: record.lastModified,
                renamedElements: record.renamedElements ?? {},
                elementSeparations: record.elementSeparations ?? [],
                removedSceneLayers: record.removedSceneLayers ?? 0,
                filterModels: (record.filterModels ?? []).map((filter) => ({
                  ...filter,
                  sensor_lists: filter.sensor_lists.map((region) => ({
                    ...region,
                    isDisplay: region.isDisplay ?? true,
                  })),
                })),
                activeFilterId: record.activeFilterId ?? null,
              }
            : null,
        );
      };
      transaction.onerror = () => {
        reject(
          transaction.error ?? new Error("Could not read the saved model."),
        );
      };
      transaction.onabort = () => {
        reject(
          transaction.error ??
            new Error("Reading the saved model was canceled."),
        );
      };
    });
  } finally {
    database.close();
  }
}
