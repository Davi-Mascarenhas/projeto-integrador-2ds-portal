import { getD1 } from "../../../db";
import { marcarRetirados } from "../../arquivos/publicacao";
import { combinarHorario } from "../normalizacao";
import type {
  DocumentoAdministrativo,
  DocumentoPublico,
  EventoInternoAdministrativo,
  EventoInternoPublico,
  ListaPaginada,
} from "../tipos";
import {
  ErroEventos,
  idPositivo,
  textoFiltro,
  validarDocumento,
  validarEventoInterno,
} from "../validacao";
import {
  adicionarBusca,
  adicionarIgual,
  adicionarIgualSePresente,
  agruparPor,
  binario,
  bool,
  buscarPorIdOuSlug,
  clausulaWhere,
  comVersaoAtual,
  conferirEdicao,
  type ConsultaDaLista,
  converterErroUnico,
  daPagina,
  dataDoArquivo,
  type Edicao,
  type EscolherArea,
  type Estados,
  exigirExistente,
  exigirRascunhoExcluivel,
  filtrarPeriodo,
  type Filtros,
  fixarEstado,
  formatarDocumento,
  idsDaPagina,
  lerLista,
  type Linha,
  manterArea,
  normalizarMes,
  nuloString,
  numero,
  paginacao,
  salvarDocumento,
  string,
  valoresDocumento,
  versaoConferida,
  visibilidadeAoSalvar,
} from "./comum";

// ---------------------------------------------------------------------------
// eventos internos

export function consultarEventos(parametros: URLSearchParams, todos = false): ConsultaDaLista {
  const { pagina, limite, offset } = paginacao(parametros);
  const filtros: Filtros = { sql: [], valores: [] };
  if (todos && parametros.get("areaResponsavel"))
    adicionarIgual(filtros, "e.area_responsavel", parametros.get("areaResponsavel"));
  const situacaoRecebida = textoFiltro(parametros.get("situacao"), 40);
  const situacao = situacaoRecebida === "acontecendo_agora" ? "em_andamento" : situacaoRecebida;
  if (!todos) filtros.sql.push("e.publicado = 1", "e.ativo = 1", "e.arquivado_em IS NULL");
  if (situacao && situacao !== "arquivado") adicionarIgual(filtros, "e.situacao", situacao);
  filtrarPeriodo(filtros, parametros, todos, {
    arquivado: "e.arquivado_em",
    inicio: "substr(e.data_inicial, 1, 4)",
    fim: "substr(COALESCE(NULLIF(e.data_final, ''), e.data_inicial), 1, 4)",
  });
  adicionarIgualSePresente(filtros, "e.categoria", parametros.get("categoria"), 100);
  adicionarIgualSePresente(filtros, "e.turno", parametros.get("turno"), 20);
  adicionarIgualSePresente(
    filtros,
    "substr(e.data_inicial, 6, 2)",
    normalizarMes(parametros.get("mes")),
    2,
  );
  const publico = textoFiltro(parametros.get("publico"), 120);
  if (publico) adicionarBusca(filtros, ["e.publico_destinado"], publico);
  const busca = textoFiltro(parametros.get("busca"), 120);
  if (busca) adicionarBusca(filtros, ["e.titulo", "e.subtitulo", "e.descricao_curta"], busca);
  const where = clausulaWhere(filtros);
  const d1 = getD1();
  return {
    pagina,
    limite,
    lista: d1
      .prepare(
        `SELECT e.* FROM eventos_internos e ${where}
      ORDER BY CASE WHEN e.data_inicial = '' THEN 1 ELSE 0 END,
        CASE WHEN e.situacao IN ('proximo', 'em_andamento') THEN e.data_inicial END ASC,
        CASE WHEN e.situacao NOT IN ('proximo', 'em_andamento') THEN e.data_inicial END DESC,
        e.id DESC
      LIMIT ? OFFSET ?`,
      )
      .bind(...filtros.valores, limite, offset),
    total: d1
      .prepare(`SELECT COUNT(*) AS total FROM eventos_internos e ${where}`)
      .bind(...filtros.valores),
  };
}

