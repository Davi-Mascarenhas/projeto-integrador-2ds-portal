// reúne os formatos aceitos na biblioteca
const formatos: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  txt: "text/plain",
  csv: "text/csv",
  doc: "application/msword",
  xls: "application/vnd.ms-excel",
  ppt: "application/vnd.ms-powerpoint",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  odt: "application/vnd.oasis.opendocument.text",
  ods: "application/vnd.oasis.opendocument.spreadsheet",
  odp: "application/vnd.oasis.opendocument.presentation",
};

const incompleto =
  "O arquivo está incompleto ou danificado. Abra o original no seu aparelho para conferir e envie novamente.";
const trocado = "O conteúdo do arquivo não corresponde ao formato informado.";

// limites dos documentos compactados, conferidos sem abrir o conteúdo
const maximoEntradas = 10_000;
const maximoDeclarado = 512 * 1024 * 1024;

const lerTexto = (bytes: Uint8Array, inicio: number, fim: number) =>
  String.fromCharCode(...bytes.subarray(inicio, Math.min(fim, inicio + 4096)));

const lerNumeros = (bytes: Uint8Array) =>
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

function ultimaPosicao(bytes: Uint8Array, texto: string, antes = bytes.length) {
  const codigos = Array.from(texto, (letra) => letra.charCodeAt(0));
  const [primeiro] = codigos;
  let posicao = Math.min(antes, bytes.length) - codigos.length;
  // compara uma letra por vez para não ficar lento com letras repetidas
  for (; posicao >= 0; posicao--) {
    if (bytes[posicao] !== primeiro) continue;
    let iguais = 1;
    while (iguais < codigos.length && bytes[posicao + iguais] === codigos[iguais]) iguais++;
    if (iguais === codigos.length) return posicao;
  }
  return -1;
}

// o nome do bloco final do png lido como número
const IEND = 0x49454e44;

// guarda uma vez cada tipo de bloco porque um arquivo pode repetir milhões deles
function listaDeTipos(bytes: Uint8Array, dados: DataView) {
  const vistos = new Set<number>();
  const tipos: string[] = [];
  let anterior = -1;
  const guardar = (posicao: number) => {
    const codigo = dados.getUint32(posicao);
    if (codigo !== anterior && !vistos.has(codigo)) {
      vistos.add(codigo);
      tipos.push(lerTexto(bytes, posicao, posicao + 4));
    }
    anterior = codigo;
    return codigo;
  };
  return { tipos, guardar };
}

// percorre os blocos do png até o final e aceita sobras depois dele
function blocosPng(bytes: Uint8Array) {
  const dados = lerNumeros(bytes);
  const { tipos, guardar } = listaDeTipos(bytes, dados);
  let posicao = 8;
  while (posicao + 12 <= bytes.length) {
    const tamanho = dados.getUint32(posicao);
    if (posicao + 12 + tamanho > bytes.length) return null;
    if (guardar(posicao + 4) === IEND) return tipos;
    posicao += 12 + tamanho;
  }
  return null;
}

function pngInteiro(bytes: Uint8Array) {
  const tipos = blocosPng(bytes);
  const dados = lerNumeros(bytes);
  return (
    tipos?.[0] === "IHDR" &&
    tipos.includes("IDAT") &&
    dados.getUint32(16) > 0 &&
    dados.getUint32(20) > 0
  );
}

// só o final fora das miniaturas mostra que a foto chegou inteira
function jpegInteiro(bytes: Uint8Array) {
  const dados = lerNumeros(bytes);
  let posicao = 2;
  let medidas = false;
  let imagem = false;
  while (posicao + 1 < bytes.length) {
    const marca = bytes[posicao + 1];
    // fora de uma marca estão os pontos da foto
    if (bytes[posicao] !== 255 || marca === 0 || marca === 255) {
      posicao += bytes[posicao] === 255 && marca === 0 ? 2 : 1;
      continue;
    }
    posicao += 2;
    if (marca === 0xd9) return medidas && imagem;
    if (marca === 1 || (marca >= 0xd0 && marca <= 0xd8)) continue;
    if (posicao + 2 > bytes.length) return false;
    const tamanho = dados.getUint16(posicao);
    if (tamanho < 2 || posicao + tamanho > bytes.length) return false;
    if (marca >= 0xc0 && marca <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marca))
      medidas = tamanho >= 8 && dados.getUint16(posicao + 5) > 0;
    if (marca === 0xda) imagem = true;
    posicao += tamanho;
  }
  return false;
}

