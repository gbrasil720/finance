import {
  assinarDesafio,
  CertificadoInvalido,
} from "@gestor-financeiro/auth/certificado";
import { Button } from "@gestor-financeiro/ui/components/button";
import { Input } from "@gestor-financeiro/ui/components/input";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetTitle,
} from "@gestor-financeiro/ui/components/sheet";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@gestor-financeiro/ui/components/tooltip";
import { ORPCError } from "@orpc/client";
import { useQuery } from "@tanstack/react-query";
import { Link, useRouter } from "@tanstack/react-router";
import { Check, ChevronRight, LoaderCircle, X } from "lucide-react";
import { type ReactNode, useState, useSyncExternalStore } from "react";
import { client, queryClient } from "@/utils/orpc";
import { FileDrop } from "./file-drop";
import { Integration, Statement, Subscription } from "./icons";
import "./confirmacao.css";
import { assinar, definir, pedidoAtual } from "./pedido-confirmacao";

const motivos: Record<string, string> = {
  convite:
    "Para convidar pessoas para a empresa, precisamos confirmar seu vínculo com ela.",
  integracao:
    "Antes de criar chaves de API e webhooks, precisamos confirmar seu vínculo com a empresa.",
  fiscal:
    "Antes de gerar o SPED e a EFD-Reinf, precisamos confirmar seu vínculo com a empresa.",
  empresa:
    "A confirmação permite convidar pessoas, gerar o SPED e a EFD-Reinf e criar chaves de API e webhooks.",
};

type Confirmacao = {
  metodo: string | null;
  em: Date | string | null;
} | null;

const como: Record<string, string> = {
  certificado: "pelo certificado digital",
  erp: "pela conexão com o ERP",
  pix: "pelo Pix da assinatura",
};

export function textoConfirmada(c: NonNullable<Confirmacao>) {
  const dia = c.em ? new Date(c.em).toLocaleDateString("pt-BR") : "";
  return `Confirmada ${como[c.metodo ?? ""] ?? ""}${dia && ` em ${dia}`}`.replace(
    /\s+/g,
    " ",
  );
}

/** The small check by a confirmed company's name; how and when on hover. */
export function MarcaConfirmada({ confirmacao }: { confirmacao: Confirmacao }) {
  if (!confirmacao) return null;
  const texto = textoConfirmada(confirmacao);
  return (
    <Tooltip>
      <TooltipTrigger
        render={<span className="confirmada" role="img" aria-label={texto} />}
      >
        <Check aria-hidden="true" />
      </TooltipTrigger>
      <TooltipContent side="bottom">{texto}</TooltipContent>
    </Tooltip>
  );
}

function Metodo({
  icone,
  titulo,
  dica,
  ...props
}: {
  icone: ReactNode;
  titulo: string;
  dica: string;
} & Parameters<typeof Button>[0]) {
  return (
    <Button variant="outline" className="metodo" {...props}>
      <span className="tile">{icone}</span>
      <span className="grow">
        {titulo}
        <span className="sub">{dica}</span>
      </span>
      <ChevronRight aria-hidden="true" />
    </Button>
  );
}

type Etapa =
  | { e: "inicio" }
  | { e: "arquivo" }
  | { e: "senha"; arquivo: File; erro?: string }
  | { e: "assinando"; arquivo: File }
  | { e: "erro"; arquivo: File; erro: string }
  | { e: "sucesso" };

const erros = {
  token:
    "Certificados em token ou cartão ainda não são aceitos. Escolha um arquivo .pfx ou .p12.",
  senha: "Senha incorreta. Confira a senha do certificado e tente novamente.",
  formato:
    "Não foi possível ler o certificado. Escolha o arquivo .pfx ou .p12 do e-CNPJ.",
  algoritmo:
    "Certificado em formato não suportado. Exporte o .pfx de novo com criptografia AES-256 ou 3DES (padrão do Windows e do OpenSSL) e tente outra vez.",
};

/**
 * The confirmation side panel: the ways to confirm, then the certificate,
 * signed in this browser (the file and its password never leave it).
 * `pedir`/`enviar` take the server's challenge and return it signed.
 */
