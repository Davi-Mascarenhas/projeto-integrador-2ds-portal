// regras do resultado de um jogo, separadas da tela
import type { ParticipantePainel, PartidaPainel } from "./respostas-painel";
import { placarObrigatorio } from "./interclasse-utilitarios";

export type ResultadoPartida = {
  faseId: string;
  rodada: string;
  ordem: number;
  participanteAId: string;
  participanteBId: string;
  placarA: string;
  placarB: string;
  vencedorId: string;
  formaVitoria: string;
  situacao: string;
  placarPublicado: boolean;
  data: string;
  horario: string;
  local: string;
  proximaPartidaId: string;
  proximaPosicao: "" | "a" | "b";
  publicado: boolean;
  resumo: string;
  destaques: string;
  observacoesPublicas: string;
  observacoesInternas: string;
  motivo: string;
};

// a tela só troca a forma que ela mesma preencheu
const formaAutomatica = (forma: string) => ["", "Placar", "Desempate"].includes(forma.trim());

// a segunda turma desfaz a folga
const formaComTurmas = (forma: string, turmaA: string, turmaB: string) =>
  forma === "bye" && turmaA && turmaB ? "" : forma;

// compara o resultado da tela com o que já está salvo no jogo
export function mesmoResultado(jogo: PartidaPainel, resultado: ResultadoPartida) {
  return (
    [
      "participanteAId",
      "participanteBId",
      "placarA",
      "placarB",
      "vencedorId",
      "formaVitoria",
      "situacao",
    ] as const
  ).every((campo) => String(jogo[campo] ?? "") === String(resultado[campo]));
}
// abre o formulário com o que está salvo no jogo
export function resultadoDoJogo(jogo: PartidaPainel): ResultadoPartida {
  return {
    faseId: String(jogo.faseId),
    rodada: jogo.rodada,
    ordem: jogo.ordem,
    participanteAId: jogo.participanteAId === null ? "" : String(jogo.participanteAId),
    participanteBId: jogo.participanteBId === null ? "" : String(jogo.participanteBId),
    placarA: jogo.placarA === null ? "" : String(jogo.placarA),
    placarB: jogo.placarB === null ? "" : String(jogo.placarB),
    vencedorId: jogo.vencedorId === null ? "" : String(jogo.vencedorId),
    formaVitoria: jogo.formaVitoria,
    situacao: jogo.situacao,
    placarPublicado: jogo.placarPublicado,
    data: jogo.data,
    horario: jogo.horario,
    local: jogo.local,
    proximaPartidaId: jogo.proximaPartidaId === null ? "" : String(jogo.proximaPartidaId),
    proximaPosicao: jogo.proximaPosicao,
    publicado: jogo.publicado,
    resumo: jogo.resumo,
    destaques: jogo.destaques,
    observacoesPublicas: jogo.observacoesPublicas,
    observacoesInternas: jogo.observacoesInternas,
    motivo: "",
  };
}

export const jogoConcluido = (situacao: string) => situacao === "encerrada" || situacao === "wo";

// na atualização rápida a folga mantém o avanço automático
const folgaAutomatica = (jogo: PartidaPainel, rapida: boolean) =>
  rapida && jogo.formaVitoria === "bye";

// mudar um jogo que já tem resultado exige o motivo
export const corrigeResultado = (jogo: PartidaPainel, rapida: boolean) =>
  !folgaAutomatica(jogo, rapida) &&
  (jogo.vencedorId !== null || jogo.placarA !== null || jogo.placarB !== null);

// sugere o vencedor pelo placar e permite escolher em caso de empate
export function informarPlacar(
  resultado: ResultadoPartida,
  campo: "placarA" | "placarB",
  valor: string,
): ResultadoPartida {
  const novo = { ...resultado, [campo]: valor };
  if (novo.placarA !== "" && novo.placarB !== "") {
    novo.vencedorId =
      Number(novo.placarA) > Number(novo.placarB)
        ? novo.participanteAId
        : Number(novo.placarB) > Number(novo.placarA)
          ? novo.participanteBId
          : "";
    novo.situacao = "encerrada";
    if (formaAutomatica(novo.formaVitoria) || resultado.situacao === "wo")
      novo.formaVitoria = novo.vencedorId ? "Placar" : "Desempate";
  }
  return novo;
}

// o w.o. não tem placar e sair dele limpa a forma da vitória
export function trocarSituacao(
  resultado: ResultadoPartida,
  situacao: string,
  rapida: boolean,
): ResultadoPartida {
  return {
    ...resultado,
    situacao,
    ...(situacao === "wo"
      ? { placarA: "", placarB: "", formaVitoria: "W.O." }
      : rapida || resultado.situacao === "wo"
        ? { formaVitoria: "" }
        : {}),
  };
}

// o vencedor só continua escolhido se ainda estiver no jogo
export function trocarParticipante(
  resultado: ResultadoPartida,
  campo: "participanteAId" | "participanteBId",
  id: string,
): ResultadoPartida {
  const novo = { ...resultado, [campo]: id };
  return {
    ...novo,
    formaVitoria: formaComTurmas(
      resultado.formaVitoria,
      novo.participanteAId,
      novo.participanteBId,
    ),
    vencedorId: [novo.participanteAId, novo.participanteBId].includes(resultado.vencedorId)
      ? resultado.vencedorId
      : "",
  };
}

