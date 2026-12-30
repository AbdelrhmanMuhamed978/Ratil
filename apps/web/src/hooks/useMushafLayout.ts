import { useEffect, useMemo, useState } from "react";
import { loadMushafLayout, type MushafLayoutData } from "../lib/mushafLayout";
import { buildWordMappingIndex, type WordMappingIndex } from "../lib/wordMapping";

export interface MushafLayoutState {
  layout: MushafLayoutData | null;
  wordMap: WordMappingIndex | null;
  error: string | null;
  loading: boolean;
}

export function useMushafLayout(): MushafLayoutState {
  const [layout, setLayout] = useState<MushafLayoutData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadMushafLayout()
      .then((result) => {
        if (!cancelled) setLayout(result);
      })
      .catch((reason: unknown) => {
        if (!cancelled) {
          setError(reason instanceof Error ? reason.message : "تعذر تحميل تخطيط المصحف");
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const wordMap = useMemo(
    () => (layout ? buildWordMappingIndex(layout) : null),
    [layout],
  );

  return {
    layout,
    wordMap,
    error,
    loading: !layout && !error,
  };
}
