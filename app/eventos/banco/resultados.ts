import { getD1 } from "../../../db";
import { placarObrigatorio } from "../interclasse-utilitarios";
import type { ImpactoResultado } from "../tipos";
import { ErroEventos, idPositivo, objetoRecebido, textoFiltro, validarPartida } from "../validacao";
import {
  binario,
  bool,
  comVersaoAtual,
  converterErroUnico,
  type Edicao,
  type Estados,
  fixarEstado,
  type Linha,
  nuloNumero,
  numero,
  posicaoOcupada,
  string,
  versaoConferida,
} from "./comum";
import {
  fixarDestinos,
  nomeParticipante,
  obterPartida,
  resultadoConsolidado,
  resultadoDivergiu,
  resultadoPreenchido,
  resumoAuditoriaLinha,
  resumoResultadoLinha,
  sqlAtualizarPartida,
  validarAlteracaoPartida,
  validarReferenciasPartida,
  valoresPartida,
} from "./partidas";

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

function agendaDivergiu(linha: Linha, dados: ReturnType<typeof validarPartida>) {
  return (
    dados.data !== string(linha.data) ||
    dados.horario !== string(linha.horario) ||
    dados.local !== string(linha.local)
  );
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
