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
  echo "// $(ls "$tmp/x" | wc -l | tr -d ' ') certificates. cn: the subject's CN, to find an issuer without"
  echo "// parsing the whole bundle; raiz: self-signed."
  echo "export const acsIcpBrasil: { cn: string; raiz: boolean; pem: string }[] = ["
  for f in $(ls "$tmp/x" | sort); do
    pem=$(openssl x509 -in "$tmp/x/$f" 2>/dev/null || openssl x509 -inform DER -in "$tmp/x/$f")
    cn=$(printf '%s\n' "$pem" | openssl x509 -noout -subject -nameopt multiline,utf8,-esc_msb | sed -n 's/^ *commonName *= *//p' | sed 's/["\\]/\\&/g')
    raiz=false
    [ "$(printf '%s\n' "$pem" | openssl x509 -noout -subject_hash)" = "$(printf '%s\n' "$pem" | openssl x509 -noout -issuer_hash)" ] && raiz=true
    printf '  // %s\n  { cn: "%s", raiz: %s, pem: `%s` },\n' "$f" "$cn" "$raiz" "$pem"
  done
  echo "];"
} > "$out"
echo "wrote $out ($sha)"
