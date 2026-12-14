import crypto from "node:crypto";

// Secrets at rest (ERP credentials): AES-256-GCM, a fresh 12-byte IV each
// time, and `contexto` (company + ERP) as associated data, so a blob copied
// into another company's row does not decrypt. Format: v1.iv.tag.ciphertext.

const chaveDe = (segredo: string | undefined) => {
  if (!segredo || segredo.length < 32) {
    throw new Error("ERP_CRED_KEY ausente ou curta (mínimo 32 caracteres)");
  }
  // The env value is random; SHA-256 only fits it to 32 bytes.
  return crypto.createHash("sha256").update(segredo).digest();
};

export function cifrar(valor: unknown, contexto: string, segredo?: string) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", chaveDe(segredo), iv);
  c.setAAD(Buffer.from(contexto));
  const ct = Buffer.concat([c.update(JSON.stringify(valor)), c.final()]);
  return ["v1", iv, c.getAuthTag(), ct]
    .map((p) => (typeof p === "string" ? p : p.toString("base64url")))
    .join(".");
}

/** Throws on a wrong key, another context or a tampered blob. */
export function decifrar<T>(blob: string, contexto: string, segredo?: string) {
  const partes = blob.split(".");
  const [v, iv, tag, ct] = partes;
  if (partes.length !== 4 || v !== "v1" || !iv || !tag || !ct)
    throw new Error("Cofre inválido");
  const d = crypto.createDecipheriv(
    "aes-256-gcm",
    chaveDe(segredo),
    Buffer.from(iv, "base64url"),
  );
  d.setAAD(Buffer.from(contexto));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  const txt = Buffer.concat([
    d.update(Buffer.from(ct, "base64url")),
    d.final(),
  ]).toString();
  return JSON.parse(txt) as T;
}
