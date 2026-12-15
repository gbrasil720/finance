import { glyph } from "../company/icons";

export const Arrow = glyph("M4 12H20M13 5L20 12L13 19");
export const Back = glyph("M20 12H4M11 5L4 12L11 19");
export const Check = glyph("M4 12l5 5L20 6");
export const Chevron = glyph("M5 9l7 7 7-7");

export function Marca() {
  return (
    <div className="brand">
      <img src="/konto.svg" width="30" height="30" alt="" />
      Konto
    </div>
  );
}
