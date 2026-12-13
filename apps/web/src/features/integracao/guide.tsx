import { env } from "@gestor-financeiro/env/web";
import { Button } from "@gestor-financeiro/ui/components/button";
import { Card } from "@gestor-financeiro/ui/components/card";
import { toast } from "sonner";
import { apiBase } from "./model";

export function CopyValue({ value }: { value: string }) {
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      toast.success("Copiado.");
    } catch {
      toast.error("Selecione o texto e copie manualmente.");
    }
  }
  return (
    <div className="line rounded-xl bg-stone-50 p-3">
      <code className="min-w-0 flex-1 text-sm [overflow-wrap:anywhere] select-all">
        {value}
      </code>
      <Button variant="outline" onClick={copy}>
        Copiar
      </Button>
    </div>
  );
}

export function Guide() {
  const base = apiBase(env.VITE_SERVER_URL);
  return (
    <Card className="panel">
      <div className="line">
        <h2>Como conectar</h2>
        <a
          className="text-sm underline underline-offset-4"
          href={base}
          target="_blank"
          rel="noopener noreferrer"
        >
          Documentação da API
        </a>
      </div>
      <div className="grid min-w-0 gap-2">
        <p>
          Use esta URL base no ERP e envie a chave no cabeçalho de cada
          requisição.
        </p>
        <CopyValue value={base} />
      </div>
      <div className="grid min-w-0 gap-2">
        <p>
          Para enviar um título, use o ID do ERP na URL e informe o valor em
          centavos.
        </p>
        <pre className="min-w-0 rounded-xl bg-stone-50 p-4 text-xs leading-5 [overflow-wrap:anywhere] whitespace-pre-wrap">
          <code>{`curl -X PUT "${base}/titulos/NF-10" \\
  -H "Authorization: Bearer <chave>" \\
  -H "Content-Type: application/json" \\
  -d '{"natureza":"pagar","descricao":"Compra","valor":50000,"vencimento":"2027-01-20"}'`}</code>
        </pre>
      </div>
    </Card>
  );
}
