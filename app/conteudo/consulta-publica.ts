import { getD1 } from "../../db";
import { garantirBanco } from "../../db/inicializar";
import {
  condicaoRepresentanteAnterior,
  condicaoRepresentantePublicado,
  condicaoTurmaAnterior,
  condicaoTurmaPublicada,
} from "../mapa/turmas-publicadas";
import { anoDoRegistro, tiposComAno } from "./ciclos";
import { gestaoAgendada, tiposDaGestao } from "./gestao-anual";
import { ErroJsonInvalido } from "../lib/corpo-json";
import { ehIndisponibilidadeServico } from "../lib/erros-api";
import { gerarCodigoOcorrencia, registrar, tipoDoErro } from "../lib/registro";
import { contemTexto } from "../lib/busca";
import {
  escolherDestaques,
  maxPaginasNoticias,
  noticiasPorPagina,
  type PaginaNoticias,
} from "./noticias-publicas";
import { ordenarConteudosMaisRecentes } from "./ordenacao";
import { destinoDaCentralRemovida } from "./paginas";
import { anoDoPortal, pertenceAoAno, situacaoDoAno } from "./periodos";
import type { DadosPorTipo, NoticiaGecep, RegistroBase, TipoConteudo } from "./tipos";

// define o formato de uma linha de conteúdo do banco
export type LinhaConteudo = {
  id: number;
  tipo: TipoConteudo;
  titulo: string;
  dados_json: string;
  publicado: number;
  ja_publicado: number;
  criado_em: string;
  atualizado_em: string;
};

// só estes campos saem do servidor para o público
export const camposPublicos: Record<TipoConteudo, readonly string[]> = {
  agenda: ["titulo", "data", "dataFim", "horario", "modalidade", "descricao", "paginaUrl"],
  cardapios: ["titulo", "categoria", "data", "dataFim", "turno", "descricao", "preco", "imagemUrl"],
  membros: [
    "ano",
    "nome",
    "nomeExibicao",
    "cargo",
    "cargoChave",
    "cargoExibicao",
    "vaga",
    "turno",
    "diretoria",
    "turma",
    "biografia",
    "fotoUrl",
    "enquadramentoFoto",
    "contato",
    "contatos",
  ],
  chapas: [
    "ano",
    "nome",
    "tituloBanner",
    "numeroChapa",
    "resumo",
    "descricao",
    "logoUrl",
    "planoAcaoUrl",
    "dataEleicao",
    "votos",
    "votosValidos",
    "fotos",
    "links",
  ],
  eventos: [
    "data",
    "titulo",
    "horario",
    "local",
    "categoria",
    "descricao",
    "linkInscricao",
    "exemplo",
  ],
  noticias: [
    "data",
    "categoria",
    "titulo",
    "resumo",
    "cor",
    "destaque",
    "destaqueAte",
    "imagemUrl",
    "imagemAlt",
    "conteudo",
    "creditoImagem",
    "link",
    "botaoInternoAtivo",
    "botaoInternoTexto",
    "botaoInternoUrl",
    "botaoExternoAtivo",
    "botaoExternoTexto",
    "botaoExternoUrl",
  ],
  projetos: ["ano", "titulo", "categoria", "texto", "estado", "link"],
  documentos: [
    "documentoOficial",
    "tipo",
    "categoria",
    "titulo",
    "texto",
    "link",
    "dataDocumento",
    "real",
  ],
  movimentos: ["data", "tipo", "descricao", "categoria", "valor", "comprovanteUrl"],
  canais: ["titulo", "descricao", "link", "icone"],
} satisfies { [T in TipoConteudo]: readonly (keyof DadosPorTipo[T])[] };

// o texto completo da notícia só vai na página dela
const camposCartaoNoticia = [
  "data",
  "categoria",
  "titulo",
  "resumo",
  "cor",
  "imagemUrl",
  "imagemAlt",
] as const satisfies readonly (keyof NoticiaGecep)[];

// ordena pela data do conteúdo ou pela data de criação
const dataDaOrdem = `COALESCE(
  NULLIF(json_extract(dados_json, '$.data'), ''),
  NULLIF(json_extract(dados_json, '$.dataDocumento'), ''),
  criado_em
)`;
export const ordemMaisRecente = `ORDER BY ${dataDaOrdem} DESC, criado_em DESC, id DESC`;

