import { crc32 } from "node:zlib";

// 1980-01-01, the first MS-DOS date: no real timestamp is kept.
const DOS_DATA = 0x21;

/**
 * A .zip of small text files, stored without compression (PKWARE APPNOTE,
 * local headers + central directory). Enough for a handful of XMLs.
 * ponytail: no compression and no ZIP64 (files and archive under 4 GB).
 */
export function zip(arquivos: { nome: string; texto: string }[]) {
  const enc = new TextEncoder();
  const partes: Uint8Array<ArrayBuffer>[] = [];
  const central: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;
  for (const a of arquivos) {
    const nome = new Uint8Array(enc.encode(a.nome));
    const dados = new Uint8Array(enc.encode(a.texto));
    const crc = crc32(dados);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true); // version needed
    local.setUint16(6, 0x0800, true); // UTF-8 names
    local.setUint16(12, DOS_DATA, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, dados.length, true);
    local.setUint32(22, dados.length, true);
    local.setUint16(26, nome.length, true);
    const cab = new DataView(new ArrayBuffer(46));
    cab.setUint32(0, 0x02014b50, true);
    cab.setUint16(4, 20, true);
    cab.setUint16(6, 20, true);
    cab.setUint16(8, 0x0800, true);
    cab.setUint16(14, DOS_DATA, true);
    cab.setUint32(16, crc, true);
    cab.setUint32(20, dados.length, true);
    cab.setUint32(24, dados.length, true);
    cab.setUint16(28, nome.length, true);
    cab.setUint32(42, offset, true);
    partes.push(new Uint8Array(local.buffer), nome, dados);
    central.push(new Uint8Array(cab.buffer), nome);
    offset += 30 + nome.length + dados.length;
  }
  const tamanho = central.reduce((s, c) => s + c.length, 0);
  const fim = new DataView(new ArrayBuffer(22));
  fim.setUint32(0, 0x06054b50, true);
  fim.setUint16(8, arquivos.length, true);
  fim.setUint16(10, arquivos.length, true);
  fim.setUint32(12, tamanho, true);
  fim.setUint32(16, offset, true);
  return new Blob([...partes, ...central, new Uint8Array(fim.buffer)]);
}
