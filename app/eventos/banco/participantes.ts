import { getD1 } from "../../../db";
import type { CampeonatoAdministrativo, PartidaAdministrativa } from "../tipos";
import { ErroEventos, idPositivo, objetoRecebido, validarParticipante } from "../validacao";
import {
  bool,
  comVersaoAtual,
  type Estados,
  exigirExistente,
  fixarEstado,
  type Linha,
  numero,
  versaoConferida,
} from "./comum";
import { formatarParticipante, nomeLinhaParticipante } from "./formatos-interclasses";
import {
  limiteDeTurmas,
  obterCampeonato,
  recusarTurmas,
  sqlInserirParticipante,
  validarLoteParticipantes,
  validarTurmasRelacionadas,
  valoresParticipante,
} from "./campeonatos";
import { validarConfrontosSeries } from "./partidas";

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
  const dados = validarParticipante(
    { ...existente, ...(valor as object) },
    existente.nome,
    existente,
  );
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

// soma a posição recebida à última posição em uso no campeonato
const ultimaPosicao = ` + COALESCE((SELECT MAX(posicao_inicial) FROM participantes_campeonato
  WHERE campeonato_id = c.id AND ativo = 1), 0)`;

const sqlAtualizarParticipante = `UPDATE participantes_campeonato SET turma_atividade_id = ?, nome = ?, nome_normalizado = ?,
  nome_exibicao = ?, apelido = ?, posicao_inicial = ?, ativo = ?, atualizado_em = CURRENT_TIMESTAMP`;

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