// escolhe a data que coloca cada tipo no seu ano
export function colunaDoAno(tipo: TipoConteudo) {
  return ["projetos", "membros", "chapas"].includes(tipo)
    ? "CAST(COALESCE(json_extract(dados_json, '$.ano'), substr(criado_em, 1, 4)) AS TEXT)"
    : "substr(COALESCE(NULLIF(json_extract(dados_json, '$.data'), ''), json_extract(dados_json, '$.dataDocumento')), 1, 4)";
}

// transforma uma linha do banco em resposta da api
export function formatarLinha(linha: LinhaConteudo) {
  // tenta recuperar os dados guardados em json
  let dados: Record<string, unknown> = {};
  try {
    dados = JSON.parse(linha.dados_json) as Record<string, unknown>;
  } catch {
    dados = {};
  }
  // retira apenas os atalhos antigos que levavam à central removida
  if (linha.tipo === "noticias" && destinoDaCentralRemovida(dados.botaoInternoUrl)) {
    dados.botaoInternoAtivo = false;
    dados.botaoInternoUrl = "";
  }
  if (linha.tipo === "agenda" && destinoDaCentralRemovida(dados.paginaUrl)) dados.paginaUrl = "";
  const ano =
    linha.tipo === "movimentos"
      ? Number(String(dados.data || "").slice(0, 4)) || anoDoRegistro(dados, linha.criado_em)
      : anoDoRegistro(dados, linha.criado_em);
  if (tiposComAno.includes(linha.tipo)) dados.ano = ano;
  // retira a opção antiga também dos registros já existentes
  if (linha.tipo === "movimentos") delete dados.exemplo;
  const agendado = gestaoAgendada(linha.tipo, dados);
  delete dados.anoGestaoAutorizado;
  // muda os nomes dos campos para o formato do portal
  return {
    id: linha.id,
    tipo: linha.tipo,
    ano,
    arquivadoAno:
      (tiposComAno.includes(linha.tipo) || linha.tipo === "movimentos") &&
      situacaoDoAno(ano) === "arquivado",
    agendado,
    titulo: linha.titulo,
    dados,
    publicado: Boolean(linha.publicado),
    jaPublicado: Boolean(linha.ja_publicado || linha.publicado),
    criadoEm: linha.criado_em,
    atualizadoEm: linha.atualizado_em,
  };
}

// lê do banco só o que está publicado; sem ano, segue o período padrão de cada tipo
export async function lerRegistrosPublicos(tipo: TipoConteudo, ano?: number | "todos") {
  await garantirBanco();
  const atual = anoDoPortal();
  let periodo = ano ?? (tiposComAno.includes(tipo) ? atual : "todos");
  // a transparência abre um exercício por vez e não adianta os próximos
  if (tipo === "movimentos") {
    if (periodo === "todos") periodo = atual;
    if (periodo > atual) return [];
  }
  const filtroAno = periodo === "todos" ? "" : ` AND ${colunaDoAno(tipo)} = ?`;
  const resultado = await getD1()
    .prepare(
      `SELECT * FROM conteudos WHERE tipo = ? AND publicado = 1${filtroAno} ${ordemMaisRecente}`,
    )
    .bind(tipo, ...(periodo === "todos" ? [] : [String(periodo)]))
    .all<LinhaConteudo>();
  return resultado.results
    .map(formatarLinha)
    .filter((item) => !tiposDaGestao.includes(tipo) || item.ano <= atual || item.agendado);
}

// prepara a lista das páginas sem os campos usados só no painel
export async function listarConteudoPublico<T extends TipoConteudo>(
  tipo: T,
  ano?: number | "todos",
): Promise<DadosPorTipo[T][]> {
  const registros = (await lerRegistrosPublicos(tipo, ano)).map((item) => ({
    ...item.dados,
    id: item.id,
    criadoEm: item.criadoEm,
  }));
  // usa a mesma ordem que o navegador aplica ao completar a lista
  return ordenarConteudosMaisRecentes(registros).map((item) =>
    separarCampos(item as unknown as DadosPorTipo[T], ["id", ...camposPublicos[tipo]]),
  );
}

