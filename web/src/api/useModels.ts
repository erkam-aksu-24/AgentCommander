import { useModelCatalog, type ModelOption } from "./useModelCatalog";

export type { ModelOption };

/** Model choices from /api/models, fetched once on first use; empty on failure. */
export function useModels(): ModelOption[] {
  return useModelCatalog().all;
}
