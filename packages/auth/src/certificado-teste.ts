/**
 * Test-only PKI: a root, an intermediate and an e-CNPJ-like A1 holder
 * certificate (CNPJ in subjectAltName otherName 2.16.76.1.3.3), packed in a
 * .pfx with a password. Never real certificates. Used by the unit tests and
 * the E2E (which hands the root to the server through ICP_TESTE_PEM).
 */
import forge from "node-forge";
import { OID_CNPJ } from "./certificado";

const { asn1, pki } = forge;

function emitir(
  sujeito: string,
  chave: forge.pki.rsa.PublicKey,
  emissor: { nome: string; chave: forge.pki.rsa.PrivateKey },
  {
    ca = false,
    cnpj = "",
    de = new Date(Date.now() - 86_400_000),
    ate = new Date(Date.now() + 365 * 86_400_000),
  } = {},
) {
  const c = pki.createCertificate();
  c.publicKey = chave;
  c.serialNumber = `0${forge.util.bytesToHex(forge.random.getBytesSync(8))}`;
  c.validity.notBefore = de;
  c.validity.notAfter = ate;
  c.setSubject([
    { name: "countryName", value: "BR" },
    { name: "organizationName", value: "ICP-Brasil" },
    { name: "commonName", value: sujeito },
  ]);
  c.setIssuer([
    { name: "countryName", value: "BR" },
    { name: "organizationName", value: "ICP-Brasil" },
    { name: "commonName", value: emissor.nome },
  ]);
  const ext: object[] = [
    { name: "basicConstraints", cA: ca, critical: ca },
    ca
      ? { name: "keyUsage", keyCertSign: true, cRLSign: true, critical: true }
      : { name: "keyUsage", digitalSignature: true, critical: true },
  ];
  if (cnpj)
    ext.push({
      id: "2.5.29.17",
      value: asn1.create(asn1.Class.UNIVERSAL, asn1.Type.SEQUENCE, true, [
        asn1.create(asn1.Class.CONTEXT_SPECIFIC, 0, true, [
          asn1.create(
            asn1.Class.UNIVERSAL,
            asn1.Type.OID,
            false,
            asn1.oidToDer(OID_CNPJ).getBytes(),
          ),
          asn1.create(asn1.Class.CONTEXT_SPECIFIC, 0, true, [
            asn1.create(
              asn1.Class.UNIVERSAL,
              asn1.Type.OCTETSTRING,
              false,
              cnpj,
            ),
          ]),
        ]),
      ]),
    });
  c.setExtensions(ext);
  c.sign(emissor.chave, forge.md.sha256.create());
  return c;
}

const par = () => pki.rsa.generateKeyPair({ bits: 2048 });

/** A test root and intermediate, reusable for many holders. */
export function acDeTeste() {
  const raiz = par();
  const meio = par();
  const ac = emitir(
    "AC Raiz de Teste",
    raiz.publicKey,
    { nome: "AC Raiz de Teste", chave: raiz.privateKey },
    { ca: true },
  );
  const intermediaria = emitir(
    "AC Teste RFB",
    meio.publicKey,
    { nome: "AC Raiz de Teste", chave: raiz.privateKey },
    { ca: true },
  );
  return { raizPem: pki.certificateToPem(ac), meio, intermediaria };
}
export type AcDeTeste = ReturnType<typeof acDeTeste>;

/** The CA as PEM text, to hand to another process (the E2E's specs). */
export const acParaPem = (a: AcDeTeste) =>
  JSON.stringify({
    raizPem: a.raizPem,
    chave: pki.privateKeyToPem(a.meio.privateKey),
    intermediaria: pki.certificateToPem(a.intermediaria),
  });
export function acDePem(texto: string): AcDeTeste {
  const j = JSON.parse(texto);
  const privateKey = pki.privateKeyFromPem(j.chave) as forge.pki.rsa.PrivateKey;
  const intermediaria = pki.certificateFromPem(j.intermediaria);
  return {
    raizPem: j.raizPem,
    meio: {
      privateKey,
      publicKey: intermediaria.publicKey as forge.pki.rsa.PublicKey,
    },
    intermediaria,
  };
}

/** A holder certificate for `cnpj` (a new test CA unless one is given); `pfx` is the file's bytes. */
export function pkiDeTeste(
  cnpj: string,
  {
    senha = "senha-do-certificado",
    vencido = false,
    ac = acDeTeste(),
  }: { senha?: string; vencido?: boolean; ac?: AcDeTeste } = {},
) {
  const titular = par();
  const cert = emitir(
    `ALFA COMERCIO LTDA:${cnpj}`,
    titular.publicKey,
    { nome: "AC Teste RFB", chave: ac.meio.privateKey },
    vencido
      ? {
          cnpj,
          de: new Date(Date.now() - 400 * 86_400_000),
          ate: new Date(Date.now() - 86_400_000),
        }
      : { cnpj },
  );
  const p12 = forge.pkcs12.toPkcs12Asn1(
    titular.privateKey,
    [cert, ac.intermediaria],
    senha,
    {
      algorithm: "3des",
    },
  );
  const bytes = asn1.toDer(p12).getBytes();
  return {
    raizPem: ac.raizPem,
    pfx: Uint8Array.from(bytes, (c) => c.charCodeAt(0)),
    senha,
  };
}
