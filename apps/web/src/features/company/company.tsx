import {
  type CampoFiscal,
  isValidCnpj,
  nomesCampoFiscal,
  normalizarCadastroFiscal,
  normalizeCnpj,
  ufs,
} from "@gestor-financeiro/auth/cnpj";
import { hasPermission } from "@gestor-financeiro/auth/permissions";
import { Alert } from "@gestor-financeiro/ui/components/alert";
import { Button } from "@gestor-financeiro/ui/components/button";
import { Card } from "@gestor-financeiro/ui/components/card";
import { Input } from "@gestor-financeiro/ui/components/input";
import { Label } from "@gestor-financeiro/ui/components/label";
import { Select, SelectItem } from "@gestor-financeiro/ui/components/select";
import { useEffect, useRef, useState } from "react";
import { client } from "@/utils/orpc";
import {
  activate,
  friendlyError,
  MSG_CNPJ_CERTIFICADO,
  org,
  UserError,
  unwrap,
  useAction,
} from "./common";
import { PainelConfirmacao, textoConfirmada } from "./confirmacao";
import { Statement } from "./icons";
import { pedirConfirmacao } from "./pedido-confirmacao";
import { workspace } from "./shell";

/** 00.000.000/0000-00, as typed. */
export function mask(s: string) {
  return Array.from(
    s,
    (digit, i) => (({ 2: ".", 5: ".", 8: "/", 12: "-" })[i] ?? "") + digit,
  ).join("");
}
export function slugify(s: string) {
  return s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}
