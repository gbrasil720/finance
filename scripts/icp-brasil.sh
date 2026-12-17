#!/bin/sh
# Rebuilds packages/auth/src/icp-brasil.ts from the official ICP-Brasil
# bundle: every certification authority (roots v5..v12 and intermediates)
# as the ITI publishes it at
#   https://www.gov.br/iti/pt-br/assuntos/repositorio/certificados-das-acs-da-icp-brasil-arquivo-unico-compactado
# Run from the repository root: sh scripts/icp-brasil.sh
set -eu
url=https://acraiz.icpbrasil.gov.br/credenciadas/CertificadosAC-ICP-Brasil/ACcompactado.zip
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
curl -fsSL --max-time 120 -o "$tmp/ac.zip" "$url"
sha=$(shasum -a 256 "$tmp/ac.zip" | cut -d' ' -f1)
mkdir "$tmp/x"
unzip -q "$tmp/ac.zip" -d "$tmp/x"
out=packages/auth/src/icp-brasil.ts
{
  echo "// ICP-Brasil certification authorities (generated: sh scripts/icp-brasil.sh)."
  echo "// Source: $url"
  echo "// Downloaded $(date -u +%Y-%m-%d), zip SHA-256 $sha."
  echo "// $(ls "$tmp/x" | wc -l | tr -d ' ') certificates; the self-signed ones are the roots."
  echo "export const acsIcpBrasil: string[] = ["
  for f in $(ls "$tmp/x" | sort); do
    printf '  // %s\n  `%s`,\n' "$f" "$(openssl x509 -in "$tmp/x/$f" 2>/dev/null || openssl x509 -inform DER -in "$tmp/x/$f")"
  done
  echo "];"
} > "$out"
echo "wrote $out ($sha)"
