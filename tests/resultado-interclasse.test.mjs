import assert from "node:assert/strict";
import test from "node:test";
import "../scripts/registrar-typescript-testes.mjs";

const {
  analisarResultado,
  corrigeResultado,
  dadosDoJogo,
  dadosDoResultado,
  impactoDoResultado,
  informarPlacar,
  jogoConcluido,
  mesmoResultado,
  opcoesDoJogo,
  resultadoDoJogo,
  trocarParticipante,
  trocarSituacao,
} = await import("../app/eventos/resultado-interclasse.ts");

const jogo = (dados = {}) => ({
  id: 7,
  faseId: 2,
  rodada: "Semifinal",
  ordem: 1,
  participanteAId: 10,
  participanteBId: 20,
  participanteANome: "1A",
  participanteBNome: "2B",
  placarA: null,
  placarB: null,
  vencedorId: null,
  formaVitoria: "",
  situacao: "agendada",
  placarPublicado: true,
  data: "2026-06-10",
  horario: "10:00",
  local: "Quadra",
  proximaPartidaId: null,
  proximaPosicao: "",
  publicado: true,
  resumo: "",
  destaques: "",
  observacoesPublicas: "",
  observacoesInternas: "",
  ...dados,
});
const encerrado = (dados = {}) =>
  jogo({
    placarA: 2,
    placarB: 1,
    vencedorId: 10,
    formaVitoria: "Placar",
    situacao: "encerrada",
    ...dados,
  });
const analisar = (partida, mudancas = {}, opcoes = {}) => {
  const resultado = { ...resultadoDoJogo(partida), ...mudancas };
  return {
    resultado,
    ...analisarResultado({
      jogo: partida,
      resultado,
      modalidade: "Futsal",
      rapida: false,
      ...opcoes,
    }),
  };
};

test("abre o jogo salvo sem apontar mudanças", () => {
  for (const partida of [jogo(), encerrado(), encerrado({ participanteBId: null })]) {
    assert.equal(mesmoResultado(partida, resultadoDoJogo(partida)), true);
  }
  const partida = encerrado();
  const resultado = resultadoDoJogo(partida);
  assert.equal(resultado.motivo, "");
  assert.equal(resultado.vencedorId, "10");
  for (const mudanca of [
    { placarA: "3" },
    { vencedorId: "20" },
    { formaVitoria: "Pênaltis" },
    { situacao: "wo" },
    { participanteBId: "30" },
  ])
    assert.equal(mesmoResultado(partida, { ...resultado, ...mudanca }), false);
  // a data e o resumo não fazem parte do resultado
  assert.equal(mesmoResultado(partida, { ...resultado, data: "2026-06-11", resumo: "x" }), true);
});

test("escolhe o vencedor e a forma da vitória pelo placar", () => {
  const vazio = resultadoDoJogo(jogo());
  const parcial = informarPlacar(vazio, "placarA", "3");
  assert.deepEqual([parcial.vencedorId, parcial.situacao], ["", "agendada"]);

  const resumo = (item) => [item.vencedorId, item.formaVitoria, item.situacao];
  assert.deepEqual(resumo(informarPlacar(parcial, "placarB", "1")), ["10", "Placar", "encerrada"]);
  // compara números e não textos
  assert.equal(informarPlacar(parcial, "placarB", "12").vencedorId, "20");
  const empate = informarPlacar(parcial, "placarB", "3");
  assert.deepEqual(resumo(empate), ["", "Desempate", "encerrada"]);
  assert.deepEqual(resumo(informarPlacar(empate, "placarB", "4")), ["20", "Placar", "encerrada"]);

  // a forma escrita pela pessoa continua, menos ao sair do w.o.
  const escrita = { ...parcial, formaVitoria: "Prorrogação" };
  assert.equal(informarPlacar(escrita, "placarB", "1").formaVitoria, "Prorrogação");
  const wo = { ...parcial, situacao: "wo", formaVitoria: "W.O." };
  assert.equal(informarPlacar(wo, "placarB", "1").formaVitoria, "Placar");
});

test("ajusta o placar e a forma ao trocar a situação", () => {
  const resultado = { ...resultadoDoJogo(encerrado()), formaVitoria: "Prorrogação" };
  const wo = trocarSituacao(resultado, "wo", false);
  assert.deepEqual([wo.placarA, wo.placarB, wo.formaVitoria], ["", "", "W.O."]);
  assert.equal(wo.vencedorId, "10");
  assert.equal(trocarSituacao(wo, "encerrada", false).formaVitoria, "");
  assert.equal(trocarSituacao(resultado, "adiada", false).formaVitoria, "Prorrogação");
  assert.equal(trocarSituacao(resultado, "adiada", true).formaVitoria, "");
  assert.deepEqual(["encerrada", "wo", "em_andamento", "agendada"].map(jogoConcluido), [
    true,
    true,
    false,
    false,
  ]);
});

test("troca as turmas sem manter um vencedor de fora do jogo", () => {
  const resultado = resultadoDoJogo(encerrado());
  assert.equal(trocarParticipante(resultado, "participanteAId", "30").vencedorId, "");
  assert.equal(trocarParticipante(resultado, "participanteBId", "30").vencedorId, "10");

  const folga = resultadoDoJogo(jogo({ participanteBId: null, formaVitoria: "bye" }));
  assert.equal(trocarParticipante(folga, "participanteAId", "30").formaVitoria, "bye");
  assert.equal(trocarParticipante(folga, "participanteBId", "30").formaVitoria, "");
});