export function Company({ create = false }: { create?: boolean }) {
  const { active, role } = workspace.useRouteContext();
  const initial = create ? undefined : active;
  const edit = create || hasPermission(role, { organization: ["update"] });
  const [name, setName] = useState(initial?.name ?? "");
  const [slug, setSlug] = useState<string>();
  const [cnpj, setCnpj] = useState(normalizeCnpj(initial?.cnpj ?? ""));
  const [regime, setRegime] = useState(initial?.regimeTributario ?? "");
  const [status, setStatus] = useState("");
  const [fiscal, setFiscal] = useState<Partial<Record<CampoFiscal, string>>>(
    {},
  );
  function field(key: CampoFiscal, placeholder?: string, numeric = false) {
    return (
      <Label className="min-w-0">
        {nomesCampoFiscal[key]}
        <Input
          type={key === "contadorEmail" ? "email" : "text"}
          inputMode={numeric ? "numeric" : undefined}
          maxLength={key.startsWith("contaContabil") ? 60 : undefined}
          placeholder={placeholder}
          value={fiscal[key] ?? initial?.[key] ?? ""}
          onChange={(e) => setFiscal({ ...fiscal, [key]: e.target.value })}
        />
      </Label>
    );
  }
  // Blank only for a company still without one; once set, they stay.
  const exigeCnpj = create || !!initial?.cnpj;
  const exigeRegime = create || !!initial?.regimeTributario;
  const valid = isValidCnpj(cnpj) || (!exigeCnpj && !cnpj);
  const action = useAction();
  // A CNPJ another account has: "aviso" shows the way, "painel" opens it.
  const [certificado, setCertificado] = useState<"" | "aviso" | "painel">("");
  const formulario = useRef<HTMLFormElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new CNPJ only
  useEffect(() => setCertificado(""), [cnpj]);
  useEffect(() => {
    if (!create || !valid) return;
    let current = true;
    setStatus("Consultando CNPJ…");
    client.empresa
      .consultarCnpj({ cnpj })
      .then((data) => {
        if (!current) return;
        // The legal name: the SPED files read it.
        setName((n) => n || data.razaoSocial || data.nomeFantasia);
        setRegime((r) => r || data.regimeSugerido || "");
        setStatus("Confira os dados antes de continuar.");
      })
      .catch((error) => {
        if (current)
          setStatus(
            `${friendlyError(error) ?? "Consulta indisponível."} Preencha os dados manualmente.`,
          );
      });
    return () => {
      current = false;
    };
  }, [cnpj, create, valid]);
  return (
    <>
      <h1>{create ? "Nova empresa" : "Dados da empresa"}</h1>
      <Card className="panel settings">
        <form
          ref={formulario}
          onSubmit={(e) => {
            e.preventDefault();
            if (!valid || !edit) return;
            action.run(async () => {
              const data = {
                name: name.trim(),
                cnpj,
                regimeTributario: regime,
              };
              if (create) {
                const r = await org.create({
                  ...data,
                  slug: slug ?? slugify(name),
                });
                // Another account has this CNPJ: the certificate's path.
                if (r.error?.code === "CNPJ_EXIGE_CERTIFICADO")
                  return setCertificado("aviso");
                const company = unwrap(r);
                await activate(company.id);
              } else {
                const { invalido } = normalizarCadastroFiscal(fiscal);
                if (invalido)
                  throw new UserError(
                    `Confira o campo ${nomesCampoFiscal[invalido]}.`,
                  );
                const r = await org.update({
                  organizationId: active?.id,
                  data: { ...data, ...fiscal },
                });
                if (r.error?.code === "CNPJ_EXIGE_CERTIFICADO")
                  return setCertificado("aviso");
                unwrap(r);
                location.reload();
              }
            }, "Não foi possível salvar. Confira o CNPJ e os dados da empresa.");
          }}
        >
          {create && (
            <p>
              Informe o CNPJ para buscar os dados da empresa. Confira as
              informações antes de salvar.
            </p>
          )}
          {!edit && <p>Somente administradores podem alterar estes dados.</p>}
          <fieldset disabled={!edit || action.busy}>
            <Label>
              CNPJ
              <Input
                required={exigeCnpj}
                autoCapitalize="characters"
                spellCheck={false}
                aria-invalid={cnpj.length === 14 && !valid}
                placeholder="00.000.000/0000-00"
                value={mask(cnpj)}
                onChange={(e) => {
                  const next = normalizeCnpj(e.target.value).slice(0, 14);
                  if (create && valid && next !== cnpj) {
                    setName("");
                    setRegime("");
                  }
                  setCnpj(next);
                  setStatus("");
                }}
              />
            </Label>
            {cnpj.length === 14 && !valid && (
              <Alert variant="destructive">
                CNPJ inválido: os dígitos verificadores (os 2 últimos) não
                conferem. Letras só valem nas 12 primeiras posições.
              </Alert>
            )}
            {status && <p role="status">{status}</p>}
            <Label>
              Nome da empresa
              <Input
                required
                placeholder="Ex.: Alfa Comércio"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </Label>
            {create && (
              <Label>
                Identificador da empresa
                <Input
                  required
                  pattern="[a-z0-9]+(-[a-z0-9]+)*"
                  title="Use letras minúsculas, números e hífens"
                  value={slug ?? slugify(name)}
                  onChange={(e) => setSlug(e.target.value)}
                />
                <span className="hint">
                  Gerado a partir do nome. Use letras minúsculas, números e
                  hífens.
                </span>
              </Label>
            )}
            <Label>
              Regime tributário
              <Select
                required={exigeRegime}
                value={regime}
                onValueChange={setRegime}
                disabled={!edit || action.busy}
                placeholder="Selecione o regime"
                aria-label="Regime tributário"
              >
                <SelectItem value="mei">MEI</SelectItem>
                <SelectItem value="simples">Simples Nacional</SelectItem>
                <SelectItem value="presumido">Lucro Presumido</SelectItem>
                <SelectItem value="real">Lucro Real</SelectItem>
              </Select>
            </Label>
            {!create && (
              <>
                <h2 className="border-t pt-5">Dados fiscais (SPED)</h2>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Label>
                    UF
                    <Select
                      aria-label="UF"
                      disabled={!edit || action.busy}
                      value={fiscal.uf ?? initial?.uf ?? ""}
                      onValueChange={(uf) => setFiscal({ ...fiscal, uf })}
                    >
                      <SelectItem value="">Não informada</SelectItem>
                      {ufs.map((uf) => (
                        <SelectItem key={uf} value={uf}>
                          {uf}
                        </SelectItem>
                      ))}
                    </Select>
                  </Label>
                  {field("inscricaoEstadual", "Número ou ISENTO")}
                  {field("codigoMunicipio", "7 dígitos", true)}
                  {field("cep", "00000-000", true)}
                  <div className="sm:col-span-2">{field("endereco")}</div>
                  {field("numero")}
                  {field("bairro")}
                </div>
                <h3 className="border-t pt-5 font-semibold">Contador</h3>
                <div className="grid gap-4 sm:grid-cols-2">
                  {field("contadorNome")}
                  {field("contadorCpf", "000.000.000-00", true)}
                  {field("contadorCrc")}
                  {field("contadorEmail")}
                  {field("contadorCodigoMunicipio", "7 dígitos", true)}
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <p className="text-muted-foreground text-sm sm:col-span-2">
                    Exigidas na EFD-Contribuições do Lucro Real
                  </p>
                  {field("contaContabilReceita", "3.1.01")}
                  {field("contaContabilCompras", "1.1.04")}
                </div>
              </>
            )}
            {action.feedback}
            {certificado && (
              <Alert>
                <p>{MSG_CNPJ_CERTIFICADO}</p>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setCertificado("painel")}
                >
                  <Statement />
                  Certificado digital (e-CNPJ)
                </Button>
              </Alert>
            )}
            {edit && (
              <Button
                type="submit"
                disabled={!valid || !name.trim() || (exigeRegime && !regime)}
              >
                {action.busy
                  ? "Salvando…"
                  : create
                    ? "Criar empresa"
                    : "Salvar alterações"}
              </Button>
            )}
          </fieldset>
        </form>
      </Card>
      <PainelConfirmacao
        aberto={certificado === "painel"}
        fechar={() => setCertificado("aviso")}
        comecarNoArquivo
        pedir={() => client.confirmacao.desafioCadastro({ cnpj })}
        enviar={(a) => client.confirmacao.certificadoCadastro(a)}
        sucesso={{
          texto: "O certificado digital corresponde a este CNPJ.",
          botao: create ? "Criar minha empresa" : "Salvar alterações",
        }}
        concluir={() => {
          setCertificado("");
          formulario.current?.requestSubmit();
        }}
      />
      {!create && active?.cnpj && (
        <Card className="panel">
          <h2>Confirmação da empresa</h2>
          <div className="line">
            <p>
              {active.confirmadaEm && active.confirmadaCnpj === active.cnpj
                ? textoConfirmada({
                    metodo: active.confirmacaoMetodo ?? null,
                    em: active.confirmadaEm,
                  })
                : "Ainda não confirmada. A confirmação permite convidar pessoas, gerar o SPED e a EFD-Reinf e criar chaves de API e webhooks."}
            </p>
            {edit &&
              !(
                active.confirmadaEm && active.confirmadaCnpj === active.cnpj
              ) && (
                <Button
                  variant="outline"
                  onClick={() => pedirConfirmacao("empresa")}
                >
                  Confirmar
                </Button>
              )}
          </div>
        </Card>
      )}
    </>
  );
}
