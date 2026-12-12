import { Skeleton } from "@gestor-financeiro/ui/components/skeleton";
export default function Loader() {
  return (
    <div role="status" className="mx-auto grid max-w-4xl gap-6 p-8">
      <span className="sr-only">Carregando…</span>
      <Skeleton className="h-9 w-48" />
      <Skeleton className="h-56 w-full" />
    </div>
  );
}