// leva somente os campos pedidos e deixa de fora os que o registro não tem
export function separarCampos<T extends object>(item: T, campos: readonly string[]) {
  return Object.fromEntries(
    campos
      .map((campo) => [campo, (item as Record<string, unknown>)[campo]])
      .filter(([, valor]) => valor !== undefined),
  ) as T;
}

// o rascunho e o que está preparado para o próximo ano ficam de fora
export async function ultimoAnoPublicado(tipo: TipoConteudo): Promise<number | null> {
  await garantirBanco();
  const coluna = `CAST(${colunaDoAno(tipo)} AS INTEGER)`;
  const linha = await getD1()
    .prepare(
      `SELECT MAX(${coluna}) AS ano FROM conteudos WHERE tipo = ? AND publicado = 1 AND ${coluna} BETWEEN 1900 AND ?`,
    )
    .bind(tipo, anoDoPortal())
    .first<{ ano: number | null }>();
  return linha?.ano ?? null;
}

// reúne só os anos em que o público encontra alguma coisa
export async function anosComRegistros(
  area: "movimentos" | "noticias" | "turmas" | "representantes",
): Promise<number[]> {
  await garantirBanco();
  const atual = anoDoPortal();
  const consultas = {
    noticias: `SELECT CAST(${colunaDoAno("noticias")} AS INTEGER) AS ano FROM conteudos
      WHERE tipo = 'noticias' AND publicado = 1`,
    movimentos: `SELECT CAST(${colunaDoAno("movimentos")} AS INTEGER) AS ano FROM conteudos
      WHERE tipo = 'movimentos' AND publicado = 1`,
    turmas: `SELECT t.ano FROM turmas_atividades t
      WHERE (${condicaoTurmaPublicada()}) OR (${condicaoTurmaAnterior()})`,
    representantes: `SELECT r.ano FROM representantes r
      WHERE (${condicaoRepresentantePublicado()}) OR (${condicaoRepresentanteAnterior()})`,
  };
  const { results } = await getD1()
    .prepare(`SELECT DISTINCT ano FROM (${consultas[area]}) WHERE ano BETWEEN 1900 AND ?`)
    // as notícias com data adiante já aparecem para o público
    .bind(area === "noticias" ? 2199 : atual)
    .all<{ ano: number }>();
  // ordenar aqui evita ler as linhas duas vezes no banco
  return results.map((linha) => linha.ano).sort((a, b) => b - a);
}

// null avisa à página que a leitura falhou
export async function lerSemInterromper<T>(leitura: () => Promise<T>) {
  try {
    return await leitura();
  } catch (erro) {
    const indisponivel = ehIndisponibilidadeServico(erro);
    registrar(indisponivel ? "servico_indisponivel" : "falha_interna", {
      rota: "/conteudo-publico",
      status: indisponivel ? 503 : 500,
      id: gerarCodigoOcorrencia(),
      tipoErro: tipoDoErro(erro),
      ponto: "conteudo_publico",
    });
    return null;
  }
}

// entrega à página o que ela mostra ao abrir
export function lerConteudoInicial<
  T extends "canais" | "chapas" | "membros" | "movimentos" | "projetos",
>(tipo: T) {
  return lerSemInterromper(() => listarConteudoPublico(tipo));
}

// os anos do seletor vêm na mesma visita e poupam um pedido do navegador
export function lerAnosIniciais(area: Parameters<typeof anosComRegistros>[0]) {
  return lerSemInterromper(() => anosComRegistros(area));
}

// só procura outro ano quando a página abriria vazia
export async function lerUltimoAno(
  listas: Partial<Record<TipoConteudo, RegistroBase[] | null>>,
): Promise<number | null> {
  if (Object.values(listas).some((lista) => !lista || lista.length)) return null;
  const anos = await lerSemInterromper(() =>
    Promise.all((Object.keys(listas) as TipoConteudo[]).map(ultimoAnoPublicado)),
  );
  return Math.max(0, ...(anos ?? []).map(Number)) || null;
}

