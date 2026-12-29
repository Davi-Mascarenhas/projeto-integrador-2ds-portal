import { ErroJsonInvalido } from "../lib/corpo-json";
import { ajudaEndereco, semMudanca, textoEditado } from "../lib/entrada";
import { dataValida } from "../servicos/calendario";

// aceita links web e arquivos do próprio portal
function endereco(valor: unknown, campo: string, salvo?: unknown) {
  const texto = String(valor || "").trim();
  if (!texto || semMudanca(texto, salvo)) return texto;
  if (texto.startsWith("/") && !texto.startsWith("//") && !/[\\\u0000-\u001f]/.test(texto))
    return texto;
  try {
    const url = new URL(texto);
    if (["http:", "https:"].includes(url.protocol) && !url.username && !url.password)
      return url.toString();
  } catch {}
  throw new ErroJsonInvalido(`Confira o campo “${campo}”. ${ajudaEndereco}`);
}

// procura pelo endereço e, se ele mudou, pela posição, porque os materiais não têm número
function materialSalvo(lista: unknown, url: unknown, indice: number): Record<string, unknown> {
  if (!Array.isArray(lista)) return {};
  return lista.find((item) => item?.url === url) ?? lista[indice] ?? {};
}

// limita a galeria e os links sem perder as descrições de cada material
export function validarMidiaChapa(
  entrada: Record<string, unknown>,
  salvo: Record<string, unknown> = {},
) {
  const fotos = entrada.fotos ?? [];
  const links = entrada.links ?? [];
  if (!Array.isArray(fotos) || fotos.length > 6 || !Array.isArray(links) || links.length > 5)
    throw new ErroJsonInvalido("Adicione até seis fotos e cinco links para a chapa.");
  return {
    fotos: fotos.map((foto, indice) => {
      if (!foto || typeof foto !== "object" || Array.isArray(foto))
        throw new ErroJsonInvalido("Confira as fotos da chapa.");
      const antes = materialSalvo(salvo.fotos, foto.url, indice);
      const url = endereco(foto.url, `Foto ${indice + 1}`, antes.url);
      const campo = `Descrição da foto ${indice + 1}`;
      const descricao = textoEditado(foto.descricao, campo, 200, antes.descricao);
      if (!url || !descricao)
        throw new ErroJsonInvalido("Adicione a foto e uma descrição de até 200 caracteres.");
      return { url, descricao };
    }),
    links: links.map((link, indice) => {
      if (!link || typeof link !== "object" || Array.isArray(link))
        throw new ErroJsonInvalido("Confira os links da chapa.");
      const antes = materialSalvo(salvo.links, link.url, indice);
      const url = endereco(link.url, `Endereço do link ${indice + 1}`, antes.url);
      const titulo = textoEditado(link.titulo, `Título do link ${indice + 1}`, 100, antes.titulo);
      if (!url || !titulo)
        throw new ErroJsonInvalido("Adicione o endereço e um título de até 100 caracteres.");
      return { url, titulo };
    }),
  };
}

// confere os dados da eleição sem inventar resultados para os campos vazios
export function validarChapa(dados: Record<string, unknown>, salvo: Record<string, unknown> = {}) {
  if (dados.dataEleicao && !dataValida(String(dados.dataEleicao)))
    throw new ErroJsonInvalido("Informe uma data válida para a eleição.");
  for (const campo of ["votos", "votosValidos"]) {
    const valor = dados[campo];
    if (valor === undefined || valor === "") dados[campo] = "";
    else if (!Number.isSafeInteger(Number(valor)) || Number(valor) < 0)
      throw new ErroJsonInvalido("Informe os votos como números inteiros positivos ou zero.");
    else dados[campo] = Number(valor);
  }
  if (
    dados.votos !== "" &&
    dados.votosValidos !== "" &&
    Number(dados.votos) > Number(dados.votosValidos)
  )
    throw new ErroJsonInvalido("Os votos da chapa não podem superar o total de votos válidos.");
  dados.logoUrl = endereco(dados.logoUrl, "Logo da chapa", salvo.logoUrl);
  dados.planoAcaoUrl = endereco(
    dados.planoAcaoUrl,
    "Plano de ação proposto na eleição",
    salvo.planoAcaoUrl,
  );
}

// só uma chapa eleita pode estar publicada para cada gestão
export const condicaoChapaLivre = `(? <> 'chapas' OR ? = 0 OR NOT EXISTS (
  SELECT 1 FROM conteudos c WHERE c.tipo = 'chapas' AND c.publicado = 1 AND c.id <> ?
  AND CAST(json_extract(c.dados_json, '$.ano') AS INTEGER) = ?
))`;
