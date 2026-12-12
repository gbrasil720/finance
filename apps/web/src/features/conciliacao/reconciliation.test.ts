import { expect, it } from "vitest";
import { preview, statement } from "./csv";
import { plan } from "./plan";

it("lê datas brasileiras e ISO, sinais e campos entre aspas", () => {
  const result = preview(
    statement(
      'Data;Descrição;Valor\n28/02/2026;"Pix; Maria";1.233,45\n2026-03-01;Tarifa;-2,50\n31/02/2026;Inválida;2',
    ),
  );
  expect(result.rows.map((r) => [r.data, r.descricao, r.valor])).toEqual([
    ["2026-02-28", "Pix; Maria", 123345],
    ["2026-03-01", "Tarifa", -250],
  ]);
  expect(result.errors).toEqual(["Linha 4 · Data inválida."]);
});
it("separa débitos e créditos e rejeita linhas ambíguas", () => {
  const result = preview(
    statement(
      "Descricao;Credito;Debito;Data\na;0;2;2026-01-01\nb;3;;2026-01-02\nc;3;2;2026-01-03",
    ),
  );
  expect(result.rows.map((r) => r.valor)).toEqual([-200, 300]);
  expect(result.errors).toHaveLength(1);
});
it("reserva o movimento para a melhor pontuação sem usar a segunda opção", () => {
  const row = { data: "2026-01-02", valor: 2500, descricao: "Pix" };
  const line = (id: string, score: number) => ({
    ...row,
    id,
    sugestoes: [
      { ...row, id: "m", score },
      { ...row, id: "n", score: 10 },
    ],
  });
  expect(plan([line("a", 85), line("b", 100), line("c", 100)])).toEqual({
    pairs: [{ linhaId: "b", movimentoId: "m" }],
    conflicts: 2,
  });
});