function blocosWebp(bytes: Uint8Array) {
  if (bytes.length < 20) return null;
  const dados = lerNumeros(bytes);
  const fim = dados.getUint32(4, true) + 8;
  if (fim > bytes.length) return null;
  const { tipos, guardar } = listaDeTipos(bytes, dados);
  let posicao = 12;
  while (posicao + 8 <= fim) {
    const tamanho = dados.getUint32(posicao + 4, true);
    if (posicao + 8 + tamanho > fim) return null;
    guardar(posicao);
    posicao += 8 + tamanho + (tamanho % 2);
  }
  return tipos;
}

function webpInteiro(bytes: Uint8Array) {
  return Boolean(blocosWebp(bytes)?.some((tipo) => ["VP8 ", "VP8L", "ANMF"].includes(tipo)));
}

// uma animação perderia os quadros se fosse redesenhada
export function imagemAnimada(bytes: Uint8Array) {
  const tipos = bytes[0] === 137 ? blocosPng(bytes) : bytes[0] === 82 ? blocosWebp(bytes) : null;
  return Boolean(tipos?.some((tipo) => ["acTL", "ANIM", "ANMF"].includes(tipo)));
}

// um objeto começa a linha com dois números e não é só a palavra em um comentário
// os números e a palavra podem ficar em linhas separadas
const objetoPdf = /(?:^|[\r\n])[ \t\f\0]*\d{1,10}[\s\0]+\d{1,5}[\s\0]+obj(?![a-z])/i;

// quantas vezes a palavra do final pode aparecer solta antes de recusar o arquivo
const MAXIMO_TENTATIVAS = 1000;

// o final do pdf aponta para o índice e depois dele só pode haver sobras
function pdfInteiro(bytes: Uint8Array) {
  let inicio = ultimaPosicao(bytes, "startxref");
  let final: RegExpMatchArray | null = null;
  // a palavra também pode aparecer em uma sobra depois do final
  for (let tentativa = 0; inicio >= 0 && tentativa < MAXIMO_TENTATIVAS; tentativa++) {
    final = lerTexto(bytes, inicio, inicio + 1024).match(/^startxref\s+(\d+)\s+%%EOF/);
    if (final) break;
    inicio = ultimaPosicao(bytes, "startxref", inicio);
  }
  if (!final) return false;
  // no pdf preparado para a web o primeiro índice vem antes do restante do arquivo
  if (final[1] === "0" && lerTexto(bytes, 0, 1024).includes("/Linearized")) return false;
  const sobra = new TextDecoder("latin1").decode(bytes.subarray(inicio + final[0].length));
  return !objetoPdf.test(sobra);
}

type EntradaCompactada = { nome: string; metodo: number; inicio: number; tamanho: number };

