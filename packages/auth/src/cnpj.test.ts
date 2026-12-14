import { describe, expect, test } from "vitest";
import {
  isValidCnpj,
  isValidCpf,
  isValidDocumento,
  isValidMunicipioIbge,
  normalizarCadastroFiscal,
  normalizeCnpj,
} from "./cnpj";

describe("CNPJ alfanumérico (IN RFB 2.229/2024)", () => {
  test("the Receita's example validates, with or without mask", () => {
    // Example of the Receita's FAQ and Serpro's DV guide.
    expect(isValidCnpj("12.ABC.345/01DE-35")).toBe(true);
    expect(isValidCnpj("12abc34501de35")).toBe(true);
    expect(isValidCnpj("A1B2C3D4000193")).toBe(true);
    expect(normalizeCnpj(" 12.abc.345/01de-35 ")).toBe("12ABC34501DE35");
  });

  test("numeric CNPJ keeps working", () => {
    expect(isValidCnpj("11.222.333/0001-81")).toBe(true);
    expect(isValidCnpj("11222333000182")).toBe(false);
  });

  test("rejects wrong check digits and letters where they cannot go", () => {
    expect(isValidCnpj("12ABC34501DE36")).toBe(false);
    expect(isValidCnpj("12ABC34501DE53")).toBe(false);
    // The two check digits are always numbers.
    expect(isValidCnpj("12ABC34501DEA5")).toBe(false);
    expect(isValidCnpj("AAAAAAAAAAAAAA")).toBe(false);
    expect(isValidCnpj("12ABC34501DE3")).toBe(false);
  });

  test("CPF stays numeric", () => {
    expect(isValidCpf("529.982.247-25")).toBe(true);
    expect(isValidCpf("5299822472A")).toBe(false);
    expect(isValidDocumento("12.ABC.345/01DE-35")).toBe(true);
    expect(isValidDocumento("529.982.247-25")).toBe(true);
  });
});

describe("município IBGE", () => {
  test("checks the 7th digit (module 10, weights 1,2,1,2,1,2)", () => {
    for (const c of ["3550308", "3304557", "5300108", "1400100", "4314902"])
      expect(isValidMunicipioIbge(c)).toBe(true);
    expect(isValidMunicipioIbge("3550300")).toBe(false);
    expect(isValidMunicipioIbge("355030")).toBe(false);
    // Created by the IBGE without a valid DV.
    expect(isValidMunicipioIbge("4305871")).toBe(true);
  });

  test("the company form refuses a município with a wrong DV", () => {
    expect(
      normalizarCadastroFiscal({ contadorCodigoMunicipio: "3550300" }),
    ).toEqual({ invalido: "contadorCodigoMunicipio" });
    expect(normalizarCadastroFiscal({ codigoMunicipio: "1234567" })).toEqual({
      invalido: "codigoMunicipio",
    });
    expect(
      normalizarCadastroFiscal({ contadorCodigoMunicipio: " 3550308 " }),
    ).toEqual({ valores: { contadorCodigoMunicipio: "3550308" } });
  });
});
