/**
 * e-CNPJ certificate, browser side: opens the .pfx/.p12 with its password
 * and signs the server's challenge here. The password and the private key
 * never leave the browser; only the public certificates and the signature
 * go to the server (certificado-verificar.ts checks them).
 */
import forge from "node-forge";

/** ICP-Brasil: the holder company's CNPJ, in subjectAltName otherName. */
export const OID_CNPJ = "2.16.76.1.3.3";

export type ErroCertificado = "senha" | "token" | "formato" | "algoritmo";

export class CertificadoInvalido extends Error {
  constructor(readonly motivo: ErroCertificado) {
    super(motivo);
  }
}

/** The CNPJ an ICP-Brasil certificate carries, or null. */
export function cnpjDoCertificado(cert: forge.pki.Certificate) {
  const san = cert.getExtension("subjectAltName") as
    | { altNames?: { type: number; value: unknown }[] }
    | undefined;
  for (const n of san?.altNames ?? []) {
    // otherName: SEQUENCE { type-id OID, [0] EXPLICIT value }
    if (n.type !== 0 || !Array.isArray(n.value)) continue;
    const [oid, valor] = n.value as forge.asn1.Asn1[];
    if (!oid || forge.asn1.derToOid(oid.value as string) !== OID_CNPJ) continue;
    // The value is an OCTET STRING for most authorities, a text string for
    // some: either way, its bytes are the 14 digits.
    let v: unknown = valor?.value;
    while (Array.isArray(v)) v = (v[0] as forge.asn1.Asn1 | undefined)?.value;
    const cnpj = String(v ?? "").replace(/\D/g, "");
    if (cnpj.length === 14) return cnpj;
  }
  return null;
}

const CERT_BAG = forge.pki.oids.certBag as string;
const KEY_BAGS = [
  forge.pki.oids.pkcs8ShroudedKeyBag as string,
  forge.pki.oids.keyBag as string,
];

const b64 = (bytes: string) => forge.util.encode64(bytes);
const der = (c: forge.pki.Certificate) =>
  b64(forge.asn1.toDer(forge.pki.certificateToAsn1(c)).getBytes());

/**
 * Opens the file and signs `desafio` (SHA-256, RSA PKCS#1 v1.5) with the
 * key of the certificate that carries a CNPJ. Returns the certificates
 * (holder first, then any others in the file) as base64 DER.
 */
export function assinarDesafio(
  arquivo: ArrayBuffer,
  senha: string,
  desafio: string,
) {
  const bytes = forge.util.binary.raw.encode(new Uint8Array(arquivo));
  // A certificate in PEM (.cer, .crt, .pem): no key either.
  if (bytes.trimStart().startsWith("-----BEGIN CERTIFICATE"))
    throw new CertificadoInvalido("token");
  let asn1: forge.asn1.Asn1;
  try {
    asn1 = forge.asn1.fromDer(bytes);
  } catch {
    throw new CertificadoInvalido("formato");
  }
  // A bare certificate (.cer, .crt) has no key: what a token or smart card
  // exports.
  try {
    forge.pki.certificateFromAsn1(asn1);
    throw new CertificadoInvalido("token");
  } catch (e) {
    if (e instanceof CertificadoInvalido) throw e;
  }
  let p12: forge.pkcs12.Pkcs12Pfx;
  try {
    p12 = forge.pkcs12.pkcs12FromAsn1(asn1, false, senha);
  } catch (e) {
    const m = e instanceof Error ? e.message : "";
    // An encryption forge does not read is not a wrong password.
    throw new CertificadoInvalido(
      /unsupported|not supported/i.test(m)
        ? "algoritmo"
        : /mac|password/i.test(m)
          ? "senha"
          : "formato",
    );
  }
  const certs = (p12.getBags({ bagType: CERT_BAG })[CERT_BAG] ?? [])
    .map((b) => b.cert)
    .filter((c): c is forge.pki.Certificate => !!c);
  const chaves = KEY_BAGS.flatMap((t) => p12.getBags({ bagType: t })[t] ?? [])
    .map((b) => b.key as forge.pki.rsa.PrivateKey | undefined)
    .filter((k): k is forge.pki.rsa.PrivateKey => !!k);
  const titular = certs.find((c) => cnpjDoCertificado(c));
  if (!chaves.length) throw new CertificadoInvalido("token");
  if (!titular) throw new CertificadoInvalido("formato");
  const pub = titular.publicKey as forge.pki.rsa.PublicKey;
  const chave = chaves.find((k) => k.n?.equals?.(pub.n));
  if (!chave) throw new CertificadoInvalido("formato");
  const md = forge.md.sha256.create();
  md.update(desafio, "utf8");
  return {
    assinatura: b64(chave.sign(md)),
    certificados: [titular, ...certs.filter((c) => c !== titular)].map(der),
  };
}