export async function montarEventos(linhas: Linha[], todos: boolean) {
  const documentos = await buscarDocumentosEventos(linhas, todos);
  return linhas.map((linha) =>
    formatarEvento(linha, documentos.get(numero(linha.id)) ?? [], todos),
  );
}

export async function listarEventos(
  parametros: URLSearchParams,
  todos = false,
): Promise<ListaPaginada<EventoInternoPublico | EventoInternoAdministrativo>> {
  return lerLista(consultarEventos(parametros, todos), (linhas) => montarEventos(linhas, todos));
}

export type EventoResumo = Pick<
  EventoInternoPublico,
  "id" | "slug" | "titulo" | "categoria" | "dataInicial" | "horario" | "local"
>;

// parâmetros que a central e o início usam para os próximos eventos
export const proximosEventos = (limite: number) =>
  new URLSearchParams({ situacao: "proximo", limite: String(limite) });

// leva para o início só o que o cartão mostra
export async function listarProximosEventos(limite = 3): Promise<EventoResumo[]> {
  const { results } = await consultarEventos(proximosEventos(limite)).lista.all<Linha>();
  return results.map((linha) => {
    const { id, slug, titulo, categoria, dataInicial, horario, local } = formatarEvento(
      linha,
      [],
      false,
    );
    return { id, slug, titulo, categoria, dataInicial, horario, local };
  });
}

export async function obterEvento(identificador: string | number, todos = false) {
  const linha = await buscarPorIdOuSlug(
    "eventos_internos",
    identificador,
    todos ? "1 = 1" : "publicado = 1 AND ativo = 1 AND arquivado_em IS NULL",
  );
  if (!linha) throw new ErroEventos("Evento não encontrado.", 404);
  return (await montarEventos([linha], todos))[0];
}

export async function criarEvento(valor: unknown, escolherArea = manterArea) {
  const dados = validarEventoInterno(valor);
  if (!dados.slug) throw new ErroEventos("Não foi possível criar o endereço do evento.");
  const d1 = getD1();
  try {
    const [insercao] = await d1.batch([
      d1.prepare(`${sqlInserirEvento} RETURNING id`).bind(...valoresEvento(dados), escolherArea()),
      ...comandosLinksEvento("slug", dados.slug, dados),
    ]);
    return obterEvento(Number(insercao.results[0].id), true);
  } catch (erro) {
    converterErroUnico(erro, "Já existe um evento com esse endereço.");
  }
}

export const atualizarEvento = (
  idRecebido: unknown,
  valor: unknown,
  edicao?: Edicao,
  escolherArea = manterArea,
) => comVersaoAtual((inicio) => salvarEvento(idRecebido, valor, edicao, escolherArea, inicio));

async function salvarEvento(
  idRecebido: unknown,
  valor: unknown,
  edicao: Edicao | undefined,
  escolherArea: EscolherArea,
  inicio: Estados,
) {
  const id = idPositivo(idRecebido, "evento");
  const conferencia = await fixarEstado("evento", id, inicio);
  const existente = (await obterEvento(id, true)) as EventoInternoAdministrativo;
  const area = escolherArea(existente.areaResponsavel);
  const recebido = conferirEdicao(existente, valor as Record<string, unknown>, edicao);
  const estado = visibilidadeAoSalvar(existente, recebido);
  const dados = validarEventoInterno({ ...existente, ...recebido, ...estado }, existente.slug, existente);
  try {
    const d1 = getD1();
    const comandos: D1PreparedStatement[] = [
      conferencia,
      marcarRetirados("eventos_internos", id, [dados.imagemCapaUrl, dados.linkExterno]),
      d1
        .prepare(`${sqlAtualizarEvento}, ${dataDoArquivo} WHERE id = ?`)
        .bind(
          ...valoresEvento(dados),
          area,
          existente.versao,
          binario(estado.arquivar),
          binario(dados.publicado),
          id,
        ),
    ];
    if (Object.hasOwn(recebido, "documentos") || Object.hasOwn(recebido, "imagens")) {
      comandos.push(...comandosLinksEvento("id", id, dados));
    } else if (!existente.publicado && dados.publicado) {
      comandos.push(
        d1
          .prepare(
            `UPDATE documentos_eventos SET publicado = 1, atualizado_em = CURRENT_TIMESTAMP
        WHERE evento_id = ? AND ativo = 1 AND tipo IN ('documento', 'imagem')`,
          )
          .bind(id),
      );
    }
    await d1.batch(comandos);
  } catch (erro) {
    converterErroUnico(erro, "Já existe um evento com esse endereço.");
  }
  // informa a versão desta gravação mesmo que outra já tenha chegado depois
  return { ...(await obterEvento(id, true)), versao: existente.versao + 1 };
}

