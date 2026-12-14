// Writes the SPED files of every scenario (packages/auth cenarios-fiscais)
// into a folder, Latin-1, as the app serves them, for the PVA to validate.
// Usage: npx tsx scripts/pva/gerar.ts <folder>

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  apuracaoDe,
  cenariosFiscais,
} from "../../packages/auth/src/cenarios-fiscais";
import { vencimentoPadrao } from "../../packages/auth/src/fiscal";
import {
  efdContribuicoes,
  efdIcmsIpi,
  latin1,
} from "../../packages/auth/src/sped";

const pasta = process.argv[2];
if (!pasta) throw new Error("Informe a pasta de saída");
for (const c of cenariosFiscais()) {
  // Simples and MEI pay the DAS: no EFD of their own.
  if (c.empresa.regime !== "presumido" && c.empresa.regime !== "real") continue;
  const { totais, linha } = apuracaoDe(c);
  const arquivos = {
    "icms-ipi": efdIcmsIpi(
      c.empresa,
      c.mes,
      c.docs,
      linha("icms"),
      vencimentoPadrao(c.mes, "icms"),
    ),
    contribuicoes: efdContribuicoes(
      c.empresa,
      c.mes,
      c.docs,
      totais,
      linha("pis"),
      linha("cofins"),
    ),
  };
  for (const [tipo, texto] of Object.entries(arquivos)) {
    const nome = `${c.nome}-${tipo}.txt`;
    writeFileSync(join(pasta, nome), latin1(texto));
    console.log(nome);
  }
}