test("mantém a turma retirada só no jogo que já era dela", () => {
  const participantes = [
    { id: 10, nome: "1A", nomeExibicao: "1A", ativo: true },
    { id: 20, nome: "2B", nomeExibicao: "2B", ativo: false },
    { id: 30, nome: "3C", nomeExibicao: "3C", ativo: false },
    { nome: "1D", nomeExibicao: "1D", ativo: true },
  ];
  assert.deepEqual(
    opcoesDoJogo(participantes, jogo()).map((item) => [item.id, item.nomeExibicao]),
    [
      [10, "1A"],
      [20, "2B (retirada)"],
    ],
  );
  assert.equal(opcoesDoJogo(participantes, jogo({ participanteBId: null })).length, 1);
});

test("aponta o campo que falta antes de gravar", () => {
  const final = { situacao: "encerrada" };
  const casos = [
    [{ participanteBId: "10" }, "Uma equipe não pode jogar contra ela mesma."],
    [{ faseId: "" }, "Escolha a fase da partida."],
    [
      { proximaPartidaId: "7", proximaPosicao: "a" },
      "Uma partida não pode encaminhar o vencedor para ela mesma.",
    ],
    [{ proximaPartidaId: "8" }, "Escolha a posição do vencedor na próxima partida."],
    [{ vencedorId: "99" }, "O vencedor precisa ser um dos participantes deste jogo."],
    [
      { ...final, placarA: "1", vencedorId: "10" },
      "Informe os dois placares ou escolha vitória por W.O.",
    ],
    [{ ...final, placarA: "1", placarB: "1" }, "Escolha o vencedor para concluir a partida."],
    [{ situacao: "wo" }, "Escolha o vencedor para concluir a partida."],
    [{ situacao: "wo", vencedorId: "20" }, ""],
    [{ ...final, placarA: "1", placarB: "0", vencedorId: "10" }, ""],
    [{}, ""],
  ];
  for (const [mudancas, erro] of casos) assert.equal(analisar(jogo(), mudancas).erro, erro);

  // esportes sem placar aceitam só o vencedor
  assert.equal(analisar(jogo(), { ...final, vencedorId: "10" }, { modalidade: "Xadrez" }).erro, "");
  // um resultado antigo incompleto não impede a edição dos detalhes
  const antigo = encerrado({ placarA: null, placarB: null, vencedorId: null });
  assert.equal(analisar(antigo, { resumo: "Novo texto" }).erro, "");
});

test("pede o motivo ao corrigir e respeita a folga na atualização rápida", () => {
  const motivo = "Informe o motivo da correção para preservar o histórico.";
  assert.equal(analisar(encerrado(), { placarA: "4" }).erro, motivo);
  assert.equal(analisar(encerrado(), { placarA: "4", motivo: "   " }).erro, motivo);
  assert.equal(analisar(encerrado(), { placarA: "4", motivo: "Súmula" }).erro, "");
  assert.equal(corrigeResultado(jogo(), false), false);
  assert.equal(corrigeResultado(jogo({ placarA: 0 }), false), true);

  const folga = encerrado({
    participanteBId: null,
    placarA: null,
    placarB: null,
    formaVitoria: "bye",
  });
  assert.equal(corrigeResultado(folga, true), false);
  assert.equal(corrigeResultado(folga, false), true);
  assert.equal(analisar(folga, {}, { rapida: true }).final, false);
});

test("envia o placar e o vencedor só quando a situação permite", () => {
  const enviar = (partida, mudancas, opcoes) => {
    const analise = analisar(partida, mudancas, opcoes);
    const { placarA, placarB, vencedorId, formaVitoria } = dadosDoResultado(
      analise.resultado,
      analise,
    );
    return [placarA, placarB, vencedorId, formaVitoria];
  };
  const placar = { placarA: "2", placarB: "0", vencedorId: "10", formaVitoria: "Placar" };
  assert.deepEqual(enviar(jogo(), { ...placar, situacao: "encerrada" }), [2, 0, 10, "Placar"]);
  assert.deepEqual(enviar(jogo(), { ...placar, situacao: "adiada" }), [null, null, null, ""]);
  assert.deepEqual(enviar(jogo(), { ...placar, situacao: "em_andamento" }), [null, null, null, ""]);
  assert.deepEqual(enviar(jogo(), { ...placar, situacao: "em_andamento" }, { rapida: true }), [
    2,
    0,
    null,
    "",
  ]);
  // escolher o vencedor de um empate registra o desempate
  assert.deepEqual(enviar(jogo(), { ...placar, placarB: "2", situacao: "encerrada" }), [
    2,
    2,
    10,
    "Desempate",
  ]);

  const { resultado } = analisar(jogo(), { participanteBId: "", proximaPosicao: "b" });
  const dados = dadosDoJogo(resultado);
  assert.deepEqual(
    [dados.participanteAId, dados.participanteBId, dados.proximaPartidaId, dados.proximaPosicao],
    ["10", null, null, ""],
  );
  assert.equal("placarA" in dados || "vencedorId" in dados || "motivo" in dados, false);
});

test("descreve os jogos afetados só quando o servidor pede confirmação", () => {
  assert.equal(impactoDoResultado(null), null);
  assert.equal(impactoDoResultado({ status: 400, message: "Dados inválidos." }), null);
  assert.equal(
    impactoDoResultado({ status: 409, message: "Há jogos seguintes." }),
    "Há jogos seguintes.",
  );
  assert.equal(
    impactoDoResultado({ status: 409, message: "" }),
    "Esta correção afeta jogos posteriores.",
  );
  assert.equal(
    impactoDoResultado({
      status: 200,
      message: "",
      dados: {
        exigeConfirmacao: true,
        mensagem: "Confirme.",
        impacto: {
          partidasAfetadas: [{ fase: "Final", resultadoPosteriorPreenchido: true }, {}],
        },
      },
    }),
    "Confirme.\n\nJogos afetados:\nFinal (já possui resultado)\nFase seguinte",
  );
});
