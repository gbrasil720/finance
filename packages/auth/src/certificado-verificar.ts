/**
 * e-CNPJ certificate, server side: the browser signed our challenge with
 * the certificate's key (certificado.ts). Checks the signature, the dates,
 * the chain up to an ICP-Brasil root (icp-brasil.ts, the ITI's bundle) and
 * the CNPJ in the certificate. Pure JS (node-forge): runs on Workers too.
 */
import forge from "node-forge";
import { cnpjDoCertificado } from "./certificado";
import { acsIcpBrasil } from "./icp-brasil";

export type FalhaCertificado =
  | "formato"
  | "assinatura"
  | "vencido"
  | "cadeia"
  | "cnpj";

export type CertificadoConferido = {
  cnpj: string;
  titular: string;
  serie: string;
  emissor: string;
  validoAte: string;
};

const nome = (n: forge.pki.Certificate["subject"]) =>
  String(n.getField("CN")?.value ?? "");

type Acs = { raizes: forge.pki.Certificate[]; todas: forge.pki.Certificate[] };
let cache: Acs | undefined;
const icpBrasil = () => {
  cache ??= acsDe(acsIcpBrasil);
  return cache;
};

/** The bundle as certificates. Roots with non-RSA keys are left out. */
function acsDe(pems: string[]): Acs {
  const todas: forge.pki.Certificate[] = [];
  for (const pem of pems) {
    try {
      todas.push(forge.pki.certificateFromPem(pem));
    } catch {
      // Ed448 and post-quantum roots (v6, v7): no e-CNPJ A1 under them.
    }
  }
  return { todas, raizes: todas.filter((c) => c.isIssuer(c)) };
}

/** The bundle's usable roots, by name. */
export const raizesIcpBrasil = () =>
  icpBrasil().raizes.map((r) => nome(r.subject));

/**
 * Verifies a signed challenge. `extras`: authorities trusted besides the
 * ICP-Brasil bundle (tests and the E2E, never production). Returns the
 * certificate's data or why it failed.
 */
export function verificarCertificado(
  entrada: { desafio: string; assinatura: string; certificados: string[] },
  { agora = new Date(), extras = [] }: { agora?: Date; extras?: string[] } = {},
):
  | { ok: true; certificado: CertificadoConferido }
  | { ok: false; falha: FalhaCertificado; cnpj?: string } {
  const icp = icpBrasil();
  const outras = acsDe(extras);
  const banco = {
    todas: [...icp.todas, ...outras.todas],
    raizes: [...icp.raizes, ...outras.raizes],
  };
  let enviados: forge.pki.Certificate[];
  try {
    enviados = entrada.certificados.map((c) =>
      forge.pki.certificateFromAsn1(forge.asn1.fromDer(forge.util.decode64(c))),
    );
  } catch {
    return { ok: false, falha: "formato" };
  }
  const titular = enviados[0];
  const cnpj = titular && cnpjDoCertificado(titular);
  if (!titular || !cnpj) return { ok: false, falha: "formato" };

  const md = forge.md.sha256.create();
  md.update(entrada.desafio, "utf8");
  let assinada = false;
  try {
    assinada = (titular.publicKey as forge.pki.rsa.PublicKey).verify(
      md.digest().bytes(),
      forge.util.decode64(entrada.assinatura),
    );
  } catch {}
  if (!assinada) return { ok: false, falha: "assinatura", cnpj };

  if (agora < titular.validity.notBefore || agora > titular.validity.notAfter)
    return { ok: false, falha: "vencido", cnpj };

  // Up from the holder, each issuer taken from what the browser sent or the
  // bundle, its signature checked; a root of the bundle ends it.
  const candidatos = [...enviados.slice(1), ...banco.todas];
  const cadeia = [titular];
  for (let atual = titular; ; ) {
    if (banco.raizes.some((r) => atual.isIssuer(r) && verifica(r, atual)))
      break;
    const pai = candidatos.find(
      (c) => !cadeia.includes(c) && atual.isIssuer(c) && verifica(c, atual),
    );
    if (!pai || cadeia.length > 8) return { ok: false, falha: "cadeia", cnpj };
    cadeia.push(pai);
    atual = pai;
  }
  // Dates, CA flags and path lengths, as RFC 5280 asks.
  try {
    forge.pki.verifyCertificateChain(
      forge.pki.createCaStore(banco.raizes),
      cadeia,
      { validityCheckDate: agora },
    );
  } catch (e) {
    // pki.certificateError.certificate_expired (missing from the types).
    const expirado =
      (e as { error?: string }).error === "forge.pki.CertificateExpired";
    return { ok: false, falha: expirado ? "vencido" : "cadeia", cnpj };
  }
  return {
    ok: true,
    certificado: {
      cnpj,
      titular: nome(titular.subject),
      serie: titular.serialNumber,
      emissor: nome(titular.issuer),
      validoAte: titular.validity.notAfter.toISOString(),
    },
  };
}

function verifica(pai: forge.pki.Certificate, filho: forge.pki.Certificate) {
  try {
    return pai.verify(filho);
  } catch {
    return false;
  }
}