export function PainelConfirmacao({
  aberto,
  fechar,
  intro,
  comecarNoArquivo = false,
  pedir,
  enviar,
  antes,
  extras,
  sucesso,
  concluir,
}: {
  aberto: boolean;
  fechar: () => void;
  intro?: string;
  /** Straight to the file (the onboarding offers only the certificate). */
  comecarNoArquivo?: boolean;
  pedir: () => Promise<{ desafio: string }>;
  enviar: (assinado: {
    desafio: string;
    assinatura: string;
    certificados: string[];
  }) => Promise<unknown>;
  /** The ERP, over the certificate. */
  antes?: ReactNode;
  /** Pix and the exit, under the certificate. */
  extras?: ReactNode;
  sucesso: { texto: string; botao: string };
  concluir: () => void;
}) {
  const inicio: Etapa = { e: comecarNoArquivo ? "arquivo" : "inicio" };
  const [etapa, ir] = useState<Etapa>(inicio);
  async function confirmar(arquivo: File, senha: string) {
    ir({ e: "assinando", arquivo });
    try {
      const { desafio } = await pedir();
      // Let "Assinando…" paint: the signature blocks the thread a moment.
      await new Promise((r) => setTimeout(r, 30));
      const assinado = assinarDesafio(
        await arquivo.arrayBuffer(),
        senha,
        desafio,
      );
      await enviar({ desafio, ...assinado });
      ir({ e: "sucesso" });
    } catch (e) {
      if (e instanceof CertificadoInvalido && e.motivo === "senha")
        return ir({ e: "senha", arquivo, erro: erros.senha });
      const erro =
        e instanceof CertificadoInvalido
          ? erros[e.motivo]
          : e instanceof ORPCError && e.status < 500 && e.message
            ? e.message
            : "Não foi possível confirmar agora. Tente novamente.";
      ir({ e: "erro", arquivo, erro });
    }
  }
  const linhaArquivo = (arquivo: File) => (
    <div className="item">
      <span className="tile">
        <Statement />
      </span>
      <span className="grow">
        <b>{arquivo.name}</b>
        <span className="sub">Certificado digital (e-CNPJ)</span>
      </span>
      <Button variant="ghost" onClick={() => ir({ e: "arquivo" })}>
        Trocar
      </Button>
    </div>
  );
  let corpo: ReactNode;
  let titulo = "Confirme que você representa a empresa";
  switch (etapa.e) {
    case "inicio":
      corpo = (
        <>
          {intro && <p>{intro}</p>}
          {antes}
          <Metodo
            icone={<Statement />}
            titulo="Certificado digital (e-CNPJ)"
            dica="Arquivo .pfx ou .p12"
            onClick={() => ir({ e: "arquivo" })}
          />
          {extras}
        </>
      );
      break;
    case "arquivo":
      titulo = "Escolha o certificado digital";
      corpo = (
        <>
          <p>
            Use o certificado digital desta empresa em formato .pfx ou .p12.
          </p>
          <FileDrop
            accept=".pfx,.p12,.cer,.crt"
            hint="Arquivo .pfx ou .p12"
            onFile={(arquivo) => ir({ e: "senha", arquivo })}
          />
          <p className="hint">
            O navegador assina a solicitação neste dispositivo. O arquivo e a
            senha ficam aqui.
          </p>
        </>
      );
      break;
    case "senha":
      titulo = "Senha do certificado";
      corpo = (
        <>
          {linhaArquivo(etapa.arquivo)}
          <form
            onSubmit={(ev) => {
              ev.preventDefault();
              const senha = String(new FormData(ev.currentTarget).get("senha"));
              confirmar(etapa.arquivo, senha);
            }}
          >
            <label>
              Senha
              <Input
                autoFocus
                name="senha"
                type="password"
                autoComplete="off"
                required
                placeholder="Digite a senha do arquivo"
              />
            </label>
            {etapa.erro && <p role="alert">{etapa.erro}</p>}
            <p className="hint">
              A senha é usada apenas neste navegador para assinar a solicitação.
            </p>
            <Button type="submit">Assinar e confirmar</Button>
          </form>
        </>
      );
      break;
    case "assinando":
      titulo = "Assinando neste dispositivo…";
      corpo = (
        <>
          <div className="hero" aria-hidden="true">
            <LoaderCircle className="spin" />
          </div>
          <p role="status">
            Mantenha esta janela aberta enquanto verificamos a assinatura e o
            CNPJ.
          </p>
        </>
      );
      break;
    case "erro":
      titulo = "Confira o certificado";
      corpo = (
        <>
          {linhaArquivo(etapa.arquivo)}
          <p role="alert">{etapa.erro}</p>
          <Button onClick={() => ir({ e: "arquivo" })}>
            Escolher outro arquivo
          </Button>
        </>
      );
      break;
    case "sucesso":
      titulo = "Empresa confirmada";
      corpo = (
        <>
          <div className="hero ok" aria-hidden="true">
            <Check />
          </div>
          <p>{sucesso.texto}</p>
          <Button onClick={concluir}>{sucesso.botao}</Button>
        </>
      );
      break;
  }
  const ocupado = etapa.e === "assinando";
  return (
    <Sheet
      open={aberto}
      swipeDirection="right"
      onOpenChange={(v) => !v && !ocupado && fechar()}
      onOpenChangeComplete={(v) => !v && ir(inicio)}
    >
      <SheetContent className="workspace confirmar">
        <div className="line">
          <SheetTitle>{titulo}</SheetTitle>
          <SheetClose
            disabled={ocupado}
            render={<Button variant="ghost" aria-label="Fechar" />}
          >
            <X />
          </SheetClose>
        </div>
        {corpo}
      </SheetContent>
    </Sheet>
  );
}

