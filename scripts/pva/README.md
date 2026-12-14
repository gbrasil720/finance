# PVA da Receita, sem interface

`validar.sh` gera os arquivos dos cenários de `packages/auth/src/cenarios-fiscais.ts`
e valida cada um no PVA oficial (EFD ICMS/IPI 6.2.1 e EFD-Contribuições 6.2.0),
chamando o mesmo importador e validador que a tela do PVA usa (`*/Validar.java`).

- O PVA vem do gov.br e roda só dentro de um container linux/amd64 (traz um
  MySQL 32 bits e um JRE Linux), sem rede por padrão.
- A Receita não publica checksum; o script confere o SHA-256 dos instaladores validados (dez/2026) e para se mudar.
- `REDE=bridge` deixa o PVA atualizar as tabelas externas antes de validar.
- Precisa de Docker e de um JDK 21+ (`javac`) na máquina.

Os arquivos aprovados ficam em `packages/auth/src/__pva__/` e o teste
`cenarios-fiscais.test.ts` compara a saída com eles: se o gerador mudar o
arquivo, rode este script de novo antes de atualizar o snapshot.
