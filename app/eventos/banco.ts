import { anoDoPortal, dataDoPortal } from "../conteudo/periodos";

// confere as turmas publicadas usando a mesma regra do mapa
import {
  condicaoRepresentanteAnterior,
  condicaoRepresentantePublicado,
  condicaoTurmaAnterior,
  condicaoTurmaPublicada,
} from "../mapa/turmas-publicadas";
import { condicaoMandatoVigente } from "./mandato";
import { nomePublico } from "./modelo-publico";
import { getD1 } from "../../db";
import { marcarRetirados } from "../arquivos/publicacao";
import { contemTexto } from "../lib/busca";
import { lerMembrosGecep, prepararMembrosGecep } from "./membros-gecep";
import { combinarHorario, normalizarTextoBusca, normalizarTurma } from "./normalizacao";
import { planejarChaveMataMata, quantidadeParesProximos, validarLigacaoPartida } from "./chave";
import { anoEscolarTurma, placarObrigatorio, tipoDaVitoria } from "./interclasse-utilitarios";
import { situacoesPresenca } from "./tipos";
import type {
  AtualizacaoCampeonato,
  AtualizacaoCampeonatoAdministrativa,
  CampeonatoAdministrativo,
  CampeonatoPublico,
  CentralEventos,
  ContatoRepresentante,
  DetalheCampeonato,
  DetalheReuniao,
  DocumentoAdministrativo,
  DocumentoPublico,
  EventoInternoAdministrativo,
  EventoInternoPublico,
  FaseCampeonato,
  ImpactoResultado,
  ItemReuniaoAdministrativo,
  ItemReuniaoPublico,
  ListaPaginada,
  OpcaoVotacaoPublica,
  PartidaAdministrativa,
  PartidaPublica,
  ParticipanteCampeonato,
  PresencaAdministrativa,
  PresencaPublica,
  RepresentanteAdministrativo,
  RepresentanteAnterior,
  RepresentantePublico,
  ReuniaoAdministrativa,
  ReuniaoPublica,
  SituacaoPresenca,
  VotacaoPublica,
} from "./tipos";
import {
  ErroEventos,
  booleano,
  conferirResultado,
  idPositivo,
  limiteValido,
  objetoRecebido,
  paginaValida,
  texto,
  textoFiltro,
  validarAtualizacaoCampeonato,
  validarCampeonato,
  validarDatasMandato,
  validarDocumento,
  validarEventoInterno,
  validarFase,
  validarItemReuniao,
  validarOpcaoVotacao,
  validarPartida,
  validarParticipante,
  validarPresenca,
  validarRepresentante,
  validarReuniao,
  validarSelecaoPresencas,
  validarVotacao,
} from "./validacao";

type Linha = Record<string, unknown>;
type Filtros = { sql: string[]; valores: unknown[] };
// a página e o total ficam separados para a central aproveitar só a lista
type ConsultaDaLista = Record<"lista" | "total", ReturnType<ReturnType<typeof getD1>["prepare"]>> & {
  pagina: number;
  limite: number;
};

// retirar do portal guarda o registro e publicar de novo reabre o mesmo cadastro
export function visibilidadeAoSalvar(
  existente: {
    ativo: boolean;
    publicado: boolean;
    jaPublicado?: boolean;
    arquivadoEm: string | null;
  },
  recebido: Record<string, unknown>,
) {
  const pediuArquivo = booleano(recebido.arquivado, false);
  const pedido = booleano(recebido.publicado, existente.publicado);
  const ativo = booleano(recebido.ativo, pedido || existente.ativo);
  const publicado = pedido && ativo && !pediuArquivo;
  const arquivar =
    pediuArquivo || (!publicado && Boolean(existente.jaPublicado || existente.arquivadoEm));
  return { publicado, ativo: ativo && !arquivar, arquivar };
}

const dataDoArquivo = `arquivado_em = CASE WHEN ? THEN COALESCE(arquivado_em, CURRENT_TIMESTAMP)
  WHEN ? THEN NULL WHEN ja_publicado = 1 THEN COALESCE(arquivado_em, CURRENT_TIMESTAMP) ELSE arquivado_em END`;

// ---------------------------------------------------------------------------
// edições simultâneas

export type Edicao = { versao?: unknown; original?: unknown };

// uma versão diferente deixa a coluna nula e o banco desfaz o lote inteiro
const versaoConferida = "versao = CASE WHEN versao = ? THEN versao + 1 END";

const versaoMudou = (erro: unknown) =>
  erro instanceof Error &&
  /NOT NULL constraint failed: (partidas|eventos_internos|reunioes)\.versao\b/i.test(erro.message);

const conflitoDeVersao = (
  mensagem = "Este registro foi alterado em outra aba ou por outra pessoa. Nada foi salvo.",
) => new ErroEventos(mensagem, 409, { conflito: true });

// lê tudo de novo quando outra gravação termina no meio desta
async function comVersaoAtual<T>(salvar: (inicio: Estados) => Promise<T>): Promise<T> {
  const inicio: Estados = new Map();
  for (let tentativa = 1; tentativa <= 4; tentativa += 1) {
    try {
      return await salvar(inicio);
    } catch (erro) {
      if (!versaoMudou(erro)) throw erro;
    }
  }
  throw conflitoDeVersao();
}

// guarda o que estava arquivado quando o pedido começou
type Estados = Map<string, unknown>;

const campeonatoAberto = "(c.ativo = 1 AND c.arquivado_em IS NULL)";
const consultasDoEstado = {
  campeonato: `SELECT ${campeonatoAberto} AS estado FROM campeonatos c WHERE c.id = ?`,
  // junta as fases e os jogos em uso para notar quando algum entra ou sai
  chave: `SELECT ${campeonatoAberto} || ':' || COALESCE((SELECT group_concat(f.id) FROM fases_campeonato f
      WHERE f.campeonato_id = c.id AND f.ativo = 1), '') || ':' || COALESCE((SELECT group_concat(p.id)
      FROM partidas p WHERE p.campeonato_id = c.id AND p.ativo = 1), '') AS estado
    FROM campeonatos c WHERE c.id = ?`,
  fase: `SELECT f.ativo || ${campeonatoAberto} AS estado FROM fases_campeonato f
    INNER JOIN campeonatos c ON c.id = f.campeonato_id WHERE f.id = ?`,
  jogo: `SELECT p.ativo || f.ativo || ${campeonatoAberto} AS estado FROM partidas p
    INNER JOIN fases_campeonato f ON f.id = p.fase_id
    INNER JOIN campeonatos c ON c.id = p.campeonato_id WHERE p.id = ?`,
  turma: `SELECT t.ativo || ${campeonatoAberto} AS estado FROM participantes_campeonato t
    INNER JOIN campeonatos c ON c.id = t.campeonato_id WHERE t.id = ?`,
  evento:
    "SELECT (ativo = 1 AND arquivado_em IS NULL) AS estado FROM eventos_internos WHERE id = ?",
  reuniao: "SELECT (ativo = 1 AND arquivado_em IS NULL) AS estado FROM reunioes WHERE id = ?",
};

// devolve o comando que desfaz o lote se o registro sumir ou for arquivado antes dele
async function fixarEstado(alvo: keyof typeof consultasDoEstado, id: number, inicio: Estados) {
  const d1 = getD1();
  const consulta = consultasDoEstado[alvo];
  const linha = await d1.prepare(consulta).bind(id).first<Linha>();
  const estado = linha?.estado ?? null;
  const chave = `${alvo}-${id}`;
  if (!inicio.has(chave)) inicio.set(chave, estado);
  else if (estado !== null && estado !== inicio.get(chave))
    throw conflitoDeVersao(
      alvo === "chave"
        ? "Outra pessoa mudou esta chave durante o envio: algo foi arquivado, reaberto ou criado. Nada foi salvo."
        : "Este registro foi arquivado ou reaberto por outra pessoa durante o envio. Nada foi salvo.",
    );
  // a versão nula não é aceita, então a linha só tenta entrar para interromper o lote
  return d1
    .prepare(
      `INSERT INTO partidas (campeonato_id, fase_id, versao)
    SELECT 0, 0, NULL WHERE (${consulta}) IS NOT ?`,
    )
    .bind(id, estado);
}

// confere também a fase e o jogo seguinte escolhidos
async function fixarDestinos(dados: ReturnType<typeof validarPartida>, inicio: Estados) {
  const fase = await fixarEstado("fase", dados.faseId, inicio);
  return dados.proximaPartidaId
    ? [fase, await fixarEstado("jogo", dados.proximaPartidaId, inicio)]
    : [fase];
}

const camposDoResultado = ["situacao", "placarA", "placarB", "vencedorId", "formaVitoria"];
// o avanço de turma e a publicação da chave mudam estes campos sozinhos
const camposAutomaticos = ["participanteAId", "participanteBId", "publicado"];
const camposDeControle = new Set([
  "id",
  "versao",
  "jaPublicado",
  "arquivadoEm",
  "criadoEm",
  "atualizadoEm",
  "horario",
  "quantidadeParticipantes",
  "campeonatoId",
  "campeonatoSlug",
  "campeonatoNome",
  "faseNome",
  "participanteANome",
  "participanteBNome",
  "vencedorNome",
]);

// deixa nulos, números e listas no formato usado pelos formulários
function comparavel(valor: unknown): string {
  if (Array.isArray(valor)) return JSON.stringify(valor.map(comparavel));
  if (valor && typeof valor === "object") {
    const item = valor as Record<string, unknown>;
    return item.membroId === undefined
      ? string(item.arquivoUrl || item.linkExterno || item.url)
      : [item.membroId, item.cargoChave, item.vaga].map(string).join("|");
  }
  return string(valor).trim();
}

// recusa uma edição antiga só quando ela disputa os mesmos dados
function conferirEdicao(
  existente: PartidaAdministrativa | EventoInternoAdministrativo | ReuniaoAdministrativa,
  recebido: Record<string, unknown>,
  edicao?: Edicao,
) {
  if (!edicao) return recebido;
  if (edicao.versao === undefined || edicao.versao === null)
    throw conflitoDeVersao(
      "Esta página foi aberta antes de uma atualização do portal. Copie o que digitou, recarregue a página e tente de novo.",
    );
  if (Number(edicao.versao) === existente.versao) return recebido;
  if (!edicao.original || typeof edicao.original !== "object") throw conflitoDeVersao();
  const atual = existente as unknown as Record<string, unknown>;
  const original = edicao.original as Record<string, unknown>;
  const mudou = (campo: string) => comparavel(atual[campo]) !== comparavel(original[campo]);
  const editou = (campo: string) =>
    Object.hasOwn(recebido, campo) && comparavel(recebido[campo]) !== comparavel(original[campo]);
  const partida = Object.hasOwn(atual, "participanteAId");
  const aceito = { ...recebido };
  for (const campo of Object.keys(recebido)) {
    if (
      !Object.hasOwn(atual, campo) ||
      (camposDeControle.has(campo) && !(partida && campo === "horario")) ||
      !mudou(campo) ||
      comparavel(atual[campo]) === comparavel(recebido[campo])
    )
      continue;
    if (!partida || !camposAutomaticos.includes(campo) || editou(campo)) throw conflitoDeVersao();
    delete aceito[campo];
  }
  // um resultado digitado para outro confronto não vale para as turmas atuais
  if (
    partida &&
    (mudou("participanteAId") || mudou("participanteBId")) &&
    camposDoResultado.some(editou)
  )
    throw conflitoDeVersao();
  return aceito;
}

// ---------------------------------------------------------------------------
// eventos internos

