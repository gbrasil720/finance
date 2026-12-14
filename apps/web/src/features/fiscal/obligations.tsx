import { Alert } from "@gestor-financeiro/ui/components/alert";
import { Button } from "@gestor-financeiro/ui/components/button";
import { Card } from "@gestor-financeiro/ui/components/card";
import { ORPCError } from "@orpc/client";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { client } from "@/utils/orpc";
import { friendlyError, Retry } from "../company/common";
import { Download } from "../company/icons";
import type { Period } from "./page";

const files = {
  "icms-ipi": "EFD ICMS/IPI",
  contribuicoes: "EFD-Contribuições",
};

function SpedFile({
  mes,
  arquivo,
}: {
  mes: string;
  arquivo: keyof typeof files;
}) {
  const { mutate, error, isPending } = useMutation({
    mutationFn: async () => {
      const file = await client.fiscal.sped({ mes, arquivo });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(file);
      link.download = file.name;
      try {
        link.click();
      } finally {
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      }
    },
  });
  return (
    <div className="grid min-w-0 gap-2">
      <Button
        variant="outline"
        disabled={isPending}
        aria-busy={isPending}
        onClick={() => mutate()}
      >
        <Download />
        {isPending ? "Gerando…" : files[arquivo]}
      </Button>
      {error && (
        <Alert variant="destructive">
          {friendlyError(error) ?? "Não foi possível gerar o arquivo."}
          {error instanceof ORPCError && Array.isArray(error.data?.faltam) && (
            <Link className="block underline" to="/configuracoes/empresa">
              Dados da empresa
            </Link>
          )}
        </Alert>
      )}
    </div>
  );
}

export function Obligations({ company, mes }: Pick<Period, "company" | "mes">) {
  const { data, isError } = useQuery({
    queryKey: ["fiscal", company, "apuracao", mes],
    queryFn: () => client.fiscal.apuracao({ mes }),
  });
  if (isError) return <Retry />;
  if (!data) return <p>Carregando obrigações…</p>;
  if (data.regime === "simples" || data.regime === "mei")
    return (
      <Card className="panel empty">
        <p>
          Empresas do Simples Nacional e MEI não entregam estes arquivos do
          SPED.
        </p>
      </Card>
    );
  return (
    <Card className="panel">
      <h2>Arquivos do SPED</h2>
      <div className="flex flex-wrap items-start gap-3">
        <SpedFile mes={mes} arquivo="icms-ipi" />
        <SpedFile mes={mes} arquivo="contribuicoes" />
      </div>
      <p>
        Valide cada arquivo no PVA da Receita Federal antes de transmitir. O
        Konto não assina nem transmite os arquivos.
      </p>
    </Card>
  );
}
