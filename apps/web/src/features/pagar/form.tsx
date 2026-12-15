import { lerBoleto } from "@gestor-financeiro/auth/boleto";
import { levaNatureza } from "@gestor-financeiro/auth/natureza-rendimento";
import { Button } from "@gestor-financeiro/ui/components/button";
import { Input } from "@gestor-financeiro/ui/components/input";
import { Label } from "@gestor-financeiro/ui/components/label";
import { Select, SelectItem } from "@gestor-financeiro/ui/components/select";
import { Textarea } from "@gestor-financeiro/ui/components/textarea";
import { useQuery } from "@tanstack/react-query";
import { ScanLine } from "lucide-react";
import { useRef, useState } from "react";
import { SourceBadge } from "@/features/company/source-badge";
import { client } from "@/utils/orpc";
import { Retry, UserError, useAction } from "../company/common";
import { Footer, Modal } from "../company/modal";
import { cents, type DialogProps, Money } from "../tesouraria/shared";
import { Choice } from "./choice";
import { Nature } from "./nature";
import {
  type Bill,
  billConfig,
  decimal,
  type Natureza,
  useRefresh,
} from "./shared";
import { calculateTaxes, initialTaxes, Withholding } from "./withholding";

// Native barcode reader (Chrome, Edge, Android); ZXing elsewhere (Safari,
// Firefox), loaded only when needed. Boletos use ITF.
type Detector = {
  detect(image: ImageBitmap): Promise<{ rawValue: string }[]>;
};
const Detector = (
  globalThis as {
    BarcodeDetector?: new (o: { formats: string[] }) => Detector;
  }
).BarcodeDetector;

async function scan(file: File) {
  if (Detector) {
    const [found] = await new Detector({ formats: ["itf"] }).detect(
      await createImageBitmap(file),
    );
    if (found) return found.rawValue;
  }
  const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] =
    await Promise.all([import("@zxing/browser"), import("@zxing/library")]);
  const hints = new Map<number, unknown>([
    [DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.ITF]],
    [DecodeHintType.TRY_HARDER, true],
  ]);
  const url = URL.createObjectURL(file);
  try {
    const result = await new BrowserMultiFormatReader(hints).decodeFromImageUrl(
      url,
    );
    return result.getText();
  } finally {
    URL.revokeObjectURL(url);
  }
}