export async function arquivarEvento(idRecebido: unknown) {
  const id = idPositivo(idRecebido, "evento");
  await exigirExistente("eventos_internos", id, "Evento não encontrado.");
  // retira o evento e seus anexos do acesso público sem apagar o histórico
  await getD1()
    .prepare(
      `UPDATE eventos_internos SET publicado = 0, ativo = 0, versao = versao + 1,
    arquivado_em = CURRENT_TIMESTAMP, atualizado_em = CURRENT_TIMESTAMP WHERE id = ?`,
    )
    .bind(id)
    .run();
  return { arquivado: true, id };
}

export async function excluirRascunhoEvento(idRecebido: unknown) {
  const id = await exigirRascunhoExcluivel(
    "eventos_internos",
    idRecebido,
    "Evento não encontrado.",
  );
  const d1 = getD1();
  await d1.batch([
    d1.prepare("DELETE FROM documentos_eventos WHERE evento_id = ?").bind(id),
    d1.prepare("DELETE FROM eventos_internos WHERE id = ?").bind(id),
  ]);
  return { excluido: true, id };
}

export async function criarDocumentoEvento(eventoIdRecebido: unknown, valor: unknown) {
  const eventoId = idPositivo(eventoIdRecebido, "evento");
  await exigirExistente("eventos_internos", eventoId, "Evento não encontrado.");
  const dados = validarDocumento(valor);
  const linha = await getD1()
    .prepare(`${sqlInserirDocumentoEvento} RETURNING *`)
    .bind(eventoId, ...valoresDocumento(dados))
    .first<Linha>();
  if (!linha) throw new ErroEventos("Não foi possível criar o documento.", 500);
  await avancarVersaoDoEvento(eventoId);
  return formatarDocumento(linha, true);
}

// os anexos fazem parte do formulário do evento
async function avancarVersaoDoEvento(eventoId: number) {
  await getD1()
    .prepare("UPDATE eventos_internos SET versao = versao + 1 WHERE id = ?")
    .bind(eventoId)
    .run();
}

export async function atualizarDocumentoEvento(idRecebido: unknown, valor: unknown) {
  const id = idPositivo(idRecebido, "documento");
  const existente = await getD1()
    .prepare("SELECT * FROM documentos_eventos WHERE id = ?")
    .bind(id)
    .first<Linha>();
  if (!existente) throw new ErroEventos("Documento não encontrado.", 404);
  const salvo = formatarDocumento(existente, true);
  const dados = validarDocumento({ ...salvo, ...(valor as object) }, salvo);
  await salvarDocumento("documentos_eventos", id, dados);
  await avancarVersaoDoEvento(numero(existente.evento_id));
  const linha = await getD1()
    .prepare("SELECT * FROM documentos_eventos WHERE id = ?")
    .bind(id)
    .first<Linha>();
  return formatarDocumento(linha!, true);
}

export async function arquivarDocumentoEvento(idRecebido: unknown) {
  const id = idPositivo(idRecebido, "documento");
  const linha = await getD1()
    .prepare(
      "UPDATE documentos_eventos SET ativo = 0, atualizado_em = CURRENT_TIMESTAMP WHERE id = ? RETURNING evento_id",
    )
    .bind(id)
    .first<Linha>();
  if (!linha) throw new ErroEventos("Documento não encontrado.", 404);
  await avancarVersaoDoEvento(numero(linha.evento_id));
  return { arquivado: true, id };
}

