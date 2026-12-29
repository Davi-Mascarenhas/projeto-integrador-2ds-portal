import { getD1 } from "../../../db";
import { quantidadeParesProximos, validarLigacaoPartida } from "../chave";
import { anoEscolarTurma, tipoDaVitoria } from "../interclasse-utilitarios";
import type { PartidaAdministrativa, PartidaPublica } from "../tipos";
import {
  ErroEventos,
  conferirResultado,
  idPositivo,
  objetoRecebido,
  validarPartida,
} from "../validacao";
import {
  binario,
  bool,
  buscarPorIdOuSlug,
  comVersaoAtual,
  conferirEdicao,
  converterErroUnico,
  type Edicao,
  type Estados,
  exigirExistente,
  fixarEstado,
  type Linha,
  nuloNumero,
  numero,
  posicaoOcupada,
  string,
  versaoConferida,
} from "./comum";
import {
  formatarAtualizacao,
  formatarPartida,
  jogoPublico,
  nomeLinhaParticipante,
} from "./formatos-interclasses";
import { buscarCampeonato } from "./campeonatos";

// confere também a fase e o jogo seguinte escolhidos
export async function fixarDestinos(dados: ReturnType<typeof validarPartida>, inicio: Estados) {
  const fase = await fixarEstado("fase", dados.faseId, inicio);
  return dados.proximaPartidaId
    ? [fase, await fixarEstado("jogo", dados.proximaPartidaId, inicio)]
    : [fase];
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

const sqlInserirPartida = `INSERT INTO partidas (
  campeonato_id, fase_id, rodada, ordem, participante_a_id, participante_b_id, participante_a_nome, participante_b_nome,
  placar_a, placar_b, vencedor_id, vencedor_nome, forma_vitoria, data, horario, local, situacao, placar_publicado,
  resumo, destaques, observacoes_publicas, observacoes_internas, proxima_partida_id, proxima_posicao, publicado, ativo
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
export const sqlAtualizarPartida = `UPDATE partidas SET fase_id = ?, rodada = ?, ordem = ?, participante_a_id = ?, participante_b_id = ?,
  participante_a_nome = ?, participante_b_nome = ?, placar_a = ?, placar_b = ?, vencedor_id = ?, vencedor_nome = ?, forma_vitoria = ?,
  data = ?, horario = ?, local = ?, situacao = ?, placar_publicado = ?, resumo = ?, destaques = ?, observacoes_publicas = ?,
  observacoes_internas = ?, proxima_partida_id = ?, proxima_posicao = ?, publicado = ?, ativo = ?, atualizado_em = CURRENT_TIMESTAMP,
  ${versaoConferida}`;

export async function valoresPartida(campeonatoId: number, dados: ReturnType<typeof validarPartida>) {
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

export async function validarReferenciasPartida(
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
export function validarConfrontosSeries(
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

export async function exigirParticipanteDoCampeonato(campeonatoId: number, participanteId: number) {
  const linha = await getD1()
    .prepare("SELECT * FROM participantes_campeonato WHERE id = ? AND campeonato_id = ?")
    .bind(participanteId, campeonatoId)
    .first<Linha>();
  if (!linha) throw new ErroEventos("Um participante não pertence a este campeonato.");
  return linha;
}

export async function nomeParticipante(id: number) {
  const linha = await getD1()
    .prepare("SELECT nome, nome_exibicao FROM participantes_campeonato WHERE id = ?")
    .bind(id)
    .first<Linha>();
  if (!linha) throw new ErroEventos("Participante não encontrado.");
  return nomeLinhaParticipante(linha);
}

export function resultadoPreenchido(linha: Linha) {
  return (
    (linha.placar_a !== null && linha.placar_a !== undefined) ||
    (linha.placar_b !== null && linha.placar_b !== undefined) ||
    (linha.vencedor_id !== null && linha.vencedor_id !== undefined) ||
    ["em_andamento", "encerrada", "wo"].includes(string(linha.situacao))
  );
}

export function resultadoConsolidado(linha: Linha) {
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

export async function validarAlteracaoPartida(linha: Linha, valor: unknown, edicao?: Edicao) {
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
  const dados = validarPartida(mesclado, false, atual);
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

export function resultadoDivergiu(linha: Linha, dados: ReturnType<typeof validarPartida>) {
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

export function resumoResultadoLinha(linha: Linha) {
  return {
    placarA: nuloNumero(linha.placar_a),
    placarB: nuloNumero(linha.placar_b),
    vencedorId: nuloNumero(linha.vencedor_id),
    vencedorNome: string(linha.vencedor_nome),
    formaVitoria: string(linha.forma_vitoria),
    situacao: string(linha.situacao),
  };
}

export function resumoAuditoriaLinha(linha: Linha) {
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