function Preview({
  raw,
  vezes,
  split,
}: {
  raw: string;
  vezes: number;
  split: boolean;
}) {
  if (!Number.isInteger(vezes) || vezes < 2 || vezes > 120) return null;
  let amount: number;
  try {
    amount = cents(raw);
  } catch {
    return null;
  }
  if (amount <= 0) return null;
  const part = split ? Math.floor(amount / vezes) : amount;
  if (!part)
    return (
      <p role="alert">Valor insuficiente para essa quantidade de parcelas.</p>
    );
  const extra = split ? amount % vezes : 0;
  return (
    <p>
      {extra > 0 && (
        <>
          1ª de <Money value={part + extra} /> e{" "}
        </>
      )}
      {extra ? vezes - 1 : vezes}x de <Money value={part} />
    </p>
  );
}
export function BillForm({
  company,
  natureza,
  close,
  bill,
}: { natureza: Natureza; bill?: Bill } & DialogProps) {
  const { busy, feedback, run } = useAction();
  const refresh = useRefresh(company, natureza);
  const { api, role, person } = billConfig[natureza];
  const [raw, amount] = useState(bill ? decimal(bill.bruto) : "");
  const [taxes, setTaxes] = useState(() => initialTaxes(bill));
  const [personId, setPersonId] = useState(bill?.pessoaId ?? "");
  const [accountId, setAccountId] = useState(bill?.contaId ?? "");
  const [nature, setNature] = useState<string | null>(
    bill?.naturezaRendimento ?? null,
  );
  const [vencimento, due] = useState(bill?.vencimento ?? "");
  const [documento, document] = useState(bill?.documento ?? "");
  const [invalid, error] = useState(false);
  const [codigo, code] = useState("");
  const picker = useRef<HTMLInputElement>(null);
  const read = (text: string) => {
    code(text);
    const result = lerBoleto(text, Date.now());
    error(!!text.trim() && !result);
    if (!result) return;
    document(result.codigo);
    if (result.valor !== null) amount(decimal(result.valor));
    if (result.vencimento) due(result.vencimento);
  };
  const [modo, mode] = useState("nenhuma");
  const [times, count] = useState("2");
  const vezes = Number(times);
  const options = useQuery({
    queryKey: ["cadastros", company, natureza, bill?.id],
    queryFn: async () => {
      const input = { incluirInativos: !!bill };
      const [people, accounts, centers, banks] = await Promise.all([
        client.cadastros.pessoa.listar({ ...input, papel: role }),
        client.cadastros.conta.listar(input),
        client.cadastros.centroCusto.listar(input),
        client.tesouraria.conta.listar(input),
      ]);
      return { people, accounts, centers, banks };
    },
  });
  const pf =
    natureza === "pagar" &&
    options.data?.people.find((p) => p.id === personId)?.documento?.length ===
      11;
  const summary = taxes.some((t) => t.checked)
    ? calculateTaxes(raw, taxes, { pf })
    : null;
  const checked = (tributo: string) =>
    taxes.some((t) => t.tributo === tributo && t.checked);
  // EFD-Reinf natRend: a conta a pagar with IRRF, or CSRF from a PJ.
  const withNature =
    natureza === "pagar" &&
    levaNatureza({ pf, irrf: checked("irrf"), csrf: checked("csrf") });
  return (
    <Modal
      busy={busy}
      close={close}
      title={`${bill ? "Editar" : "Nova"} conta a ${natureza}`}
    >
      {bill && <SourceBadge item={bill} />}
      {options.isError ? (
        <Retry />
      ) : options.isPending ? (
        <p>Carregando cadastros…</p>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const fields = new FormData(event.currentTarget);
            run(async () => {
              const valor = cents(raw);
              if (valor <= 0)
                throw new UserError("Informe um valor maior que zero.");
              if (summary?.error) throw new UserError(summary.error);
              const dados = {
                retencoes: summary?.items,
                descricao: String(fields.get("descricao")).trim(),
                valor,
                vencimento,
                documento,
                competencia: fields.get("competencia"),
                pessoaId: fields.get("pessoaId"),
                contaId: fields.get("contaId"),
                centroCustoId: fields.get("centroCustoId"),
                contaFinanceiraId: fields.get("contaFinanceiraId"),
                observacao: fields.get("observacao"),
                naturezaRendimento: withNature
                  ? fields.get("naturezaRendimento")
                  : undefined,
              };
              if (bill) await api.atualizar({ id: bill.id, dados });
              else
                await api.criar({
                  ...dados,
                  repetir:
                    modo === "parcelado" || modo === "recorrente"
                      ? { modo, vezes }
                      : undefined,
                });
              await refresh();
              close();
            });
          }}
        >
          {natureza === "pagar" && (
            <div className="flex items-end gap-2">
              <Label className="flex-1">
                Código do boleto
                <Input
                  placeholder="Cole a linha digitável ou o código de barras"
                  value={codigo}
                  onChange={(e) => read(e.target.value)}
                />
              </Label>
              <Button
                type="button"
                variant="outline"
                onClick={() => picker.current?.click()}
              >
                <ScanLine />
                Escanear
              </Button>
              <input
                ref={picker}
                type="file"
                accept="image/*"
                capture="environment"
                hidden
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file) return;
                  const text = await scan(file).catch(() => null);
                  if (text) read(text);
                  else {
                    code("");
                    error(true);
                  }
                }}
              />
            </div>
          )}
          {invalid && (
            <p role="alert">
              Código não lido ou inválido. Tente outra foto, com o código de
              barras inteiro e nítido, ou cole a linha digitável.
            </p>
          )}
          <Label>
            Descrição
            <Input
              required
              name="descricao"
              maxLength={200}
              defaultValue={bill?.descricao}
            />
          </Label>
          <Choice
            label={person}
            name="pessoaId"
            onValueChange={setPersonId}
            initial={bill?.pessoaId}
            options={options.data.people}
          />
          <div className="pay-fields">
            <Label>
              {summary
                ? "Valor bruto (R$)"
                : modo === "parcelado"
                  ? "Valor total (R$)"
                  : "Valor (R$)"}
              <Input
                required
                inputMode="decimal"
                placeholder="0,00"
                value={raw}
                onChange={(e) => amount(e.target.value)}
              />
            </Label>
            <Label>
              Vencimento
              <Input
                required
                type="date"
                value={vencimento}
                onChange={(e) => due(e.target.value)}
              />
            </Label>
            <Label>
              Competência
              <Input
                type="date"
                name="competencia"
                defaultValue={bill?.competencia ?? ""}
              />
            </Label>
            {!bill && !summary && (
              <Label>
                Repetir
                <Select aria-label="Repetir" value={modo} onValueChange={mode}>
                  <SelectItem value="nenhuma">Nenhuma</SelectItem>
                  <SelectItem value="parcelado">Parcelado</SelectItem>
                  <SelectItem value="recorrente">Recorrente</SelectItem>
                </Select>
              </Label>
            )}
          </div>
          {modo === "nenhuma" && !bill?.origem && (
            <Withholding
              pf={pf}
              taxes={taxes}
              change={setTaxes}
              summary={summary}
              receiving={natureza === "receber"}
            >
              {withNature && (
                <Nature
                  company={company}
                  pf={pf}
                  personId={personId}
                  accountId={accountId}
                  value={nature}
                  change={setNature}
                  irrf={
                    summary?.items?.find((i) => i.tributo === "irrf")
                      ?.aliquota ?? null
                  }
                  csrf={checked("csrf")}
                />
              )}
            </Withholding>
          )}
          {modo !== "nenhuma" && (
            <>
              <Label>
                {modo === "parcelado"
                  ? "Número de parcelas"
                  : "Número de meses"}
                <Input
                  type="number"
                  required
                  min={2}
                  max={120}
                  value={times}
                  onChange={(e) => count(e.target.value)}
                />
              </Label>
              <Preview raw={raw} vezes={vezes} split={modo === "parcelado"} />
            </>
          )}
          <Choice
            label="Categoria"
            name="contaId"
            onValueChange={setAccountId}
            initial={bill?.contaId}
            options={options.data.accounts}
          />
          <Choice
            label="Centro de custo"
            name="centroCustoId"
            initial={bill?.centroCustoId}
            options={options.data.centers}
          />
          <Choice
            label="Conta financeira prevista"
            name="contaFinanceiraId"
            initial={bill?.contaFinanceiraId}
            options={options.data.banks}
          />
          <Label>
            Documento
            <Input
              maxLength={60}
              value={documento}
              onChange={(e) => document(e.target.value)}
            />
          </Label>
          <Label>
            Observação
            <Textarea
              name="observacao"
              maxLength={1000}
              defaultValue={bill?.observacao ?? ""}
            />
          </Label>
          {feedback}
          <Footer busy={busy} />
        </form>
      )}
    </Modal>
  );
}
