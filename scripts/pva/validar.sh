#!/usr/bin/env bash
# Validates the scenario files with the Receita's PVA, no GUI. Needs Docker.
# The PVA is downloaded from gov.br and runs only inside a linux/amd64
# container (it ships a 32-bit MySQL and a Linux JRE); see README.md.
#
#   scripts/pva/validar.sh <work-dir>
#
# <work-dir> keeps the installed PVAs between runs. REDE=bridge lets the PVA
# update its tables from the Receita (slow under emulation); default: none.
set -euo pipefail
W=$(cd "$1" && pwd)
D=$(cd "$(dirname "$0")" && pwd)
EFD=https://servicos.receita.fazenda.gov.br/publico/programas/Sped/SpedFiscal/SpedEFD_linux_x86_64-6.2.1.sh
CONTRIB=https://servicos.receita.fazenda.gov.br/publico/programas/SpedPisCofinsPVA/EFD-Contribuicoes_linux_x86_64-6.2.0.sh
docker build -q --platform linux/amd64 -t gf-pva-runner "$D" >/dev/null
mkdir -p "$W/dl" "$W/arquivos"
for u in $EFD $CONTRIB; do
  [ -f "$W/dl/$(basename "$u")" ] || curl -sSfL -o "$W/dl/$(basename "$u")" "$u"
done
# The Receita publishes no checksum: these are the installers validated in
# Dec/2026. A new PVA version changes the URL and these hashes together.
(cd "$W/dl" && shasum -a 256 -c - <<SUMS)
3c751d58a1b507c62e6bc3e57d22644e8b9d5a41b751beadfe237af2f0256b9d  $(basename $EFD)
5d7d6fce92a13ab13c13a03379dab039d4156c4c66a10f8951420f9514eb8d80  $(basename $CONTRIB)
SUMS
for t in efd contribuicoes; do
  [ -d "$W/$t" ] && continue
  inst=$([ $t = efd ] && basename $EFD || basename $CONTRIB)
  docker run --rm --platform linux/amd64 --network none -u root -v "$W/dl:/dl:ro" -v "$W:/w" gf-pva-runner \
    sh -c "sh /dl/$inst -q -dir /w/$t && chmod -R a+rwX /w/$t"
done
"$D/../../apps/server/node_modules/.bin/tsx" "$D/gerar.ts" "$W/arquivos" >/dev/null
chmod -R a+rw "$W/arquivos"
for t in efd contribuicoes; do
  main=$([ $t = efd ] && echo fiscalpva.jar || echo efdcontribuicoes.jar)
  suf=$([ $t = efd ] && echo icms-ipi || echo contribuicoes)
  # Compile the harness against the PVA's own jars (the JRE has no javac).
  javac --release 21 -cp "$(find "$W/$t/lib" -name '*.jar' | tr '\n' ':')$W/$t/$main" -d "$W/$t-harness" "$D/$t/Validar.java"
  files=$(cd "$W/arquivos" && ls *-$suf.txt | sed 's|^|/arq/|' | tr '\n' ' ')
  echo "== $t"
  docker run --rm --platform linux/amd64 --network "${REDE:-none}" -v "$W/$t:/pva" -v "$W/$t-harness:/harness:ro" -v "$W/arquivos:/arq" -w /pva gf-pva-runner \
    sh -c "xvfb-run -a ./jre/bin/java -Dfile.encoding=ISO-8859-1 --add-opens=java.base/java.lang=ALL-UNNAMED --add-opens=java.base/java.util=ALL-UNNAMED -cp /harness:$main Validar $files" 2>&1 |
    grep -E '^(# |## |ERRO|ADVERTENCIA)' | tee "$W/$t.out"
done
# "## importacao ... valido=false" is only the pre-check before the import;
# the verdict is the "## validacao" line (and any ERRO).
if grep -qE '^ERRO|^## validacao.*valido=false' "$W"/efd.out "$W"/contribuicoes.out; then
  echo "PVA rejeitou algum arquivo" >&2
  exit 1
fi
