import { useEffect, useState } from "react";
import { message } from "@/lib/api";

export function useLoad<T>(load: () => Promise<T>): { data?: T; error?: string } {
  const [result, setResult] = useState<{source: typeof load; data?: T; error?: string}>();
  useEffect(() => {
    let current = true;
    // Skip work if React immediately cleans up the first development mount.
    Promise.resolve().then(() => current ? load() : undefined).then(data => {
      if (current) setResult({source: load, data});
    }).catch(err => {
      if (current) setResult({source: load, error: message(err)});
    });
    return () => { current = false; };
  }, [load]);
  return result?.source === load ? result : {};
}