// busca os anexos da página inteira e separa por evento
async function buscarDocumentosEventos(eventos: Linha[], todos: boolean) {
  const porEvento = new Map<number, Array<DocumentoPublico | DocumentoAdministrativo>>();
  if (!eventos.length) return porEvento;
  const { results } = await getD1()
    .prepare(
      `SELECT * FROM documentos_eventos WHERE ${daPagina("evento_id")} AND +ativo = 1
      ${todos ? "" : "AND +publicado = 1"} ORDER BY evento_id, ordem, id`,
    )
    .bind(idsDaPagina(eventos))
    .all<Linha>();
  for (const [eventoId, linhas] of agruparPor(results, "evento_id"))
    porEvento.set(
      eventoId,
      linhas.map((linha) => formatarDocumento(linha, todos)),
    );
  return porEvento;
}

// conserva os anexos que continuam no evento e arquiva só os que saíram
// na criação o número do evento só existe depois do início do lote
function comandosLinksEvento(
  coluna: "id" | "slug",
  valor: number | string,
  { documentos, imagens, publicado }: ReturnType<typeof validarEventoInterno>,
) {
  const d1 = getD1();
  const comandos: D1PreparedStatement[] = [];
  for (const [tipo, links] of [
    ["documento", documentos],
    ["imagem", imagens],
  ] as const) {
    const lista = JSON.stringify(
      [...new Set(links.filter(Boolean))].map((url) => ({
        url,
        titulo: tituloDoArquivo(url, tipo),
      })),
    );
    const origem = `WITH lista AS (
      SELECT json_extract(value, '$.url') AS url, json_extract(value, '$.titulo') AS titulo, CAST(key AS INTEGER) AS ordem
      FROM json_each(?)
    ), evento AS (SELECT id FROM eventos_internos WHERE ${coluna} = ?)`;
    const endereco = "COALESCE(NULLIF(d.arquivo_url, ''), d.link_externo)";
    const ordemNaLista = `(SELECT lista.ordem FROM lista WHERE lista.url = ${endereco})`;
    comandos.push(
      d1
        .prepare(
          `${origem} DELETE FROM documentos_eventos AS d WHERE evento_id = (SELECT id FROM evento)
        AND tipo = ? AND ativo = 1 AND ja_publicado = 0 AND ${ordemNaLista} IS NULL`,
        )
        .bind(lista, valor, tipo),
      d1
        .prepare(
          `${origem} UPDATE documentos_eventos AS d SET ativo = ${ordemNaLista} IS NOT NULL,
        publicado = ? AND ${ordemNaLista} IS NOT NULL, ordem = COALESCE(${ordemNaLista}, ordem),
        atualizado_em = CURRENT_TIMESTAMP WHERE evento_id = (SELECT id FROM evento) AND tipo = ? AND ativo = 1`,
        )
        .bind(lista, valor, binario(publicado), tipo),
      d1
        .prepare(
          `${origem} INSERT INTO documentos_eventos (evento_id, tipo, titulo, arquivo_url, ordem, publicado, ativo)
        SELECT evento.id, ?, lista.titulo, lista.url, lista.ordem, ?, 1 FROM evento CROSS JOIN lista
        WHERE NOT EXISTS (SELECT 1 FROM documentos_eventos d
        WHERE d.evento_id = evento.id AND d.tipo = ? AND d.ativo = 1 AND ${endereco} = lista.url)`,
        )
        .bind(lista, valor, tipo, binario(publicado), tipo),
    );
  }
  return comandos;
}

// ---------------------------------------------------------------------------
// formatação explícita dos dtos básicos

