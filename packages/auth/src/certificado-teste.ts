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

/** A test CA and a holder certificate for `cnpj`; `pfx` is the file's bytes. */
export function pkiDeTeste(
  cnpj: string,
  { senha = "senha-do-certificado", vencido = false } = {},
) {
  const raiz = par();
  const meio = par();
  const titular = par();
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
  const cert = emitir(
    "ALFA COMERCIO LTDA:12345678000195",
    titular.publicKey,
    { nome: "AC Teste RFB", chave: meio.privateKey },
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
    [cert, intermediaria],
    senha,
    {
      algorithm: "3des",
    },
  );
  const bytes = asn1.toDer(p12).getBytes();
  return {
    raizPem: pki.certificateToPem(ac),
    pfx: Uint8Array.from(bytes, (c) => c.charCodeAt(0)),
    senha,
  };
}
