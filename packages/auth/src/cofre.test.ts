import { describe, expect, test } from "vitest";
import { cifrar, decifrar } from "./cofre";

const chave = "k".repeat(40);

describe("cofre", () => {
  test("round trip, fresh IV each time", () => {
    const v = { app_key: "123", app_secret: "segredo" };
    const a = cifrar(v, "org1:omie", chave);
    expect(a).not.toContain("segredo");
    expect(a).not.toBe(cifrar(v, "org1:omie", chave));
    expect(decifrar(a, "org1:omie", chave)).toEqual(v);
  });

  test("wrong key, other company or tampering fail", () => {
    const a = cifrar({ s: 1 }, "org1:omie", chave);
    expect(() => decifrar(a, "org1:omie", "x".repeat(40))).toThrow();
    expect(() => decifrar(a, "org2:omie", chave)).toThrow();
    const [v, iv, tag, ct] = a.split(".");
    const outro = `${v}.${iv}.${tag}.${ct?.replace(/^./, (c) => (c === "A" ? "B" : "A"))}`;
    expect(() => decifrar(outro, "org1:omie", chave)).toThrow();
    // A valid blob with a field appended is not the blob that was stored.
    expect(() => decifrar(`${a}.extra`, "org1:omie", chave)).toThrow(
      /Cofre inválido/,
    );
  });

  test("missing or short key is refused", () => {
    expect(() => cifrar({}, "c", undefined)).toThrow(/ERP_CRED_KEY/);
    expect(() => cifrar({}, "c", "curta")).toThrow(/ERP_CRED_KEY/);
  });
});