// o estatuto e o regimento aparecem em todos os anos
export function lerDocumentosIniciais() {
  return lerSemInterromper(async () => {
    const ano = String(anoDoPortal());
    return (await listarConteudoPublico("documentos")).filter(
      (item) => item.documentoOficial || pertenceAoAno(item.dataDocumento || "", ano),
    );
  });
}

// o prazo do destaque já foi conferido aqui e não precisa ir para o cartão
function prepararCartoes(noticias: NoticiaGecep[]) {
  return noticias.map((noticia) => separarCampos(noticia, ["id", ...camposCartaoNoticia]));
}

export function lerDestaquesIniciais() {
  return lerSemInterromper(async () =>
    prepararCartoes(escolherDestaques(await listarConteudoPublico("noticias", anoDoPortal()))),
  );
}

// lê do banco só uma página; com o ponto de partida ela segue da última notícia recebida
export async function listarNoticiasPublicas({
  pagina,
  busca,
  ano,
  apos = "",
  limite = noticiasPorPagina,
}: {
  pagina: number;
  busca: string;
  ano: string;
  apos?: string;
  limite?: number;
}): Promise<PaginaNoticias> {
  await garantirBanco();
  const filtros = ["tipo = 'noticias' AND publicado = 1"];
  const valores: (string | number)[] = [];
  if (ano !== "todos") {
    filtros.push(`${colunaDoAno("noticias")} = ?`);
    valores.push(ano);
  }
  const termo = busca.trim();
  if (termo) {
    // junta os campos para achar também um trecho que passa de um para o outro
    const texto = ["titulo", "resumo", "categoria"]
      .map((campo) => `COALESCE(json_extract(dados_json, '$.${campo}'), '')`)
      .join(" || ' ' || ");
    const condicao = contemTexto([texto], termo);
    filtros.push(condicao.sql);
    valores.push(...condicao.valores);
  }
  const where = filtros.join(" AND ");
  const [, data, id] = apos.match(/^(.{1,40})_(\d{1,15})$/) ?? [];
  if (apos && !id) throw new ErroJsonInvalido("Informe uma página válida.");
  const maximo = maxPaginasNoticias * noticiasPorPagina;
  const quantidade = Math.max(1, Math.min(maximo, Math.floor(limite) || noticiasPorPagina));
  const d1 = getD1();
  // uma linha a mais mostra se ainda existe outra página
  const [lista, contagem] = await d1.batch<LinhaConteudo & { posicao: string; total: number }>([
    d1
      .prepare(
        `SELECT *, ${dataDaOrdem} AS posicao FROM conteudos
        WHERE ${where}${id ? ` AND (${dataDaOrdem}, id) < (?, ?)` : ""}
        ORDER BY posicao DESC, id DESC LIMIT ${quantidade + 1} OFFSET ?`,
      )
      .bind(...valores, ...(id ? [data, Number(id), 0] : [(pagina - 1) * noticiasPorPagina])),
    d1.prepare(`SELECT COUNT(*) AS total FROM conteudos WHERE ${where}`).bind(...valores),
  ]);
  const linhas = lista.results.slice(0, quantidade);
  const ultima = linhas.at(-1);
  return {
    itens: prepararCartoes(
      linhas.map((linha) => ({
        ...(formatarLinha(linha).dados as unknown as NoticiaGecep),
        id: linha.id,
      })),
    ),
    total: Number(contagem.results[0]?.total || 0),
    pagina,
    porPagina: noticiasPorPagina,
    proximo:
      ultima && lista.results.length > linhas.length ? `${ultima.posicao}_${ultima.id}` : null,
  };
}

// abre pelas mais recentes e deixa as outras para o botão de ver mais
export function lerNoticiasIniciais(busca = "", ano = String(anoDoPortal()), paginas = 1) {
  const abertas = Math.max(1, Math.min(maxPaginasNoticias, Math.floor(paginas) || 1));
  return lerSemInterromper(async () => {
    const [pagina, anos] = await Promise.all([
      listarNoticiasPublicas({
        pagina: 1,
        busca,
        ano,
        limite: abertas * noticiasPorPagina,
      }),
      anosComRegistros("noticias"),
    ]);
    return { ...pagina, pagina: abertas, anos };
  });
}