function formatarEvento(
  linha: Linha,
  anexos: Array<DocumentoPublico | DocumentoAdministrativo>,
  todos: boolean,
) {
  const documentos = anexos.filter((item) => item.tipo !== "imagem");
  const imagens = anexos.filter((item) => item.tipo === "imagem");
  const publico: EventoInternoPublico = {
    id: numero(linha.id),
    slug: string(linha.slug),
    titulo: string(linha.titulo),
    subtitulo: string(linha.subtitulo),
    descricaoCurta: string(linha.descricao_curta),
    descricao: string(linha.descricao),
    categoria: string(linha.categoria),
    imagemCapaUrl: string(linha.imagem_capa_url),
    dataInicial: string(linha.data_inicial),
    dataFinal: string(linha.data_final),
    horarioInicial: string(linha.horario_inicial),
    horarioFinal: string(linha.horario_final),
    diaTodo: bool(linha.dia_todo),
    horario: bool(linha.dia_todo)
      ? "Dia todo"
      : combinarHorario(string(linha.horario_inicial), string(linha.horario_final)),
    local: string(linha.local),
    turno: string(linha.turno),
    publicoDestinado: string(linha.publico_destinado),
    organizacao: string(linha.organizacao),
    programacao: string(linha.programacao),
    orientacoes: string(linha.orientacoes),
    linkExterno: string(linha.link_externo),
    observacoesPublicas: string(linha.observacoes_publicas),
    situacao: linha.situacao as EventoInternoPublico["situacao"],
    arquivado: Boolean(linha.arquivado_em),
    documentos: documentos as DocumentoPublico[],
    imagens: imagens as DocumentoPublico[],
    atualizadoEm: string(linha.atualizado_em),
  };
  if (!todos) return publico;
  return {
    ...publico,
    versao: numero(linha.versao),
    areaResponsavel: string(linha.area_responsavel) || "geral",
    observacoesInternas: string(linha.observacoes_internas),
    jaPublicado: bool(linha.ja_publicado) || bool(linha.publicado),
    publicado: bool(linha.publicado),
    ativo: bool(linha.ativo),
    arquivadoEm: nuloString(linha.arquivado_em),
    criadoEm: string(linha.criado_em),
  } satisfies EventoInternoAdministrativo;
}

const sqlInserirEvento = `INSERT INTO eventos_internos (
  slug, titulo, subtitulo, descricao_curta, descricao, categoria, imagem_capa_url,
  data_inicial, data_final, horario_inicial, horario_final, local, turno, publico_destinado,
  organizacao, programacao, orientacoes, link_externo, observacoes_publicas, observacoes_internas,
  situacao, publicado, ativo, dia_todo, area_responsavel
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
const sqlAtualizarEvento = `UPDATE eventos_internos SET
  slug = ?, titulo = ?, subtitulo = ?, descricao_curta = ?, descricao = ?, categoria = ?, imagem_capa_url = ?,
  data_inicial = ?, data_final = ?, horario_inicial = ?, horario_final = ?, local = ?, turno = ?, publico_destinado = ?,
  organizacao = ?, programacao = ?, orientacoes = ?, link_externo = ?, observacoes_publicas = ?, observacoes_internas = ?,
  situacao = ?, publicado = ?, ativo = ?, dia_todo = ?, area_responsavel = ?,
  atualizado_em = CURRENT_TIMESTAMP, ${versaoConferida}`;

function valoresEvento(dados: ReturnType<typeof validarEventoInterno>) {
  return [
    dados.slug,
    dados.titulo,
    dados.subtitulo,
    dados.descricaoCurta,
    dados.descricao,
    dados.categoria,
    dados.imagemCapaUrl,
    dados.dataInicial,
    dados.dataFinal,
    dados.horarioInicial,
    dados.horarioFinal,
    dados.local,
    dados.turno,
    dados.publicoDestinado,
    dados.organizacao,
    dados.programacao,
    dados.orientacoes,
    dados.linkExterno,
    dados.observacoesPublicas,
    dados.observacoesInternas,
    dados.situacao,
    binario(dados.publicado),
    binario(dados.ativo),
    binario(dados.diaTodo),
  ];
}

const sqlInserirDocumentoEvento = `INSERT INTO documentos_eventos (
  evento_id, titulo, tipo, descricao, arquivo_chave, arquivo_url, link_externo, data, ordem, publicado, ativo
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

function tituloDoArquivo(url: string, tipo: string) {
  try {
    const caminho = url.startsWith("/")
      ? new URL(url, "https://portal.local").pathname
      : new URL(url).pathname;
    const nome = decodeURIComponent(caminho.split("/").filter(Boolean).at(-1) ?? "")
      .replace(/[-_]+/g, " ")
      .trim();
    return nome.slice(0, 180) || (tipo === "imagem" ? "Imagem" : "Documento");
  } catch {
    return tipo === "imagem" ? "Imagem" : "Documento";
  }
}
