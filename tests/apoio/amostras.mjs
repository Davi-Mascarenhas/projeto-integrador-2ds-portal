// monta arquivos pequenos e completos para os testes de envio
import { crc32, deflateRawSync } from "node:zlib";

const texto = (valor) => Buffer.from(valor, "latin1");

// calcula os endereços da tabela como um programa de pdf
export function pdfCompleto({ versao = "1.4", linha = "\n", conteudo = "exemplo" } = {}) {
  const objetos = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R >>`,
    `<< /Length ${conteudo.length} >>${linha}stream${linha}${conteudo}${linha}endstream`,
  ];
  let pdf = `%PDF-${versao}${linha}`;
  const enderecos = objetos.map((objeto, indice) => {
    const inicio = pdf.length;
    pdf += `${indice + 1} 0 obj${linha}${objeto}${linha}endobj${linha}`;
    return inicio;
  });
  const tabela = pdf.length;
  pdf += `xref${linha}0 5${linha}0000000000 65535 f \n`;
  for (const inicio of enderecos) pdf += `${String(inicio).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer${linha}<< /Size 5 /Root 1 0 R >>${linha}startxref${linha}${tabela}${linha}%%EOF${linha}`;
  return texto(pdf);
}

// aceita dados sem compressão, tamanhos depois do conteúdo e campos de 64 bits
export function zip(entradas, { depois = false, zip64 = false, declarado = {} } = {}) {
  const partes = [];
  const indice = [];
  let posicao = 0;
  for (const [nome, conteudo, guardado = false] of entradas) {
    const original = Buffer.from(conteudo);
    const dados = guardado ? original : deflateRawSync(original);
    const nomeBytes = Buffer.from(nome);
    const crc = crc32(original);
    const tamanho = declarado[nome] ?? original.length;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(depois ? 8 : 0, 6);
    local.writeUInt16LE(guardado ? 0 : 8, 8);
    if (!depois) {
      local.writeUInt32LE(crc, 14);
      local.writeUInt32LE(dados.length, 18);
      local.writeUInt32LE(tamanho, 22);
    }
    local.writeUInt16LE(nomeBytes.length, 26);
    const fim = Buffer.alloc(depois ? 16 : 0);
    if (depois) {
      fim.writeUInt32LE(0x08074b50, 0);
      fim.writeUInt32LE(crc, 4);
      fim.writeUInt32LE(dados.length, 8);
      fim.writeUInt32LE(tamanho, 12);
    }
    const extra = Buffer.alloc(zip64 ? 28 : 0);
    if (zip64) {
      extra.writeUInt16LE(1, 0);
      extra.writeUInt16LE(24, 2);
      extra.writeBigUInt64LE(BigInt(tamanho), 4);
      extra.writeBigUInt64LE(BigInt(dados.length), 12);
      extra.writeBigUInt64LE(BigInt(posicao), 20);
    }
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(guardado ? 0 : 8, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(zip64 ? 0xffffffff : dados.length, 20);
    central.writeUInt32LE(zip64 ? 0xffffffff : tamanho, 24);
    central.writeUInt16LE(nomeBytes.length, 28);
    central.writeUInt16LE(extra.length, 30);
    central.writeUInt32LE(zip64 ? 0xffffffff : posicao, 42);
    indice.push(central, nomeBytes, extra);
    partes.push(local, nomeBytes, dados, fim);
    posicao += 30 + nomeBytes.length + dados.length + fim.length;
  }
  const central = Buffer.concat(indice);
  const fim = Buffer.alloc(22);
  fim.writeUInt32LE(0x06054b50, 0);
  fim.writeUInt16LE(Math.min(entradas.length, 0xffff), 8);
  fim.writeUInt16LE(Math.min(entradas.length, 0xffff), 10);
  fim.writeUInt32LE(central.length, 12);
  fim.writeUInt32LE(posicao, 16);
  return Buffer.concat([...partes, central, fim]);
}

const principais = {
  docx: "word/document.xml",
  xlsx: "xl/workbook.xml",
  pptx: "ppt/presentation.xml",
};
const abertos = {
  odt: "application/vnd.oasis.opendocument.text",
  ods: "application/vnd.oasis.opendocument.spreadsheet",
  odp: "application/vnd.oasis.opendocument.presentation",
};

export function documento(extensao, opcoes = {}) {
  const xml = `<?xml version="1.0"?><raiz>${"texto do exemplo ".repeat(40)}</raiz>`;
  if (abertos[extensao])
    return zip(
      [
        ["mimetype", abertos[extensao], !opcoes.compactado],
        ["content.xml", xml],
        ["META-INF/manifest.xml", xml],
      ],
      opcoes,
    );
  return zip(
    [
      ["[Content_Types].xml", xml],
      ["_rels/.rels", xml],
      [opcoes.principal ?? principais[extensao], xml],
    ],
    opcoes,
  );
}
