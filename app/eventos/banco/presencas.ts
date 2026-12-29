import { condicaoMandatoVigente } from "../mandato";
import { getD1 } from "../../../db";
import { normalizarTurma } from "../normalizacao";
import { situacoesPresenca } from "../tipos";
import type { ReuniaoAdministrativa, SituacaoPresenca } from "../tipos";
import {
  ErroEventos,
  idPositivo,
  objetoRecebido,
  texto,
  textoFiltro,
  validarPresenca,
  validarSelecaoPresencas,
} from "../validacao";
import {
  adicionarIgual,
  binario,
  bool,
  clausulaWhere,
  conflitoDeVersao,
  converterErroUnico,
  exigirExistente,
  type Filtros,
  type Linha,
  numero,
  string,
  totalDaContagem,
} from "./comum";
import { formatarPresenca, obterReuniao } from "./reunioes";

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
    const ler = (dados: object, salvo: object = existente) =>
      valoresPresenca(validarPresenca({ ...existente, ...dados }, salvo));
    const [atuais, antigos, novos] = [ler({}), ler(daTela, daTela), ler(recebido)];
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

async function executarLotesD1(d1: ReturnType<typeof getD1>, comandos: D1PreparedStatement[]) {
  for (let inicio = 0; inicio < comandos.length; inicio += 50)
    await d1.batch(comandos.slice(inicio, inicio + 50));
}