// a turma retirada continua entre as opções do jogo que já era dela
export function opcoesDoJogo(participantes: ParticipantePainel[], jogo: PartidaPainel) {
  const emUso = participantes.filter((item) => item.ativo && item.id !== undefined);
  return [
    ...emUso,
    ...[
      { id: jogo.participanteAId, nome: jogo.participanteANome },
      { id: jogo.participanteBId, nome: jogo.participanteBNome },
    ].flatMap(({ id, nome }) =>
      id === null || emUso.some((item) => String(item.id) === String(id))
        ? []
        : [{ id, nome, nomeExibicao: `${nome} (retirada)` }],
    ),
  ];
}

// confere os campos exigidos e decide como o jogo será gravado
export function analisarResultado({
  jogo,
  resultado,
  modalidade,
  rapida,
}: {
  jogo: PartidaPainel;
  resultado: ResultadoPartida;
  modalidade: string;
  rapida: boolean;
}) {
  // um resultado antigo sem mudança não impede a edição dos detalhes
  const mudou = !mesmoResultado(jogo, resultado);
  const final = !folgaAutomatica(jogo, rapida) && jogoConcluido(resultado.situacao);
  const corrigindo = corrigeResultado(jogo, rapida);
  const empate =
    resultado.situacao === "encerrada" &&
    resultado.placarA !== "" &&
    Number(resultado.placarA) === Number(resultado.placarB);

  function conferir() {
    if (resultado.participanteAId && resultado.participanteAId === resultado.participanteBId)
      return "Uma equipe não pode jogar contra ela mesma.";
    if (!resultado.faseId) return "Escolha a fase da partida.";
    if (resultado.proximaPartidaId === String(jogo.id))
      return "Uma partida não pode encaminhar o vencedor para ela mesma.";
    if (resultado.proximaPartidaId && !resultado.proximaPosicao)
      return "Escolha a posição do vencedor na próxima partida.";
    if (
      mudou &&
      resultado.vencedorId &&
      ![resultado.participanteAId, resultado.participanteBId].includes(resultado.vencedorId)
    )
      return "O vencedor precisa ser um dos participantes deste jogo.";
    if (
      mudou &&
      final &&
      resultado.situacao !== "wo" &&
      placarObrigatorio(modalidade) &&
      (resultado.placarA === "" || resultado.placarB === "")
    )
      return "Informe os dois placares ou escolha vitória por W.O.";
    if (mudou && final && !resultado.vencedorId)
      return "Escolha o vencedor para concluir a partida.";
    if (corrigindo && !resultado.motivo.trim())
      return "Informe o motivo da correção para preservar o histórico.";
    return "";
  }

  return {
    erro: conferir(),
    final,
    corrigindo,
    // permite mostrar o placar durante um jogo em andamento
    podeTerPlacar: final || (rapida && resultado.situacao === "em_andamento"),
    // escolher o vencedor de um empate já informa que houve desempate
    formaVitoria:
      mudou && empate && formaAutomatica(resultado.formaVitoria)
        ? "Desempate"
        : resultado.formaVitoria,
  };
}

const avancoDoVencedor = (resultado: ResultadoPartida) => ({
  proximaPartidaId: resultado.proximaPartidaId || null,
  proximaPosicao: resultado.proximaPartidaId ? resultado.proximaPosicao : "",
});

// envia os dados do jogo que ainda não tem resultado
export function dadosDoJogo(resultado: ResultadoPartida) {
  return {
    faseId: resultado.faseId,
    participanteAId: resultado.participanteAId || null,
    participanteBId: resultado.participanteBId || null,
    rodada: resultado.rodada,
    ordem: resultado.ordem,
    data: resultado.data,
    horario: resultado.horario,
    local: resultado.local,
    situacao: resultado.situacao,
    placarPublicado: resultado.placarPublicado,
    resumo: resultado.resumo,
    destaques: resultado.destaques,
    observacoesPublicas: resultado.observacoesPublicas,
    observacoesInternas: resultado.observacoesInternas,
    ...avancoDoVencedor(resultado),
    publicado: resultado.publicado,
  };
}

// envia o placar e o vencedor só quando a situação permite
export function dadosDoResultado(
  resultado: ResultadoPartida,
  {
    final,
    podeTerPlacar,
    formaVitoria,
  }: Pick<ReturnType<typeof analisarResultado>, "final" | "podeTerPlacar" | "formaVitoria">,
) {
  return {
    ...resultado,
    ...avancoDoVencedor(resultado),
    placarA: podeTerPlacar && resultado.placarA !== "" ? Number(resultado.placarA) : null,
    placarB: podeTerPlacar && resultado.placarB !== "" ? Number(resultado.placarB) : null,
    vencedorId: final && resultado.vencedorId ? Number(resultado.vencedorId) : null,
    formaVitoria: final ? formaVitoria : "",
  };
}

// descreve os jogos seguintes afetados quando o servidor pede confirmação
export function impactoDoResultado(
  resposta: { status: number; dados?: unknown; message: string } | null,
) {
  if (!resposta) return null;
  const dados = (resposta.dados ?? {}) as {
    impacto?: {
      mensagem?: string;
      partidasAfetadas?: Array<{ fase?: string; resultadoPosteriorPreenchido?: boolean }>;
    };
    exigeConfirmacao?: boolean;
    mensagem?: string;
  };
  if (resposta.status !== 409 && !dados.exigeConfirmacao && !dados.impacto) return null;
  const afetadas = dados.impacto?.partidasAfetadas
    ?.map(
      (item) =>
        `${item.fase || "Fase seguinte"}${item.resultadoPosteriorPreenchido ? " (já possui resultado)" : ""}`,
    )
    .join("\n");
  const mensagem =
    dados.impacto?.mensagem ||
    dados.mensagem ||
    resposta.message ||
    "Esta correção afeta jogos posteriores.";
  return `${mensagem}${afetadas ? `\n\nJogos afetados:\n${afetadas}` : ""}`;
}
