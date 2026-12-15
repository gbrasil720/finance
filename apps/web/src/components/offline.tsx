import { useSyncExternalStore } from "react";
import { glyph } from "@/features/company/icons";

const SemSinal = glyph(
  "M2 8.5a15 15 0 0 1 4-2.6M10 5.1A15 15 0 0 1 22 8.5M5 12a10 10 0 0 1 4.5-2.4M14.5 9.8A10 10 0 0 1 19 12M8.5 15.5a5 5 0 0 1 7 0M12 19h.01M3 3l18 18",
);

const assinar = (avisar: () => void) => {
  addEventListener("online", avisar);
  addEventListener("offline", avisar);
  return () => {
    removeEventListener("online", avisar);
    removeEventListener("offline", avisar);
  };
};

/**
 * While the browser is offline: a quiet note at the bottom. Queries wait
 * meanwhile and load again on reconnecting (react-query's own behavior).
 */
export function Offline() {
  const online = useSyncExternalStore(
    assinar,
    () => navigator.onLine,
    () => true,
  );
  if (online) return null;
  return (
    <p
      role="status"
      className="fixed bottom-4 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full bg-[var(--ink)] px-4 py-2 text-sm text-[var(--paper)] shadow-lg"
    >
      <SemSinal />
      Sem internet. Os dados voltam a carregar quando a conexão voltar.
    </p>
  );
}