/** The workspace's panel, for the active company: mounted once, in the shell. */
export function ConfirmacaoEmpresa({ empresa }: { empresa: string }) {
  const motivo = useSyncExternalStore(assinar, pedidoAtual);
  const router = useRouter();
  const status = useQuery({
    enabled: motivo !== null,
    queryKey: ["confirmacao"],
    queryFn: () => client.confirmacao.status(),
  });
  const fechar = () => definir(null);
  // Shown while it loads, so the options do not move under the pointer;
  // not when the status fails (the plan may not have it).
  const erp = status.data
    ? status.data.erp
    : status.isError
      ? null
      : "conectar";
  return (
    <PainelConfirmacao
      aberto={motivo !== null}
      fechar={fechar}
      intro={
        motivos[motivo ?? ""] ??
        "Esta ação exige confirmar que você representa a empresa."
      }
      pedir={() => client.confirmacao.desafio()}
      enviar={async (a) => {
        await client.confirmacao.certificado(a);
        await Promise.all([
          router.invalidate(),
          queryClient.invalidateQueries({ queryKey: ["confirmacao"] }),
        ]);
      }}
      antes={
        erp && (
          <Metodo
            icone={<Integration />}
            titulo={erp === "conectado" ? "Bling conectado" : "Conectar ERP"}
            dica={
              erp === "conectado"
                ? "A confirmação acontece quando encontrarmos uma nota fiscal emitida por este CNPJ no ERP."
                : "Pelo Bling, com uma nota fiscal emitida por este CNPJ."
            }
            render={<Link to="/configuracoes/integracoes" onClick={fechar} />}
            nativeButton={false}
          />
        )
      }
      extras={
        <>
          {status.data?.pix && (
            <Metodo
              icone={<Subscription />}
              titulo="Pix da assinatura"
              dica="Confirma quando o CNPJ do pagador é o da empresa."
              render={<Link to="/assinatura" onClick={fechar} />}
              nativeButton={false}
            />
          )}
          <Button variant="ghost" onClick={fechar}>
            Agora não
          </Button>
        </>
      }
      sucesso={{
        texto: `O certificado digital corresponde ao CNPJ da ${empresa}.`,
        botao: "Continuar",
      }}
      concluir={fechar}
    />
  );
}
