import { getD1 } from "../../../db";
import { planejarChaveMataMata } from "../chave";
import type { CampeonatoAdministrativo } from "../tipos";
import { ErroEventos, idPositivo } from "../validacao";
import {
  comVersaoAtual,
  type Estados,
  fixarEstado,
  type Linha,
  nuloNumero,
  numero,
  string,
} from "./comum";
import { nomeLinhaParticipante } from "./formatos-interclasses";
import { obterCampeonato } from "./campeonatos";
import { exigirParticipanteDoCampeonato, resumoAuditoriaLinha } from "./partidas";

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
