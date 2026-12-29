import { nomePublico } from "../modelo-publico";
import { getD1 } from "../../../db";
import { lerMembrosGecep, prepararMembrosGecep } from "../membros-gecep";
import { combinarHorario } from "../normalizacao";
import type {
  DetalheReuniao,
  ItemReuniaoAdministrativo,
  ItemReuniaoPublico,
  ListaPaginada,
  OpcaoVotacaoPublica,
  PresencaAdministrativa,
  PresencaPublica,
  ReuniaoAdministrativa,
  ReuniaoPublica,
  VotacaoPublica,
} from "../tipos";
import {
  ErroEventos,
  idPositivo,
  objetoRecebido,
  textoFiltro,
  validarDocumento,
  validarItemReuniao,
  validarOpcaoVotacao,
  validarReuniao,
  validarVotacao,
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
  conferirEdicao,
  type ConsultaDaLista,
  converterErroUnico,
  dataDoArquivo,
  type Edicao,
  type EscolherArea,
  type Estados,
  excluirRascunhoComplemento,
  exigirExistente,
  exigirRascunhoExcluivel,
  filtrarPeriodo,
  type Filtros,
  fixarEstado,
  formatarDocumento,
  lerLista,
  type Linha,
  manterArea,
  normalizarMes,
  nuloNumero,
  nuloString,
  numero,
  ordenarPeloNomeMostrado,
  paginacao,
  salvarDocumento,
  string,
  totalDaContagem,
  valoresDocumento,
  versaoConferida,
  visibilidadeAoSalvar,
} from "./comum";

// o nome guardado só aparece inteiro quando era o de exibição do mandato
function nomeDaPresenca(linha: Linha) {
  const guardado = string(linha.nome_snapshot);
  return nomePublico(string(linha.nome_do_mandato) || guardado, guardado);
}

// ---------------------------------------------------------------------------
// reuniões, atas, votações e presenças

export function consultarReunioes(parametros: URLSearchParams, todos = false): ConsultaDaLista {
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
  const dados = validarReuniao({ ...existente, ...recebido, ...estado }, existente.slug, existente);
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
  return valor.map((documento) => validarDocumento(documento));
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
  const salvo = formatarItemReuniao(linha, true);
  const dados = validarItemReuniao({ ...salvo, ...(valor as object) }, salvo);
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
  const salvo = formatarDocumento(linha, true);
  const dados = validarDocumento({ ...salvo, ...(valor as object) }, salvo);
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
  const dados = validarVotacao({ ...existente, opcoes: undefined, ...recebido }, existente);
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

// ---------------------------------------------------------------------------
// formatação e sql das reuniões

export function formatarReuniao(linha: Linha, todos: boolean): ReuniaoPublica | ReuniaoAdministrativa {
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

export function formatarPresenca(linha: Linha, todos: boolean): PresencaPublica | PresencaAdministrativa {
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
