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
      <div className="grid min-w-0 gap-2">
        <p>
          Títulos com retenções na fonte trazem <code>valor</code> (líquido),{" "}
          <code>bruto</code> e <code>retencoes</code> (
          <code>{"{ tipo, valor, guiaId }"}</code>). As guias dessas retenções
          vêm com <code>origemId</code>, o título de onde saíram. Um título com
          retenções só pode ser alterado ou cancelado no app: o PUT e o DELETE
          respondem 409.
        </p>
        <p>
          <code>GET /empresa</code> traz <code>nome</code>, <code>cnpj</code>,{" "}
          <code>plano</code> e <code>bloqueada</code>. O <code>cnpj</code> vem{" "}
          <code>null</code> enquanto a empresa não informou o CNPJ.
        </p>
      </div>
      <div className="grid min-w-0 gap-2 border-t pt-4">
        <h3 className="font-medium">Como receber webhooks</h3>
        <p>
          Cada POST envia JSON no formato{" "}
          <code>
            {'{ evento: "titulos.alterados", empresa, itens: [...], proximo }'}
          </code>
          . Os itens seguem o formato de <code>GET /titulos</code>. Repetimos o
          envio com intervalos crescentes até receber uma resposta 2xx. O botão
          Testar envia o evento <code>ping</code>.
        </p>
        <p>
          Em Node.js, use X-GF-Timestamp e o corpo original, antes de
          interpretar o JSON, para conferir X-GF-Assinatura (sha256= seguido do
          HMAC-SHA256 em hexadecimal).
        </p>
        <pre className="min-w-0 rounded-xl bg-stone-50 p-4 text-xs leading-5 [overflow-wrap:anywhere] whitespace-pre-wrap">
          <code>{`import { createHmac, timingSafeEqual } from "node:crypto";

function verificar(headers, body, segredo) {
  const ts = headers["x-gf-timestamp"];
  const assinatura = Buffer.from(headers["x-gf-assinatura"] ?? "");
  const hash = createHmac("sha256", segredo)
    .update(ts + ".").update(body).digest("hex");
  const esperado = Buffer.from("sha256=" + hash);
  return assinatura.length === esperado.length &&
    timingSafeEqual(assinatura, esperado);
}`}</code>
        </pre>
      </div>
    </Card>
  );
}
