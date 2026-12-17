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

/** A PEM parsed once; null when forge cannot (Ed448, post-quantum). */
const lidos = new Map<string, forge.pki.Certificate | null>();
function ler(pem: string) {
  if (!lidos.has(pem)) {
    try {
      lidos.set(pem, forge.pki.certificateFromPem(pem));
    } catch {
      // Ed448 and post-quantum roots (v6, v7): no e-CNPJ A1 under them.
      lidos.set(pem, null);
    }
  }
  return lidos.get(pem) ?? null;
}

/**
 * The bundle's authorities named `cn`, parsed on demand: a check parses
 * only the few on its chain, not the ~190 of the bundle (cold start).
 */
function doBundle(cn: string) {
  return acsIcpBrasil
    .filter((a) => a.cn === cn)
    .flatMap((a) => {
      const c = ler(a.pem);
      return c ? [{ cert: c, raiz: a.raiz }] : [];
    });
}

/** The bundle's usable roots, by name. */
export const raizesIcpBrasil = () =>
  acsIcpBrasil.flatMap((a) => {
    const c = a.raiz ? ler(a.pem) : null;
    return c ? [nome(c.subject)] : [];
  });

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
  const outras = extras.flatMap((pem) => ler(pem) ?? []);
  // Possible issuers of `c`: what the browser sent, the extras, and the
  // bundle's authorities with the issuer's name. Roots: self-signed ones of
  // the bundle or the extras, never one the browser sent.
  const raizes: forge.pki.Certificate[] = [];
  const emissores = (c: forge.pki.Certificate) => {
    const doIcp = doBundle(nome(c.issuer));
    for (const a of doIcp)
      if (a.raiz && !raizes.includes(a.cert)) raizes.push(a.cert);
    for (const o of outras)
      if (o.isIssuer(o) && !raizes.includes(o)) raizes.push(o);
    return [...enviados.slice(1), ...outras, ...doIcp.map((a) => a.cert)];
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
  const cadeia = [titular];
  for (let atual = titular; ; ) {
    const candidatos = emissores(atual);
    if (raizes.some((r) => atual.isIssuer(r) && verifica(r, atual))) break;
    const pai = candidatos.find(
      (c) => !cadeia.includes(c) && atual.isIssuer(c) && verifica(c, atual),
    );
    if (!pai || cadeia.length > 8) return { ok: false, falha: "cadeia", cnpj };
    cadeia.push(pai);
    atual = pai;
  }
  // Dates, CA flags and path lengths, as RFC 5280 asks.
  try {
    forge.pki.verifyCertificateChain(forge.pki.createCaStore(raizes), cadeia, {
      validityCheckDate: agora,
    });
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
