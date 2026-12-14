import { Card } from "@gestor-financeiro/ui/components/card";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { client } from "@/utils/orpc";
import { friendlyError } from "../company/common";
import { FileDrop } from "../company/file-drop";

type Result = Awaited<ReturnType<typeof client.fiscal.importar>>[number];
const labels = {
  importada: "Importada",
  duplicada: "Já importada",
  cancelada: "Cancelada",
  erro: "Erro",
};
async function upload(file: File, signal: AbortSignal): Promise<Result> {
  const nome = file.name;
  const fail = (erro: string): Result => ({ nome, situacao: "erro", erro });
  if (!/\.xml$/i.test(nome)) return fail("Selecione um arquivo XML.");
  if (file.size > 1_000_000) return fail("O arquivo excede 1 MB.");
  if (nome.length > 200) return fail("O nome excede 200 caracteres.");
  try {
    const [result] = await client.fiscal.importar(
      {
        arquivos: [{ nome, xml: await file.text() }],
      },
      { signal },
    );
    return result ?? fail("Sem resposta do servidor.");
  } catch (error) {
    return fail(friendlyError(error) ?? "Não foi possível importar o XML.");
  }
}
export function Importer({ company }: { company: string }) {
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const cache = useQueryClient();
  const [results, setResults] = useState<(Result & { id: number })[]>([]);
  const [count, setCount] = useState(0);
  async function start(files: File[]) {
    if (files.length > 50)
      return toast.error("Selecione até 50 arquivos por vez.");
    const controller = new AbortController();
    pending.current = controller;
    setCount(files.length);
    setResults([]);
    for (const [id, file] of files.entries()) {
      if (controller.signal.aborted) break;
      const result = await upload(file, controller.signal);
      setResults((previous) => [...previous, { ...result, id }]);
    }
    await cache.invalidateQueries({ queryKey: ["fiscal", company] });
    setCount(0);
  }
  return (
    <Card className="panel min-w-0">
      <h2>Importar notas fiscais</h2>
      <FileDrop
        accept=".xml"
        disabled={!!count}
        onFiles={start}
        hint="NF-e, CT-e e NFS-e (Padrão Nacional) autorizados e eventos de cancelamento · Até 50 XML de 1 MB cada"
      />
      <div hidden={!count && !results.length} aria-live="polite">
        <p>
          {count
            ? `Importando… ${results.length} de ${count}`
            : "Resultado da importação"}
        </p>
        <ul className="max-h-60 divide-y overflow-auto">
          {results.map((r) => (
            <li
              key={r.id}
              className="flex flex-wrap items-center gap-2 py-2 text-sm"
            >
              <span className="mr-auto min-w-0 wrap-anywhere">{r.nome}</span>
              {r.modelo && (
                <span className="text-stone-600">
                  {{ nfse: "NFS-e", cte: "CT-e", nfe: "NF-e" }[r.modelo]}
                  {r.modelo === "nfse" &&
                    r.lado &&
                    (r.lado === "saida"
                      ? " · Serviço prestado"
                      : " · Serviço tomado")}
                </span>
              )}
              <span className="rounded-full bg-stone-100 px-2 py-1">
                {labels[r.situacao]}
              </span>
              {r.aviso && (
                <span className="w-full text-xs wrap-anywhere text-amber-800">
                  {r.aviso}
                </span>
              )}
              {r.erro && (
                <span className="text-destructive w-full wrap-anywhere">
                  {r.erro}
                </span>
              )}
            </li>
          ))}
        </ul>
      </div>
    </Card>
  );
}
