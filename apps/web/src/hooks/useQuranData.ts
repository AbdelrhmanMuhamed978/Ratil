import { useEffect, useMemo, useState } from "react";
import {
  buildQuranIndex,
  loadQuranData,
  type QuranData,
  type QuranIndex,
} from "../lib/quran";

export interface QuranDataState {
  data: QuranData | null;
  index: QuranIndex | null;
  error: string | null;
  loading: boolean;
}

export function useQuranData(): QuranDataState {
  const [data, setData] = useState<QuranData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadQuranData()
      .then((quran) => {
        if (!cancelled) setData(quran);
      })
      .catch((reason: unknown) => {
        if (!cancelled) {
          setError(reason instanceof Error ? reason.message : "تعذر تحميل بيانات المصحف");
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const index = useMemo(() => (data ? buildQuranIndex(data) : null), [data]);

  return { data, index, error, loading: !data && !error };
}
