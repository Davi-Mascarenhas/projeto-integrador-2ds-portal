import { anoDoPortal, dataDoPortal } from "../../conteudo/periodos";
// confere as turmas publicadas usando a mesma regra do mapa
import {
  condicaoRepresentanteAnterior,
  condicaoRepresentantePublicado,
  condicaoTurmaAnterior,
  condicaoTurmaPublicada,
} from "../../mapa/turmas-publicadas";
import { condicaoMandatoVigente } from "../mandato";
import { nomePublico } from "../modelo-publico";
import { getD1 } from "../../../db";
import { normalizarTextoBusca, normalizarTurma } from "../normalizacao";
import type {
  ContatoRepresentante,
  ListaPaginada,
  RepresentanteAdministrativo,
  RepresentanteAnterior,
  RepresentantePublico,
} from "../tipos";
import {
  ErroEventos,
  booleano,
  idPositivo,
  objetoRecebido,
  textoFiltro,
  validarDatasMandato,
  validarRepresentante,
} from "../validacao";
import {
  adicionarBusca,
  adicionarIgual,
  adicionarIgualSePresente,
  binario,
  bool,
  clausulaWhere,
  exigirRascunhoExcluivel,
  type Filtros,
  type Linha,
  listaPaginada,
  nuloNumero,
  nuloString,
  numero,
  ordenarPeloNomeMostrado,
  paginacao,
  string,
  totalDaContagem,
} from "./comum";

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
  const validado = validarRepresentante(combinado, existente);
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

function nomeDoMandato(linha: Linha) {
  return nomePublico(string(linha.nome), string(linha.nome_exibicao));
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

function ordemRepresentantes(valor: string | null, direcaoRecebida: string | null) {
  const direcao = direcaoRecebida === "desc" ? "DESC" : "ASC";
  if (valor === "turno")
    return `r.turno ${direcao}, r.turma_normalizada ${direcao}, r.ordem ${direcao}, r.nome COLLATE NOCASE ${direcao}`;
  if (valor === "nome")
    return `r.nome COLLATE NOCASE ${direcao}, r.turma_normalizada ${direcao}, r.ordem ${direcao}`;
  return `r.turma_normalizada ${direcao}, r.funcao ${direcao}, r.ordem ${direcao}, r.nome COLLATE NOCASE ${direcao}`;
}
