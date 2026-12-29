import { getD1 } from "../../../db";
import { marcarRetirados } from "../../arquivos/publicacao";
import type {
  CampeonatoAdministrativo,
  CampeonatoPublico,
  DetalheCampeonato,
  ListaPaginada,
} from "../tipos";
import {
  ErroEventos,
  idPositivo,
  textoFiltro,
  validarAtualizacaoCampeonato,
  validarCampeonato,
  validarDocumento,
  validarFase,
  validarParticipante,
} from "../validacao";
import {
  adicionarBusca,
  adicionarIgual,
  adicionarIgualSePresente,
  arquivarRegistro,
  binario,
  bool,
  buscarPorIdOuSlug,
  clausulaWhere,
  comVersaoAtual,
  type ConsultaDaLista,
  converterErroUnico,
  dataDoArquivo,
  type Estados,
  exigirExistente,
  exigirRascunhoExcluivel,
  filtrarPeriodo,
  type Filtros,
  fixarEstado,
  formatarDocumento,
  lerLista,
  type Linha,
  marcarAnexo,
  numero,
  paginacao,
  visibilidadeAoSalvar,
} from "./comum";
import {
  formatarAtualizacao,
  formatarFase,
  formatarParticipante,
  formatarPartida,
  jogoPublico,
  montarCampeonatos,
} from "./formatos-interclasses";

const turmaInexistente = "A turma relacionada não existe.";

export async function validarTurmasRelacionadas(dados: ReturnType<typeof validarParticipante>[]) {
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

// ---------------------------------------------------------------------------
// interclasses e chaves

export function consultarCampeonatos(parametros: URLSearchParams, todos = false): ConsultaDaLista {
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
export async function buscarCampeonato(identificador: string | number, todos: boolean) {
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

export function validarLoteParticipantes(valores: unknown[]) {
  if (!valores.length || valores.length > limiteDeTurmas)
    throw new ErroEventos(`Informe de 1 a ${limiteDeTurmas} turmas.`);
  const dados = valores.map((item) => validarParticipante(item));
  const nomes = dados.map((item) => item.nomeNormalizado);
  if (new Set(nomes).size !== nomes.length)
    throw new ErroEventos("A lista contém turmas repetidas. Revise antes de adicionar.");
  return dados;
}

export const limiteDeTurmas = 128;

export function recusarTurmas(erro: unknown, mensagem: string): never {
  if (erro instanceof Error && /foreign key constraint/i.test(erro.message))
    throw new ErroEventos(turmaInexistente);
  converterErroUnico(erro, mensagem);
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
  const salvo = formatarFase(linha);
  const dados = validarFase({ ...salvo, ...(valor as object) }, salvo);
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
  const salvo = formatarDocumento(linha, true);
  const dados = validarDocumento({ ...salvo, ...(valor as object) }, salvo);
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
  const salvo = formatarAtualizacao(linha, true);
  const dados = validarAtualizacaoCampeonato({ ...salvo, ...(valor as object) }, salvo);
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

export const sqlInserirParticipante = (coluna: "id" | "slug", soma = "") =>
  `INSERT INTO participantes_campeonato (
  campeonato_id, turma_atividade_id, nome, nome_normalizado, nome_exibicao, apelido, posicao_inicial, ativo
) SELECT c.id, ?, ?, ?, ?, ?, ?${soma}, ? FROM campeonatos c WHERE c.${coluna} = ?`;

export function valoresParticipante(dados: ReturnType<typeof validarParticipante>) {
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
