import { getD1 } from "../../../db";
import type {
  AtualizacaoCampeonato,
  AtualizacaoCampeonatoAdministrativa,
  CampeonatoAdministrativo,
  CampeonatoPublico,
  FaseCampeonato,
  PartidaAdministrativa,
  PartidaPublica,
  ParticipanteCampeonato,
} from "../tipos";
import {
  agruparPor,
  bool,
  daPagina,
  idsDaPagina,
  type Linha,
  nuloNumero,
  nuloString,
  numero,
  string,
} from "./comum";

// ---------------------------------------------------------------------------
// formatação e integridade dos interclasses

export const jogosPorVir = "('agendada', 'data_a_definir', 'adiada')";
// com o sinal de mais a procura começa pelo campeonato e não por todos os jogos publicados
export const jogoPublico = "AND +p.publicado = 1 AND +p.ativo = 1";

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
export async function montarCampeonatos(linhas: Linha[], todos: boolean) {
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

export function formatarParticipante(linha: Linha, todos = true): ParticipanteCampeonato {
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

export function formatarFase(linha: Linha, todos = true): FaseCampeonato {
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

export function formatarPartida(linha: Linha, todos: boolean): PartidaPublica | PartidaAdministrativa {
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

export function formatarAtualizacao(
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

export function nomeLinhaParticipante(linha: Linha) {
  return string(linha.nome_exibicao) || string(linha.nome);
}
