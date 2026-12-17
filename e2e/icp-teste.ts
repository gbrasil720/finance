// A test CA for the E2E, never a real one: writes it (with the key that
// issues holders) to the file given, and prints the root for the server.
//   apps/server/node_modules/.bin/tsx e2e/icp-teste.ts /tmp/ac.json > /tmp/raiz.pem
//   ICP_TESTE=1 ICP_TESTE_PEM="$(cat /tmp/raiz.pem)" (server; ignored in production and on Workers)
//   E2E_ICP=/tmp/ac.json (specs)
import { writeFileSync } from "node:fs";
import { acDeTeste, acParaPem } from "../packages/auth/src/certificado-teste";

const ac = acDeTeste();
writeFileSync(process.argv[2] ?? "ac-teste.json", acParaPem(ac));
process.stdout.write(ac.raizPem);