function consultarEventos(parametros: URLSearchParams, todos = false): ConsultaDaLista {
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

async function montarEventos(linhas: Linha[], todos: boolean) {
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
const proximosEventos = (limite: number) =>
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

// a rota decide a área pelo cargo de quem salva
type EscolherArea = (anterior?: string) => string;
const manterArea: EscolherArea = (anterior = "geral") => anterior;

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
  const dados = validarEventoInterno({ ...existente, ...recebido, ...estado }, existente.slug);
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
  const dados = validarDocumento({ ...formatarDocumento(existente, true), ...(valor as object) });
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

export async function obterDocumentoParaSincronizacao(
  origem: "evento" | "campeonato" | "reuniao",
  idRecebido: unknown,
) {
  const id = idPositivo(idRecebido, "documento");
  const tabela = {
    evento: "documentos_eventos",
    campeonato: "documentos_campeonato",
    reuniao: "documentos_reuniao",
  }[origem];
  const linha = await getD1()
    .prepare(`SELECT * FROM ${tabela} WHERE id = ?`)
    .bind(id)
    .first<Linha>();
  if (!linha) throw new ErroEventos("Documento não encontrado.", 404);
  return formatarDocumento(linha, true) as DocumentoAdministrativo;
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
// representantes

export async function listarRepresentantes(
  parametros: URLSearchParams,
  todos = false,
): Promise<
  ListaPaginada<RepresentantePublico | RepresentanteAnterior | RepresentanteAdministrativo>
> {
  const { pagina, limite, offset } = paginacao(parametros, 500);
  const filtros: Filtros = { sql: [], valores: [] };
  const ano = parametros.get("ano") || "";
  // sem um ano válido a consulta pública não encontra nada
  const anoValido = !ano || /^(19|20|21)\d{2}$/.test(ano);
  const anterior = !todos && Boolean(ano) && anoValido && Number(ano) < anoDoPortal();
  if (!todos)
    filtros.sql.push(
      ...(anoValido ? [] : ["1 = 0"]),
      anterior ? condicaoRepresentanteAnterior() : condicaoRepresentantePublicado(),
    );
  const busca = normalizarTextoBusca(textoFiltro(parametros.get("busca"), 120));
  if (busca && todos)
    adicionarBusca(filtros, ["r.nome_normalizado", "r.turma_normalizada"], busca);
  const turma = normalizarTurma(parametros.get("turma"));
  if (turma) adicionarBusca(filtros, ["r.turma_normalizada"], turma);
  if (parametros.has("turmaId"))
    adicionarIgual(filtros, "r.turma_atividade_id", idPositivo(parametros.get("turmaId"), "turma"));
  adicionarIgualSePresente(filtros, "r.turno", parametros.get("turno"), 20);
  adicionarIgualSePresente(
    filtros,
    "r.nivel_ensino",
    parametros.get("nivel") ?? parametros.get("nivelEnsino"),
    120,
  );
  adicionarIgualSePresente(filtros, "r.serie", parametros.get("serie"), 80);
  adicionarIgualSePresente(filtros, "r.funcao", parametros.get("funcao"), 40);
  if (ano) adicionarIgualSePresente(filtros, "CAST(r.ano AS TEXT)", ano, 4);
  if (parametros.get("arquivado") === "1") filtros.sql.push("r.arquivado_em IS NOT NULL");
  const where = clausulaWhere(filtros);
  const ordenar = parametros.get("ordenar");
  const direcao = parametros.get("direcao");
  const d1 = getD1();
  // o público procura e ordena pelo nome mostrado, sem confirmar o nome completo
  if (!todos) {
    const { results } = await d1
      .prepare(`SELECT r.* FROM representantes r ${where}`)
      .bind(...filtros.valores)
      .all<Linha>();
    const encontrados = results.filter(
      (linha) =>
        !busca ||
        string(linha.turma_normalizada).includes(busca) ||
        normalizarTextoBusca(nomeDoMandato(linha)).includes(busca),
    );
    const colunas =
      ordenar === "nome"
        ? ["", "turma_normalizada", "ordem"]
        : ordenar === "turno"
          ? ["turno", "turma_normalizada", "ordem", ""]
          : ["turma_normalizada", "funcao", "ordem", ""];
    return listaPaginada(
      ordenarPeloNomeMostrado(encontrados, colunas, nomeDoMandato, direcao === "desc")
        .slice(offset, offset + limite)
        .map((linha) =>
          anterior ? formatarRepresentanteAnterior(linha) : formatarRepresentante(linha, false),
        ),
      pagina,
      limite,
      encontrados.length,
    );
  }
  const ordem = ordemRepresentantes(ordenar, direcao);
  const [linhas, contagem] = await d1.batch([
    d1
      .prepare(`SELECT r.* FROM representantes r ${where} ORDER BY ${ordem} LIMIT ? OFFSET ?`)
      .bind(...filtros.valores, limite, offset),
    d1.prepare(`SELECT COUNT(*) AS total FROM representantes r ${where}`).bind(...filtros.valores),
  ]);
  return listaPaginada(
    (linhas.results as Linha[]).map((linha) => formatarRepresentante(linha, todos)),
    pagina,
    limite,
    totalDaContagem(contagem.results),
  );
}

export async function obterRepresentante(idRecebido: unknown, todos = false) {
  const id = idPositivo(idRecebido, "representante");
  const filtro = todos ? "" : `AND ${condicaoRepresentantePublicado("representantes")}`;
  const linha = await getD1()
    .prepare(`SELECT * FROM representantes WHERE id = ? ${filtro}`)
    .bind(id)
    .first<Linha>();
  if (!linha) throw new ErroEventos("Representante não encontrado.", 404);
  return formatarRepresentante(linha, todos, true);
}

export async function criarRepresentante(valor: unknown) {
  const dados = await validarTurmaDoRepresentante(validarRepresentante(valor));
  // um mandato que já terminou entra direto no histórico mesmo no meio do dia
  const hoje = dataDoPortal();
  const encerrado = Boolean(dados.ativo && dados.fimMandato && dados.fimMandato < hoje);
  if (!dados.inicioMandato && (!dados.fimMandato || dados.fimMandato >= hoje))
    dados.inicioMandato = hoje;
  const registro = encerrado ? { ...dados, ativo: false, publicado: false } : dados;
  const linha = await getD1()
    .prepare(`${sqlInserirRepresentante} RETURNING *`)
    .bind(
      ...valoresRepresentante(registro),
      binario(dados.publicado),
      binario(encerrado),
      ...valoresVagaRepresentante(dados),
    )
    .first<Linha>();
  if (!linha) throw erroVagaRepresentante();
  return formatarRepresentante(linha, true);
}

export async function atualizarRepresentante(idRecebido: unknown, valor: unknown) {
  const id = idPositivo(idRecebido, "representante");
  const existente = (await obterRepresentante(id, true)) as RepresentanteAdministrativo;
  const recebido = objetoRecebido(valor);
  exigirAnoDoMandato(existente);
  // conserva a identidade e a vaga associadas ao registro original
  for (const campo of [
    "ano",
    "nome",
    "turmaAtividadeId",
    "turma",
    "turno",
    "nivelEnsino",
    "serie",
    "funcao",
  ] as const) {
    if (
      Object.hasOwn(recebido, campo) &&
      String(recebido[campo] ?? "") !== String(existente[campo] ?? "")
    ) {
      throw new ErroEventos(
        "A identificação, a turma e a função ficam vinculadas ao mandato original.",
      );
    }
  }
  if (
    existente.ativo &&
    ["inicioMandato", "fimMandato"].some(
      (campo) =>
        Object.hasOwn(recebido, campo) &&
        recebido[campo] !== existente[campo as "inicioMandato" | "fimMandato"],
    )
  ) {
    throw new ErroEventos(
      "Use a ação de destituição para registrar as datas de encerramento deste mandato.",
    );
  }
  if (existente.destituidoEm && booleano(recebido.ativo, false)) {
    throw new ErroEventos(
      "Este mandato foi encerrado. Cadastre um novo representante para preencher a vaga.",
      409,
    );
  }
  const arquivar = booleano(recebido.arquivado, false);
  const reativando =
    !arquivar && Boolean(existente.arquivadoEm) && booleano(recebido.ativo, existente.ativo);
  if (reativando && existente.fimMandato && existente.fimMandato < dataDoPortal())
    throw new ErroEventos("O período deste mandato já terminou.", 409);
  const combinado = { ...existente, ...recebido, ...(arquivar ? { ativo: false } : {}) };
  const validado = validarRepresentante(combinado);
  if (existente.destituidoEm) validarDatasMandato(combinado, true);
  const historico = !validado.ativo && !existente.ativo;
  const dados = historico
    ? { ...validado, ano: existente.ano }
    : await validarTurmaDoRepresentante(validado);
  const linha = await getD1()
    .prepare(
      `${sqlAtualizarRepresentante},
      arquivado_em = CASE WHEN ? = 0 THEN COALESCE(arquivado_em, CURRENT_TIMESTAMP) WHEN ? = 1 THEN NULL ELSE arquivado_em END,
      visivel_no_historico = CASE WHEN ativo = 1 OR ? = 1 THEN 0 ELSE visivel_no_historico END
    WHERE id = ? AND ano = ? AND ativo = ? AND arquivado_em IS ? AND destituido_em IS ?
      AND ${condicaoVagaRepresentante} RETURNING *`,
    )
    .bind(
      ...valoresRepresentante(dados),
      binario(dados.ativo),
      binario(reativando),
      // arquivar ou reabrir à mão tira o mandato da consulta por ano
      binario(dados.ativo || arquivar),
      id,
      anoDoPortal(),
      binario(existente.ativo),
      existente.arquivadoEm,
      existente.destituidoEm,
      ...valoresVagaRepresentante(dados, id),
    )
    .first<Linha>();
  if (!linha) throw erroVagaRepresentante();
  return formatarRepresentante(linha, true);
}

// encerra o mandato em uma única gravação sem alterar as presenças das reuniões
export async function destituirRepresentante(idRecebido: unknown, valor: unknown) {
  const id = idPositivo(idRecebido, "representante");
  const existente = (await obterRepresentante(id, true)) as RepresentanteAdministrativo;
  exigirAnoDoMandato(existente);
  if (!existente.ativo) throw new ErroEventos("Este mandato já está encerrado ou arquivado.", 409);
  const { inicioMandato, fimMandato } = validarDatasMandato(objetoRecebido(valor), true);
  const linha = await getD1()
    .prepare(
      `UPDATE representantes
    SET inicio_mandato = ?, fim_mandato = ?, ativo = 0, publicado = 0, visivel_no_historico = 0,
      destituido_em = CURRENT_TIMESTAMP, arquivado_em = CURRENT_TIMESTAMP, atualizado_em = CURRENT_TIMESTAMP
    WHERE id = ? AND ano = ? AND ativo = 1 AND destituido_em IS NULL RETURNING *`,
    )
    .bind(inicioMandato, fimMandato, id, anoDoPortal())
    .first<Linha>();
  if (!linha)
    throw new ErroEventos("O mandato mudou. Recarregue a lista e confira o registro.", 409);
  return formatarRepresentante(linha, true);
}

function exigirAnoDoMandato(item: RepresentanteAdministrativo) {
  if (item.ano !== anoDoPortal())
    throw new ErroEventos("Este mandato faz parte do histórico de outro ano.", 409);
}

export async function arquivarRepresentante(idRecebido: unknown) {
  const id = idPositivo(idRecebido, "representante");
  exigirAnoDoMandato((await obterRepresentante(id, true)) as RepresentanteAdministrativo);
  await getD1()
    .prepare(
      `UPDATE representantes SET ativo = 0, publicado = 0, visivel_no_historico = 0,
    arquivado_em = COALESCE(arquivado_em, CURRENT_TIMESTAMP), atualizado_em = CURRENT_TIMESTAMP WHERE id = ? AND ano = ?`,
    )
    .bind(id, anoDoPortal())
    .run();
  return { arquivado: true, id };
}

// retira ou devolve um mandato antigo sem apagar nem alterar o registro
export async function alterarConsultaRepresentante(idRecebido: unknown, visivel: unknown) {
  const id = idPositivo(idRecebido, "representante");
  if (typeof visivel !== "boolean")
    throw new ErroEventos("Informe se o registro deve aparecer na consulta pública.");
  const item = (await obterRepresentante(id, true)) as RepresentanteAdministrativo;
  if (item.ano >= anoDoPortal())
    throw new ErroEventos("Esta opção vale só para os anos encerrados.", 409);
  if (visivel && (!item.jaPublicado || item.destituidoEm))
    throw new ErroEventos("Este mandato não pode entrar na consulta pública.", 409);
  const linha = await getD1()
    .prepare(
      `UPDATE representantes SET visivel_no_historico = ? WHERE id = ? AND (? = 0 OR EXISTS (
        SELECT 1 FROM turmas_atividades t WHERE t.id = turma_atividade_id
          AND t.ano = representantes.ano AND ${condicaoTurmaAnterior()})) RETURNING *`,
    )
    .bind(binario(visivel), id, binario(visivel))
    .first<Linha>();
  if (!linha)
    throw new ErroEventos("Devolva primeiro a turma deste mandato à consulta pública.", 409);
  return formatarRepresentante(linha, true);
}

export async function excluirRascunhoRepresentante(idRecebido: unknown) {
  const id = await exigirRascunhoExcluivel(
    "representantes",
    idRecebido,
    "Representante não encontrado.",
  );
  exigirAnoDoMandato((await obterRepresentante(id, true)) as RepresentanteAdministrativo);
  const d1 = getD1();
  await d1.batch([
    d1
      .prepare("UPDATE presencas_reuniao SET representante_id = NULL WHERE representante_id = ?")
      .bind(id),
    d1.prepare("DELETE FROM representantes WHERE id = ?").bind(id),
  ]);
  return { excluido: true, id };
}

export async function diagnosticoRepresentantes() {
  const d1 = getD1();
  const [duplicacoes, turmasSemRepresentante] = await d1.batch([
    d1.prepare(`SELECT turma, turno, funcao, COUNT(*) AS quantidade
      FROM representantes r WHERE ativo = 1 AND arquivado_em IS NULL AND ${condicaoMandatoVigente()}
      GROUP BY turma_normalizada, turno, funcao HAVING COUNT(*) > 1
      ORDER BY turma, turno, funcao`),
    d1.prepare(`SELECT t.id, t.nome, t.serie, t.turma, t.turno
      FROM turmas_atividades t
      WHERE t.ativo = 1 AND t.tipo = 'aula_regular'
        AND NOT EXISTS (
          SELECT 1 FROM representantes r
          WHERE r.turma_atividade_id = t.id AND r.ativo = 1 AND r.arquivado_em IS NULL AND ${condicaoMandatoVigente()}
        )
      ORDER BY t.ordem, t.nome COLLATE NOCASE`),
  ]);
  return {
    duplicacoes: duplicacoes.results,
    turmasSemRepresentante: turmasSemRepresentante.results,
  };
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

function formatarDocumento(
  linha: Linha,
  todos: boolean,
): DocumentoPublico | DocumentoAdministrativo {
  const publico: DocumentoPublico = {
    id: numero(linha.id),
    titulo: string(linha.titulo),
    tipo: string(linha.tipo),
    descricao: string(linha.descricao),
    arquivoUrl: string(linha.arquivo_url),
    linkExterno: string(linha.link_externo),
    data: string(linha.data),
    ordem: numero(linha.ordem),
    atualizadoEm: string(linha.atualizado_em),
  };
  if (!todos) return publico;
  return {
    ...publico,
    arquivoChave: string(linha.arquivo_chave),
    jaPublicado: bool(linha.ja_publicado),
    publicado: bool(linha.publicado),
    ativo: bool(linha.ativo),
    criadoEm: string(linha.criado_em),
  };
}

function nomeDoMandato(linha: Linha) {
  return nomePublico(string(linha.nome), string(linha.nome_exibicao));
}

// o nome guardado só aparece inteiro quando era o de exibição do mandato
function nomeDaPresenca(linha: Linha) {
  const guardado = string(linha.nome_snapshot);
  return nomePublico(string(linha.nome_do_mandato) || guardado, guardado);
}

// a coluna vazia marca o lugar do nome e o empate fica com o id
function ordenarPeloNomeMostrado(
  linhas: Linha[],
  colunas: string[],
  nomeMostrado: (linha: Linha) => string,
  decrescente = false,
) {
  return [...linhas].sort((a, b) => {
    for (const coluna of colunas) {
      const [antes, depois] = coluna ? [a[coluna], b[coluna]] : [nomeMostrado(a), nomeMostrado(b)];
      const diferenca =
        typeof antes === "number"
          ? antes - numero(depois)
          : string(antes).localeCompare(string(depois), "pt-BR");
      if (diferenca) return decrescente ? -diferenca : diferenca;
    }
    return numero(a.id) - numero(b.id);
  });
}

function formatarRepresentanteAnterior(linha: Linha): RepresentanteAnterior {
  const { ano, nomeExibicao, nivelEnsino, serie, turma, turno, funcao, inicioMandato, fimMandato } =
    formatarRepresentante(linha, false);
  return {
    ano,
    nomeExibicao,
    nivelEnsino,
    serie,
    turma,
    turno,
    funcao,
    inicioMandato,
    fimMandato,
  };
}

function formatarRepresentante(linha: Linha, todos: boolean, detalhe = false) {
  const publico: RepresentantePublico = {
    ano: numero(linha.ano),
    id: numero(linha.id),
    nomeExibicao: todos ? string(linha.nome_exibicao) : nomeDoMandato(linha),
    nivelEnsino: string(linha.nivel_ensino),
    serie: string(linha.serie),
    turma: string(linha.turma),
    turno: linha.turno as RepresentantePublico["turno"],
    funcao: linha.funcao as RepresentantePublico["funcao"],
    inicioMandato: string(linha.inicio_mandato),
    fimMandato: string(linha.fim_mandato),
    ordem: numero(linha.ordem),
    observacaoPublica: string(linha.observacao_publica),
    atualizadoEm: string(linha.atualizado_em),
  };
  if (!todos && !detalhe) return publico;
  let contatos: ContatoRepresentante[] = [];
  try {
    contatos = JSON.parse(string(linha.contatos_json) || "[]") as ContatoRepresentante[];
  } catch {}
  const contatosPublicos = bool(linha.contatos_publicos);
  if (!todos)
    return {
      ...publico,
      contatos: contatosPublicos ? contatos : [],
      mapaUrl: `/mapa-do-colegio?turmaId=${numero(linha.turma_atividade_id)}#resultados-busca-turma`,
    };
  return {
    ...publico,
    nome: string(linha.nome),
    turmaAtividadeId: nuloNumero(linha.turma_atividade_id),
    observacaoInterna: string(linha.observacao_interna),
    contatos,
    contatosPublicos,
    destituidoEm: nuloString(linha.destituido_em),
    ativo: bool(linha.ativo),
    jaPublicado: bool(linha.ja_publicado) || bool(linha.publicado),
    visivelNoHistorico: bool(linha.visivel_no_historico),
    publicado: bool(linha.publicado),
    arquivadoEm: nuloString(linha.arquivado_em),
    criadoEm: string(linha.criado_em),
  } satisfies RepresentanteAdministrativo;
}

// ---------------------------------------------------------------------------
// sql e utilidades compartilhadas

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

type DocumentoValidado = ReturnType<typeof validarDocumento>;

// o arquivo trocado em um anexo já publicado continua guardado
const marcarAnexo = (
  tabela: "documentos_eventos" | "documentos_campeonato" | "documentos_reuniao",
  id: number,
  { arquivoChave, arquivoUrl, linkExterno }: DocumentoValidado,
) =>
  marcarRetirados(tabela, id, [
    arquivoChave && `/api/arquivos/${arquivoChave}`,
    arquivoUrl,
    linkExterno,
  ]);

async function salvarDocumento(
  tabela: "documentos_eventos" | "documentos_reuniao",
  id: number,
  dados: DocumentoValidado,
) {
  const d1 = getD1();
  await d1.batch([
    marcarAnexo(tabela, id, dados),
    d1
      .prepare(
        `UPDATE ${tabela} SET titulo = ?, tipo = ?, descricao = ?, arquivo_chave = ?, arquivo_url = ?,
    link_externo = ?, data = ?, ordem = ?, publicado = ?, ativo = ?, atualizado_em = CURRENT_TIMESTAMP WHERE id = ?`,
      )
      .bind(...valoresDocumento(dados), id),
  ]);
}

function valoresDocumento(dados: ReturnType<typeof validarDocumento>) {
  return [
    dados.titulo,
    dados.tipo,
    dados.descricao,
    dados.arquivoChave,
    dados.arquivoUrl,
    dados.linkExterno,
    dados.data,
    dados.ordem,
    binario(dados.publicado),
    binario(dados.ativo),
  ];
}

// reserva a vaga da turma na gravação para evitar mandatos simultâneos
const condicaoVagaRepresentante = `(? = 0 OR NOT EXISTS (
  SELECT 1 FROM representantes r WHERE r.ano = ? AND r.turma_atividade_id = ? AND r.funcao = ? AND r.id <> ?
    AND r.ativo = 1 AND r.arquivado_em IS NULL
    AND COALESCE(NULLIF(r.inicio_mandato, ''), '0001-01-01') <= COALESCE(NULLIF(?, ''), '9999-12-31')
    AND COALESCE(NULLIF(r.fim_mandato, ''), '9999-12-31') >= COALESCE(NULLIF(?, ''), '0001-01-01')
))`;

function valoresVagaRepresentante(dados: ReturnType<typeof validarRepresentante>, id = -1) {
  return [
    binario(dados.ativo),
    dados.ano,
    dados.turmaAtividadeId,
    dados.funcao,
    id,
    dados.fimMandato,
    dados.inicioMandato,
  ];
}

function erroVagaRepresentante() {
  return new ErroEventos(
    "A vaga já tem um mandato nesse período ou o cadastro mudou. Confira os representantes da turma antes de salvar.",
    409,
  );
}

const sqlInserirRepresentante = `INSERT INTO representantes (
  ano, turma_atividade_id, nome, nome_exibicao, nome_normalizado, nivel_ensino, serie, turma, turma_normalizada,
  turno, funcao, inicio_mandato, fim_mandato, ordem, observacao_publica, observacao_interna, contatos_json, contatos_publicos, ativo, publicado, ja_publicado, arquivado_em
) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CASE WHEN ? THEN CURRENT_TIMESTAMP END WHERE ${condicaoVagaRepresentante}`;
const sqlAtualizarRepresentante = `UPDATE representantes SET
  ano = ?, turma_atividade_id = ?, nome = ?, nome_exibicao = ?, nome_normalizado = ?, nivel_ensino = ?, serie = ?, turma = ?, turma_normalizada = ?,
  turno = ?, funcao = ?, inicio_mandato = ?, fim_mandato = ?, ordem = ?, observacao_publica = ?, observacao_interna = ?,
  contatos_json = ?, contatos_publicos = ?, ativo = ?, publicado = ?, atualizado_em = CURRENT_TIMESTAMP`;

function valoresRepresentante(dados: ReturnType<typeof validarRepresentante>) {
  return [
    dados.ano,
    dados.turmaAtividadeId,
    dados.nome,
    dados.nomeExibicao,
    dados.nomeNormalizado,
    dados.nivelEnsino,
    dados.serie,
    dados.turma,
    dados.turmaNormalizada,
    dados.turno,
    dados.funcao,
    dados.inicioMandato,
    dados.fimMandato,
    dados.ordem,
    dados.observacaoPublica,
    dados.observacaoInterna,
    JSON.stringify(dados.contatos),
    binario(dados.contatosPublicos),
    binario(dados.ativo),
    binario(dados.publicado),
  ];
}

// exige uma turma que esteja disponível agora e guarda seus dados oficiais
async function validarTurmaDoRepresentante(dados: ReturnType<typeof validarRepresentante>) {
  const turma = await getD1()
    .prepare(
      `SELECT t.* FROM turmas_atividades t WHERE ${condicaoTurmaPublicada()}
    AND ${dados.turmaAtividadeId ? "t.id = ?" : "t.nome_normalizado = ? AND t.turno = ?"}`,
    )
    .bind(
      ...(dados.turmaAtividadeId
        ? [dados.turmaAtividadeId]
        : [normalizarTextoBusca(dados.turma), dados.turno]),
    )
    .first<Linha>();
  if (!turma)
    throw new ErroEventos("Escolha uma turma ativa, publicada e válida no cadastro de Salas.");
  return {
    ...dados,
    ano: numero(turma.ano),
    turmaAtividadeId: numero(turma.id),
    turma: string(turma.nome),
    turmaNormalizada: normalizarTurma(string(turma.nome)),
    turno: turma.turno as typeof dados.turno,
    nivelEnsino: string(turma.nivel_ensino) || "medio",
    serie: string(turma.serie) || "Não informado",
  };
}

const turmaInexistente = "A turma relacionada não existe.";

async function validarTurmasRelacionadas(dados: ReturnType<typeof validarParticipante>[]) {
  const ids = dados.flatMap((item) => item.turmaAtividadeId ?? []);
  if (!ids.length) return;
  const linha = await getD1()
    .prepare(
      "SELECT value FROM json_each(?) WHERE value NOT IN (SELECT id FROM turmas_atividades) LIMIT 1",
    )
    .bind(JSON.stringify(ids))
    .first();
  if (linha) throw new ErroEventos(turmaInexistente);
}

function paginacao(parametros: URLSearchParams, maximo = 100) {
  const pagina = paginaValida(parametros);
  const limite = limiteValido(parametros, maximo);
  return { pagina, limite, offset: (pagina - 1) * limite };
}

function listaPaginada<T>(
  itens: T[],
  pagina: number,
  limite: number,
  total: number,
): ListaPaginada<T> {
  return {
    itens,
    paginacao: { pagina, limite, total, totalPaginas: total ? Math.ceil(total / limite) : 0 },
  };
}

// lê a página e o total juntos e completa os itens depois
async function lerLista<T>(
  { pagina, limite, lista, total }: ConsultaDaLista,
  montar: (linhas: Linha[]) => T[] | Promise<T[]>,
) {
  const [linhas, contagem] = await getD1().batch<Linha>([lista, total]);
  return listaPaginada(
    await montar(linhas.results),
    pagina,
    limite,
    totalDaContagem(contagem.results),
  );
}

// a lista de números vai em um só parâmetro, sem limite de quantidade
// o sinal de mais nos outros filtros mantém a procura pelo índice do item
const daPagina = (coluna: string) => `${coluna} IN (SELECT value FROM json_each(?))`;
const idsDaPagina = (linhas: Linha[]) => JSON.stringify(linhas.map((linha) => numero(linha.id)));

function agruparPor(linhas: Linha[], coluna: string) {
  const grupos = new Map<number, Linha[]>();
  for (const linha of linhas) {
    const chave = numero(linha[coluna]);
    const grupo = grupos.get(chave);
    if (grupo) grupo.push(linha);
    else grupos.set(chave, [linha]);
  }
  return grupos;
}

function totalDaContagem(resultados: Linha[]) {
  return numero(resultados[0]?.total);
}

function adicionarIgual(filtros: Filtros, coluna: string, valor: unknown) {
  filtros.sql.push(`${coluna} = ?`);
  filtros.valores.push(valor);
}

function adicionarIgualSePresente(
  filtros: Filtros,
  coluna: string,
  valor: string | null,
  limite: number,
) {
  const recebido = textoFiltro(valor, limite);
  if (recebido) adicionarIgual(filtros, coluna, recebido);
}

// resolve juntos o ano e o arquivo para um filtro não anular o outro
function filtrarPeriodo(
  filtros: Filtros,
  parametros: URLSearchParams,
  todos: boolean,
  { arquivado, inicio, fim = inicio }: { arquivado: string; inicio: string; fim?: string },
) {
  const atual = anoDoPortal();
  const arquivo = textoFiltro(parametros.get("situacao"), 40) === "arquivado";
  if (arquivo) {
    const passou = `${fim} < '${atual}'`;
    filtros.sql.push(todos ? `(${arquivado} IS NOT NULL OR ${passou})` : passou);
  }
  const pedido = parametros.get("ano");
  if (pedido === null) {
    // a consulta pública começa no ano atual e segue pelos próximos
    if (!todos && !arquivo) filtros.sql.push(`${fim} >= '${atual}'`);
    return;
  }
  if (pedido === "seguintes") {
    filtros.sql.push(`${inicio} > '${atual}'`);
    return;
  }
  const ano = pedido === "todos" ? "" : textoFiltro(pedido, 4);
  if (!ano) return;
  filtros.sql.push(`? BETWEEN ${inicio} AND ${fim}`);
  filtros.valores.push(ano);
}

function adicionarBusca(filtros: Filtros, colunas: string[], valor: string) {
  const { sql, valores } = contemTexto(colunas, valor);
  filtros.sql.push(sql);
  filtros.valores.push(...valores);
}

function clausulaWhere(filtros: Filtros) {
  return filtros.sql.length ? `WHERE ${filtros.sql.join(" AND ")}` : "";
}

function normalizarMes(valor: string | null) {
  if (!valor) return "";
  const numero = Number(valor);
  return Number.isInteger(numero) && numero >= 1 && numero <= 12
    ? String(numero).padStart(2, "0")
    : valor;
}

function ordemRepresentantes(valor: string | null, direcaoRecebida: string | null) {
  const direcao = direcaoRecebida === "desc" ? "DESC" : "ASC";
  if (valor === "turno")
    return `r.turno ${direcao}, r.turma_normalizada ${direcao}, r.ordem ${direcao}, r.nome COLLATE NOCASE ${direcao}`;
  if (valor === "nome")
    return `r.nome COLLATE NOCASE ${direcao}, r.turma_normalizada ${direcao}, r.ordem ${direcao}`;
  return `r.turma_normalizada ${direcao}, r.funcao ${direcao}, r.ordem ${direcao}, r.nome COLLATE NOCASE ${direcao}`;
}

async function buscarPorIdOuSlug(
  tabela: "eventos_internos" | "campeonatos" | "reunioes",
  identificador: string | number,
  filtro: string,
) {
  const recebido = String(identificador);
  const id = /^\d+$/.test(recebido) ? Number(recebido) : 0;
  const buscar = (coluna: "id" | "slug", valor: string | number) =>
    getD1()
      .prepare(`SELECT * FROM ${tabela} WHERE ${coluna} = ? AND ${filtro}`)
      .bind(valor)
      .first<Linha>();
  if (typeof identificador === "number") return buscar("id", identificador);
  const linha = id ? await buscar("id", id) : null;
  if (linha || (id && tabela === "campeonatos")) return linha;
  // abre também os endereços antigos formados só por números
  return buscar("slug", recebido);
}

// descobre o número real do registro aberto por número ou endereço
export async function resolverRegistro(recurso: "eventos" | "reunioes", identificador: string) {
  const tabela = recurso === "eventos" ? "eventos_internos" : "reunioes";
  const linha = await buscarPorIdOuSlug(tabela, identificador, "1 = 1");
  return linha ? Number(linha.id) : null;
}

async function exigirExistente(tabela: string, id: number, mensagem: string) {
  const tabelas = new Set([
    "eventos_internos",
    "documentos_eventos",
    "campeonatos",
    "participantes_campeonato",
    "fases_campeonato",
    "partidas",
    "documentos_campeonato",
    "atualizacoes_campeonato",
    "representantes",
    "reunioes",
    "itens_reuniao",
    "votacoes_reuniao",
    "documentos_reuniao",
    "presencas_reuniao",
  ]);
  if (!tabelas.has(tabela)) throw new Error("Tabela fora da lista permitida.");
  const linha = await getD1().prepare(`SELECT id FROM ${tabela} WHERE id = ?`).bind(id).first();
  if (!linha) throw new ErroEventos(mensagem, 404);
}

async function arquivarRegistro(
  tabela: "eventos_internos" | "campeonatos" | "reunioes",
  id: number,
) {
  const versao = tabela === "campeonatos" ? "" : "versao = versao + 1,";
  await getD1()
    .prepare(
      `UPDATE ${tabela} SET ${versao} ativo = 0, publicado = 0, arquivado_em = CURRENT_TIMESTAMP, atualizado_em = CURRENT_TIMESTAMP WHERE id = ?`,
    )
    .bind(id)
    .run();
}

// apaga um anexo privado e mantém os anexos que já foram públicos
export async function excluirRascunhoComplemento(tabela: TabelaComplemento, idRecebido: unknown) {
  const id = idPositivo(idRecebido, "rascunho");
  const d1 = getD1();
  const item = await d1
    .prepare(`SELECT ativo, ja_publicado FROM ${tabela} WHERE id = ?`)
    .bind(id)
    .first<Linha>();
  if (!item) throw new ErroEventos("Registro não encontrado.", 404);
  if (!bool(item.ativo) || bool(item.ja_publicado))
    throw new ErroEventos("Este registro faz parte do histórico e não pode ser excluído.", 409);
  const rascunho = "id = ? AND ativo = 1 AND ja_publicado = 0";
  const comandos =
    tabela === "votacoes_reuniao"
      ? [
          d1
            .prepare(
              `DELETE FROM opcoes_votacao_reuniao WHERE votacao_id IN (SELECT id FROM votacoes_reuniao WHERE ${rascunho})`,
            )
            .bind(id),
        ]
      : tabela === "documentos_eventos"
        ? [
            d1
              .prepare(
                `UPDATE eventos_internos SET versao = versao + 1
            WHERE id = (SELECT evento_id FROM documentos_eventos WHERE ${rascunho})`,
              )
              .bind(id),
          ]
        : [];
  const resultados = await d1.batch([
    ...comandos,
    d1.prepare(`DELETE FROM ${tabela} WHERE ${rascunho} RETURNING id`).bind(id),
  ]);
  if (!resultados.at(-1)?.results.length)
    throw new ErroEventos("O registro mudou. Consulte a lista novamente.", 409);
  return { excluido: true, id };
}

type TabelaComplemento =
  | "documentos_eventos"
  | "documentos_campeonato"
  | "atualizacoes_campeonato"
  | "documentos_reuniao"
  | "itens_reuniao"
  | "votacoes_reuniao"
  | "presencas_reuniao";

async function exigirRascunhoExcluivel(
  tabela: "eventos_internos" | "campeonatos" | "representantes" | "reunioes",
  idRecebido: unknown,
  mensagemNaoEncontrado: string,
) {
  const id = idPositivo(idRecebido, "rascunho");
  const linha = await getD1()
    .prepare(`SELECT id, publicado, ja_publicado, arquivado_em FROM ${tabela} WHERE id = ?`)
    .bind(id)
    .first<Linha>();
  if (!linha) throw new ErroEventos(mensagemNaoEncontrado, 404);
  if (linha.arquivado_em || bool(linha.publicado) || bool(linha.ja_publicado))
    throw new ErroEventos(
      "Somente registros que nunca foram publicados podem ser excluídos. Arquive publicações para ocultá-las do portal.",
      409,
    );
  return id;
}

const posicaoOcupada = "Outra partida já envia seu vencedor para essa posição.";

function converterErroUnico(erro: unknown, mensagem: string): never {
  if (versaoMudou(erro)) throw erro;
  if (erro instanceof Error && /unique constraint/i.test(erro.message))
    throw new ErroEventos(
      erro.message.includes("partidas.proxima_posicao") ? posicaoOcupada : mensagem,
      409,
    );
  throw erro;
}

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

function string(valor: unknown) {
  return valor === null || valor === undefined ? "" : String(valor);
}
function numero(valor: unknown) {
  const resultado = Number(valor);
  return Number.isFinite(resultado) ? resultado : 0;
}
function bool(valor: unknown) {
  return valor === true || Number(valor) === 1;
}
function binario(valor: boolean) {
  return valor ? 1 : 0;
}
function nuloNumero(valor: unknown) {
  return valor === null || valor === undefined ? null : numero(valor);
}
function nuloString(valor: unknown) {
  return valor === null || valor === undefined || valor === "" ? null : String(valor);
}

// ---------------------------------------------------------------------------
// interclasses e chaves

function consultarCampeonatos(parametros: URLSearchParams, todos = false): ConsultaDaLista {
  const { pagina, limite, offset } = paginacao(parametros);
  const filtros: Filtros = { sql: [], valores: [] };
  const situacaoRecebida = textoFiltro(parametros.get("situacao"), 40);
  const situacao = situacaoRecebida === "acontecendo_agora" ? "em_andamento" : situacaoRecebida;
  if (!todos) filtros.sql.push("c.publicado = 1", "c.ativo = 1", "c.arquivado_em IS NULL");
  if (situacao && situacao !== "arquivado")
    adicionarIgual(filtros, "c.situacao", situacao === "agendado" ? "proximo" : situacao);
  filtrarPeriodo(filtros, parametros, todos, {
    arquivado: "c.arquivado_em",
    inicio: "CAST(c.ano AS TEXT)",
  });
  adicionarIgualSePresente(filtros, "c.modalidade", parametros.get("modalidade"), 100);
  adicionarIgualSePresente(filtros, "c.categoria", parametros.get("categoria"), 100);
  adicionarIgualSePresente(filtros, "c.turno", parametros.get("turno"), 20);
  const busca = textoFiltro(parametros.get("busca"), 120);
  if (busca) adicionarBusca(filtros, ["c.nome", "c.edicao", "c.modalidade"], busca);
  const where = clausulaWhere(filtros);
  const d1 = getD1();
  return {
    pagina,
    limite,
    lista: d1
      .prepare(
        `SELECT c.* FROM campeonatos c ${where}
      ORDER BY CASE c.situacao WHEN 'em_andamento' THEN 0 WHEN 'proximo' THEN 1 ELSE 2 END,
        CASE WHEN c.data_inicial = '' THEN 1 ELSE 0 END,
        CASE WHEN c.situacao IN ('proximo', 'em_andamento') THEN c.data_inicial END ASC,
        CASE WHEN c.situacao NOT IN ('proximo', 'em_andamento') THEN c.data_inicial END DESC, c.id DESC
      LIMIT ? OFFSET ?`,
      )
      .bind(...filtros.valores, limite, offset),
    total: d1
      .prepare(`SELECT COUNT(*) AS total FROM campeonatos c ${where}`)
      .bind(...filtros.valores),
  };
}

export async function listarCampeonatos(
  parametros: URLSearchParams,
  todos = false,
): Promise<ListaPaginada<CampeonatoPublico | CampeonatoAdministrativo>> {
  return lerLista(consultarCampeonatos(parametros, todos), (linhas) =>
    montarCampeonatos(linhas, todos),
  );
}

// o detalhe e a lista de partidas mostram os mesmos campeonatos
async function buscarCampeonato(identificador: string | number, todos: boolean) {
  const linha = await buscarPorIdOuSlug(
    "campeonatos",
    identificador,
    todos ? "1 = 1" : "publicado = 1 AND ativo = 1 AND arquivado_em IS NULL",
  );
  if (!linha) throw new ErroEventos("Interclasse não encontrado.", 404);
  return linha;
}

export async function obterCampeonato(
  identificador: string | number,
  todos = false,
): Promise<DetalheCampeonato<CampeonatoPublico | CampeonatoAdministrativo>> {
  const linha = await buscarCampeonato(identificador, todos);
  const campeonatoId = numero(linha.id);
  const [item] = await montarCampeonatos([linha], todos);
  const chaveVisivel = todos || bool(linha.chave_publicada);
  const d1 = getD1();
  const filtroPublicoFase = todos ? "AND ativo = 1" : "AND publicado = 1 AND ativo = 1";
  const filtroPublicoPartida = todos ? "AND p.ativo = 1" : jogoPublico;
  const [
    participantesResultado,
    fasesResultado,
    partidasResultado,
    documentosResultado,
    atualizacoesResultado,
  ] = await d1.batch([
    chaveVisivel
      ? d1
          .prepare(
            "SELECT * FROM participantes_campeonato WHERE campeonato_id = ? AND ativo = 1 ORDER BY posicao_inicial, id",
          )
          .bind(campeonatoId)
      : d1.prepare("SELECT * FROM participantes_campeonato WHERE 0 = 1"),
    chaveVisivel
      ? d1
          .prepare(
            `SELECT * FROM fases_campeonato WHERE campeonato_id = ? ${filtroPublicoFase} ORDER BY ordem, id`,
          )
          .bind(campeonatoId)
      : d1.prepare("SELECT * FROM fases_campeonato WHERE 0 = 1"),
    chaveVisivel
      ? d1
          .prepare(
            `SELECT p.*, f.nome AS fase_nome, c.slug AS campeonato_slug, c.nome AS campeonato_nome
          FROM partidas p INNER JOIN fases_campeonato f ON f.id = p.fase_id
          INNER JOIN campeonatos c ON c.id = p.campeonato_id
          WHERE p.campeonato_id = ? ${filtroPublicoPartida} ${todos ? "" : "AND f.publicado = 1 AND f.ativo = 1"}
          ORDER BY f.ordem, p.ordem, p.id`,
          )
          .bind(campeonatoId)
      : d1.prepare("SELECT * FROM partidas WHERE 0 = 1"),
    d1
      .prepare(
        `SELECT * FROM documentos_campeonato WHERE campeonato_id = ? AND ativo = 1 ${todos ? "" : "AND publicado = 1"} ORDER BY ordem, id`,
      )
      .bind(campeonatoId),
    d1
      .prepare(
        `SELECT * FROM atualizacoes_campeonato WHERE campeonato_id = ? AND ativo = 1 ${todos ? "" : "AND publicado = 1"} ORDER BY data DESC, ordem, id`,
      )
      .bind(campeonatoId),
  ]);
  const participantes = (participantesResultado.results as Linha[]).map((participante) =>
    formatarParticipante(participante, todos),
  );
  const partidas = (partidasResultado.results as Linha[]).map((partida) =>
    formatarPartida(partida, todos),
  );
  const fases = (fasesResultado.results as Linha[]).map((fase) => ({
    ...formatarFase(fase, todos),
    partidas: partidas.filter((partida) => partida.faseId === numero(fase.id)),
  }));
  return {
    item,
    participantes,
    fases,
    partidas,
    documentos: (documentosResultado.results as Linha[]).map((documento) =>
      formatarDocumento(documento, todos),
    ),
    atualizacoes: (atualizacoesResultado.results as Linha[]).map((atualizacao) =>
      formatarAtualizacao(atualizacao, todos),
    ),
  };
}

export async function criarCampeonato(valor: unknown) {
  const dados = validarCampeonato(valor);
  const recebidos = (valor as Record<string, unknown>).participantes;
  const participantes =
    Array.isArray(recebidos) && recebidos.length ? validarLoteParticipantes(recebidos) : [];
  if (!dados.slug) throw new ErroEventos("Não foi possível criar o endereço do campeonato.");
  await validarTurmasRelacionadas(participantes);
  const d1 = getD1();
  // o endereço é único e liga as turmas ao campeonato dentro do mesmo lote
  const [criado] = await d1
    .batch<Linha>([
      d1.prepare(`${sqlInserirCampeonato} RETURNING id`).bind(...valoresCampeonato(dados)),
      ...participantes.map((item) =>
        d1.prepare(sqlInserirParticipante("slug")).bind(...valoresParticipante(item), dados.slug),
      ),
    ])
    .catch((erro) => recusarTurmas(erro, "Já existe um campeonato com esse endereço."));
  return (await obterCampeonato(numero(criado.results[0].id), true)).item;
}

function validarLoteParticipantes(valores: unknown[]) {
  if (!valores.length || valores.length > limiteDeTurmas)
    throw new ErroEventos(`Informe de 1 a ${limiteDeTurmas} turmas.`);
  const dados = valores.map((item) => validarParticipante(item));
  const nomes = dados.map((item) => item.nomeNormalizado);
  if (new Set(nomes).size !== nomes.length)
    throw new ErroEventos("A lista contém turmas repetidas. Revise antes de adicionar.");
  return dados;
}

const limiteDeTurmas = 128;
const contarTurmas =
  "SELECT COUNT(*) AS total FROM participantes_campeonato WHERE campeonato_id = ? AND ativo = 1";

// confere as vagas antes e devolve o comando que desfaz o lote se outro pedido passar do limite
async function reservarVagas(campeonatoId: number, novas: number) {
  const d1 = getD1();
  const total = await d1.prepare(contarTurmas).bind(campeonatoId).first<number>("total");
  if (numero(total) + novas > limiteDeTurmas)
    throw new ErroEventos(`O campeonato aceita no máximo ${limiteDeTurmas} turmas.`);
  return d1
    .prepare(
      `INSERT INTO partidas (campeonato_id, fase_id, versao)
    SELECT 0, 0, NULL WHERE (${contarTurmas}) > ${limiteDeTurmas}`,
    )
    .bind(campeonatoId);
}

function recusarTurmas(erro: unknown, mensagem: string): never {
  if (erro instanceof Error && /foreign key constraint/i.test(erro.message))
    throw new ErroEventos(turmaInexistente);
  converterErroUnico(erro, mensagem);
}

export const adicionarTurmasCampeonato = (idRecebido: unknown, valores: unknown) =>
  comVersaoAtual((inicio) => salvarLoteDeTurmas(idRecebido, valores, inicio));

async function salvarLoteDeTurmas(idRecebido: unknown, valores: unknown, inicio: Estados) {
  const campeonatoId = idPositivo(idRecebido, "campeonato");
  const conferencia = await fixarEstado("campeonato", campeonatoId, inicio);
  await exigirExistente("campeonatos", campeonatoId, "Interclasse não encontrado.");
  if (!Array.isArray(valores)) throw new ErroEventos("Informe a lista de turmas.");
  const dados = validarLoteParticipantes(valores);
  const vagas = await reservarVagas(campeonatoId, dados.length);
  const d1 = getD1();
  const jaCadastrada = "Uma das turmas já está cadastrada neste campeonato.";
  const repetida = await d1
    .prepare(
      `SELECT id FROM participantes_campeonato WHERE campeonato_id = ? AND ativo = 1
      AND nome_normalizado IN (SELECT value FROM json_each(?)) LIMIT 1`,
    )
    .bind(campeonatoId, JSON.stringify(dados.map((item) => item.nomeNormalizado)))
    .first();
  if (repetida) throw new ErroEventos(jaCadastrada, 409);
  await validarTurmasRelacionadas(dados);
  await d1
    .batch([
      conferencia,
      ...dados.map((item) =>
        d1
          .prepare(sqlInserirParticipante("id", ultimaPosicao))
          .bind(...valoresParticipante({ ...item, posicaoInicial: 1 }), campeonatoId),
      ),
      vagas,
    ])
    .catch((erro) => recusarTurmas(erro, jaCadastrada));
  return obterCampeonato(campeonatoId, true);
}

// troca as turmas de uma vez e preserva os resultados já registrados
export const trocarTurmasChave = (id: unknown, origem: unknown, destino: unknown) =>
  comVersaoAtual((inicio) => salvarTrocaDeTurmas(id, origem, destino, inicio));

async function salvarTrocaDeTurmas(
  idRecebido: unknown,
  origemRecebida: unknown,
  destinoRecebido: unknown,
  inicio: Estados,
) {
  const campeonatoId = idPositivo(idRecebido, "campeonato");
  const conferencia = await fixarEstado("chave", campeonatoId, inicio);
  const detalhe = await obterCampeonato(campeonatoId, true);
  if (detalhe.item.formato !== "mata_mata")
    throw new ErroEventos("Use o editor de jogos para ajustar uma chave personalizada.");
  if (
    detalhe.partidas.some(
      (jogo) =>
        jogo.situacao === "em_andamento" ||
        jogo.placarA !== null ||
        jogo.placarB !== null ||
        (jogo.vencedorId !== null && jogo.formaVitoria !== "bye"),
    )
  ) {
    throw new ErroEventos(
      "A chave já tem jogos disputados. Ajuste os participantes no editor do jogo para preservar o histórico.",
      409,
    );
  }
  const primeiraFase = detalhe.fases[0]?.id;
  const lerPosicao = (valor: unknown) => {
    const recebido = objetoRecebido(valor);
    const id = idPositivo(recebido.partidaId, "partida");
    const posicao = recebido.posicao;
    if (posicao !== "a" && posicao !== "b")
      throw new ErroEventos("Escolha uma posição válida na chave.");
    const jogo = detalhe.partidas.find((item) => item.id === id && item.faseId === primeiraFase);
    if (!jogo) throw new ErroEventos("Troque turmas apenas entre os jogos da primeira fase.");
    return { jogo, posicao };
  };
  const origem = lerPosicao(origemRecebida);
  const destino = lerPosicao(destinoRecebido);
  if (origem.jogo.id === destino.jogo.id && origem.posicao === destino.posicao) return detalhe;
  const campoId = (posicao: string) => (posicao === "a" ? "participanteAId" : "participanteBId");
  const campoNome = (posicao: string) =>
    posicao === "a" ? "participanteANome" : "participanteBNome";
  const idAnterior = origem.jogo[campoId(origem.posicao)];
  const nomeAnterior = origem.jogo[campoNome(origem.posicao)];
  origem.jogo[campoId(origem.posicao)] = destino.jogo[campoId(destino.posicao)];
  origem.jogo[campoNome(origem.posicao)] = destino.jogo[campoNome(destino.posicao)];
  destino.jogo[campoId(destino.posicao)] = idAnterior;
  destino.jogo[campoNome(destino.posicao)] = nomeAnterior;
  // aceita os encontros distantes só quando não houver pares próximos suficientes
  const limite = (detalhe.item as CampeonatoAdministrativo).diferencaMaximaAnos;
  if (limite !== null) {
    const nomeTurma = (id: number | null) =>
      detalhe.participantes.find((item) => item.id === id)?.nome ?? "";
    validarConfrontosSeries(
      detalhe.partidas
        .filter((jogo) => jogo.faseId === primeiraFase)
        .map((jogo) => ({
          nomeA: nomeTurma(jogo.participanteAId),
          nomeB: nomeTurma(jogo.participanteBId),
        })),
      detalhe.participantes.filter((item) => item.ativo !== false).map((item) => item.nome),
      limite,
    );
  }
  const d1 = getD1();
  const comandos = [conferencia];
  // o mesmo jogo pode mudar mais de uma vez dentro do lote
  const versoes = new Map(
    (detalhe.partidas as PartidaAdministrativa[]).map((jogo) => [jogo.id, jogo.versao]),
  );
  const usarVersao = (id: number) => {
    const versao = versoes.get(id) ?? 0;
    versoes.set(id, versao + 1);
    return versao;
  };
  for (const jogo of new Set([origem.jogo, destino.jogo])) {
    if (!jogo.participanteAId && !jogo.participanteBId)
      throw new ErroEventos(
        "Essa troca deixaria um jogo sem nenhuma turma. Escolha outra posição.",
      );
    const folga = !jogo.participanteAId || !jogo.participanteBId;
    const vencedorId = folga ? jogo.participanteAId || jogo.participanteBId : null;
    const vencedorNome = folga ? jogo.participanteANome || jogo.participanteBNome : "";
    comandos.push(
      d1
        .prepare(
          `UPDATE partidas SET participante_a_id = ?, participante_a_nome = ?,
      participante_b_id = ?, participante_b_nome = ?, vencedor_id = ?, vencedor_nome = ?,
      forma_vitoria = ?, situacao = ?, atualizado_em = CURRENT_TIMESTAMP, ${versaoConferida} WHERE id = ?`,
        )
        .bind(
          jogo.participanteAId,
          jogo.participanteANome,
          jogo.participanteBId,
          jogo.participanteBNome,
          vencedorId,
          vencedorNome,
          folga ? "bye" : "",
          folga ? "encerrada" : jogo.data ? "agendada" : "data_a_definir",
          usarVersao(jogo.id),
          jogo.id,
        ),
    );
    if (jogo.proximaPartidaId && jogo.proximaPosicao && versoes.has(jogo.proximaPartidaId)) {
      const coluna = jogo.proximaPosicao === "a" ? "a" : "b";
      comandos.push(
        d1
          .prepare(
            `UPDATE partidas SET participante_${coluna}_id = ?, participante_${coluna}_nome = ?, atualizado_em = CURRENT_TIMESTAMP, ${versaoConferida} WHERE id = ? AND campeonato_id = ?`,
          )
          .bind(
            vencedorId,
            vencedorNome,
            usarVersao(jogo.proximaPartidaId),
            jogo.proximaPartidaId,
            campeonatoId,
          ),
      );
    }
  }
  await d1.batch(comandos);
  return obterCampeonato(campeonatoId, true);
}

export const atualizarCampeonato = (idRecebido: unknown, valor: unknown) =>
  comVersaoAtual((inicio) => salvarCampeonato(idRecebido, valor, inicio));

async function salvarCampeonato(idRecebido: unknown, valor: unknown, inicio: Estados) {
  const id = idPositivo(idRecebido, "campeonato");
  const conferencia = await fixarEstado("campeonato", id, inicio);
  const existente = (await obterCampeonato(id, true)).item as CampeonatoAdministrativo;
  const recebido = valor as Record<string, unknown>;
  const estado = visibilidadeAoSalvar(existente, recebido);
  const dados = validarCampeonato({ ...existente, ...recebido, ...estado }, existente);
  try {
    const d1 = getD1();
    const comandos = [
      conferencia,
      marcarRetirados("campeonatos", id, dados.imagemCapaUrl),
      d1
        .prepare(`${sqlAtualizarCampeonato}, ${dataDoArquivo} WHERE id = ?`)
        .bind(...valoresCampeonato(dados), binario(estado.arquivar), binario(dados.publicado), id),
    ];
    if (!existente.chavePublicada && dados.chavePublicada) {
      // o comando do painel publica a chave como uma unidade, sem deixar filhos invisíveis
      comandos.push(
        d1
          .prepare(
            "UPDATE fases_campeonato SET publicado = 1, atualizado_em = CURRENT_TIMESTAMP WHERE campeonato_id = ? AND ativo = 1",
          )
          .bind(id),
        d1
          .prepare(
            "UPDATE partidas SET publicado = 1, versao = versao + 1, atualizado_em = CURRENT_TIMESTAMP WHERE campeonato_id = ? AND ativo = 1",
          )
          .bind(id),
      );
    }
    await d1.batch(comandos);
  } catch (erro) {
    converterErroUnico(erro, "Já existe um campeonato com esse endereço.");
  }
  return (await obterCampeonato(id, true)).item;
}

export async function arquivarCampeonato(idRecebido: unknown) {
  const id = idPositivo(idRecebido, "campeonato");
  await exigirExistente("campeonatos", id, "Interclasse não encontrado.");
  await arquivarRegistro("campeonatos", id);
  return { arquivado: true, id };
}

export async function excluirRascunhoCampeonato(idRecebido: unknown) {
  const id = await exigirRascunhoExcluivel(
    "campeonatos",
    idRecebido,
    "Interclasse não encontrado.",
  );
  const d1 = getD1();
  await d1.batch([
    d1
      .prepare(
        "UPDATE partidas SET proxima_partida_id = NULL, proxima_posicao = '' WHERE campeonato_id = ?",
      )
      .bind(id),
    d1
      .prepare(
        "DELETE FROM historico_resultados_partida WHERE partida_id IN (SELECT id FROM partidas WHERE campeonato_id = ?)",
      )
      .bind(id),
    d1.prepare("DELETE FROM campeoes_campeonato WHERE campeonato_id = ?").bind(id),
    d1.prepare("DELETE FROM partidas WHERE campeonato_id = ?").bind(id),
    d1.prepare("DELETE FROM participantes_campeonato WHERE campeonato_id = ?").bind(id),
    d1.prepare("DELETE FROM fases_campeonato WHERE campeonato_id = ?").bind(id),
    d1.prepare("DELETE FROM documentos_campeonato WHERE campeonato_id = ?").bind(id),
    d1.prepare("DELETE FROM atualizacoes_campeonato WHERE campeonato_id = ?").bind(id),
    d1.prepare("DELETE FROM campeonatos WHERE id = ?").bind(id),
  ]);
  return { excluido: true, id };
}

export const criarParticipanteCampeonato = (campeonatoId: unknown, valor: unknown) =>
  comVersaoAtual((inicio) => inserirParticipante(campeonatoId, valor, inicio));

async function inserirParticipante(campeonatoIdRecebido: unknown, valor: unknown, inicio: Estados) {
  const campeonatoId = idPositivo(campeonatoIdRecebido, "campeonato");
  const conferencia = await fixarEstado("campeonato", campeonatoId, inicio);
  await exigirExistente("campeonatos", campeonatoId, "Interclasse não encontrado.");
  const dados = validarParticipante(valor);
  await validarTurmasRelacionadas([dados]);
  if (dados.ativo) await impedirParticipanteDuplicado(campeonatoId, dados.nomeNormalizado);
  const vagas = dados.ativo ? [await reservarVagas(campeonatoId, 1)] : [];
  const d1 = getD1();
  const [, criado] = await d1
    .batch<Linha>([
      conferencia,
      d1
        .prepare(`${sqlInserirParticipante("id")} RETURNING *`)
        .bind(...valoresParticipante(dados), campeonatoId),
      ...vagas,
    ])
    .catch((erro) => recusarTurmas(erro, participanteRepetido));
  return formatarParticipante(criado.results[0]);
}

export const atualizarParticipanteCampeonato = (idRecebido: unknown, valor: unknown) =>
  comVersaoAtual((inicio) => salvarParticipante(idRecebido, valor, inicio));

async function salvarParticipante(idRecebido: unknown, valor: unknown, inicio: Estados) {
  const id = idPositivo(idRecebido, "participante");
  const d1 = getD1();
  const conferencia = await fixarEstado("turma", id, inicio);
  const linha = await d1
    .prepare("SELECT * FROM participantes_campeonato WHERE id = ?")
    .bind(id)
    .first<Linha>();
  if (!linha) throw new ErroEventos("Participante não encontrado.", 404);
  const existente = formatarParticipante(linha);
  const dados = validarParticipante({ ...existente, ...(valor as object) }, existente.nome);
  await validarTurmasRelacionadas([dados]);
  if (dados.ativo)
    await impedirParticipanteDuplicado(numero(linha.campeonato_id), dados.nomeNormalizado, id);
  const nomeAnterior = nomeLinhaParticipante(linha);
  const nomeAtual = dados.nomeExibicao || dados.nome;
  const comandos: D1PreparedStatement[] = [
    conferencia,
    d1.prepare(`${sqlAtualizarParticipante} WHERE id = ?`).bind(...valoresParticipante(dados), id),
  ];
  if (dados.ativo && !bool(linha.ativo))
    comandos.push(await reservarVagas(numero(linha.campeonato_id), 1));
  if (nomeAnterior !== nomeAtual) {
    comandos.push(
      d1
        .prepare(
          `UPDATE partidas SET
        participante_a_nome = CASE WHEN participante_a_id = ? THEN ? ELSE participante_a_nome END,
        participante_b_nome = CASE WHEN participante_b_id = ? THEN ? ELSE participante_b_nome END,
        vencedor_nome = CASE WHEN vencedor_id = ? THEN ? ELSE vencedor_nome END,
        versao = versao + 1, atualizado_em = CURRENT_TIMESTAMP
        WHERE ativo = 1 AND (participante_a_id = ? OR participante_b_id = ? OR vencedor_id = ?)`,
        )
        .bind(id, nomeAtual, id, nomeAtual, id, nomeAtual, id, id, id),
      d1
        .prepare("UPDATE campeoes_campeonato SET nome = ? WHERE participante_id = ?")
        .bind(nomeAtual, id),
    );
  }
  await d1.batch(comandos).catch((erro) => recusarTurmas(erro, participanteRepetido));
  const atualizado = await d1
    .prepare("SELECT * FROM participantes_campeonato WHERE id = ?")
    .bind(id)
    .first<Linha>();
  return formatarParticipante(atualizado!);
}

export async function arquivarParticipanteCampeonato(idRecebido: unknown) {
  const id = idPositivo(idRecebido, "participante");
  await exigirExistente("participantes_campeonato", id, "Participante não encontrado.");
  const referencias = await getD1()
    .prepare(
      `SELECT COUNT(*) AS total FROM partidas
    WHERE participante_a_id = ? OR participante_b_id = ? OR vencedor_id = ?`,
    )
    .bind(id, id, id)
    .first<Linha>();
  await getD1()
    .prepare(
      `UPDATE participantes_campeonato SET ativo = 0, arquivado_em = CURRENT_TIMESTAMP,
    atualizado_em = CURRENT_TIMESTAMP WHERE id = ?`,
    )
    .bind(id)
    .run();
  return { arquivado: true, id, referenciasHistoricas: numero(referencias?.total) };
}

export async function criarFaseCampeonato(campeonatoIdRecebido: unknown, valor: unknown) {
  const campeonatoId = idPositivo(campeonatoIdRecebido, "campeonato");
  await exigirExistente("campeonatos", campeonatoId, "Interclasse não encontrado.");
  const dados = validarFase(valor);
  let linha: Linha | null = null;
  try {
    linha = await getD1()
      .prepare(`${sqlInserirFase} RETURNING *`)
      .bind(campeonatoId, ...valoresFase(dados))
      .first<Linha>();
  } catch (erro) {
    converterErroUnico(erro, "Já existe uma fase nessa ordem.");
  }
  if (!linha) throw new ErroEventos("Não foi possível criar a fase.", 500);
  return formatarFase(linha);
}

export async function atualizarFaseCampeonato(idRecebido: unknown, valor: unknown) {
  const id = idPositivo(idRecebido, "fase");
  const linha = await getD1()
    .prepare("SELECT * FROM fases_campeonato WHERE id = ?")
    .bind(id)
    .first<Linha>();
  if (!linha) throw new ErroEventos("Fase não encontrada.", 404);
  const dados = validarFase({ ...formatarFase(linha), ...(valor as object) });
  try {
    await getD1()
      .prepare(`${sqlAtualizarFase} WHERE id = ?`)
      .bind(...valoresFase(dados), id)
      .run();
  } catch (erro) {
    converterErroUnico(erro, "Já existe uma fase nessa ordem.");
  }
  const atualizada = await getD1()
    .prepare("SELECT * FROM fases_campeonato WHERE id = ?")
    .bind(id)
    .first<Linha>();
  return formatarFase(atualizada!);
}

export async function arquivarFaseCampeonato(idRecebido: unknown) {
  const id = idPositivo(idRecebido, "fase");
  await exigirExistente("fases_campeonato", id, "Fase não encontrada.");
  const resultados = await getD1()
    .prepare("SELECT COUNT(*) AS total FROM partidas WHERE fase_id = ? AND vencedor_id IS NOT NULL")
    .bind(id)
    .first<Linha>();
  await getD1().batch([
    getD1()
      .prepare(
        "UPDATE fases_campeonato SET ativo = 0, ordem = -id, atualizado_em = CURRENT_TIMESTAMP WHERE id = ?",
      )
      .bind(id),
    getD1()
      .prepare(
        "UPDATE partidas SET ativo = 0, versao = versao + 1, arquivado_em = CURRENT_TIMESTAMP, atualizado_em = CURRENT_TIMESTAMP WHERE fase_id = ?",
      )
      .bind(id),
  ]);
  return { arquivado: true, id, resultadosPreservados: numero(resultados?.total) };
}

export async function listarPartidasCampeonato(identificador: string | number, todos = false) {
  const campeonato = await buscarCampeonato(identificador, todos);
  const filtro = todos
    ? ""
    : `${jogoPublico} AND f.publicado = 1 AND f.ativo = 1
    AND c.publicado = 1 AND c.ativo = 1 AND c.arquivado_em IS NULL AND c.chave_publicada = 1`;
  const resultado = await getD1()
    .prepare(
      `SELECT p.*, f.nome AS fase_nome, c.slug AS campeonato_slug, c.nome AS campeonato_nome
    FROM partidas p INNER JOIN fases_campeonato f ON f.id = p.fase_id
    INNER JOIN campeonatos c ON c.id = p.campeonato_id
    WHERE p.campeonato_id = ? ${filtro} ORDER BY f.ordem, p.ordem, p.id`,
    )
    .bind(campeonato.id)
    .all<Linha>();
  return resultado.results.map((linha) => formatarPartida(linha, todos));
}

export async function obterPartida(
  campeonatoIdentificador: string | number,
  partidaIdentificador: string | number,
  todos = false,
) {
  const campeonato = await buscarPorIdOuSlug(
    "campeonatos",
    campeonatoIdentificador,
    todos
      ? "1 = 1"
      : "publicado = 1 AND chave_publicada = 1 AND ativo = 1 AND arquivado_em IS NULL",
  );
  if (!campeonato) throw new ErroEventos("Interclasse não encontrado.", 404);
  const partidaId = idPositivo(partidaIdentificador, "partida");
  const filtro = todos
    ? ""
    : "AND p.publicado = 1 AND p.ativo = 1 AND f.publicado = 1 AND f.ativo = 1";
  const d1 = getD1();
  const linha = await d1
    .prepare(
      `SELECT p.*, f.nome AS fase_nome, c.slug AS campeonato_slug, c.nome AS campeonato_nome
    FROM partidas p INNER JOIN fases_campeonato f ON f.id = p.fase_id
    INNER JOIN campeonatos c ON c.id = p.campeonato_id
    WHERE p.id = ? AND p.campeonato_id = ? ${filtro}`,
    )
    .bind(partidaId, campeonato.id)
    .first<Linha>();
  if (!linha) throw new ErroEventos("Partida não encontrada.", 404);
  const [historico, proxima, atualizacoes] = await d1.batch([
    d1
      .prepare(
        `SELECT resultado_anterior_json, resultado_novo_json, criado_em
      FROM historico_resultados_partida WHERE partida_id = ? ORDER BY criado_em DESC, id DESC`,
      )
      .bind(partidaId),
    d1
      .prepare(
        `SELECT p.*, f.nome AS fase_nome, c.slug AS campeonato_slug, c.nome AS campeonato_nome
      FROM partidas p INNER JOIN fases_campeonato f ON f.id = p.fase_id
      INNER JOIN campeonatos c ON c.id = p.campeonato_id
      WHERE p.id = ? AND p.campeonato_id = ? AND p.publicado = 1 AND p.ativo = 1
        AND f.publicado = 1 AND f.ativo = 1 AND c.publicado = 1 AND c.chave_publicada = 1
        AND c.ativo = 1 AND c.arquivado_em IS NULL LIMIT 1`,
      )
      .bind(nuloNumero(linha.proxima_partida_id) ?? -1, campeonato.id),
    d1
      .prepare(
        `SELECT * FROM atualizacoes_campeonato
      WHERE campeonato_id = ? AND publicado = 1 AND ativo = 1 ORDER BY data DESC, ordem, id`,
      )
      .bind(campeonato.id),
  ]);
  const linhaProxima = (proxima.results as Linha[])[0];
  return {
    ...formatarPartida(linha, todos),
    historicoDatas: formatarHistoricoDatas(historico.results as Linha[]),
    proximaPartida: linhaProxima ? (formatarPartida(linhaProxima, false) as PartidaPublica) : null,
    atualizacoes: (atualizacoes.results as Linha[]).map((atualizacao) =>
      formatarAtualizacao(atualizacao, false),
    ),
  };
}

export const criarPartidaCampeonato = (campeonatoId: unknown, valor: unknown) =>
  comVersaoAtual((inicio) => inserirPartida(campeonatoId, valor, inicio));

async function inserirPartida(campeonatoIdRecebido: unknown, valor: unknown, inicio: Estados) {
  const campeonatoId = idPositivo(campeonatoIdRecebido, "campeonato");
  const dados = validarPartida(valor);
  conferirResultado({ ...dados, modalidade: await modalidadeDoCampeonato(campeonatoId) });
  const conferencias = await fixarDestinos(dados, inicio);
  await validarReferenciasPartida(campeonatoId, 0, dados);
  const valores = await valoresPartida(campeonatoId, dados);
  let linha: Linha | null = null;
  try {
    const resultados = await getD1().batch([
      ...conferencias,
      getD1()
        .prepare(`${sqlInserirPartida} RETURNING id`)
        .bind(campeonatoId, ...valores),
    ]);
    linha = (resultados.at(-1)?.results[0] as Linha) ?? null;
  } catch (erro) {
    converterErroUnico(erro, "Já existe uma partida nessa ordem da fase.");
  }
  if (!linha) throw new ErroEventos("Não foi possível criar a partida.", 500);
  return obterPartida(campeonatoId, numero(linha.id), true);
}

export const atualizarPartidaCampeonato = (
  id: unknown,
  valor: unknown,
  confirmarImpacto = false,
  motivo = "",
  edicao?: Edicao,
) => comVersaoAtual((inicio) => salvarPartida(id, valor, confirmarImpacto, motivo, edicao, inicio));

async function salvarPartida(
  idRecebido: unknown,
  valor: unknown,
  confirmarImpacto: boolean,
  motivo: string,
  edicao: Edicao | undefined,
  inicio: Estados,
) {
  const id = idPositivo(idRecebido, "partida");
  const d1 = getD1();
  const doJogo = await fixarEstado("jogo", id, inicio);
  const linha = await d1.prepare("SELECT * FROM partidas WHERE id = ?").bind(id).first<Linha>();
  if (!linha) throw new ErroEventos("Partida não encontrada.", 404);
  const campeonatoId = numero(linha.campeonato_id);
  const { recebido, dados } = await validarAlteracaoPartida(linha, valor, edicao);
  const conferencias = [doJogo, ...(await fixarDestinos(dados, inicio))];
  await validarReferenciasPartida(campeonatoId, id, dados);
  const vinculoMudou =
    dados.proximaPartidaId !== nuloNumero(linha.proxima_partida_id) ||
    dados.proximaPosicao !== string(linha.proxima_posicao);
  if (vinculoMudou && nuloNumero(linha.vencedor_id)) {
    return (
      await atualizarVinculoPartidaComResultado(
        linha,
        dados,
        confirmarImpacto,
        textoFiltro(motivo || string(recebido.motivo), 1000),
        conferencias,
      )
    ).item;
  }
  const resultadoMudou = resultadoDivergiu(linha, dados);
  if (resultadoMudou) {
    // toda alteração de resultado passa pelo histórico e pela análise de impacto
    return (
      await salvarResultado(
        id,
        recebido,
        confirmarImpacto,
        motivo || string(recebido.motivo),
        edicao,
        inicio,
      )
    ).item;
  }
  const agendaMudou = agendaDivergiu(linha, dados);
  const valores = await valoresPartida(campeonatoId, dados);
  const comandos = conferencias;
  if (agendaMudou) {
    comandos.push(
      d1
        .prepare(
          `INSERT INTO historico_resultados_partida
      (partida_id, resultado_anterior_json, resultado_novo_json, impacto_json, motivo)
      VALUES (?, ?, ?, '[]', ?)`,
        )
        .bind(
          id,
          JSON.stringify(resumoAuditoriaLinha(linha)),
          JSON.stringify(resumoAuditoria(dados, valores)),
          "Alteração de data, horário ou local",
        ),
    );
  }
  comandos.push(
    d1.prepare(`${sqlAtualizarPartida} WHERE id = ?`).bind(...valores, numero(linha.versao), id),
  );
  try {
    await d1.batch(comandos);
  } catch (erro) {
    converterErroUnico(erro, "Já existe uma partida nessa ordem da fase.");
  }
  return obterPartida(campeonatoId, id, true);
}

async function atualizarVinculoPartidaComResultado(
  linha: Linha,
  dados: ReturnType<typeof validarPartida>,
  confirmarImpacto: boolean,
  motivo: string,
  conferencias: D1PreparedStatement[],
) {
  const d1 = getD1();
  const partidaId = numero(linha.id);
  const campeonatoId = numero(linha.campeonato_id);
  const vencedorAnteriorId = nuloNumero(linha.vencedor_id);
  const vencedorNovoId = dados.vencedorId;
  const idsAlvos = [
    ...new Set(
      [nuloNumero(linha.proxima_partida_id), dados.proximaPartidaId].filter(
        (id): id is number => id !== null,
      ),
    ),
  ];
  const estados = new Map<
    number,
    {
      linha: Linha;
      participanteAId: number | null;
      participanteBId: number | null;
      participanteANome: string;
      participanteBNome: string;
      alterado: boolean;
    }
  >();
  for (const alvoId of idsAlvos) {
    const alvo = await d1
      .prepare(
        `SELECT p.*, f.nome AS fase_nome FROM partidas p
      INNER JOIN fases_campeonato f ON f.id = p.fase_id
      WHERE p.id = ? AND p.campeonato_id = ? AND p.ativo = 1`,
      )
      .bind(alvoId, campeonatoId)
      .first<Linha>();
    if (!alvo) continue;
    estados.set(alvoId, {
      linha: alvo,
      participanteAId: nuloNumero(alvo.participante_a_id),
      participanteBId: nuloNumero(alvo.participante_b_id),
      participanteANome: string(alvo.participante_a_nome),
      participanteBNome: string(alvo.participante_b_nome),
      alterado: false,
    });
  }

  const proximaAnteriorId = nuloNumero(linha.proxima_partida_id);
  const posicaoAnterior = string(linha.proxima_posicao);
  const anterior = proximaAnteriorId ? estados.get(proximaAnteriorId) : undefined;
  if (anterior && vencedorAnteriorId && (posicaoAnterior === "a" || posicaoAnterior === "b")) {
    const chaveId = posicaoAnterior === "a" ? "participanteAId" : "participanteBId";
    const chaveNome = posicaoAnterior === "a" ? "participanteANome" : "participanteBNome";
    if (anterior[chaveId] === vencedorAnteriorId) {
      anterior[chaveId] = null;
      anterior[chaveNome] = "";
      anterior.alterado = true;
    }
  }

  const nova = dados.proximaPartidaId ? estados.get(dados.proximaPartidaId) : undefined;
  if (nova && vencedorNovoId && (dados.proximaPosicao === "a" || dados.proximaPosicao === "b")) {
    const chaveId = dados.proximaPosicao === "a" ? "participanteAId" : "participanteBId";
    const chaveNome = dados.proximaPosicao === "a" ? "participanteANome" : "participanteBNome";
    const vencedorNome = await nomeParticipante(vencedorNovoId);
    if (nova[chaveId] !== vencedorNovoId || nova[chaveNome] !== vencedorNome) {
      nova[chaveId] = vencedorNovoId;
      nova[chaveNome] = vencedorNome;
      nova.alterado = true;
    }
  }

  const afetadas = [...estados.values()].filter((estado) => estado.alterado);
  const impacto: ImpactoResultado = {
    exigeConfirmacao: true,
    partidasAfetadas: afetadas.map((estado) => ({
      id: numero(estado.linha.id),
      fase: string(estado.linha.fase_nome),
      participanteAtual: [
        string(estado.linha.participante_a_nome),
        string(estado.linha.participante_b_nome),
      ]
        .filter(Boolean)
        .join(" × "),
      resultadoPosteriorPreenchido: resultadoPreenchido(estado.linha),
    })),
    mensagem:
      "A alteração muda o avanço de um resultado já registrado. Confirme para atualizar a chave e preservar o histórico.",
  };
  if (!confirmarImpacto) throw new ErroEventos(impacto.mensagem, 409, impacto);
  if (resultadoConsolidado(linha) && resultadoDivergiu(linha, dados) && !motivo) {
    throw new ErroEventos("Informe o motivo da correção do resultado.");
  }

  const valores = await valoresPartida(campeonatoId, dados);
  const motivoHistorico = motivo || "Alteração confirmada do vínculo de avanço";
  const comandos: D1PreparedStatement[] = [
    ...conferencias,
    d1
      .prepare(
        `INSERT INTO historico_resultados_partida
      (partida_id, resultado_anterior_json, resultado_novo_json, impacto_json, motivo)
      VALUES (?, ?, ?, ?, ?)`,
      )
      .bind(
        partidaId,
        JSON.stringify(resumoAuditoriaLinha(linha)),
        JSON.stringify(resumoAuditoria(dados, valores)),
        JSON.stringify(impacto.partidasAfetadas),
        motivoHistorico,
      ),
    d1
      .prepare(`${sqlAtualizarPartida} WHERE id = ?`)
      .bind(...valores, numero(linha.versao), partidaId),
  ];
  const visitados = new Set<number>();
  const reservados = new Set(estados.keys());
  for (const estado of afetadas) {
    const invalidaResultado = resultadoPreenchido(estado.linha);
    if (invalidaResultado) {
      comandos.push(
        d1
          .prepare(
            `INSERT INTO historico_resultados_partida
        (partida_id, resultado_anterior_json, resultado_novo_json, impacto_json, motivo)
        VALUES (?, ?, ?, ?, ?)`,
          )
          .bind(
            estado.linha.id,
            JSON.stringify(resumoAuditoriaLinha(estado.linha)),
            JSON.stringify({
              participanteAId: estado.participanteAId,
              participanteBId: estado.participanteBId,
              placarA: null,
              placarB: null,
              vencedorId: null,
              formaVitoria: "",
              situacao: string(estado.linha.data) ? "agendada" : "data_a_definir",
            }),
            JSON.stringify([{ origemPartidaId: partidaId }]),
            motivoHistorico,
          ),
      );
    }
    comandos.push(
      d1
        .prepare(
          `UPDATE partidas SET participante_a_id = ?, participante_a_nome = ?,
      participante_b_id = ?, participante_b_nome = ?,
      placar_a = CASE WHEN ? THEN NULL ELSE placar_a END,
      placar_b = CASE WHEN ? THEN NULL ELSE placar_b END,
      vencedor_id = CASE WHEN ? THEN NULL ELSE vencedor_id END,
      vencedor_nome = CASE WHEN ? THEN '' ELSE vencedor_nome END,
      forma_vitoria = CASE WHEN ? THEN '' ELSE forma_vitoria END,
      situacao = CASE WHEN ? THEN CASE WHEN data = '' THEN 'data_a_definir' ELSE 'agendada' END ELSE situacao END,
      atualizado_em = CURRENT_TIMESTAMP, ${versaoConferida} WHERE id = ?`,
        )
        .bind(
          estado.participanteAId,
          estado.participanteANome,
          estado.participanteBId,
          estado.participanteBNome,
          binario(invalidaResultado),
          binario(invalidaResultado),
          binario(invalidaResultado),
          binario(invalidaResultado),
          binario(invalidaResultado),
          binario(invalidaResultado),
          numero(estado.linha.versao),
          estado.linha.id,
        ),
    );
    if (invalidaResultado) {
      await adicionarLimpezaAvancoPosterior(
        d1,
        estado.linha,
        comandos,
        visitados,
        reservados,
        partidaId,
        motivoHistorico,
      );
    }
  }
  comandos.push(comandoRecalcularFaseAtual(d1, campeonatoId));
  await d1.batch(comandos).catch((erro) => converterErroUnico(erro, posicaoOcupada));
  return { item: await obterPartida(campeonatoId, partidaId, true), impacto };
}

export async function arquivarPartidaCampeonato(idRecebido: unknown) {
  const id = idPositivo(idRecebido, "partida");
  await exigirExistente("partidas", id, "Partida não encontrada.");
  const dependentes = await getD1()
    .prepare("SELECT COUNT(*) AS total FROM partidas WHERE proxima_partida_id = ?")
    .bind(id)
    .first<Linha>();
  if (numero(dependentes?.total))
    throw new ErroEventos("Remova primeiro os vínculos de avanço para esta partida.", 409);
  await getD1()
    .prepare(
      "UPDATE partidas SET ativo = 0, versao = versao + 1, arquivado_em = CURRENT_TIMESTAMP, atualizado_em = CURRENT_TIMESTAMP WHERE id = ?",
    )
    .bind(id)
    .run();
  return { arquivado: true, id };
}

// salva a chave sorteada e mantém a estrutura antiga no histórico
export const gerarChaveCampeonato = (campeonatoId: unknown, confirmar = false) =>
  comVersaoAtual((inicio) => salvarChave(campeonatoId, confirmar, inicio));

async function salvarChave(campeonatoIdRecebido: unknown, confirmar: boolean, inicio: Estados) {
  const campeonatoId = idPositivo(campeonatoIdRecebido, "campeonato");
  const conferencia = await fixarEstado("chave", campeonatoId, inicio);
  const campeonato = (await obterCampeonato(campeonatoId, true)).item as CampeonatoAdministrativo;
  if (campeonato.formato !== "mata_mata")
    throw new ErroEventos("A geração automática está disponível para o formato mata-mata.");
  const d1 = getD1();
  const participantesResultado = await d1
    .prepare(
      `SELECT id, nome AS nome_cadastrado, COALESCE(NULLIF(nome_exibicao, ''), nome) AS nome,
    posicao_inicial FROM participantes_campeonato WHERE campeonato_id = ? AND ativo = 1 ORDER BY posicao_inicial, id`,
    )
    .bind(campeonatoId)
    .all<Linha>();
  const participantes = participantesResultado.results.map((linha) => ({
    id: numero(linha.id),
    nome: string(linha.nome),
    nomeCadastrado: string(linha.nome_cadastrado),
    posicaoInicial: numero(linha.posicao_inicial),
  }));
  // monta as rodadas com as folgas distribuídas na entrada
  const fases = planejarChaveMataMata(participantes, campeonato.diferencaMaximaAnos);
  const existentes = await d1
    .prepare(
      `SELECT
    (SELECT COUNT(*) FROM fases_campeonato WHERE campeonato_id = ? AND ativo = 1) AS fases,
    (SELECT COUNT(*) FROM partidas WHERE campeonato_id = ? AND ativo = 1) AS partidas,
    (SELECT COUNT(*) FROM partidas WHERE campeonato_id = ? AND ativo = 1 AND vencedor_id IS NOT NULL) AS resultados`,
    )
    .bind(campeonatoId, campeonatoId, campeonatoId)
    .first<Linha>();
  if ((numero(existentes?.fases) || numero(existentes?.partidas)) && !confirmar) {
    throw new ErroEventos("Já existe uma chave. Confirme para arquivá-la e gerar outra.", 409, {
      exigeConfirmacao: true,
      fases: numero(existentes?.fases),
      partidas: numero(existentes?.partidas),
      resultadosPreservados: numero(existentes?.resultados),
    });
  }

  const comandos = [conferencia];
  if (numero(existentes?.fases) || numero(existentes?.partidas)) {
    comandos.push(
      d1
        .prepare(
          "UPDATE partidas SET ativo = 0, versao = versao + 1, arquivado_em = CURRENT_TIMESTAMP, atualizado_em = CURRENT_TIMESTAMP WHERE campeonato_id = ? AND ativo = 1",
        )
        .bind(campeonatoId),
      d1
        .prepare(
          "UPDATE fases_campeonato SET ativo = 0, ordem = -id, atualizado_em = CURRENT_TIMESTAMP WHERE campeonato_id = ? AND ativo = 1",
        )
        .bind(campeonatoId),
    );
  }
  // cria as fases antes de preencher os jogos
  for (const fase of fases) {
    comandos.push(
      d1
        .prepare(
          `INSERT INTO fases_campeonato (campeonato_id, nome, ordem, tipo, quantidade_jogos, publicado, ativo)
      VALUES (?, ?, ?, 'eliminatoria', ?, 0, 1)`,
        )
        .bind(campeonatoId, fase.nome, fase.ordem, fase.jogos.length),
    );
  }
  // guarda os confrontos e as turmas classificadas por folga
  for (const fase of fases) {
    for (const jogo of fase.jogos) {
      const automatico = jogo.vencedorAutomatico;
      comandos.push(
        d1
          .prepare(
            `INSERT INTO partidas (
        campeonato_id, fase_id, rodada, ordem, participante_a_id, participante_b_id,
        participante_a_nome, participante_b_nome, vencedor_id, vencedor_nome, forma_vitoria,
        situacao, placar_publicado, proxima_partida_id, proxima_posicao, publicado, ativo
      ) VALUES (?,
        (SELECT id FROM fases_campeonato WHERE campeonato_id = ? AND ordem = ? AND ativo = 1),
        ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0,
        (SELECT p2.id FROM partidas p2 INNER JOIN fases_campeonato f2 ON f2.id = p2.fase_id
          WHERE p2.campeonato_id = ? AND f2.ordem = ? AND p2.ordem = ? AND p2.ativo = 1),
        ?, 0, 1
      )`,
          )
          .bind(
            campeonatoId,
            campeonatoId,
            fase.ordem,
            fase.nome,
            jogo.ordem,
            jogo.participanteA?.id ?? null,
            jogo.participanteB?.id ?? null,
            jogo.participanteA?.nome ?? "",
            jogo.participanteB?.nome ?? "",
            automatico?.id ?? null,
            automatico?.nome ?? "",
            automatico ? "bye" : "",
            automatico ? "encerrada" : "data_a_definir",
            campeonatoId,
            jogo.proximaFaseOrdem ?? -1,
            jogo.proximaPartidaOrdem ?? -1,
            jogo.proximaPosicao,
          ),
      );
    }
  }
  // liga os jogos depois de criar todas as fases, incluindo os avanços por folga
  for (const fase of fases.slice(0, -1)) {
    for (const jogo of fase.jogos) {
      comandos.push(
        d1
          .prepare(
            `UPDATE partidas SET
        proxima_partida_id = (SELECT p2.id FROM partidas p2 INNER JOIN fases_campeonato f2 ON f2.id = p2.fase_id
          WHERE p2.campeonato_id = ? AND f2.ordem = ? AND p2.ordem = ? AND p2.ativo = 1),
        proxima_posicao = ?, versao = versao + 1, atualizado_em = CURRENT_TIMESTAMP
        WHERE campeonato_id = ? AND fase_id = (
          SELECT id FROM fases_campeonato WHERE campeonato_id = ? AND ordem = ? AND ativo = 1
        ) AND ordem = ? AND ativo = 1`,
          )
          .bind(
            campeonatoId,
            jogo.proximaFaseOrdem,
            jogo.proximaPartidaOrdem,
            jogo.proximaPosicao,
            campeonatoId,
            campeonatoId,
            fase.ordem,
            jogo.ordem,
          ),
      );
      // a turma de folga já entra no seu próximo jogo
      if (jogo.vencedorAutomatico) {
        const colunaId = jogo.proximaPosicao === "a" ? "participante_a_id" : "participante_b_id";
        const colunaNome =
          jogo.proximaPosicao === "a" ? "participante_a_nome" : "participante_b_nome";
        comandos.push(
          d1
            .prepare(
              `UPDATE partidas SET ${colunaId} = ?, ${colunaNome} = ?, versao = versao + 1,
          atualizado_em = CURRENT_TIMESTAMP
          WHERE campeonato_id = ? AND fase_id = (
            SELECT id FROM fases_campeonato WHERE campeonato_id = ? AND ordem = ? AND ativo = 1
          ) AND ordem = ? AND ativo = 1`,
            )
            .bind(
              jogo.vencedorAutomatico.id,
              jogo.vencedorAutomatico.nome,
              campeonatoId,
              campeonatoId,
              jogo.proximaFaseOrdem,
              jogo.proximaPartidaOrdem,
            ),
        );
      }
    }
  }
  comandos.push(
    d1
      .prepare(
        `UPDATE campeonatos SET fase_atual = ?, chave_publicada = 0,
    atualizado_em = CURRENT_TIMESTAMP WHERE id = ?`,
      )
      .bind(fases[0].nome, campeonatoId),
  );
  await d1.batch(comandos);
  return obterCampeonato(campeonatoId, true);
}

// atualiza os dados públicos sem mudar o caminho da chave
export const atualizarJogoPublicado = (
  campeonatoId: unknown,
  partidaId: unknown,
  valor: unknown,
  confirmarImpacto = false,
  motivo = "",
  edicao?: Edicao,
) =>
  comVersaoAtual((inicio) =>
    salvarJogoPublicado(campeonatoId, partidaId, valor, confirmarImpacto, motivo, edicao, inicio),
  );

async function salvarJogoPublicado(
  campeonatoIdRecebido: unknown,
  partidaIdRecebido: unknown,
  valor: unknown,
  confirmarImpacto: boolean,
  motivo: string,
  edicao: Edicao | undefined,
  inicio: Estados,
) {
  // exige um campeonato publicado e um jogo da mesma edição
  const campeonatoId = idPositivo(campeonatoIdRecebido, "campeonato");
  const partidaId = idPositivo(partidaIdRecebido, "partida");
  await fixarEstado("jogo", partidaId, inicio);
  const linha = await getD1()
    .prepare(
      `SELECT p.*, c.modalidade FROM partidas p
    INNER JOIN campeonatos c ON c.id = p.campeonato_id
    WHERE p.id = ? AND c.id = ? AND p.ativo = 1
      AND c.ativo = 1 AND c.arquivado_em IS NULL AND c.publicado = 1`,
    )
    .bind(partidaId, campeonatoId)
    .first<Linha>();
  if (!linha) throw new ErroEventos("Escolha um jogo de um interclasse ativo e publicado.", 404);

  // aceita somente os campos usados para atualizar o jogo
  const recebido = objetoRecebido(valor);
  const dados: Record<string, unknown> = { publicado: true, placarPublicado: true };
  const campos = [
    "data",
    "horario",
    "local",
    "resumo",
    "destaques",
    "observacoesPublicas",
    "observacoesInternas",
  ];
  if (string(linha.forma_vitoria) !== "bye") {
    campos.push("situacao", "placarA", "placarB", "vencedorId", "formaVitoria");
  }
  for (const campo of campos) {
    if (Object.hasOwn(recebido, campo)) dados[campo] = recebido[campo];
  }

  // publicar faz parte desta ação e não conta como uma edição da tela
  const edicaoAberta = edicao && {
    ...edicao,
    original: edicao.original && {
      ...objetoRecebido(edicao.original),
      publicado: bool(linha.publicado),
      placarPublicado: bool(linha.placar_publicado),
    },
  };

  // só encerra um jogo real quando as duas turmas estão definidas
  if (string(linha.forma_vitoria) !== "bye") {
    const { dados: alteracao, resultadoMudou } = await validarAlteracaoPartida(
      linha,
      dados,
      edicaoAberta,
    );
    if (
      resultadoMudou &&
      ["encerrada", "wo"].includes(alteracao.situacao) &&
      (!alteracao.participanteAId || !alteracao.participanteBId)
    ) {
      throw new ErroEventos("Aguarde a definição das duas turmas antes de encerrar o jogo.");
    }
    if (
      resultadoMudou &&
      alteracao.situacao === "encerrada" &&
      placarObrigatorio(string(linha.modalidade)) &&
      (alteracao.placarA === null || alteracao.placarB === null)
    ) {
      throw new ErroEventos("Informe os dois placares ou escolha vitória por W.O.");
    }
  }

  // mantém o histórico e a confirmação das correções
  return {
    item: await salvarPartida(partidaId, dados, confirmarImpacto, motivo, edicaoAberta, inicio),
  };
}

export const registrarResultadoPartida = (
  id: unknown,
  valor: unknown,
  confirmarImpacto = false,
  motivo = "",
  edicao?: Edicao,
) =>
  comVersaoAtual((inicio) => salvarResultado(id, valor, confirmarImpacto, motivo, edicao, inicio));

async function salvarResultado(
  partidaIdRecebido: unknown,
  valor: unknown,
  confirmarImpacto: boolean,
  motivo: string,
  edicao: Edicao | undefined,
  inicio: Estados,
) {
  const partidaId = idPositivo(partidaIdRecebido, "partida");
  const d1 = getD1();
  const doJogo = await fixarEstado("jogo", partidaId, inicio);
  const linha = await d1
    .prepare("SELECT * FROM partidas WHERE id = ? AND ativo = 1")
    .bind(partidaId)
    .first<Linha>();
  if (!linha) throw new ErroEventos("Partida não encontrada.", 404);
  const campeonatoId = numero(linha.campeonato_id);
  const { dados } = await validarAlteracaoPartida(linha, valor, edicao);
  const conferencias = [doJogo, ...(await fixarDestinos(dados, inicio))];
  await validarReferenciasPartida(campeonatoId, partidaId, dados);
  const motivoNormalizado = textoFiltro(motivo, 1000);
  const vinculoMudou =
    dados.proximaPartidaId !== nuloNumero(linha.proxima_partida_id) ||
    dados.proximaPosicao !== string(linha.proxima_posicao);
  if (vinculoMudou && nuloNumero(linha.vencedor_id)) {
    return atualizarVinculoPartidaComResultado(
      linha,
      dados,
      confirmarImpacto,
      motivoNormalizado,
      conferencias,
    );
  }
  if (resultadoConsolidado(linha) && resultadoDivergiu(linha, dados) && !motivoNormalizado) {
    throw new ErroEventos("Informe o motivo da correção do resultado.");
  }
  const origemParaAvanco: Linha = {
    ...linha,
    proxima_partida_id: dados.proximaPartidaId,
    proxima_posicao: dados.proximaPosicao,
  };
  // o lote usa os mesmos jogos lidos para calcular o impacto
  const lidas = new Map<number, Linha>();
  const impactos = await coletarImpactosResultado(origemParaAvanco, dados.vencedorId, lidas);
  const impacto: ImpactoResultado = {
    exigeConfirmacao: impactos.length > 0,
    partidasAfetadas: impactos.map((item) => ({
      id: numero(item.id),
      fase: string(item.fase_nome),
      participanteAtual: string(item.participante_atual),
      resultadoPosteriorPreenchido: resultadoPreenchido(item),
    })),
    mensagem: impactos.length
      ? "A correção altera participantes ou resultados de partidas posteriores. Confirme para aplicar e preservar o histórico."
      : "O resultado pode ser salvo sem alterar partidas já preenchidas.",
  };
  if (impacto.exigeConfirmacao && !confirmarImpacto)
    throw new ErroEventos(impacto.mensagem, 409, impacto);

  const valoresNovos = await valoresPartida(campeonatoId, dados);
  const resultadoNovo = resumoAuditoria(dados, valoresNovos);
  const comandos: D1PreparedStatement[] = [
    ...conferencias,
    d1
      .prepare(
        `INSERT INTO historico_resultados_partida
      (partida_id, resultado_anterior_json, resultado_novo_json, impacto_json, motivo)
      VALUES (?, ?, ?, ?, ?)`,
      )
      .bind(
        partidaId,
        JSON.stringify(resumoAuditoriaLinha(linha)),
        JSON.stringify(resultadoNovo),
        JSON.stringify(impacto.partidasAfetadas),
        motivoNormalizado,
      ),
    d1
      .prepare(`${sqlAtualizarPartida} WHERE id = ?`)
      .bind(...valoresNovos, numero(linha.versao), partidaId),
  ];

  // encaminha o novo vencedor; correções confirmadas limpam resultados dependentes com histórico próprio
  // um primeiro resultado pode já configurar seu destino; nesse caso o
  // vencedor deve seguir o vínculo novo, e não o snapshot anterior da linha
  let origem: Linha = origemParaAvanco;
  let novoVencedorId = dados.vencedorId;
  let novoVencedorNome = novoVencedorId ? await nomeParticipante(novoVencedorId) : "";
  const visitados = new Set<number>();
  while (origem.proxima_partida_id && !visitados.has(numero(origem.proxima_partida_id))) {
    const proximaId = numero(origem.proxima_partida_id);
    visitados.add(proximaId);
    const proxima = lidas.get(proximaId) ?? (await lerProximaPartida(proximaId));
    if (!proxima || numero(proxima.campeonato_id) !== campeonatoId) break;
    const posicao = string(origem.proxima_posicao);
    const colunaId = posicao === "a" ? "participante_a_id" : "participante_b_id";
    const colunaNome = posicao === "a" ? "participante_a_nome" : "participante_b_nome";
    const participanteAtualId = nuloNumero(proxima[colunaId]);
    const precisaLimpar = resultadoPreenchido(proxima) && participanteAtualId !== novoVencedorId;
    if (precisaLimpar) {
      comandos.push(
        d1
          .prepare(
            `INSERT INTO historico_resultados_partida
          (partida_id, resultado_anterior_json, resultado_novo_json, impacto_json, motivo)
          VALUES (?, ?, ?, ?, ?)`,
          )
          .bind(
            proximaId,
            JSON.stringify(resumoResultadoLinha(proxima)),
            JSON.stringify({
              vencedorId: null,
              placarA: null,
              placarB: null,
              situacao: "data_a_definir",
            }),
            JSON.stringify([{ origemPartidaId: partidaId }]),
            motivoNormalizado || "Correção de resultado anterior",
          ),
        d1
          .prepare(
            `UPDATE partidas SET ${colunaId} = ?, ${colunaNome} = ?, placar_a = NULL, placar_b = NULL,
          vencedor_id = NULL, vencedor_nome = '', forma_vitoria = '', situacao = CASE WHEN data = '' THEN 'data_a_definir' ELSE 'agendada' END,
          atualizado_em = CURRENT_TIMESTAMP, ${versaoConferida} WHERE id = ?`,
          )
          .bind(novoVencedorId, novoVencedorNome, numero(proxima.versao), proximaId),
      );
      origem = proxima;
      // o resultado posterior foi invalidado; portanto seu antigo vencedor também deixa de avançar
      novoVencedorId = null;
      novoVencedorNome = "";
      continue;
    }
    comandos.push(
      d1
        .prepare(
          `UPDATE partidas SET ${colunaId} = ?, ${colunaNome} = ?, atualizado_em = CURRENT_TIMESTAMP, ${versaoConferida} WHERE id = ?`,
        )
        .bind(novoVencedorId, novoVencedorNome, numero(proxima.versao), proximaId),
    );
    break;
  }
  comandos.push(
    d1
      .prepare(
        `UPDATE campeonatos SET fase_atual = COALESCE(
    (SELECT f.nome FROM partidas p INNER JOIN fases_campeonato f ON f.id = p.fase_id
      WHERE p.campeonato_id = ? AND p.ativo = 1 AND f.ativo = 1
        AND p.situacao NOT IN ('encerrada', 'wo', 'cancelada')
      ORDER BY f.ordem, p.ordem, p.id LIMIT 1),
    (SELECT f.nome FROM fases_campeonato f
      WHERE f.campeonato_id = ? AND f.ativo = 1 ORDER BY f.ordem DESC, f.id DESC LIMIT 1),
    fase_atual
  ), atualizado_em = CURRENT_TIMESTAMP WHERE id = ?`,
      )
      .bind(campeonatoId, campeonatoId, campeonatoId),
  );
  await d1.batch(comandos).catch((erro) => converterErroUnico(erro, posicaoOcupada));
  return { item: await obterPartida(campeonatoId, partidaId, true), impacto };
}

export const definirCampeaoCampeonato = (
  campeonatoId: unknown,
  participanteId: unknown,
  confirmarDiferente = false,
) =>
  comVersaoAtual((inicio) =>
    salvarCampeao(campeonatoId, participanteId, confirmarDiferente, inicio),
  );

async function salvarCampeao(
  campeonatoIdRecebido: unknown,
  participanteIdRecebido: unknown,
  confirmarDiferente: boolean,
  inicio: Estados,
) {
  const campeonatoId = idPositivo(campeonatoIdRecebido, "campeonato");
  const conferencia = await fixarEstado("chave", campeonatoId, inicio);
  const participanteId = idPositivo(participanteIdRecebido, "campeão");
  const participante = await exigirParticipanteDoCampeonato(campeonatoId, participanteId);
  const campeao = nomeLinhaParticipante(participante);
  const final = await lerFinalDoMataMata(campeonatoId);
  const diferente = final !== null && nuloNumero(final.vencedor_id) !== participanteId;
  const vencedor = string(final?.vencedor_nome);
  if (diferente && !confirmarDiferente)
    throw new ErroEventos(
      vencedor
        ? `A final foi vencida por ${vencedor}. Confirme para registrar ${campeao} como campeão mesmo assim.`
        : `A final ainda não tem vencedor registrado. Confirme para registrar ${campeao} como campeão mesmo assim.`,
      409,
    );
  const resultado = final && JSON.stringify(resumoAuditoriaLinha(final));
  await getD1().batch([
    conferencia,
    ...(final
      ? [
          // a final não pode mudar entre a conferência e a gravação
          getD1()
            .prepare(
              "UPDATE partidas SET versao = CASE WHEN versao = ? THEN versao END WHERE id = ?",
            )
            .bind(numero(final.versao), final.id),
        ]
      : []),
    ...(final && diferente
      ? [
          getD1()
            .prepare(
              `INSERT INTO historico_resultados_partida
        (partida_id, resultado_anterior_json, resultado_novo_json, impacto_json, motivo)
        VALUES (?, ?, ?, '[]', ?)`,
            )
            .bind(
              final.id,
              resultado,
              resultado,
              `Campeão diferente do vencedor da final. Campeão definido: ${campeao}. Vencedor da final: ${vencedor || "não registrado"}.`,
            ),
        ]
      : []),
    getD1()
      .prepare(
        `INSERT INTO campeoes_campeonato (campeonato_id, participante_id, nome)
      VALUES (?, ?, ?) ON CONFLICT(campeonato_id) DO UPDATE SET participante_id = excluded.participante_id,
      nome = excluded.nome, definido_em = CURRENT_TIMESTAMP`,
      )
      .bind(campeonatoId, participanteId, campeao),
    getD1()
      .prepare(
        `UPDATE campeonatos SET situacao = 'encerrado', atualizado_em = CURRENT_TIMESTAMP WHERE id = ?`,
      )
      .bind(campeonatoId),
  ]);
  return (await obterCampeonato(campeonatoId, true)).item;
}

// encontra o jogo que decide o mata-mata, sem confundir com a disputa do terceiro lugar
async function lerFinalDoMataMata(campeonatoId: number) {
  return getD1()
    .prepare(
      `SELECT p.* FROM partidas p INNER JOIN fases_campeonato f ON f.id = p.fase_id
    INNER JOIN campeonatos c ON c.id = p.campeonato_id
    WHERE c.id = ? AND c.formato = 'mata_mata' AND p.ativo = 1 AND f.ativo = 1
      AND f.tipo <> 'terceiro_lugar' AND p.situacao <> 'cancelada' AND p.proxima_partida_id IS NULL
    ORDER BY lower(trim(f.nome)) = 'final' DESC, f.ordem DESC, p.ordem, p.id LIMIT 1`,
    )
    .bind(campeonatoId)
    .first<Linha>();
}

export async function criarDocumentoCampeonato(campeonatoIdRecebido: unknown, valor: unknown) {
  const campeonatoId = idPositivo(campeonatoIdRecebido, "campeonato");
  await exigirExistente("campeonatos", campeonatoId, "Interclasse não encontrado.");
  const dados = validarDocumento(valor);
  const linha = await getD1()
    .prepare(
      `INSERT INTO documentos_campeonato
    (campeonato_id, titulo, tipo, descricao, arquivo_chave, arquivo_url, link_externo, ordem, publicado, ativo)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
    )
    .bind(
      campeonatoId,
      dados.titulo,
      dados.tipo,
      dados.descricao,
      dados.arquivoChave,
      dados.arquivoUrl,
      dados.linkExterno,
      dados.ordem,
      binario(dados.publicado),
      binario(dados.ativo),
    )
    .first<Linha>();
  return formatarDocumento(linha!, true);
}

export async function atualizarDocumentoCampeonato(idRecebido: unknown, valor: unknown) {
  const id = idPositivo(idRecebido, "documento");
  const linha = await getD1()
    .prepare("SELECT * FROM documentos_campeonato WHERE id = ?")
    .bind(id)
    .first<Linha>();
  if (!linha) throw new ErroEventos("Documento do campeonato não encontrado.", 404);
  const dados = validarDocumento({ ...formatarDocumento(linha, true), ...(valor as object) });
  const d1 = getD1();
  await d1.batch([
    marcarAnexo("documentos_campeonato", id, dados),
    d1
      .prepare(
        `UPDATE documentos_campeonato SET titulo = ?, tipo = ?, descricao = ?, arquivo_chave = ?,
    arquivo_url = ?, link_externo = ?, ordem = ?, publicado = ?, ativo = ?, atualizado_em = CURRENT_TIMESTAMP WHERE id = ?`,
      )
      .bind(
        dados.titulo,
        dados.tipo,
        dados.descricao,
        dados.arquivoChave,
        dados.arquivoUrl,
        dados.linkExterno,
        dados.ordem,
        binario(dados.publicado),
        binario(dados.ativo),
        id,
      ),
  ]);
  const atualizada = await getD1()
    .prepare("SELECT * FROM documentos_campeonato WHERE id = ?")
    .bind(id)
    .first<Linha>();
  return formatarDocumento(atualizada!, true);
}

export async function arquivarDocumentoCampeonato(idRecebido: unknown) {
  const id = idPositivo(idRecebido, "documento");
  await exigirExistente("documentos_campeonato", id, "Documento do campeonato não encontrado.");
  await getD1()
    .prepare(
      "UPDATE documentos_campeonato SET ativo = 0, atualizado_em = CURRENT_TIMESTAMP WHERE id = ?",
    )
    .bind(id)
    .run();
  return { arquivado: true, id };
}

export async function criarAtualizacaoCampeonato(campeonatoIdRecebido: unknown, valor: unknown) {
  const campeonatoId = idPositivo(campeonatoIdRecebido, "campeonato");
  await exigirExistente("campeonatos", campeonatoId, "Interclasse não encontrado.");
  const dados = validarAtualizacaoCampeonato(valor);
  const linha = await getD1()
    .prepare(
      `INSERT INTO atualizacoes_campeonato
    (campeonato_id, titulo, texto, data, ordem, publicado, ativo) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING *`,
    )
    .bind(
      campeonatoId,
      dados.titulo,
      dados.texto,
      dados.data,
      dados.ordem,
      binario(dados.publicado),
      binario(dados.ativo),
    )
    .first<Linha>();
  return formatarAtualizacao(linha!, true);
}

export async function atualizarAtualizacaoCampeonato(idRecebido: unknown, valor: unknown) {
  const id = idPositivo(idRecebido, "atualização");
  const linha = await getD1()
    .prepare("SELECT * FROM atualizacoes_campeonato WHERE id = ?")
    .bind(id)
    .first<Linha>();
  if (!linha) throw new ErroEventos("Atualização do campeonato não encontrada.", 404);
  const dados = validarAtualizacaoCampeonato({
    ...formatarAtualizacao(linha, true),
    ...(valor as object),
  });
  await getD1()
    .prepare(
      `UPDATE atualizacoes_campeonato SET titulo = ?, texto = ?, data = ?, ordem = ?, publicado = ?,
    ativo = ?, atualizado_em = CURRENT_TIMESTAMP WHERE id = ?`,
    )
    .bind(
      dados.titulo,
      dados.texto,
      dados.data,
      dados.ordem,
      binario(dados.publicado),
      binario(dados.ativo),
      id,
    )
    .run();
  const atualizada = await getD1()
    .prepare("SELECT * FROM atualizacoes_campeonato WHERE id = ?")
    .bind(id)
    .first<Linha>();
  return formatarAtualizacao(atualizada!, true);
}

export async function arquivarAtualizacaoCampeonato(idRecebido: unknown) {
  const id = idPositivo(idRecebido, "atualização");
  await exigirExistente("atualizacoes_campeonato", id, "Atualização do campeonato não encontrada.");
  await getD1()
    .prepare(
      "UPDATE atualizacoes_campeonato SET ativo = 0, atualizado_em = CURRENT_TIMESTAMP WHERE id = ?",
    )
    .bind(id)
    .run();
  return { arquivado: true, id };
}

// ---------------------------------------------------------------------------
// reuniões, atas, votações e presenças

function consultarReunioes(parametros: URLSearchParams, todos = false): ConsultaDaLista {
  const { pagina, limite, offset } = paginacao(parametros);
  const filtros: Filtros = { sql: [], valores: [] };
  if (todos && parametros.get("areaResponsavel"))
    adicionarIgual(filtros, "r.area_responsavel", parametros.get("areaResponsavel"));
  const situacao = textoFiltro(parametros.get("situacao"), 40);
  if (!todos) filtros.sql.push("r.publicado = 1", "r.ativo = 1", "r.arquivado_em IS NULL");
  if (situacao && situacao !== "arquivado") adicionarIgual(filtros, "r.situacao", situacao);
  filtrarPeriodo(filtros, parametros, todos, {
    arquivado: "r.arquivado_em",
    inicio: "substr(r.data, 1, 4)",
  });
  adicionarIgualSePresente(
    filtros,
    "substr(r.data, 6, 2)",
    normalizarMes(parametros.get("mes")),
    2,
  );
  adicionarIgualSePresente(filtros, "r.tipo", parametros.get("tipo"), 40);
  adicionarIgualSePresente(filtros, "r.turno", parametros.get("turno"), 20);
  const nivel = textoFiltro(parametros.get("nivel") ?? parametros.get("nivelEnsino"), 120);
  if (nivel) adicionarBusca(filtros, ["r.niveis_ensino"], nivel);
  const busca = textoFiltro(parametros.get("busca"), 120);
  if (busca) adicionarBusca(filtros, ["r.titulo", "r.descricao_curta", "r.resumo"], busca);
  const where = clausulaWhere(filtros);
  const d1 = getD1();
  const ordem = "ORDER BY CASE WHEN r.data = '' THEN 1 ELSE 0 END, r.data DESC, r.id DESC";
  // conta as presenças só das reuniões da página e quando alguém vai ver o número
  const contar = todos ? "1" : "r.quantidade_participantes_publicada";
  return {
    pagina,
    limite,
    lista: d1
      .prepare(
        `SELECT r.*, CASE WHEN ${contar} THEN (SELECT COUNT(*) FROM presencas_reuniao p
        WHERE p.reuniao_id = r.id AND p.ativo = 1 AND p.situacao = 'presente') END AS quantidade_presentes
      FROM (SELECT r.* FROM reunioes r ${where} ${ordem} LIMIT ? OFFSET ?) r ${ordem}`,
      )
      .bind(...filtros.valores, limite, offset),
    total: d1
      .prepare(`SELECT COUNT(*) AS total FROM reunioes r ${where}`)
      .bind(...filtros.valores),
  };
}

export async function listarReunioes(
  parametros: URLSearchParams,
  todos = false,
): Promise<ListaPaginada<ReuniaoPublica | ReuniaoAdministrativa>> {
  return lerLista(consultarReunioes(parametros, todos), (linhas) =>
    linhas.map((linha) => formatarReuniao(linha, todos)),
  );
}

export async function obterReuniao(
  identificador: string | number,
  todos = false,
): Promise<DetalheReuniao<ReuniaoPublica | ReuniaoAdministrativa>> {
  const linha = await buscarPorIdOuSlug(
    "reunioes",
    identificador,
    todos ? "1 = 1" : "publicado = 1 AND ativo = 1 AND arquivado_em IS NULL",
  );
  if (!linha) throw new ErroEventos("Reunião não encontrada.", 404);
  const reuniaoId = numero(linha.id);
  const d1 = getD1();
  const [quantidade, itens, votacoes, opcoes, documentos, presencas] = await d1.batch([
    d1
      .prepare(
        "SELECT COUNT(*) AS total FROM presencas_reuniao WHERE reuniao_id = ? AND ativo = 1 AND situacao = 'presente'",
      )
      .bind(reuniaoId),
    d1
      .prepare(
        `SELECT * FROM itens_reuniao WHERE reuniao_id = ? AND ativo = 1 ${todos ? "" : "AND publicado = 1"} ORDER BY tipo, ordem, id`,
      )
      .bind(reuniaoId),
    d1
      .prepare(
        `SELECT * FROM votacoes_reuniao WHERE reuniao_id = ? AND ativo = 1 ${todos ? "" : "AND publicado = 1 AND interno = 0"} ORDER BY ordem, id`,
      )
      .bind(reuniaoId),
    d1
      .prepare(
        `SELECT o.* FROM opcoes_votacao_reuniao o INNER JOIN votacoes_reuniao v ON v.id = o.votacao_id
      WHERE v.reuniao_id = ? AND o.ativo = 1 AND v.ativo = 1 ${todos ? "" : "AND v.publicado = 1 AND v.interno = 0"}
      ORDER BY o.votacao_id, o.ordem, o.id`,
      )
      .bind(reuniaoId),
    d1
      .prepare(
        `SELECT * FROM documentos_reuniao WHERE reuniao_id = ? AND ativo = 1 ${todos ? "" : "AND publicado = 1"} ORDER BY tipo, ordem, id`,
      )
      .bind(reuniaoId),
    d1
      .prepare(
        `SELECT p.*, r.nome AS nome_do_mandato FROM presencas_reuniao p
      LEFT JOIN representantes r ON r.id = p.representante_id
      WHERE p.reuniao_id = ? AND p.ativo = 1 ${todos ? "" : "AND p.publicado = 1"}
      ORDER BY p.turma_normalizada_snapshot, p.funcao_snapshot, p.nome_snapshot COLLATE NOCASE, p.id`,
      )
      .bind(reuniaoId),
  ]);
  const quantidadePresentes = totalDaContagem(quantidade.results as Linha[]);
  const opcoesFormatadas = (opcoes.results as Linha[]).map(formatarOpcaoVotacaoComVinculo);
  return {
    item: formatarReuniao({ ...linha, quantidade_presentes: quantidadePresentes }, todos),
    itens: (itens.results as Linha[]).map((item) => formatarItemReuniao(item, todos)),
    votacoes: (votacoes.results as Linha[]).map((votacao) =>
      formatarVotacao(votacao, opcoesFormatadas, todos),
    ),
    documentos: (documentos.results as Linha[]).map((documento) =>
      formatarDocumento(documento, todos),
    ),
    presencas: (todos
      ? (presencas.results as Linha[])
      : ordenarPeloNomeMostrado(
          presencas.results as Linha[],
          ["turma_normalizada_snapshot", "funcao_snapshot", ""],
          nomeDaPresenca,
        )
    ).map((presenca) => formatarPresenca(presenca, todos)),
  };
}

export async function criarReuniao(valor: unknown, escolherArea = manterArea) {
  const dados = validarReuniao(valor);
  const recebido = objetoRecebido(valor);
  const membros = await prepararMembrosGecep(recebido.membrosGecepPresentes, [], dados.publicado);
  const documentos = documentosNovosReuniao(recebido.documentosNovos);
  if (!dados.slug) throw new ErroEventos("Não foi possível criar o endereço da reunião.");
  let linha: Linha | null = null;
  try {
    // salva a reunião e os anexos juntos para não deixar uma publicação incompleta
    const d1 = getD1();
    const resultados = await d1.batch([
      d1
        .prepare(`${sqlInserirReuniao} RETURNING *`)
        .bind(...valoresReuniao(dados), JSON.stringify(membros), escolherArea()),
      ...documentos.map((documento) =>
        d1
          .prepare(
            `INSERT INTO documentos_reuniao
        (reuniao_id, titulo, tipo, descricao, arquivo_chave, arquivo_url, link_externo, data, ordem, publicado, ativo)
        SELECT id, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? FROM reunioes WHERE slug = ?`,
          )
          .bind(...valoresDocumento(documento), dados.slug),
      ),
    ]);
    linha = (resultados[0].results[0] as Linha) || null;
  } catch (erro) {
    converterErroUnico(erro, "Já existe uma reunião com esse endereço.");
  }
  if (!linha) throw new ErroEventos("Não foi possível criar a reunião.", 500);
  return (await obterReuniao(numero(linha.id), true)).item;
}

export const atualizarReuniao = (
  idRecebido: unknown,
  valor: unknown,
  edicao?: Edicao,
  escolherArea = manterArea,
) => comVersaoAtual((inicio) => salvarReuniao(idRecebido, valor, edicao, escolherArea, inicio));

async function salvarReuniao(
  idRecebido: unknown,
  valor: unknown,
  edicao: Edicao | undefined,
  escolherArea: EscolherArea,
  inicio: Estados,
) {
  const id = idPositivo(idRecebido, "reunião");
  const conferencia = await fixarEstado("reuniao", id, inicio);
  const existente = (await obterReuniao(id, true)).item as ReuniaoAdministrativa;
  const area = escolherArea(existente.areaResponsavel);
  const recebido = conferirEdicao(existente, valor as Record<string, unknown>, edicao);
  const estado = visibilidadeAoSalvar(existente, recebido);
  const dados = validarReuniao({ ...existente, ...recebido, ...estado }, existente.slug);
  const membros = await prepararMembrosGecep(
    recebido.membrosGecepPresentes,
    existente.membrosGecepPresentes,
    dados.publicado,
  );
  const documentos = documentosNovosReuniao(recebido.documentosNovos);
  try {
    const d1 = getD1();
    await d1.batch([
      conferencia,
      d1
        .prepare(`${sqlAtualizarReuniao}, ${dataDoArquivo} WHERE id = ?`)
        .bind(
          ...valoresReuniao(dados),
          JSON.stringify(membros),
          area,
          existente.versao,
          binario(estado.arquivar),
          binario(dados.publicado),
          id,
        ),
      ...documentos.map((documento) =>
        d1
          .prepare(
            `INSERT INTO documentos_reuniao
        (reuniao_id, titulo, tipo, descricao, arquivo_chave, arquivo_url, link_externo, data, ordem, publicado, ativo)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(id, ...valoresDocumento(documento)),
      ),
    ]);
  } catch (erro) {
    converterErroUnico(erro, "Já existe uma reunião com esse endereço.");
  }
  return { ...(await obterReuniao(id, true)).item, versao: existente.versao + 1 };
}

export async function arquivarReuniao(idRecebido: unknown) {
  const id = idPositivo(idRecebido, "reunião");
  await exigirExistente("reunioes", id, "Reunião não encontrada.");
  await arquivarRegistro("reunioes", id);
  return { arquivado: true, id };
}

export async function excluirRascunhoReuniao(idRecebido: unknown) {
  const id = await exigirRascunhoExcluivel("reunioes", idRecebido, "Reunião não encontrada.");
  const d1 = getD1();
  await d1.batch([
    d1
      .prepare(
        "DELETE FROM opcoes_votacao_reuniao WHERE votacao_id IN (SELECT id FROM votacoes_reuniao WHERE reuniao_id = ?)",
      )
      .bind(id),
    d1.prepare("DELETE FROM votacoes_reuniao WHERE reuniao_id = ?").bind(id),
    d1.prepare("DELETE FROM itens_reuniao WHERE reuniao_id = ?").bind(id),
    d1.prepare("DELETE FROM documentos_reuniao WHERE reuniao_id = ?").bind(id),
    d1.prepare("DELETE FROM presencas_reuniao WHERE reuniao_id = ?").bind(id),
    d1.prepare("DELETE FROM reunioes WHERE id = ?").bind(id),
  ]);
  return { excluido: true, id };
}

// confere todos os anexos antes de salvar qualquer parte da reunião
function documentosNovosReuniao(valor: unknown) {
  if (valor === undefined) return [];
  if (!Array.isArray(valor) || valor.length > 30)
    throw new ErroEventos("Adicione no máximo 30 documentos por salvamento.");
  return valor.map(validarDocumento);
}

export async function criarItemReuniao(reuniaoIdRecebido: unknown, valor: unknown) {
  const reuniaoId = idPositivo(reuniaoIdRecebido, "reunião");
  await exigirExistente("reunioes", reuniaoId, "Reunião não encontrada.");
  const dados = validarItemReuniao(valor);
  const linha = await getD1()
    .prepare(`${sqlInserirItemReuniao} RETURNING *`)
    .bind(reuniaoId, ...valoresItemReuniao(dados))
    .first<Linha>();
  return formatarItemReuniao(linha!, true);
}

export async function atualizarItemReuniao(idRecebido: unknown, valor: unknown) {
  const id = idPositivo(idRecebido, "item da reunião");
  const linha = await getD1()
    .prepare("SELECT * FROM itens_reuniao WHERE id = ?")
    .bind(id)
    .first<Linha>();
  if (!linha) throw new ErroEventos("Item da reunião não encontrado.", 404);
  const dados = validarItemReuniao({ ...formatarItemReuniao(linha, true), ...(valor as object) });
  await getD1()
    .prepare(`${sqlAtualizarItemReuniao} WHERE id = ?`)
    .bind(...valoresItemReuniao(dados), id)
    .run();
  const atualizado = await getD1()
    .prepare("SELECT * FROM itens_reuniao WHERE id = ?")
    .bind(id)
    .first<Linha>();
  return formatarItemReuniao(atualizado!, true);
}

export async function criarDocumentoReuniao(reuniaoIdRecebido: unknown, valor: unknown) {
  const reuniaoId = idPositivo(reuniaoIdRecebido, "reunião");
  await exigirExistente("reunioes", reuniaoId, "Reunião não encontrada.");
  const dados = validarDocumento(valor);
  const linha = await getD1()
    .prepare(
      `INSERT INTO documentos_reuniao
    (reuniao_id, titulo, tipo, descricao, arquivo_chave, arquivo_url, link_externo, data, ordem, publicado, ativo)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
    )
    .bind(reuniaoId, ...valoresDocumento(dados))
    .first<Linha>();
  return formatarDocumento(linha!, true);
}

export async function atualizarDocumentoReuniao(idRecebido: unknown, valor: unknown) {
  const id = idPositivo(idRecebido, "documento");
  const linha = await getD1()
    .prepare("SELECT * FROM documentos_reuniao WHERE id = ?")
    .bind(id)
    .first<Linha>();
  if (!linha) throw new ErroEventos("Documento não encontrado.", 404);
  const dados = validarDocumento({ ...formatarDocumento(linha, true), ...(valor as object) });
  await salvarDocumento("documentos_reuniao", id, dados);
  const atualizado = await getD1()
    .prepare("SELECT * FROM documentos_reuniao WHERE id = ?")
    .bind(id)
    .first<Linha>();
  return formatarDocumento(atualizado!, true);
}

export const criarVotacaoReuniao = (reuniaoId: unknown, valor: unknown) =>
  comVersaoAtual((inicio) => inserirVotacao(reuniaoId, valor, inicio));

async function inserirVotacao(reuniaoIdRecebido: unknown, valor: unknown, inicio: Estados) {
  const reuniaoId = idPositivo(reuniaoIdRecebido, "reunião");
  const reuniao = await reservarReuniao(reuniaoId, inicio);
  const dados = validarVotacao(valor);
  const d1 = getD1();
  // dentro do lote, a votação mais nova da reunião é a que acabou de entrar
  const resultados = await d1.batch<Linha>([
    ...reuniao,
    d1.prepare(`${sqlInserirVotacao} RETURNING id`).bind(reuniaoId, ...valoresVotacao(dados)),
    ...(dados.opcoes ?? []).map((opcao) =>
      d1
        .prepare(
          `${sqlInserirOpcaoVotacao} SELECT MAX(id), ?, ?, ?, ? FROM votacoes_reuniao WHERE reuniao_id = ?`,
        )
        .bind(...valoresOpcao(opcao), reuniaoId),
    ),
  ]);
  return obterVotacao(numero(resultados[reuniao.length].results[0].id), true);
}

// guarda a versão da reunião para o lote inteiro ser refeito se ela mudar no meio
async function reservarReuniao(id: number, inicio: Estados) {
  const d1 = getD1();
  const conferencia = await fixarEstado("reuniao", id, inicio);
  const versao = await d1
    .prepare("SELECT versao FROM reunioes WHERE id = ?")
    .bind(id)
    .first<number>("versao");
  if (versao === null) throw new ErroEventos("Reunião não encontrada.", 404);
  return [
    conferencia,
    d1.prepare(`UPDATE reunioes SET ${versaoConferida} WHERE id = ?`).bind(versao, id),
  ];
}

export const atualizarVotacaoReuniao = (idRecebido: unknown, valor: unknown) =>
  comVersaoAtual((inicio) => salvarVotacao(idRecebido, valor, inicio));

async function salvarVotacao(idRecebido: unknown, valor: unknown, inicio: Estados) {
  const id = idPositivo(idRecebido, "votação");
  const recebido = objetoRecebido(valor);
  const d1 = getD1();
  const reuniaoId = await d1
    .prepare("SELECT reuniao_id FROM votacoes_reuniao WHERE id = ?")
    .bind(id)
    .first<number>("reuniao_id");
  if (!reuniaoId) throw new ErroEventos("Votação não encontrada.", 404);
  const comandos = await reservarReuniao(reuniaoId, inicio);
  const existente = await obterVotacao(id, true);
  const dados = validarVotacao({ ...existente, opcoes: undefined, ...recebido });
  comandos.push(
    d1.prepare(`${sqlAtualizarVotacao} WHERE id = ?`).bind(...valoresVotacao(dados), id),
  );
  if (dados.opcoes) {
    const salvas = new Set(existente.opcoes.map((opcao) => opcao.id));
    const mantidas = dados.opcoes.flatMap((opcao) => opcao.id ?? []);
    if (mantidas.some((opcao) => !salvas.has(opcao)))
      throw new ErroEventos("Uma opção não pertence a esta votação.");
    comandos.push(
      d1
        .prepare(
          `UPDATE opcoes_votacao_reuniao SET ativo = 0
        WHERE votacao_id = ? AND id NOT IN (SELECT value FROM json_each(?))`,
        )
        .bind(id, JSON.stringify(mantidas)),
      ...dados.opcoes.map((opcao) =>
        opcao.id
          ? d1
              .prepare(
                `UPDATE opcoes_votacao_reuniao SET texto = ?, quantidade_votos = ?, ordem = ?, ativo = ? WHERE id = ?`,
              )
              .bind(...valoresOpcao(opcao), opcao.id)
          : d1
              .prepare(`${sqlInserirOpcaoVotacao} VALUES (?, ?, ?, ?, ?)`)
              .bind(id, ...valoresOpcao(opcao)),
      ),
    );
  }
  await d1.batch(comandos);
  return obterVotacao(id, true);
}

export async function criarPresencaReuniao(reuniaoIdRecebido: unknown, valor: unknown) {
  const reuniaoId = idPositivo(reuniaoIdRecebido, "reunião");
  await exigirExistente("reunioes", reuniaoId, "Reunião não encontrada.");
  const recebido = objetoRecebido(valor);
  const preliminar = validarPresenca(recebido);
  let dados = preliminar;
  if (preliminar.representanteId) {
    const representante = await getD1()
      .prepare(
        `SELECT * FROM representantes
      WHERE id = ? AND ativo = 1 AND arquivado_em IS NULL`,
      )
      .bind(preliminar.representanteId)
      .first<Linha>();
    if (!representante) throw new ErroEventos("Representante ativo não encontrado.", 404);
    // quando há vínculo, o snapshot é sempre derivado da fonte persistida;
    // uma presença não pode associar o id de uma pessoa ao nome de outra
    dados = validarPresenca({
      ...recebido,
      representanteId: preliminar.representanteId,
      nomeSnapshot: string(representante.nome_exibicao) || string(representante.nome),
      nivelEnsinoSnapshot: string(representante.nivel_ensino),
      serieSnapshot: string(representante.serie),
      turmaSnapshot: string(representante.turma),
      turnoSnapshot: string(representante.turno),
      funcaoSnapshot: string(representante.funcao),
    });
  }
  let linha: Linha | null = null;
  try {
    linha = await getD1()
      .prepare(`${sqlInserirPresenca} RETURNING *`)
      .bind(reuniaoId, ...valoresPresenca(dados))
      .first<Linha>();
  } catch (erro) {
    converterErroUnico(erro, "Este representante já está na lista de presença.");
  }
  return formatarPresenca(linha!, true);
}

export async function atualizarPresencaReuniao(
  idRecebido: unknown,
  valor: unknown,
  original?: unknown,
) {
  const id = idPositivo(idRecebido, "registro de presença");
  await salvarPresenca(id, valor, original);
  const linha = await getD1()
    .prepare("SELECT * FROM presencas_reuniao WHERE id = ?")
    .bind(id)
    .first<Linha>();
  return formatarPresenca(linha!, true);
}

// grava só o que a pessoa mudou e devolve se alguma coluna foi alterada
async function salvarPresenca(
  id: number,
  valor: unknown,
  original: unknown,
  reuniaoId: number | null = null,
) {
  const recebido = objetoRecebido(valor);
  const daTela = original === undefined ? {} : objetoRecebido(original);
  const d1 = getD1();
  // outra gravação no meio do pedido faz tudo ser conferido de novo
  for (let tentativa = 1; tentativa <= 4; tentativa += 1) {
    const linha = await d1
      .prepare("SELECT * FROM presencas_reuniao WHERE id = ?")
      .bind(id)
      .first<Linha>();
    if (!linha) throw new ErroEventos("Presença não encontrada.", reuniaoId ? 400 : 404);
    if (
      (reuniaoId && numero(linha.reuniao_id) !== reuniaoId) ||
      (!bool(linha.ativo) && recebido.ativo === undefined)
    )
      throw new ErroEventos("Esta presença não está mais na lista da reunião.");
    const existente = formatarPresenca(linha, true);
    const ler = (dados: object) => valoresPresenca(validarPresenca({ ...existente, ...dados }));
    const [atuais, antigos, novos] = [ler({}), ler(daTela), ler(recebido)];
    const mudou = (coluna: string) => {
      const posicao = colunasPresenca.indexOf(coluna);
      return novos[posicao] !== atuais[posicao];
    };
    // um nome trocado ou outro vínculo faria a ata mostrar o nome completo
    if (mudou("representante_id") || (linha.representante_id && mudou("nome_snapshot")))
      throw new ErroEventos(
        "A pessoa e o nome desta presença ficam como no dia da reunião e não podem ser trocados.",
      );
    const colunas = colunasPresenca.filter((coluna, i) => {
      if (!mudou(coluna)) return false;
      // no formulário, o valor que a tela mostrava não conta como edição, mas na lista é uma escolha
      if (!reuniaoId && novos[i] === antigos[i]) return false;
      if (antigos[i] !== atuais[i])
        throw conflitoDeVersao("Esta presença foi alterada por outra pessoa. Nada foi salvo.");
      return true;
    });
    if (!colunas.length) return false;
    const { meta } = await d1
      .prepare(
        `UPDATE presencas_reuniao SET ${colunas.map((coluna) => `${coluna} = ?`).join(", ")},
      atualizado_em = CURRENT_TIMESTAMP
      WHERE id = ? AND ${["ativo", ...colunas].map((coluna) => `${coluna} IS ?`).join(" AND ")}`,
      )
      .bind(
        ...colunas.map((coluna) => novos[colunasPresenca.indexOf(coluna)]),
        id,
        linha.ativo,
        ...colunas.map((coluna) => linha[coluna]),
      )
      .run();
    if (numero(meta.changes)) return true;
  }
  throw conflitoDeVersao();
}

export async function arquivarSubentidadeReuniao(
  entidade: "itens" | "documentos" | "votacoes" | "presencas",
  idRecebido: unknown,
  excluirRascunho = false,
) {
  const id = idPositivo(idRecebido, "registro");
  const tabela = (
    {
      itens: "itens_reuniao",
      documentos: "documentos_reuniao",
      votacoes: "votacoes_reuniao",
      presencas: "presencas_reuniao",
    } as const
  )[entidade];
  if (excluirRascunho) return excluirRascunhoComplemento(tabela, id);
  await exigirExistente(tabela, id, "Registro da reunião não encontrado.");
  await getD1()
    .prepare(`UPDATE ${tabela} SET ativo = 0, atualizado_em = CURRENT_TIMESTAMP WHERE id = ?`)
    .bind(id)
    .run();
  return { arquivado: true, id };
}

export async function gerarPresencasDeRepresentantes(
  reuniaoIdRecebido: unknown,
  filtrosRecebidos: unknown = {},
) {
  const reuniaoId = idPositivo(reuniaoIdRecebido, "reunião");
  const reuniao = (await obterReuniao(reuniaoId, true)).item as ReuniaoAdministrativa;
  if (reuniao.tipo !== "representantes")
    throw new ErroEventos("A geração por representantes só pode ser usada nesse tipo de reunião.");
  const filtrosDados = (
    filtrosRecebidos && typeof filtrosRecebidos === "object" ? filtrosRecebidos : {}
  ) as Record<string, unknown>;
  const filtros: Filtros = { sql: ["r.ativo = 1", "r.arquivado_em IS NULL"], valores: [] };
  // usa o mandato válido no dia da reunião para preservar cada período
  filtros.sql.push(condicaoMandatoVigente("r", "?"));
  filtros.valores.push(reuniao.data, reuniao.data);
  for (const [campo, coluna, normalizar] of [
    ["nivelEnsino", "r.nivel_ensino", false],
    ["turno", "r.turno", false],
    ["serie", "r.serie", false],
    ["turma", "r.turma_normalizada", true],
  ] as const) {
    const valor = textoFiltro(String(filtrosDados[campo] ?? ""), 120);
    if (valor) adicionarIgual(filtros, coluna, normalizar ? normalizarTurma(valor) : valor);
  }
  const representantes = await getD1()
    .prepare(
      `SELECT * FROM representantes r ${clausulaWhere(filtros)} ORDER BY r.turma_normalizada, r.funcao, r.ordem, r.id`,
    )
    .bind(...filtros.valores)
    .all<Linha>();
  const d1 = getD1();
  const comandos = representantes.results.map((r) =>
    d1
      .prepare(
        `INSERT OR IGNORE INTO presencas_reuniao (
    reuniao_id, representante_id, nome_snapshot, nivel_ensino_snapshot, serie_snapshot, turma_snapshot,
    turma_normalizada_snapshot, turno_snapshot, funcao_snapshot, situacao, publicado, ativo
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'nao_informada', 0, 1)`,
      )
      .bind(
        reuniaoId,
        r.id,
        string(r.nome_exibicao) || string(r.nome),
        r.nivel_ensino,
        r.serie,
        r.turma,
        r.turma_normalizada,
        r.turno,
        r.funcao,
      ),
  );
  if (comandos.length) await executarLotesD1(d1, comandos);
  const quantidade = await d1
    .prepare("SELECT COUNT(*) AS total FROM presencas_reuniao WHERE reuniao_id = ? AND ativo = 1")
    .bind(reuniaoId)
    .first<Linha>();
  return {
    geradasOuMantidas: comandos.length,
    total: numero(quantidade?.total),
    presencas: (await obterReuniao(reuniaoId, true)).presencas,
  };
}

// publica a seleção inteira só se todas as presenças ainda pertencerem à reunião
export async function publicarPresencasEmMassa(id: unknown, selecao: unknown, publicado: unknown) {
  const reuniao = idPositivo(id, "reunião");
  const ids = validarSelecaoPresencas(selecao);
  if (typeof publicado !== "boolean")
    throw new ErroEventos("Informe se as presenças ficam públicas ou ocultas.");
  const resposta = await getD1()
    .prepare(
      `WITH escolhidas AS (SELECT id FROM presencas_reuniao
    WHERE reuniao_id = ? AND ativo = 1 AND id IN (SELECT value FROM json_each(?)))
    UPDATE presencas_reuniao SET publicado = ?, atualizado_em = CURRENT_TIMESTAMP
    WHERE id IN (SELECT id FROM escolhidas) AND (SELECT COUNT(*) FROM escolhidas) = ? RETURNING id`,
    )
    .bind(reuniao, JSON.stringify(ids), binario(publicado), ids.length)
    .all();
  if (!resposta.results.length)
    throw new ErroEventos("A lista de presenças mudou. Confira a seleção e tente de novo.", 409);
  return { atualizadas: resposta.results.length };
}

const filtrosPresencas = {
  nivelEnsino: "nivel_ensino_snapshot",
  turno: "turno_snapshot",
  serie: "serie_snapshot",
  turma: "turma_normalizada_snapshot",
};

// marca as presenças escolhidas ou, só quando o pedido diz isso, todas as filtradas
export async function atualizarStatusPresencasEmMassa(
  reuniaoIdRecebido: unknown,
  pedido: Record<string, unknown>,
) {
  const reuniaoId = idPositivo(reuniaoIdRecebido, "reunião");
  const situacao = String(pedido.situacao ?? "") as SituacaoPresenca;
  if (!situacoesPresenca.includes(situacao))
    throw new ErroEventos("Escolha uma situação de presença válida.");
  const atualizadas = await marcarPresencas(reuniaoId, situacao, pedido);
  return { atualizadas, presencas: (await obterReuniao(reuniaoId, true)).presencas };
}

async function marcarPresencas(
  reuniaoId: number,
  situacao: SituacaoPresenca,
  { ids: selecao, todas, filtros: recebidos, original }: Record<string, unknown>,
) {
  if (selecao === undefined && todas !== true)
    throw new ErroEventos(
      "Nenhuma presença foi escolhida. Atualize a página e selecione de novo quem você quer marcar.",
    );
  if (selecao !== undefined && todas !== undefined && todas !== false)
    throw new ErroEventos("Envie as presenças escolhidas ou o pedido para todas, não os dois.");
  const ids = selecao === undefined ? null : validarSelecaoPresencas(selecao);
  // quem marca uma pessoa informa a situação que estava vendo
  if (original !== undefined) {
    if (ids?.length !== 1)
      throw new ErroEventos("A situação anterior só pode ser informada para uma presença.");
    return Number(await salvarPresenca(ids[0], { situacao }, original, reuniaoId));
  }
  const filtros: Filtros = { sql: ["reuniao_id = ?", "ativo = 1"], valores: [reuniaoId] };
  if (ids) {
    filtros.sql.push("id IN (SELECT value FROM json_each(?))");
    filtros.valores.push(JSON.stringify(ids));
  } else {
    const dados = recebidos === undefined ? {} : objetoRecebido(recebidos, "Filtros inválidos.");
    for (const [campo, valor] of Object.entries(dados)) {
      // ignorar um filtro desconhecido mudaria mais gente do que o pedido
      if (!Object.hasOwn(filtrosPresencas, campo)) throw new ErroEventos("Filtros inválidos.");
      const filtro = texto(valor, 120);
      if (filtro)
        adicionarIgual(
          filtros,
          filtrosPresencas[campo as keyof typeof filtrosPresencas],
          campo === "turma" ? normalizarTurma(filtro) : filtro,
        );
    }
  }
  const d1 = getD1();
  const escolhidas = `SELECT COUNT(*) AS total FROM presencas_reuniao ${clausulaWhere(filtros)}`;
  // a contagem e a mudança ficam no mesmo lote para a seleção valer inteira ou nada mudar
  const [contagem, mudanca] = await d1.batch<Linha>([
    d1.prepare(escolhidas).bind(...filtros.valores),
    d1
      .prepare(
        `UPDATE presencas_reuniao SET situacao = ?, atualizado_em = CURRENT_TIMESTAMP
        ${clausulaWhere(filtros)} AND situacao <> ?
        ${ids ? `AND (${escolhidas}) = ?` : ""} RETURNING id`,
      )
      .bind(
        situacao,
        ...filtros.valores,
        situacao,
        ...(ids ? [...filtros.valores, ids.length] : []),
      ),
  ]);
  if (ids && totalDaContagem(contagem.results) !== ids.length)
    throw new ErroEventos(
      "Uma das presenças escolhidas não está mais na lista desta reunião. Nada foi alterado.",
    );
  return mudanca.results.length;
}

// compõe a página central somente com dtos públicos e limites pequenos
export async function obterCentralEventos(): Promise<CentralEventos> {
  const parametrosAgora = new URLSearchParams({ situacao: "em_andamento", limite: "6" });
  const d1 = getD1();
  const [proximos, agora, interclasses, reunioes, jogos] = await d1.batch<Linha>([
    consultarEventos(proximosEventos(6)).lista,
    consultarEventos(parametrosAgora).lista,
    consultarCampeonatos(parametrosAgora).lista,
    consultarReunioes(new URLSearchParams({ limite: "6" })).lista,
    d1.prepare(
      `SELECT p.*, f.nome AS fase_nome, c.slug AS campeonato_slug, c.nome AS campeonato_nome
    FROM campeonatos c CROSS JOIN partidas p ON p.campeonato_id = c.id
    INNER JOIN fases_campeonato f ON f.id = p.fase_id
    WHERE p.situacao IN ${jogosPorVir} ${jogoPublico} AND f.publicado = 1 AND f.ativo = 1
      AND c.publicado = 1 AND c.ativo = 1 AND c.chave_publicada = 1 AND c.ano >= ${anoDoPortal()}
    ORDER BY CASE WHEN p.data = '' THEN 1 ELSE 0 END, p.data, p.horario, p.id LIMIT 8`,
    ),
  ]);
  const [eventos, campeonatos] = await Promise.all([
    montarEventos([...proximos.results, ...agora.results], false),
    montarCampeonatos(interclasses.results, false),
  ]);
  return {
    proximosEventos: eventos.slice(0, proximos.results.length) as EventoInternoPublico[],
    acontecendoAgora: eventos.slice(proximos.results.length) as EventoInternoPublico[],
    interclassesEmAndamento: campeonatos as CampeonatoPublico[],
    proximosJogos: jogos.results.map((linha) => formatarPartida(linha, false) as PartidaPublica),
    reunioesRecentes: reunioes.results.map(
      (linha) => formatarReuniao(linha, false) as ReuniaoPublica,
    ),
  };
}

// ---------------------------------------------------------------------------
// formatação e integridade dos interclasses

const jogosPorVir = "('agendada', 'data_a_definir', 'adiada')";
// com o sinal de mais a procura começa pelo campeonato e não por todos os jogos publicados
const jogoPublico = "AND +p.publicado = 1 AND +p.ativo = 1";

// escolhe um jogo de cada campeonato da lista
function comandoJogoDoCartao(ids: string, situacoes: string, ordem: string, todos: boolean) {
  const filtro = todos ? "" : `${jogoPublico} AND f.publicado = 1 AND f.ativo = 1`;
  return getD1()
    .prepare(
      `SELECT p.*, f.nome AS fase_nome FROM json_each(?) escolhido
      CROSS JOIN partidas p ON p.id = (
        SELECT p.id FROM partidas p INNER JOIN fases_campeonato f ON f.id = p.fase_id
        WHERE p.campeonato_id = escolhido.value AND p.situacao IN ${situacoes} ${filtro}
        ORDER BY CASE WHEN p.data = '' THEN 1 ELSE 0 END, ${ordem} LIMIT 1
      ) INNER JOIN fases_campeonato f ON f.id = p.fase_id`,
    )
    .bind(ids);
}

// busca turmas, campeão e jogos da página inteira de uma vez
async function montarCampeonatos(linhas: Linha[], todos: boolean) {
  if (!linhas.length) return [];
  const d1 = getD1();
  const ids = idsDaPagina(linhas);
  const comChave = idsDaPagina(linhas.filter((linha) => todos || bool(linha.chave_publicada)));
  const resultados = await d1.batch<Linha>([
    d1
      .prepare(
        `SELECT id, campeonato_id, posicao_inicial, COALESCE(NULLIF(nome_exibicao, ''), nome) AS turma
        FROM participantes_campeonato WHERE ${daPagina("campeonato_id")} AND ativo = 1`,
      )
      .bind(ids),
    d1
      .prepare(
        `SELECT campeonato_id, participante_id, nome, definido_em FROM campeoes_campeonato
        WHERE ${daPagina("campeonato_id")}`,
      )
      .bind(ids),
    comandoJogoDoCartao(comChave, jogosPorVir, "p.data, p.horario, f.ordem, p.ordem", todos),
    comandoJogoDoCartao(
      comChave,
      "('encerrada', 'wo')",
      "p.data DESC, p.atualizado_em DESC, p.id DESC",
      todos,
    ),
  ]);
  const [turmas, campeoes, proximas, ultimos] = resultados.map(({ results }) =>
    agruparPor(results, "campeonato_id"),
  );
  return linhas.map((linha) => {
    const id = numero(linha.id);
    return formatarCampeonato(linha, todos, {
      // ordenar aqui evita ler as linhas duas vezes no banco
      turmas: (turmas.get(id) ?? [])
        .sort(
          (a, b) =>
            numero(a.posicao_inicial) - numero(b.posicao_inicial) || numero(a.id) - numero(b.id),
        )
        .map((item) => string(item.turma)),
      campeao: campeoes.get(id)?.[0],
      proxima: proximas.get(id)?.[0],
      ultimo: ultimos.get(id)?.[0],
    });
  });
}

function formatarCampeonato(
  linha: Linha,
  todos: boolean,
  {
    turmas,
    campeao,
    proxima,
    ultimo,
  }: { turmas: string[]; campeao?: Linha; proxima?: Linha; ultimo?: Linha },
): CampeonatoPublico | CampeonatoAdministrativo {
  const jogo = (partida?: Linha) =>
    partida
      ? (formatarPartida(
          { ...partida, campeonato_slug: linha.slug, campeonato_nome: linha.nome },
          todos,
        ) as PartidaPublica)
      : null;
  const publico: CampeonatoPublico = {
    id: numero(linha.id),
    slug: string(linha.slug),
    nome: string(linha.nome),
    edicao: string(linha.edicao),
    ano: nuloNumero(linha.ano),
    modalidade: string(linha.modalidade),
    categoria: string(linha.categoria),
    turno: string(linha.turno),
    descricao: string(linha.descricao),
    premiacao: string(linha.premiacao),
    regulamento: string(linha.regulamento),
    organizacao: string(linha.organizacao),
    locais: string(linha.locais),
    observacoesPublicas: string(linha.observacoes_publicas),
    formato: linha.formato as CampeonatoPublico["formato"],
    situacao: linha.situacao as CampeonatoPublico["situacao"],
    faseAtual: string(linha.fase_atual),
    dataInicial: string(linha.data_inicial),
    dataFinal: string(linha.data_final),
    imagemCapaUrl: string(linha.imagem_capa_url),
    chavePublicada: bool(linha.chave_publicada),
    quantidadeEquipes: turmas.length,
    turmas: todos || bool(linha.chave_publicada) ? turmas : [],
    campeao: campeao
      ? {
          participanteId: nuloNumero(campeao.participante_id),
          nome: string(campeao.nome),
          definidoEm: string(campeao.definido_em),
        }
      : null,
    proximaPartida: jogo(proxima),
    ultimoResultado: jogo(ultimo),
    atualizadoEm: string(linha.atualizado_em),
  };
  if (!todos) return publico;
  return {
    ...publico,
    diferencaMaximaAnos: nuloNumero(linha.diferenca_maxima_anos),
    observacoesInternas: string(linha.observacoes_internas),
    jaPublicado: bool(linha.ja_publicado) || bool(linha.publicado),
    publicado: bool(linha.publicado),
    ativo: bool(linha.ativo),
    arquivadoEm: nuloString(linha.arquivado_em),
    criadoEm: string(linha.criado_em),
  } satisfies CampeonatoAdministrativo;
}

function formatarParticipante(linha: Linha, todos = true): ParticipanteCampeonato {
  const publico: ParticipanteCampeonato = {
    id: numero(linha.id),
    nome: string(linha.nome),
    nomeExibicao: string(linha.nome_exibicao),
    apelido: string(linha.apelido),
    posicaoInicial: numero(linha.posicao_inicial),
  };
  if (!todos) return publico;
  return {
    ...publico,
    campeonatoId: numero(linha.campeonato_id),
    turmaAtividadeId: nuloNumero(linha.turma_atividade_id),
    ativo: bool(linha.ativo),
    atualizadoEm: string(linha.atualizado_em),
  };
}

function formatarFase(linha: Linha, todos = true): FaseCampeonato {
  const publico: FaseCampeonato = {
    id: numero(linha.id),
    nome: string(linha.nome),
    ordem: numero(linha.ordem),
    tipo: linha.tipo as FaseCampeonato["tipo"],
    quantidadeJogos: numero(linha.quantidade_jogos),
  };
  if (!todos) return publico;
  return {
    ...publico,
    campeonatoId: numero(linha.campeonato_id),
    publicado: bool(linha.publicado),
    ativo: bool(linha.ativo),
    atualizadoEm: string(linha.atualizado_em),
  };
}

function formatarPartida(linha: Linha, todos: boolean): PartidaPublica | PartidaAdministrativa {
  const mostrarPlacar = todos || bool(linha.placar_publicado);
  const publico: PartidaPublica = {
    id: numero(linha.id),
    campeonatoId: numero(linha.campeonato_id),
    campeonatoSlug: string(linha.campeonato_slug),
    campeonatoNome: string(linha.campeonato_nome),
    faseId: numero(linha.fase_id),
    faseNome: string(linha.fase_nome),
    rodada: string(linha.rodada),
    ordem: numero(linha.ordem),
    participanteAId: nuloNumero(linha.participante_a_id),
    participanteBId: nuloNumero(linha.participante_b_id),
    participanteANome: string(linha.participante_a_nome),
    participanteBNome: string(linha.participante_b_nome),
    placarA: mostrarPlacar ? nuloNumero(linha.placar_a) : null,
    placarB: mostrarPlacar ? nuloNumero(linha.placar_b) : null,
    vencedorId: nuloNumero(linha.vencedor_id),
    vencedorNome: string(linha.vencedor_nome),
    formaVitoria: string(linha.forma_vitoria),
    data: string(linha.data),
    horario: string(linha.horario),
    local: string(linha.local),
    situacao: linha.situacao as PartidaPublica["situacao"],
    placarPublicado: bool(linha.placar_publicado),
    resumo: string(linha.resumo),
    destaques: string(linha.destaques),
    observacoesPublicas: string(linha.observacoes_publicas),
    proximaPartidaId: nuloNumero(linha.proxima_partida_id),
    proximaPosicao: string(linha.proxima_posicao) as PartidaPublica["proximaPosicao"],
    atualizadoEm: string(linha.atualizado_em),
  };
  if (!todos) return publico;
  return {
    ...publico,
    versao: numero(linha.versao),
    observacoesInternas: string(linha.observacoes_internas),
    publicado: bool(linha.publicado),
    ativo: bool(linha.ativo),
    arquivadoEm: nuloString(linha.arquivado_em),
    criadoEm: string(linha.criado_em),
  } satisfies PartidaAdministrativa;
}

function formatarAtualizacao(
  linha: Linha,
  todos = false,
): AtualizacaoCampeonato | AtualizacaoCampeonatoAdministrativa {
  const publica: AtualizacaoCampeonato = {
    id: numero(linha.id),
    titulo: string(linha.titulo),
    texto: string(linha.texto),
    data: string(linha.data),
    ordem: numero(linha.ordem),
    atualizadoEm: string(linha.atualizado_em),
  };
  if (!todos) return publica;
  return {
    ...publica,
    campeonatoId: numero(linha.campeonato_id),
    publicado: bool(linha.publicado),
    ativo: bool(linha.ativo),
    criadoEm: string(linha.criado_em),
  } satisfies AtualizacaoCampeonatoAdministrativa;
}

const sqlInserirCampeonato = `INSERT INTO campeonatos (
  slug, nome, edicao, ano, modalidade, categoria, turno, descricao, regulamento, organizacao, locais,
  observacoes_publicas, observacoes_internas, formato, situacao, fase_atual, data_inicial, data_final,
  imagem_capa_url, chave_publicada, publicado, ativo, premiacao, diferenca_maxima_anos
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
const sqlAtualizarCampeonato = `UPDATE campeonatos SET
  slug = ?, nome = ?, edicao = ?, ano = ?, modalidade = ?, categoria = ?, turno = ?, descricao = ?, regulamento = ?,
  organizacao = ?, locais = ?, observacoes_publicas = ?, observacoes_internas = ?, formato = ?, situacao = ?, fase_atual = ?,
  data_inicial = ?, data_final = ?, imagem_capa_url = ?, chave_publicada = ?, publicado = ?, ativo = ?, premiacao = ?, diferenca_maxima_anos = ?, atualizado_em = CURRENT_TIMESTAMP`;

function valoresCampeonato(dados: ReturnType<typeof validarCampeonato>) {
  return [
    dados.slug,
    dados.nome,
    dados.edicao,
    dados.ano,
    dados.modalidade,
    dados.categoria,
    dados.turno,
    dados.descricao,
    dados.regulamento,
    dados.organizacao,
    dados.locais,
    dados.observacoesPublicas,
    dados.observacoesInternas,
    dados.formato,
    dados.situacao,
    dados.faseAtual,
    dados.dataInicial,
    dados.dataFinal,
    dados.imagemCapaUrl,
    binario(dados.chavePublicada),
    binario(dados.publicado),
    binario(dados.ativo),
    dados.premiacao,
    dados.diferencaMaximaAnos,
  ];
}

// soma a posição recebida à última posição em uso no campeonato
const ultimaPosicao = ` + COALESCE((SELECT MAX(posicao_inicial) FROM participantes_campeonato
  WHERE campeonato_id = c.id AND ativo = 1), 0)`;
const sqlInserirParticipante = (coluna: "id" | "slug", soma = "") =>
  `INSERT INTO participantes_campeonato (
  campeonato_id, turma_atividade_id, nome, nome_normalizado, nome_exibicao, apelido, posicao_inicial, ativo
) SELECT c.id, ?, ?, ?, ?, ?, ?${soma}, ? FROM campeonatos c WHERE c.${coluna} = ?`;
const sqlAtualizarParticipante = `UPDATE participantes_campeonato SET turma_atividade_id = ?, nome = ?, nome_normalizado = ?,
  nome_exibicao = ?, apelido = ?, posicao_inicial = ?, ativo = ?, atualizado_em = CURRENT_TIMESTAMP`;
function valoresParticipante(dados: ReturnType<typeof validarParticipante>) {
  return [
    dados.turmaAtividadeId,
    dados.nome,
    dados.nomeNormalizado,
    dados.nomeExibicao,
    dados.apelido,
    dados.posicaoInicial,
    binario(dados.ativo),
  ];
}

const participanteRepetido = "Já existe um participante ativo com esse nome neste campeonato.";

async function impedirParticipanteDuplicado(
  campeonatoId: number,
  nomeNormalizado: string,
  ignorarId = -1,
) {
  const duplicado = await getD1()
    .prepare(
      `SELECT id FROM participantes_campeonato
    WHERE campeonato_id = ? AND nome_normalizado = ? AND ativo = 1 AND id <> ? LIMIT 1`,
    )
    .bind(campeonatoId, nomeNormalizado, ignorarId)
    .first();
  if (duplicado) throw new ErroEventos(participanteRepetido, 409);
}

const sqlInserirFase = `INSERT INTO fases_campeonato (campeonato_id, nome, ordem, tipo, quantidade_jogos, publicado, ativo)
  VALUES (?, ?, ?, ?, ?, ?, ?)`;
const sqlAtualizarFase = `UPDATE fases_campeonato SET nome = ?, ordem = ?, tipo = ?, quantidade_jogos = ?, publicado = ?, ativo = ?,
  atualizado_em = CURRENT_TIMESTAMP`;
function valoresFase(dados: ReturnType<typeof validarFase>) {
  return [
    dados.nome,
    dados.ordem,
    dados.tipo,
    dados.quantidadeJogos,
    binario(dados.publicado),
    binario(dados.ativo),
  ];
}

const sqlInserirPartida = `INSERT INTO partidas (
  campeonato_id, fase_id, rodada, ordem, participante_a_id, participante_b_id, participante_a_nome, participante_b_nome,
  placar_a, placar_b, vencedor_id, vencedor_nome, forma_vitoria, data, horario, local, situacao, placar_publicado,
  resumo, destaques, observacoes_publicas, observacoes_internas, proxima_partida_id, proxima_posicao, publicado, ativo
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
const sqlAtualizarPartida = `UPDATE partidas SET fase_id = ?, rodada = ?, ordem = ?, participante_a_id = ?, participante_b_id = ?,
  participante_a_nome = ?, participante_b_nome = ?, placar_a = ?, placar_b = ?, vencedor_id = ?, vencedor_nome = ?, forma_vitoria = ?,
  data = ?, horario = ?, local = ?, situacao = ?, placar_publicado = ?, resumo = ?, destaques = ?, observacoes_publicas = ?,
  observacoes_internas = ?, proxima_partida_id = ?, proxima_posicao = ?, publicado = ?, ativo = ?, atualizado_em = CURRENT_TIMESTAMP,
  ${versaoConferida}`;

async function valoresPartida(campeonatoId: number, dados: ReturnType<typeof validarPartida>) {
  const [nomeA, nomeB, nomeVencedor] = await Promise.all([
    dados.participanteAId ? nomeParticipante(dados.participanteAId) : "",
    dados.participanteBId ? nomeParticipante(dados.participanteBId) : "",
    dados.vencedorId ? nomeParticipante(dados.vencedorId) : "",
  ]);
  return [
    dados.faseId,
    dados.rodada,
    dados.ordem,
    dados.participanteAId,
    dados.participanteBId,
    nomeA,
    nomeB,
    dados.placarA,
    dados.placarB,
    dados.vencedorId,
    nomeVencedor,
    dados.formaVitoria,
    dados.data,
    dados.horario,
    dados.local,
    dados.situacao,
    binario(dados.placarPublicado),
    dados.resumo,
    dados.destaques,
    dados.observacoesPublicas,
    dados.observacoesInternas,
    dados.proximaPartidaId,
    dados.proximaPosicao,
    binario(dados.publicado),
    binario(dados.ativo),
  ] as const;
}

async function validarReferenciasPartida(
  campeonatoId: number,
  partidaId: number,
  dados: ReturnType<typeof validarPartida>,
) {
  const fase = await getD1()
    .prepare("SELECT id, ordem FROM fases_campeonato WHERE id = ? AND campeonato_id = ?")
    .bind(dados.faseId, campeonatoId)
    .first<Linha>();
  if (!fase) throw new ErroEventos("A fase não pertence a este campeonato.");
  const participantes = new Map<number, Linha>();
  for (const participanteId of new Set([
    dados.participanteAId,
    dados.participanteBId,
    dados.vencedorId,
  ])) {
    if (participanteId)
      participantes.set(
        participanteId,
        await exigirParticipanteDoCampeonato(campeonatoId, participanteId),
      );
  }
  if (dados.participanteAId && dados.participanteBId) {
    const regras = await getD1()
      .prepare(
        `SELECT c.formato, c.diferenca_maxima_anos,
      (SELECT id FROM fases_campeonato WHERE campeonato_id = c.id AND ativo = 1 ORDER BY ordem, id LIMIT 1) AS primeira_fase_id
      FROM campeonatos c WHERE c.id = ?`,
      )
      .bind(campeonatoId)
      .first<Linha>();
    const limite = nuloNumero(regras?.diferenca_maxima_anos);
    if (
      regras?.formato === "mata_mata" &&
      numero(regras.primeira_fase_id) === dados.faseId &&
      limite !== null
    ) {
      // compara a rodada inteira para não bloquear um encontro inevitável
      const [turmas, jogos] = await getD1().batch([
        getD1()
          .prepare(
            "SELECT nome FROM participantes_campeonato WHERE campeonato_id = ? AND ativo = 1",
          )
          .bind(campeonatoId),
        getD1()
          .prepare(
            `SELECT a.nome AS nome_a, b.nome AS nome_b FROM partidas p
          LEFT JOIN participantes_campeonato a ON a.id = p.participante_a_id
          LEFT JOIN participantes_campeonato b ON b.id = p.participante_b_id
          WHERE p.fase_id = ? AND p.ativo = 1 AND p.id <> ?`,
          )
          .bind(dados.faseId, partidaId),
      ]);
      validarConfrontosSeries(
        [
          ...(jogos.results as Linha[]).map((jogo) => ({
            nomeA: string(jogo.nome_a),
            nomeB: string(jogo.nome_b),
          })),
          {
            nomeA: string(participantes.get(dados.participanteAId)!.nome),
            nomeB: string(participantes.get(dados.participanteBId)!.nome),
          },
        ],
        (turmas.results as Linha[]).map((turma) => string(turma.nome)),
        limite,
      );
    }
  }
  validarLigacaoPartida(partidaId, dados.proximaPartidaId, dados.proximaPosicao);
  if (dados.proximaPartidaId) {
    const proxima = await getD1()
      .prepare(
        `SELECT p.id, f.ordem AS fase_ordem FROM partidas p
      INNER JOIN fases_campeonato f ON f.id = p.fase_id
      WHERE p.id = ? AND p.campeonato_id = ? AND p.ativo = 1 AND f.ativo = 1`,
      )
      .bind(dados.proximaPartidaId, campeonatoId)
      .first<Linha>();
    if (!proxima) throw new ErroEventos("A próxima partida não pertence a este campeonato.");
    if (numero(proxima.fase_ordem) <= numero(fase.ordem))
      throw new ErroEventos("A próxima partida precisa estar em uma fase posterior.");
    const conflito = await getD1()
      .prepare(
        `SELECT id FROM partidas WHERE proxima_partida_id = ? AND proxima_posicao = ? AND id <> ? AND ativo = 1`,
      )
      .bind(dados.proximaPartidaId, dados.proximaPosicao, partidaId || -1)
      .first();
    if (conflito) throw new ErroEventos(posicaoOcupada, 409);
  }
}

// não deixa uma edição antecipar encontros que ainda podem ser evitados
function validarConfrontosSeries(
  jogos: Array<{ nomeA: string; nomeB: string }>,
  nomes: string[],
  limite: number,
) {
  const confrontos = jogos.filter(({ nomeA, nomeB }) => nomeA && nomeB);
  const inevitaveis = Math.max(0, confrontos.length - quantidadeParesProximos(nomes, limite));
  const distantes = confrontos.filter(({ nomeA, nomeB }) => {
    const anoA = anoEscolarTurma(nomeA);
    const anoB = anoEscolarTurma(nomeB);
    return anoA === null || anoB === null || Math.abs(anoA - anoB) > limite;
  }).length;
  if (distantes > inevitaveis)
    throw new ErroEventos(
      `Essa alteração antecipa confrontos com mais de ${limite} ano(s) de diferença. Escolha turmas próximas ou ajuste a regra do sorteio.`,
    );
}

async function exigirParticipanteDoCampeonato(campeonatoId: number, participanteId: number) {
  const linha = await getD1()
    .prepare("SELECT * FROM participantes_campeonato WHERE id = ? AND campeonato_id = ?")
    .bind(participanteId, campeonatoId)
    .first<Linha>();
  if (!linha) throw new ErroEventos("Um participante não pertence a este campeonato.");
  return linha;
}

async function nomeParticipante(id: number) {
  const linha = await getD1()
    .prepare("SELECT nome, nome_exibicao FROM participantes_campeonato WHERE id = ?")
    .bind(id)
    .first<Linha>();
  if (!linha) throw new ErroEventos("Participante não encontrado.");
  return nomeLinhaParticipante(linha);
}

function nomeLinhaParticipante(linha: Linha) {
  return string(linha.nome_exibicao) || string(linha.nome);
}

async function lerProximaPartida(id: number) {
  return getD1()
    .prepare(
      `SELECT p.*, f.nome AS fase_nome FROM partidas p
      INNER JOIN fases_campeonato f ON f.id = p.fase_id WHERE p.id = ?`,
    )
    .bind(id)
    .first<Linha>();
}

async function coletarImpactosResultado(
  origemInicial: Linha,
  novoVencedorInicial: number | null,
  lidas: Map<number, Linha>,
) {
  const impactos: Linha[] = [];
  let origem = origemInicial;
  let novoVencedor = novoVencedorInicial;
  const visitados = new Set<number>();
  while (origem.proxima_partida_id && !visitados.has(numero(origem.proxima_partida_id))) {
    const id = numero(origem.proxima_partida_id);
    visitados.add(id);
    const proxima = await lerProximaPartida(id);
    if (!proxima) break;
    lidas.set(id, proxima);
    const colunaId =
      string(origem.proxima_posicao) === "a" ? "participante_a_id" : "participante_b_id";
    const colunaNome =
      string(origem.proxima_posicao) === "a" ? "participante_a_nome" : "participante_b_nome";
    const atual = nuloNumero(proxima[colunaId]);
    if (atual === novoVencedor) break;
    // preencher pela primeira vez um slot vazio é o avanço normal da chave
    // confirmação só é necessária se houver substituição real ou se um
    // resultado posterior incoerente precisar ser invalidado
    if (atual !== null || resultadoPreenchido(proxima)) {
      impactos.push({ ...proxima, participante_atual: string(proxima[colunaNome]) });
      // qualquer resultado desta partida será limpo após a confirmação
      novoVencedor = null;
      origem = proxima;
      continue;
    }
    break;
  }
  return impactos;
}

async function adicionarLimpezaAvancoPosterior(
  d1: ReturnType<typeof getD1>,
  origemInicial: Linha,
  comandos: D1PreparedStatement[],
  visitados: Set<number>,
  reservados: Set<number>,
  causaPartidaId: number,
  motivo: string,
) {
  let origem = origemInicial;
  let vencedorAnterior = nuloNumero(origem.vencedor_id);
  while (vencedorAnterior && origem.proxima_partida_id) {
    const proximaId = numero(origem.proxima_partida_id);
    if (visitados.has(proximaId) || reservados.has(proximaId)) break;
    visitados.add(proximaId);
    const proxima = await d1
      .prepare("SELECT * FROM partidas WHERE id = ? AND ativo = 1")
      .bind(proximaId)
      .first<Linha>();
    if (!proxima) break;
    const posicao = string(origem.proxima_posicao);
    const colunaId = posicao === "a" ? "participante_a_id" : "participante_b_id";
    const colunaNome = posicao === "a" ? "participante_a_nome" : "participante_b_nome";
    if (nuloNumero(proxima[colunaId]) !== vencedorAnterior) break;
    const invalidaResultado = resultadoPreenchido(proxima);
    if (invalidaResultado) {
      comandos.push(
        d1
          .prepare(
            `INSERT INTO historico_resultados_partida
        (partida_id, resultado_anterior_json, resultado_novo_json, impacto_json, motivo)
        VALUES (?, ?, ?, ?, ?)`,
          )
          .bind(
            proximaId,
            JSON.stringify(resumoAuditoriaLinha(proxima)),
            JSON.stringify({
              vencedorId: null,
              placarA: null,
              placarB: null,
              situacao: string(proxima.data) ? "agendada" : "data_a_definir",
            }),
            JSON.stringify([{ origemPartidaId: causaPartidaId }]),
            motivo,
          ),
      );
    }
    comandos.push(
      d1
        .prepare(
          `UPDATE partidas SET ${colunaId} = NULL, ${colunaNome} = '',
      placar_a = CASE WHEN ? THEN NULL ELSE placar_a END,
      placar_b = CASE WHEN ? THEN NULL ELSE placar_b END,
      vencedor_id = CASE WHEN ? THEN NULL ELSE vencedor_id END,
      vencedor_nome = CASE WHEN ? THEN '' ELSE vencedor_nome END,
      forma_vitoria = CASE WHEN ? THEN '' ELSE forma_vitoria END,
      situacao = CASE WHEN ? THEN CASE WHEN data = '' THEN 'data_a_definir' ELSE 'agendada' END ELSE situacao END,
      atualizado_em = CURRENT_TIMESTAMP, ${versaoConferida} WHERE id = ?`,
        )
        .bind(
          binario(invalidaResultado),
          binario(invalidaResultado),
          binario(invalidaResultado),
          binario(invalidaResultado),
          binario(invalidaResultado),
          binario(invalidaResultado),
          numero(proxima.versao),
          proximaId,
        ),
    );
    if (!invalidaResultado) break;
    vencedorAnterior = nuloNumero(proxima.vencedor_id);
    origem = proxima;
  }
}

function comandoRecalcularFaseAtual(d1: ReturnType<typeof getD1>, campeonatoId: number) {
  return d1
    .prepare(
      `UPDATE campeonatos SET fase_atual = COALESCE(
    (SELECT f.nome FROM partidas p INNER JOIN fases_campeonato f ON f.id = p.fase_id
      WHERE p.campeonato_id = ? AND p.ativo = 1 AND f.ativo = 1
        AND p.situacao NOT IN ('encerrada', 'wo', 'cancelada')
      ORDER BY f.ordem, p.ordem, p.id LIMIT 1),
    (SELECT f.nome FROM fases_campeonato f
      WHERE f.campeonato_id = ? AND f.ativo = 1 ORDER BY f.ordem DESC, f.id DESC LIMIT 1),
    fase_atual
  ), atualizado_em = CURRENT_TIMESTAMP WHERE id = ?`,
    )
    .bind(campeonatoId, campeonatoId, campeonatoId);
}

function resultadoPreenchido(linha: Linha) {
  return (
    (linha.placar_a !== null && linha.placar_a !== undefined) ||
    (linha.placar_b !== null && linha.placar_b !== undefined) ||
    (linha.vencedor_id !== null && linha.vencedor_id !== undefined) ||
    ["em_andamento", "encerrada", "wo"].includes(string(linha.situacao))
  );
}

function resultadoConsolidado(linha: Linha) {
  return (
    (linha.placar_a !== null && linha.placar_a !== undefined) ||
    (linha.placar_b !== null && linha.placar_b !== undefined) ||
    (linha.vencedor_id !== null && linha.vencedor_id !== undefined) ||
    ["encerrada", "wo"].includes(string(linha.situacao))
  );
}

async function modalidadeDoCampeonato(id: number) {
  const linha = await getD1()
    .prepare("SELECT modalidade FROM campeonatos WHERE id = ?")
    .bind(id)
    .first<Linha>();
  return string(linha?.modalidade);
}

async function validarAlteracaoPartida(linha: Linha, valor: unknown, edicao?: Edicao) {
  const atual = formatarPartida(linha, true) as PartidaAdministrativa;
  const recebido = conferirEdicao(atual, objetoRecebido(valor), edicao);
  const mesclado: Record<string, unknown> = { ...atual, ...recebido };
  const situacaoRecebida =
    typeof recebido.situacao === "string" ? recebido.situacao.trim().toLowerCase() : "";
  if (
    resultadoConsolidado(linha) &&
    situacaoRecebida &&
    !["encerrada", "wo"].includes(situacaoRecebida)
  ) {
    mesclado.vencedorId = null;
    mesclado.formaVitoria = "";
    if (situacaoRecebida !== "em_andamento") {
      mesclado.placarA = null;
      mesclado.placarB = null;
      mesclado.placarPublicado = false;
    }
  }
  const dados = validarPartida(mesclado, false);
  // mudar só o local ou a data não reabre a conferência de um placar antigo
  const resultadoMudou = resultadoDivergiu(linha, dados);
  if (resultadoMudou) {
    conferirResultado({
      ...dados,
      modalidade: await modalidadeDoCampeonato(numero(linha.campeonato_id)),
    });
    if (dados.situacao === "encerrada" && tipoDaVitoria(dados.formaVitoria) === "folga")
      await exigirVagaLivre(numero(linha.id), dados.participanteAId ? "b" : "a");
  }
  return { recebido, dados, resultadoMudou };
}

// a folga não pode tirar a vaga de uma turma que ainda vai se classificar
async function exigirVagaLivre(partidaId: number, posicao: "a" | "b") {
  const origem = await getD1()
    .prepare(
      `SELECT id FROM partidas WHERE proxima_partida_id = ? AND proxima_posicao = ?
    AND ativo = 1 AND situacao <> 'cancelada'`,
    )
    .bind(partidaId, posicao)
    .first();
  if (origem)
    throw new ErroEventos("Aguarde a definição das duas turmas antes de encerrar o jogo.");
}

function resultadoDivergiu(linha: Linha, dados: ReturnType<typeof validarPartida>) {
  const situacaoAnterior = string(linha.situacao);
  const situacaoFinalMudou =
    dados.situacao !== situacaoAnterior &&
    (["encerrada", "wo"].includes(dados.situacao) ||
      ["encerrada", "wo"].includes(situacaoAnterior));
  const participantesDeResultadoMudaram =
    resultadoConsolidado(linha) &&
    (dados.participanteAId !== nuloNumero(linha.participante_a_id) ||
      dados.participanteBId !== nuloNumero(linha.participante_b_id));
  return (
    dados.placarA !== nuloNumero(linha.placar_a) ||
    dados.placarB !== nuloNumero(linha.placar_b) ||
    dados.vencedorId !== nuloNumero(linha.vencedor_id) ||
    dados.formaVitoria !== string(linha.forma_vitoria) ||
    situacaoFinalMudou ||
    participantesDeResultadoMudaram
  );
}

function agendaDivergiu(linha: Linha, dados: ReturnType<typeof validarPartida>) {
  return (
    dados.data !== string(linha.data) ||
    dados.horario !== string(linha.horario) ||
    dados.local !== string(linha.local)
  );
}

function resumoResultadoLinha(linha: Linha) {
  return {
    placarA: nuloNumero(linha.placar_a),
    placarB: nuloNumero(linha.placar_b),
    vencedorId: nuloNumero(linha.vencedor_id),
    vencedorNome: string(linha.vencedor_nome),
    formaVitoria: string(linha.forma_vitoria),
    situacao: string(linha.situacao),
  };
}

function resumoResultado(dados: ReturnType<typeof validarPartida>, valores: readonly unknown[]) {
  return {
    placarA: dados.placarA,
    placarB: dados.placarB,
    vencedorId: dados.vencedorId,
    vencedorNome: string(valores[10]),
    formaVitoria: dados.formaVitoria,
    situacao: dados.situacao,
  };
}

function resumoAuditoriaLinha(linha: Linha) {
  return {
    ...resumoResultadoLinha(linha),
    participanteAId: nuloNumero(linha.participante_a_id),
    participanteBId: nuloNumero(linha.participante_b_id),
    data: string(linha.data),
    horario: string(linha.horario),
    local: string(linha.local),
    proximaPartidaId: nuloNumero(linha.proxima_partida_id),
    proximaPosicao: string(linha.proxima_posicao),
    publicado: bool(linha.publicado),
  };
}

function resumoAuditoria(dados: ReturnType<typeof validarPartida>, valores: readonly unknown[]) {
  return {
    ...resumoResultado(dados, valores),
    participanteAId: dados.participanteAId,
    participanteBId: dados.participanteBId,
    data: dados.data,
    horario: dados.horario,
    local: dados.local,
    proximaPartidaId: dados.proximaPartidaId,
    proximaPosicao: dados.proximaPosicao,
    publicado: dados.publicado,
  };
}

function formatarHistoricoDatas(linhas: Linha[]) {
  return linhas.flatMap((linha) => {
    const anterior = lerObjetoJson(linha.resultado_anterior_json);
    const novo = lerObjetoJson(linha.resultado_novo_json);
    if (!anterior || !novo) return [];
    const dataAnterior = string(anterior.data);
    const horarioAnterior = string(anterior.horario);
    const localAnterior = string(anterior.local);
    const mudou =
      dataAnterior !== string(novo.data) ||
      horarioAnterior !== string(novo.horario) ||
      localAnterior !== string(novo.local);
    if (
      !bool(anterior.publicado) ||
      !mudou ||
      (!dataAnterior && !horarioAnterior && !localAnterior)
    )
      return [];
    return [
      {
        data: dataAnterior,
        horario: horarioAnterior,
        local: localAnterior,
        observacao: localAnterior
          ? `Programação anterior — local: ${localAnterior}`
          : "Programação anterior",
        alteradoEm: string(linha.criado_em),
      },
    ];
  });
}

function lerObjetoJson(valor: unknown): Linha | null {
  if (typeof valor !== "string") return null;
  try {
    const recebido = JSON.parse(valor) as unknown;
    return recebido && typeof recebido === "object" && !Array.isArray(recebido)
      ? (recebido as Linha)
      : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// formatação e sql das reuniões

function formatarReuniao(linha: Linha, todos: boolean): ReuniaoPublica | ReuniaoAdministrativa {
  const publicaQuantidade = bool(linha.quantidade_participantes_publicada);
  const publico: ReuniaoPublica = {
    id: numero(linha.id),
    slug: string(linha.slug),
    titulo: string(linha.titulo),
    tipo: linha.tipo as ReuniaoPublica["tipo"],
    data: string(linha.data),
    horarioInicial: string(linha.horario_inicial),
    horarioFinal: string(linha.horario_final),
    horario: combinarHorario(string(linha.horario_inicial), string(linha.horario_final)),
    local: string(linha.local),
    turno: string(linha.turno),
    niveisEnsino: string(linha.niveis_ensino).split("\n").filter(Boolean),
    descricaoCurta: string(linha.descricao_curta),
    responsaveis: string(linha.responsaveis),
    pauta: string(linha.pauta),
    discussoes: string(linha.discussoes),
    resumo: string(linha.resumo),
    decisoes: string(linha.decisoes),
    propostas: string(linha.propostas),
    encaminhamentos: string(linha.encaminhamentos),
    ata: string(linha.ata),
    transcricao: string(linha.transcricao),
    observacoesPublicas: string(linha.observacoes_publicas),
    membrosGecepPresentes: lerMembrosGecep(linha.membros_gecep_json),
    quantidadeParticipantes: todos || publicaQuantidade ? numero(linha.quantidade_presentes) : null,
    situacao: linha.situacao as ReuniaoPublica["situacao"],
    arquivado: Boolean(linha.arquivado_em),
    atualizadoEm: string(linha.atualizado_em),
  };
  if (!todos) return publico;
  return {
    ...publico,
    versao: numero(linha.versao),
    areaResponsavel: string(linha.area_responsavel) || "geral",
    pautaInterna: string(linha.pauta_interna),
    observacoesInternas: string(linha.observacoes_internas),
    quantidadeParticipantesPublicada: publicaQuantidade,
    jaPublicado: bool(linha.ja_publicado) || bool(linha.publicado),
    publicado: bool(linha.publicado),
    ativo: bool(linha.ativo),
    arquivadoEm: nuloString(linha.arquivado_em),
    criadoEm: string(linha.criado_em),
  } satisfies ReuniaoAdministrativa;
}

function formatarItemReuniao(
  linha: Linha,
  todos = false,
): ItemReuniaoPublico | ItemReuniaoAdministrativo {
  const publico: ItemReuniaoPublico = {
    id: numero(linha.id),
    tipo: string(linha.tipo),
    titulo: string(linha.titulo),
    conteudo: string(linha.conteudo),
    responsaveis: string(linha.responsaveis),
    prazo: string(linha.prazo),
    ordem: numero(linha.ordem),
    atualizadoEm: string(linha.atualizado_em),
  };
  if (!todos) return publico;
  return {
    ...publico,
    reuniaoId: numero(linha.reuniao_id),
    jaPublicado: bool(linha.ja_publicado),
    publicado: bool(linha.publicado),
    ativo: bool(linha.ativo),
    criadoEm: string(linha.criado_em),
  } satisfies ItemReuniaoAdministrativo;
}

function formatarOpcaoVotacao(linha: Linha): OpcaoVotacaoPublica {
  return {
    id: numero(linha.id),
    texto: string(linha.texto),
    quantidadeVotos: numero(linha.quantidade_votos),
    ordem: numero(linha.ordem),
  };
}

function formatarVotacao(
  linha: Linha,
  opcoes: OpcaoVotacaoPublica[],
  todos: boolean,
): VotacaoPublica {
  const publica: VotacaoPublica = {
    id: numero(linha.id),
    titulo: string(linha.titulo),
    pergunta: string(linha.pergunta),
    contexto: string(linha.contexto),
    abstencoes: numero(linha.abstencoes),
    resultado: string(linha.resultado),
    decisaoFinal: string(linha.decisao_final),
    observacaoPublica: string(linha.observacao_publica),
    ordem: numero(linha.ordem),
    opcoes: opcoes.filter((opcao) => {
      const original = opcao as OpcaoVotacaoPublica & { votacaoId?: number };
      return original.votacaoId === undefined || original.votacaoId === numero(linha.id);
    }),
    atualizadoEm: string(linha.atualizado_em),
  };
  if (!todos) return publica;
  return Object.assign(publica, {
    observacaoInterna: string(linha.observacao_interna),
    jaPublicado: bool(linha.ja_publicado),
    publicado: bool(linha.publicado),
    interno: bool(linha.interno),
    ativo: bool(linha.ativo),
    criadoEm: string(linha.criado_em),
  });
}

// mantém o vínculo interno apenas durante a associação com a votação
function formatarOpcaoVotacaoComVinculo(linha: Linha) {
  return { ...formatarOpcaoVotacao(linha), votacaoId: numero(linha.votacao_id) };
}

function formatarPresenca(linha: Linha, todos: boolean): PresencaPublica | PresencaAdministrativa {
  const publica: PresencaPublica = {
    id: numero(linha.id),
    nome: todos ? string(linha.nome_snapshot) : nomeDaPresenca(linha),
    nivelEnsino: string(linha.nivel_ensino_snapshot),
    serie: string(linha.serie_snapshot),
    turma: string(linha.turma_snapshot),
    turno: string(linha.turno_snapshot),
    funcao: string(linha.funcao_snapshot),
    situacao: linha.situacao as PresencaPublica["situacao"],
    observacaoPublica: string(linha.observacao_publica),
    atualizadoEm: string(linha.atualizado_em),
  };
  if (!todos) return publica;
  return {
    ...publica,
    reuniaoId: numero(linha.reuniao_id),
    representanteId: nuloNumero(linha.representante_id),
    observacaoInterna: string(linha.observacao_interna),
    jaPublicado: bool(linha.ja_publicado),
    publicado: bool(linha.publicado),
    ativo: bool(linha.ativo),
    criadoEm: string(linha.criado_em),
  } satisfies PresencaAdministrativa;
}

const sqlInserirReuniao = `INSERT INTO reunioes (
  slug, titulo, tipo, data, horario_inicial, horario_final, local, turno, niveis_ensino, descricao_curta, responsaveis,
  pauta, pauta_interna, discussoes, resumo, decisoes, propostas, encaminhamentos, ata, transcricao,
  observacoes_publicas, observacoes_internas, quantidade_participantes_publicada, situacao, publicado, ativo, membros_gecep_json, area_responsavel
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
const sqlAtualizarReuniao = `UPDATE reunioes SET
  slug = ?, titulo = ?, tipo = ?, data = ?, horario_inicial = ?, horario_final = ?, local = ?, turno = ?, niveis_ensino = ?,
  descricao_curta = ?, responsaveis = ?, pauta = ?, pauta_interna = ?, discussoes = ?, resumo = ?, decisoes = ?, propostas = ?,
  encaminhamentos = ?, ata = ?, transcricao = ?, observacoes_publicas = ?, observacoes_internas = ?,
  quantidade_participantes_publicada = ?, situacao = ?, publicado = ?, ativo = ?, membros_gecep_json = ?, area_responsavel = ?, atualizado_em = CURRENT_TIMESTAMP, ${versaoConferida}`;
function valoresReuniao(dados: ReturnType<typeof validarReuniao>) {
  return [
    dados.slug,
    dados.titulo,
    dados.tipo,
    dados.data,
    dados.horarioInicial,
    dados.horarioFinal,
    dados.local,
    dados.turno,
    dados.niveisEnsino.join("\n"),
    dados.descricaoCurta,
    dados.responsaveis,
    dados.pauta,
    dados.pautaInterna,
    dados.discussoes,
    dados.resumo,
    dados.decisoes,
    dados.propostas,
    dados.encaminhamentos,
    dados.ata,
    dados.transcricao,
    dados.observacoesPublicas,
    dados.observacoesInternas,
    binario(dados.quantidadeParticipantesPublicada),
    dados.situacao,
    binario(dados.publicado),
    binario(dados.ativo),
  ];
}

const sqlInserirItemReuniao = `INSERT INTO itens_reuniao
  (reuniao_id, tipo, titulo, conteudo, responsaveis, prazo, ordem, publicado, ativo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`;
const sqlAtualizarItemReuniao = `UPDATE itens_reuniao SET tipo = ?, titulo = ?, conteudo = ?, responsaveis = ?, prazo = ?,
  ordem = ?, publicado = ?, ativo = ?, atualizado_em = CURRENT_TIMESTAMP`;
function valoresItemReuniao(dados: ReturnType<typeof validarItemReuniao>) {
  return [
    dados.tipo,
    dados.titulo,
    dados.conteudo,
    dados.responsaveis,
    dados.prazo,
    dados.ordem,
    binario(dados.publicado),
    binario(dados.ativo),
  ];
}

const sqlInserirVotacao = `INSERT INTO votacoes_reuniao (
  reuniao_id, titulo, pergunta, contexto, abstencoes, resultado, decisao_final, observacao_publica, observacao_interna,
  ordem, publicado, interno, ativo
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
const sqlAtualizarVotacao = `UPDATE votacoes_reuniao SET titulo = ?, pergunta = ?, contexto = ?, abstencoes = ?, resultado = ?,
  decisao_final = ?, observacao_publica = ?, observacao_interna = ?, ordem = ?, publicado = ?, interno = ?, ativo = ?,
  atualizado_em = CURRENT_TIMESTAMP`;
function valoresVotacao(dados: ReturnType<typeof validarVotacao>) {
  return [
    dados.titulo,
    dados.pergunta,
    dados.contexto,
    dados.abstencoes,
    dados.resultado,
    dados.decisaoFinal,
    dados.observacaoPublica,
    dados.observacaoInterna,
    dados.ordem,
    binario(dados.publicado),
    binario(dados.interno),
    binario(dados.ativo),
  ];
}
const sqlInserirOpcaoVotacao =
  "INSERT INTO opcoes_votacao_reuniao (votacao_id, texto, quantidade_votos, ordem, ativo)";
function valoresOpcao(opcao: ReturnType<typeof validarOpcaoVotacao>) {
  return [opcao.texto, opcao.quantidadeVotos, opcao.ordem, binario(opcao.ativo)];
}

// a ordem é a mesma dos valores logo abaixo
const colunasPresenca = [
  "representante_id",
  "nome_snapshot",
  "nivel_ensino_snapshot",
  "serie_snapshot",
  "turma_snapshot",
  "turma_normalizada_snapshot",
  "turno_snapshot",
  "funcao_snapshot",
  "situacao",
  "observacao_publica",
  "observacao_interna",
  "publicado",
  "ativo",
];
const sqlInserirPresenca = `INSERT INTO presencas_reuniao (reuniao_id, ${colunasPresenca.join(", ")})
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
function valoresPresenca(dados: ReturnType<typeof validarPresenca>) {
  return [
    dados.representanteId,
    dados.nomeSnapshot,
    dados.nivelEnsinoSnapshot,
    dados.serieSnapshot,
    dados.turmaSnapshot,
    dados.turmaNormalizadaSnapshot,
    dados.turnoSnapshot,
    dados.funcaoSnapshot,
    dados.situacao,
    dados.observacaoPublica,
    dados.observacaoInterna,
    binario(dados.publicado),
    binario(dados.ativo),
  ];
}

async function obterVotacao(id: number, todos: boolean) {
  const filtro = todos ? "" : "AND publicado = 1 AND interno = 0 AND ativo = 1";
  const d1 = getD1();
  const [votacao, opcoes] = await d1.batch([
    d1.prepare(`SELECT * FROM votacoes_reuniao WHERE id = ? ${filtro}`).bind(id),
    d1
      .prepare(
        `SELECT * FROM opcoes_votacao_reuniao WHERE votacao_id = ? ${todos ? "" : "AND ativo = 1"} ORDER BY ordem, id`,
      )
      .bind(id),
  ]);
  const linha = (votacao.results as Linha[])[0];
  if (!linha) throw new ErroEventos("Votação não encontrada.", 404);
  return formatarVotacao(
    linha,
    (opcoes.results as Linha[]).map(formatarOpcaoVotacaoComVinculo),
    todos,
  );
}

async function executarLotesD1(d1: ReturnType<typeof getD1>, comandos: D1PreparedStatement[]) {
  for (let inicio = 0; inicio < comandos.length; inicio += 50)
    await d1.batch(comandos.slice(inicio, inicio + 50));
}