// lê apenas o índice do documento e confere se cada parte está no lugar
function entradasCompactadas(bytes: Uint8Array): EntradaCompactada[] | null {
  const dados = lerNumeros(bytes);
  const longo = (posicao: number) => Number(dados.getBigUint64(posicao, true));
  const final = ultimaPosicao(bytes, "PK\x05\x06");
  if (final < 0 || final + 22 > bytes.length) return null;
  let total = dados.getUint16(final + 10, true);
  let posicao = dados.getUint32(final + 16, true);
  let limite = final;
  // os programas usam números de 64 bits quando os campos comuns não bastam
  if (total === 0xffff || posicao === 0xffffffff) {
    const final64 = ultimaPosicao(bytes, "PK\x06\x06", final);
    if (final64 >= 0 && final64 + 56 <= final) {
      total = longo(final64 + 32);
      posicao = longo(final64 + 48);
      limite = final64;
    }
  }
  if (total > maximoEntradas) throw new Error("O documento é grande demais para ser conferido.");
  const entradas: EntradaCompactada[] = [];
  let declarado = 0;
  for (let indice = 0; indice < total; indice++) {
    if (posicao + 46 > limite || dados.getUint32(posicao, true) !== 0x02014b50) return null;
    let tamanho = dados.getUint32(posicao + 20, true);
    let original = dados.getUint32(posicao + 24, true);
    let inicio = dados.getUint32(posicao + 42, true);
    const fimNome = posicao + 46 + dados.getUint16(posicao + 28, true);
    const fimExtra = fimNome + dados.getUint16(posicao + 30, true);
    if (fimExtra > limite) return null;
    for (let extra = fimNome; extra + 4 <= fimExtra;) {
      const fim = extra + 4 + dados.getUint16(extra + 2, true);
      if (fim > fimExtra) break;
      if (dados.getUint16(extra, true) === 1) {
        let campo = extra + 4;
        const proximo = (valor: number) => {
          if (valor !== 0xffffffff || campo + 8 > fim) return valor;
          campo += 8;
          return longo(campo - 8);
        };
        original = proximo(original);
        tamanho = proximo(tamanho);
        inicio = proximo(inicio);
      }
      extra = fim;
    }
    declarado += original;
    if (declarado > maximoDeclarado)
      throw new Error("O documento é grande demais para ser conferido.");
    if (inicio + 30 > limite || dados.getUint32(inicio, true) !== 0x04034b50) return null;
    const conteudo =
      inicio + 30 + dados.getUint16(inicio + 26, true) + dados.getUint16(inicio + 28, true);
    if (conteudo + tamanho > limite) return null;
    entradas.push({
      nome: new TextDecoder()
        .decode(bytes.subarray(posicao + 46, fimNome))
        .replaceAll("\\", "/")
        .replace(/^\//, ""),
      metodo: dados.getUint16(posicao + 10, true),
      inicio: conteudo,
      tamanho,
    });
    posicao = fimExtra + dados.getUint16(posicao + 32, true);
  }
  return entradas;
}

// o nome da parte principal muda conforme o programa que salvou o documento
const partePrincipal: Record<string, RegExp> = {
  docx: /^word\/document\d*\.xml$/i,
  xlsx: /^xl\/workbook\d*\.xml$/i,
  pptx: /^ppt\/presentation\d*\.xml$/i,
};

function conferirCompactado(extensao: string, tipo: string, bytes: Uint8Array) {
  const entradas = entradasCompactadas(bytes);
  if (!entradas) throw new Error(incompleto);
  if (partePrincipal[extensao])
    return (
      entradas.some(({ nome }) => nome.toLowerCase() === "[content_types].xml") &&
      entradas.some(({ nome }) => partePrincipal[extensao].test(nome))
    );
  const modelo = entradas.find(({ nome }) => nome === "mimetype");
  // o tipo costuma vir sem compressão e só assim pode ser lido daqui
  const lido = modelo && lerTexto(bytes, modelo.inicio, modelo.inicio + modelo.tamanho).trim();
  return (
    Boolean(modelo && (modelo.metodo !== 0 || lido === tipo)) &&
    entradas.some(({ nome }) => nome === "META-INF/manifest.xml")
  );
}

// confere o nome o tipo e o conteúdo antes de guardar um arquivo
export function tipoArquivoValido(nome: string, declarado: string, bytes: Uint8Array) {
  const extensao = nome.toLowerCase().split(".").pop() || "";
  const tipo = formatos[extensao];
  if (!tipo) throw new Error("Envie PDF, imagem, documento, planilha, apresentação, CSV ou TXT.");
  if (
    declarado &&
    declarado !== tipo &&
    declarado !== "application/octet-stream" &&
    !(extensao === "csv" && ["text/plain", "application/vnd.ms-excel"].includes(declarado)) &&
    !(
      ["docx", "xlsx", "pptx", "odt", "ods", "odp"].includes(extensao) &&
      declarado === "application/zip"
    )
  )
    throw new Error("O tipo do arquivo não corresponde à extensão.");
  const comeca = (assinatura: number[]) =>
    assinatura.every((valor, indice) => bytes[indice] === valor);
  const inteiro = (confere: (dados: Uint8Array) => boolean) => {
    if (!confere(bytes)) throw new Error(incompleto);
    return true;
  };
  let valido = false;
  if (extensao === "pdf") valido = lerTexto(bytes, 0, 5) === "%PDF-" && inteiro(pdfInteiro);
  if (extensao === "png") valido = comeca([137, 80, 78, 71, 13, 10, 26, 10]) && inteiro(pngInteiro);
  if (["jpg", "jpeg"].includes(extensao)) valido = comeca([255, 216, 255]) && inteiro(jpegInteiro);
  if (extensao === "webp")
    valido =
      lerTexto(bytes, 0, 4) === "RIFF" && lerTexto(bytes, 8, 12) === "WEBP" && inteiro(webpInteiro);
  if (["doc", "xls", "ppt"].includes(extensao))
    valido = comeca([208, 207, 17, 224, 161, 177, 26, 225]);
  if (["docx", "xlsx", "pptx", "odt", "ods", "odp"].includes(extensao))
    valido = comeca([80, 75, 3, 4]) && conferirCompactado(extensao, tipo, bytes);
  if (["csv", "txt"].includes(extensao)) {
    try {
      new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      valido = !bytes.includes(0);
    } catch {
      valido = false;
    }
  }
  if (!valido) throw new Error(trocado);
  return tipo;
}
