import { MODEL_REGISTRY, withBase } from "@tilawa/core";
import { createTilawa, loadWebModel, type Tilawa } from "@tilawa/core/web";
import * as ort from "onnxruntime-web/all";
import wasmUrl from "onnxruntime-web/ort-wasm-simd-threaded.jsep.wasm?url";
import reference from "@tilawa/core/assets/ref-v3.json";

export type LocalTier = "lite" | "full";

export interface LocalModelProgress {
  loaded: number;
  total: number;
  fraction: number;
}

/**
 * Serves the v3 models from `public/tilawa/models/` instead of the Tilawa CDN,
 * so the app (and the calibration page) work offline.
 */
export function localModelRegistry() {
  return withBase(
    {
      ...MODEL_REGISTRY,
      tiers: MODEL_REGISTRY.tiers.map((modelTier) => ({
        ...modelTier,
        base: `${modelTier.id}@${modelTier.version}/`,
      })),
    },
    `${import.meta.env.BASE_URL}tilawa/models/`,
  );
}

export async function loadLocalEngine(
  tier: LocalTier,
  onProgress?: (progress: LocalModelProgress) => void,
): Promise<Tilawa> {
  ort.env.wasm.wasmPaths = { wasm: wasmUrl };

  const model = await loadWebModel({
    tier,
    registry: localModelRegistry(),
    providers: ["wasm"],
    onProgress: (loaded, total) =>
      onProgress?.({
        loaded,
        total,
        fraction: total > 0 ? loaded / total : 0,
      }),
  });

  return createTilawa({
    model,
    reference,
    telemetry: false,
  });
}
