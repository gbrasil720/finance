import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import forge from "node-forge";
import { beforeAll, describe, expect, test } from "vitest";
import { assinarDesafio, CertificadoInvalido } from "./certificado";
import { pkiDeTeste } from "./certificado-teste";
import { raizesIcpBrasil, verificarCertificado } from "./certificado-verificar";

const CNPJ = "12345678000195";
const desafio = "konto:confirmar:teste:abc";
let pki: ReturnType<typeof pkiDeTeste>;
const abrir = (p = pki, senha = p.senha) =>
  assinarDesafio(p.pfx.buffer as ArrayBuffer, senha, desafio);

beforeAll(() => {
  pki = pkiDeTeste(CNPJ);
});

// OpenSSL 3+ re-exports our test .pfx with its defaults; skipped where
// only an older OpenSSL (or LibreSSL) is around.
const openssl = [
  "openssl",
  "/opt/homebrew/bin/openssl",
  "/usr/local/bin/openssl",
].find((o) => {
  try {
    return /^OpenSSL [3-9]/.test(execFileSync(o, ["version"]).toString());
  } catch {
    return false;
  }
});

describe("e-CNPJ certificate", () => {
  test("signs in the browser and checks out on the server", () => {
    const r = verificarCertificado(
      { desafio, ...abrir() },
      { extras: [pki.raizPem] },
    );
    expect(r).toMatchObject({
      ok: true,
      certificado: { cnpj: CNPJ, emissor: "AC Teste RFB" },
    });
  });

  test("a wrong password, a bare certificate or garbage say so", () => {
    expect(() => abrir(pki, "errada")).toThrow(CertificadoInvalido);
    try {
      abrir(pki, "errada");
    } catch (e) {
      expect((e as CertificadoInvalido).motivo).toBe("senha");
    }
    const cer = forge.asn1
      .toDer(
        forge.pki.certificateToAsn1(forge.pki.certificateFromPem(pki.raizPem)),
      )
      .getBytes();
    const cerBytes = Uint8Array.from(cer, (c) => c.charCodeAt(0));
    expect(() =>
      assinarDesafio(cerBytes.buffer as ArrayBuffer, "", desafio),
    ).toThrow(expect.objectContaining({ motivo: "token" }));
    const pem = new TextEncoder().encode(pki.raizPem);
    expect(() =>
      assinarDesafio(pem.buffer as ArrayBuffer, "", desafio),
    ).toThrow(expect.objectContaining({ motivo: "token" }));
    expect(() =>
      assinarDesafio(new Uint8Array([1, 2, 3]).buffer, "", desafio),
    ).toThrow(expect.objectContaining({ motivo: "formato" }));
  });

  test("refuses another challenge, an unknown chain and an expired one", () => {
    const a = abrir();
    expect(
      verificarCertificado(
        { ...a, desafio: "outro" },
        { extras: [pki.raizPem] },
      ),
    ).toMatchObject({ ok: false, falha: "assinatura" });
    // Not under ICP-Brasil: the test root is not trusted.
    expect(verificarCertificado({ desafio, ...a })).toMatchObject({
      ok: false,
      falha: "cadeia",
      cnpj: CNPJ,
    });
    const velho = pkiDeTeste(CNPJ, { vencido: true });
    expect(
      verificarCertificado(
        { desafio, ...abrir(velho) },
        { extras: [velho.raizPem] },
      ),
    ).toMatchObject({ ok: false, falha: "vencido" });
    // A forged holder certificate: same names, another key.
    const outro = pkiDeTeste(CNPJ);
    expect(
      verificarCertificado(
        { desafio, ...abrir(outro) },
        { extras: [pki.raizPem] },
      ),
    ).toMatchObject({ ok: false, falha: "cadeia" });
  });

  test("the ICP-Brasil bundle loads its RSA roots", () => {
    expect(raizesIcpBrasil().sort()).toEqual(
      ["v10", "v11", "v12", "v5"].map(
        (v) => `Autoridade Certificadora Raiz Brasileira ${v}`,
      ),
    );
    // A self-signed root from the bundle is not a holder certificate.
    expect(
      verificarCertificado({ desafio, assinatura: "", certificados: [] }),
    ).toMatchObject({ ok: false, falha: "formato" });
  });

  test.skipIf(!openssl)(
    "a .pfx in OpenSSL 3's default (PBES2, AES-256, SHA-256 MAC) signs too",
    () => {
      if (!openssl) return;
      const dir = mkdtempSync(join(tmpdir(), "pfx-"));
      const velho = join(dir, "a.pfx");
      const novo = join(dir, "b.pfx");
      writeFileSync(velho, pki.pfx);
      const pem = join(dir, "a.pem");
      execFileSync(openssl, [
        "pkcs12",
        "-in",
        velho,
        "-passin",
        `pass:${pki.senha}`,
        "-nodes",
        "-out",
        pem,
      ]);
      execFileSync(openssl, [
        "pkcs12",
        "-export",
        "-in",
        pem,
        "-out",
        novo,
        "-passout",
        `pass:${pki.senha}`,
      ]);
      // The point of the test: OpenSSL's defaults, not forge's.
      const info = spawnSync(openssl, [
        "pkcs12",
        "-in",
        novo,
        "-info",
        "-noout",
        "-passin",
        `pass:${pki.senha}`,
      ]);
      // -info writes to stderr.
      expect(`${info.stdout}${info.stderr}`).toMatch(/PBES2.*AES-256-CBC/);
      const bytes = readFileSync(novo);
      const r = verificarCertificado(
        {
          desafio,
          ...assinarDesafio(
            bytes.buffer.slice(
              bytes.byteOffset,
              bytes.byteOffset + bytes.byteLength,
            ) as ArrayBuffer,
            pki.senha,
            desafio,
          ),
        },
        { extras: [pki.raizPem] },
      );
      expect(r).toMatchObject({ ok: true, certificado: { cnpj: CNPJ } });
    },
  );
});
