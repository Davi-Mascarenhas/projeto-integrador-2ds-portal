import assert from "node:assert/strict";
import { readFile, readdir, stat } from "node:fs/promises";
// registra um resolvedor para os imports typescript locais sem extensão
import "../scripts/registrar-typescript-testes.mjs";
import test from "node:test";
// monta caminhos locais
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { entrarNoTeste } from "./apoio/aprovacoes.mjs";
import { abrirPortalMemoria, migrar } from "./apoio/portal-memoria.mjs";
import { anoVigente } from "./apoio/relogio.mjs";

const raiz = process.cwd();

test("valida o intervalo completo do evento, incluindo a passagem da meia-noite", async () => {
  const { validarEventoInterno } = await importarDominio("validacao");
  const base = { titulo: "Evento de teste", dataInicial: "2026-11-10", horarioInicial: "16:00" };
  for (const dados of [
    { dataFinal: "2026-11-10", horarioFinal: "08:00" },
    { dataFinal: "", horarioFinal: "08:00" },
    { dataFinal: "2026-11-09", horarioFinal: "18:00" },
  ]) {
    assert.throws(
      () => validarEventoInterno({ ...base, ...dados }),
      (erro) => erro.status === 400,
    );
  }
  for (const dados of [
    { dataFinal: "2026-11-10", horarioFinal: "16:00" },
    { dataFinal: "2026-11-10", horarioFinal: "18:00" },
    { dataFinal: "", horarioFinal: "18:00" },
    { dataFinal: "2026-11-11", horarioFinal: "08:00" },
    { dataFinal: "2026-11-13", horarioFinal: "08:00" },
    { dataFinal: "2026-11-10", horarioFinal: "" },
  ]) {
    assert.doesNotThrow(() => validarEventoInterno({ ...base, ...dados }));
  }
  assert.doesNotThrow(() => validarEventoInterno({ titulo: "Data a definir" }));
});

test("normaliza as formas equivalentes de uma turma", async () => {
  const { normalizarTurma, normalizarTextoBusca, normalizarSlugPublico } =
    await importarDominio("normalizacao");
  const esperado = normalizarTurma("3J");

  for (const forma of ["3º J", "3° J", "3 J", "3J", "  3º   j  "]) {
    assert.equal(normalizarTurma(forma), esperado, `${forma} deve representar a turma 3J`);
  }
  assert.equal(normalizarTextoBusca("José da Silva"), "josedasilva");
  assert.equal(normalizarSlugPublico("Reunião de Representantes"), "reuniao-de-representantes");
});

test("valida confrontos, vencedores e resultado por W.O.", async () => {
  const { validarPartida } = await importarDominio("validacao");
  const partidaBase = {
    faseId: 8,
    ordem: 1,
    participanteAId: 10,
    participanteBId: 11,
    publicado: true,
  };

  assert.throws(() => validarPartida({ ...partidaBase, participanteBId: 10 }), /contra ela mesma/i);
  assert.throws(
    () => validarPartida({ ...partidaBase, vencedorId: 99, situacao: "encerrada" }),
    /vencedor precisa participar/i,
  );
  assert.throws(() => validarPartida({ ...partidaBase, situacao: "wo" }), /vencedor/i);

  const wo = validarPartida({
    ...partidaBase,
    situacao: "wo",
    vencedorId: 10,
    formaVitoria: "wo",
    placarA: "",
    placarB: "",
  });
  assert.equal(wo.vencedorId, 10);
  assert.equal(wo.placarA, null);
  assert.equal(wo.placarB, null);
});

test("gera uma chave de mata-mata navegável sem inventar equipes", async () => {
  const { planejarChaveMataMata, validarLigacaoPartida } = await importarDominio("chave");
  const participantes = Array.from({ length: 6 }, (_, indice) => ({
    id: indice + 1,
    nome: `Equipe ${indice + 1}`,
    posicaoInicial: indice + 1,
  }));
  const fases = planejarChaveMataMata(participantes);

  assert.deepEqual(
    fases.map((fase) => fase.nome),
    ["Quartas de final", "Semifinais", "Final"],
  );
  assert.deepEqual(
    fases.map((fase) => fase.jogos.length),
    [4, 2, 1],
  );
  assert.deepEqual(
    [1, 2].map(
      (ordem) =>
        fases[0].jogos.filter(
          (jogo) => jogo.vencedorAutomatico && jogo.proximaPartidaOrdem === ordem,
        ).length,
    ),
    [1, 1],
  );
  assert.ok(fases[0].jogos.every((jogo) => jogo.proximaFaseOrdem === 2));
  assert.equal(fases.at(-1).jogos[0].proximaPartidaOrdem, null);

  assert.doesNotThrow(() => validarLigacaoPartida(1, 2, "a"));
  assert.throws(() => validarLigacaoPartida(1, 1, "a"), /ela mesma/i);
  assert.throws(() => validarLigacaoPartida(1, 2, "c"), /posição A ou B/i);
  assert.throws(() => planejarChaveMataMata([participantes[0]]), /pelo menos dois/i);
});

test("a abertura da chave no celular encontra a fase atual entre os jogos públicos", async () => {
  const { indiceFaseParaAbrir } = await importarDominio("interclasse-utilitarios");
  const fases = [
    {
      nome: "Oitavas de final",
      jogos: [{ situacao: "encerrada" }, { formaVitoria: "bye" }, { situacao: "wo" }],
    },
    { nome: "Quartas de final", jogos: [{ situacao: "agendada" }, { situacao: "cancelada" }] },
    { nome: "Semifinais", jogos: [] },
    { nome: "Final", jogos: [{ situacao: "data_a_definir" }] },
  ];
  assert.equal(indiceFaseParaAbrir(fases, " OITAVAS de Final "), 0);
  assert.equal(indiceFaseParaAbrir(fases, "Semifinais"), 1);
  assert.equal(indiceFaseParaAbrir(fases, ""), 1);
  assert.equal(indiceFaseParaAbrir(fases, "Final"), 3);
  const concluidas = fases.map((fase) => ({
    ...fase,
    jogos: fase.jogos.map((jogo) => ({ ...jogo, situacao: "encerrada" })),
  }));
  assert.equal(indiceFaseParaAbrir(concluidas, ""), 3);
  assert.equal(indiceFaseParaAbrir([], "Quartas de final"), -1);
});

test("cadastro aceita apenas séries válidas seguidas de uma a três letras", async () => {
  const { separarTurmas, anoEscolarTurma } = await importarDominio("interclasse-utilitarios");
  const { validarParticipante, validarCampeonato } = await importarDominio("validacao");
  assert.deepEqual(separarTurmas("6a 7B\n8ABC, 9C; 1J 2DS 3C"), [
    "6A",
    "7B",
    "8ABC",
    "9C",
    "1J",
    "2DS",
    "3C",
  ]);
  assert.deepEqual(separarTurmas(" \n "), []);
  for (const nome of ["6A", "7B", "8ABC", "9C", "1J", "2DS", "3C"])
    assert.equal(validarParticipante({ nome }).nome, nome);
  assert.equal(validarParticipante({ nome: " 2ds " }).nome, "2DS");
  assert.equal(
    validarParticipante({ nome: "Equipe Azul", nomeExibicao: "Nome atualizado" }, "Equipe Azul")
      .nome,
    "Equipe Azul",
  );
  assert.throws(() => validarParticipante({ nome: "Equipe Verde" }, "Equipe Azul"), /série/i);
  for (const nome of [
    "4A",
    "5B",
    "0A",
    "10A",
    "A1",
    "1",
    "1ABCD",
    "3C2",
    "1ºA",
    "1 A",
    "Equipe Azul",
  ]) {
    assert.throws(() => validarParticipante({ nome }), /série/i, nome);
  }
  assert.equal(anoEscolarTurma("1J") - anoEscolarTurma("9A"), 1);
  assert.equal(anoEscolarTurma("3C") - anoEscolarTurma("1J"), 2);
  assert.equal(anoEscolarTurma("4A"), null);
  for (const diferencaMaximaAnos of [0, 4, 1.5, "inválido"])
    assert.throws(() =>
      validarCampeonato({ nome: "Teste", modalidade: "Futsal", diferencaMaximaAnos }),
    );
});

test("o sorteio embaralha participantes e folgas sem alterar os cadastros", async (t) => {
  const { planejarChaveMataMata } = await importarDominio("chave");
  const participantes = Array.from({ length: 6 }, (_, i) => ({
    id: i + 1,
    nome: `1${String.fromCharCode(65 + i)}`,
    posicaoInicial: i + 1,
  }));
  const original = structuredClone(participantes);
  const random = t.mock.method(Math, "random", () => 0);
  const primeiro = planejarChaveMataMata(participantes)[0].jogos;
  random.mock.mockImplementation(() => 0.9999);
  const segundo = planejarChaveMataMata(participantes)[0].jogos;
  const ids = (jogos) =>
    jogos.flatMap((jogo) => [jogo.participanteA?.id ?? null, jogo.participanteB?.id ?? null]);
  assert.notDeepEqual(ids(primeiro), ids(segundo));
  assert.deepEqual(participantes, original);
  for (const jogos of [primeiro, segundo]) {
    assert.deepEqual(new Set(ids(jogos).filter(Boolean)), new Set(participantes.map((p) => p.id)));
    assert.equal(jogos.filter((jogo) => jogo.vencedorAutomatico).length, 2);
    assert.ok(jogos.every((jogo) => jogo.participanteA || jogo.participanteB));
  }
});

test("sorteio adia encontros distantes e aceita os que forem inevitáveis", async () => {
  const { planejarChaveMataMata } = await importarDominio("chave");
  const { anoEscolarTurma } = await importarDominio("interclasse-utilitarios");
  const criar = (nomes) =>
    nomes.map((nome, i) => ({
      id: i + 1,
      nome: "Nome público livre",
      nomeCadastrado: nome,
      posicaoInicial: i + 1,
    }));
  assert.doesNotThrow(() => planejarChaveMataMata(criar(["1J", "3C"]), 1));
  assert.doesNotThrow(() => planejarChaveMataMata(criar(["1J", "3C"]), 2));
  assert.doesNotThrow(() => planejarChaveMataMata(criar(["9A", "1J"]), 1));
  assert.doesNotThrow(() => planejarChaveMataMata(criar(["6A", "6B", "6C", "3A"]), 1));
  assert.throws(() => planejarChaveMataMata(criar(["Equipe A", "6B"]), 1), /nome cadastrado/i);
  for (let repeticao = 0; repeticao < 20; repeticao++) {
    for (const nomes of [
      ["6A", "6B", "7C", "8A"],
      ["6A", "6B", "6C", "3A", "3B"],
      ["6A", "7A", "8A", "9A", "1A", "2A", "3A", "3B"],
    ]) {
      const jogos = planejarChaveMataMata(criar(nomes), 1)[0].jogos;
      assert.equal(
        jogos.flatMap((jogo) => [jogo.participanteA, jogo.participanteB]).filter(Boolean).length,
        nomes.length,
      );
      for (const jogo of jogos)
        if (jogo.participanteA && jogo.participanteB) {
          assert.ok(
            Math.abs(
              anoEscolarTurma(jogo.participanteA.nomeCadastrado) -
                anoEscolarTurma(jogo.participanteB.nomeCadastrado),
            ) <= 1,
          );
        }
    }
  }
  const muitos = Array.from({ length: 128 }, (_, i) => ({
    id: i + 1,
    nome: `${[6, 7, 8, 9, 1, 2, 3][i % 7]}${String.fromCharCode(65 + Math.floor(i / 7))}`,
    posicaoInicial: i + 1,
  }));
  const jogos = planejarChaveMataMata(muitos, 1)[0].jogos;
  assert.equal(jogos.length, 64);
  assert.equal(
    new Set(jogos.flatMap((jogo) => [jogo.participanteA.id, jogo.participanteB.id])).size,
    128,
  );
  assert.ok(
    jogos.every(
      (jogo) =>
        Math.abs(
          anoEscolarTurma(jogo.participanteA.nome) - anoEscolarTurma(jogo.participanteB.nome),
        ) <= 1,
    ),
  );
});

// verifica todas as quantidades aceitas e o equilíbrio das metades da chave
test("as folgas ficam na entrada e os vencedores passam por todas as rodadas seguintes", async () => {
  const { planejarChaveMataMata } = await importarDominio("chave");
  for (let quantidade = 2; quantidade <= 128; quantidade++) {
    const participantes = Array.from({ length: quantidade }, (_, indice) => ({
      id: indice + 1,
      nome: `1${String.fromCharCode(65 + (indice % 26))}`,
      posicaoInicial: indice + 1,
    }));
    const fases = planejarChaveMataMata(participantes);
    const preenchidos = new Map();
    const destinos = new Set();
    const iniciais = fases[0].jogos;
    const capacidade = 2 ** fases.length;
    assert.deepEqual(
      iniciais
        .flatMap((jogo) => [jogo.participanteA?.id, jogo.participanteB?.id])
        .filter(Boolean)
        .sort((a, b) => a - b),
      participantes.map((item) => item.id),
    );
    for (let tamanho = iniciais.length; tamanho > 1; tamanho /= 2) {
      const metade = tamanho / 2;
      for (let inicio = 0; inicio < iniciais.length; inicio += tamanho) {
        const a = iniciais
          .slice(inicio, inicio + metade)
          .filter((jogo) => jogo.vencedorAutomatico).length;
        const b = iniciais
          .slice(inicio + metade, inicio + tamanho)
          .filter((jogo) => jogo.vencedorAutomatico).length;
        assert.ok(Math.abs(a - b) <= 1, `${quantidade} turmas, grupo de ${tamanho} entradas`);
      }
    }
    let jogosDisputados = 0;
    fases.forEach((fase, indiceFase) => {
      assert.equal(
        fase.jogos.filter((jogo) => jogo.vencedorAutomatico).length,
        indiceFase === 0 ? capacidade - quantidade : 0,
      );
      assert.equal(fase.jogos.length, capacidade / 2 ** fase.ordem);
      fase.jogos.forEach((jogo) => {
        const chave = `${fase.ordem}:${jogo.ordem}`;
        const turmaA = jogo.participanteA?.id ?? preenchidos.get(`${chave}:a`);
        const turmaB = jogo.participanteB?.id ?? preenchidos.get(`${chave}:b`);
        assert.ok(turmaA, `o jogo ${chave} precisa ter uma turma`);
        if (!jogo.vencedorAutomatico) {
          assert.ok(turmaB);
          assert.notEqual(turmaA, turmaB);
          jogosDisputados++;
        }
        if (jogo.proximaFaseOrdem !== null) {
          assert.equal(jogo.proximaFaseOrdem, fase.ordem + 1);
          const destino = `${jogo.proximaFaseOrdem}:${jogo.proximaPartidaOrdem}:${jogo.proximaPosicao}`;
          assert.ok(!destinos.has(destino), "cada vaga recebe apenas um vencedor");
          destinos.add(destino);
          preenchidos.set(destino, turmaA);
        } else assert.equal(fase, fases.at(-1));
      });
    });
    assert.equal(jogosDisputados, quantidade - 1);
    assert.equal(fases.at(-1).jogos.length, 1);
  }
});

// confere se os grupos distantes ficam separados até a final
test("séries distantes só se encontram na final quando há grupos completos", async () => {
  const { planejarChaveMataMata } = await importarDominio("chave");
  for (const nomes of [
    ["6A", "6B", "6C", "6D", "3A", "3B", "3C", "3D"],
    ["6A", "6B", "6C", "6D", "6E", "6F", "3A", "3B", "3C", "3D", "3E", "3F"],
  ]) {
    const fases = planejarChaveMataMata(
      nomes.map((nome, indice) => ({ id: indice + 1, nome, posicaoInicial: indice })),
      1,
    );
    const series = new Map();
    for (const fase of fases)
      for (const jogo of fase.jogos) {
        const chave = `${fase.ordem}:${jogo.ordem}`;
        const origens = [
          ...(series.get(`${chave}:a`) ?? [jogo.participanteA?.nome[0]]),
          ...(series.get(`${chave}:b`) ?? [jogo.participanteB?.nome[0]]),
        ].filter(Boolean);
        assert.equal(new Set(origens).size, fase === fases.at(-1) ? 2 : 1);
        if (jogo.proximaFaseOrdem)
          series.set(
            `${jogo.proximaFaseOrdem}:${jogo.proximaPartidaOrdem}:${jogo.proximaPosicao}`,
            origens,
          );
      }
  }
});

test("a chave alinha fases às partidas de origem, inclusive vínculos personalizados", async () => {
  const { calcularZoomDaChave, margemDaChave, posicionarChave } =
    await importarDominio("interclasse-utilitarios");
  const a = { id: 1, proximaPartidaId: 3 };
  const b = { id: 2, proximaPartidaId: 3 };
  const final = { id: 3, proximaPartidaId: null };
  const desenho = posicionarChave([{ jogos: [a, b] }, { jogos: [final] }]);
  assert.equal(
    desenho.posicoes.get(final).y,
    (desenho.posicoes.get(a).y + desenho.posicoes.get(b).y) / 2,
  );
  assert.ok(desenho.posicoes.get(final).x > desenho.posicoes.get(a).x);
  assert.ok(desenho.altura >= desenho.posicoes.get(b).y + desenho.alturaJogo);
  // confere a centralização e os caminhos em todas as quantidades aceitas
  for (let quantidade = 2; quantidade <= 128; quantidade++) {
    const { planejarChaveMataMata } = await importarDominio("chave");
    const fases = planejarChaveMataMata(
      Array.from({ length: quantidade }, (_, i) => ({
        id: i + 1,
        nome: `${i}`,
        posicaoInicial: i + 1,
      })),
    );
    let id = 1;
    const colunas = fases.map((fase) => ({
      jogos: fase.jogos.map(() => ({ id: id++, proximaPartidaId: null })),
    }));
    colunas.forEach((fase, indice) =>
      fase.jogos.forEach((jogo, ordem) => {
        const origem = fases[indice].jogos[ordem];
        jogo.proximaPartidaId =
          origem.proximaFaseOrdem === null
            ? null
            : colunas[origem.proximaFaseOrdem - 1].jogos[origem.proximaPartidaOrdem - 1].id;
        jogo.proximaPosicao = origem.proximaPosicao;
      }),
    );
    const original = structuredClone(colunas);
    const desenho = posicionarChave(colunas);
    const espelhado = posicionarChave(colunas, "dois-lados");
    assert.deepEqual(
      colunas,
      original,
      "organizar a tela não pode alterar os confrontos cadastrados",
    );
    const final = colunas.at(-1).jogos[0];
    const centro = espelhado.posicoes.get(final).x;
    assert.equal(centro * 2 + espelhado.larguraJogo, espelhado.largura);
    assert.equal(espelhado.posicoes.size, desenho.posicoes.size);
    // os dois lados ficam na altura da final mesmo quando só um deles tem semifinal
    for (const lado of [-1, 1]) {
      const linhas = [...espelhado.posicoes.values()]
        .filter(({ x }) => Math.sign(x - centro) === lado)
        .map(({ y }) => y);
      if (linhas.length)
        assert.equal(
          (Math.min(...linhas) + Math.max(...linhas)) / 2,
          espelhado.posicoes.get(final).y,
          `${quantidade} turmas no lado ${lado}`,
        );
    }
    for (const layout of [desenho, espelhado])
      for (const [largura, altura] of [
        [340, 580],
        [960, 720],
        [1770, 650],
      ]) {
        const alturaChave = layout.altura + layout.topoFases;
        const zoom = calcularZoomDaChave(largura, altura, layout.largura, alturaChave);
        assert.ok(zoom > 0 && zoom <= 1);
        assert.ok(layout.largura * zoom + margemDaChave * 2 <= largura + 1e-9);
        assert.ok(alturaChave * zoom + margemDaChave * 2 <= altura + 1e-9);
      }
    assert.equal(espelhado.avancos.length, 0);
    for (const { origem, destino, pontos } of espelhado.conexoes) {
      const inicio = espelhado.posicoes.get(origem);
      const fim = espelhado.posicoes.get(destino);
      if (destino === final) {
        assert.equal(inicio.x < centro, origem.proximaPosicao === "a");
        assert.equal(pontos.length, 2, "a ligação com a final precisa ser reta");
      }
      assert.equal(pontos[0].x, inicio.x < fim.x ? inicio.x + espelhado.larguraJogo : inicio.x);
      assert.equal(pontos.at(-1).x, inicio.x < fim.x ? fim.x : fim.x + espelhado.larguraJogo);
    }
    for (const fase of colunas) {
      const linhas = fase.jogos.map((jogo) => desenho.posicoes.get(jogo).y).sort((a, b) => a - b);
      for (let i = 1; i < linhas.length; i++)
        assert.ok(linhas[i] - linhas[i - 1] > desenho.alturaJogo, "cartões não podem se sobrepor");
      for (const destino of fase.jogos) {
        const origens = colunas
          .flatMap((coluna) => coluna.jogos)
          .filter((jogo) => jogo.proximaPartidaId === destino.id)
          .map((jogo) => desenho.posicoes.get(jogo).y);
        if (origens.length)
          assert.equal(
            desenho.posicoes.get(destino).y,
            (Math.min(...origens) + Math.max(...origens)) / 2,
          );
      }
    }
    // as linhas das folgas não podem atravessar outros cartões
    for (const layout of [desenho, espelhado])
      for (const conexao of layout.conexoes) {
        for (let i = 1; i < conexao.pontos.length; i++) {
          const inicio = conexao.pontos[i - 1];
          const fim = conexao.pontos[i];
          for (const [jogo, ponto] of layout.posicoes) {
            if (jogo === conexao.origem || jogo === conexao.destino) continue;
            const cruza =
              inicio.y === fim.y
                ? inicio.y > ponto.y &&
                  inicio.y < ponto.y + desenho.alturaJogo &&
                  Math.max(inicio.x, fim.x) > ponto.x &&
                  Math.min(inicio.x, fim.x) < ponto.x + desenho.larguraJogo
                : inicio.x > ponto.x &&
                  inicio.x < ponto.x + desenho.larguraJogo &&
                  Math.max(inicio.y, fim.y) > ponto.y &&
                  Math.min(inicio.y, fim.y) < ponto.y + desenho.alturaJogo;
            assert.equal(
              cruza,
              false,
              `${quantidade} turmas: uma linha não pode passar por dentro de outro jogo`,
            );
          }
        }
      }
  }
});

// a ordem de cadastro não pode separar os jogos da mesma família
test("organiza vínculos cruzados e folgas em grupos próximos", async () => {
  const { posicionarChave } = await importarDominio("interclasse-utilitarios");
  const jogos = [
    { id: 1, proximaPartidaId: 5, proximaPosicao: "a" },
    { id: 2, proximaPartidaId: 6, proximaPosicao: "a" },
    { id: 3, proximaPartidaId: 5, proximaPosicao: "b" },
    { id: 4, proximaPartidaId: 7, proximaPosicao: "b" },
  ];
  const a = { id: 5, proximaPartidaId: 6, proximaPosicao: "b" };
  const b = { id: 6, proximaPartidaId: 7, proximaPosicao: "a" };
  const final = { id: 7 };
  const fases = [{ jogos }, { jogos: [a] }, { jogos: [b] }, { jogos: [final] }];
  const desenho = posicionarChave(fases);
  const linha = (jogo) => desenho.posicoes.get(jogo).y;
  assert.ok(linha(jogos[0]) < linha(jogos[2]));
  assert.ok(linha(jogos[1]) < linha(jogos[0]));
  assert.ok(linha(jogos[3]) > linha(jogos[2]));
  assert.equal(linha(a), (linha(jogos[0]) + linha(jogos[2])) / 2);
  assert.equal(linha(b), (linha(a) + linha(jogos[1])) / 2);
  const invertido = posicionarChave(fases.map((fase) => ({ jogos: [...fase.jogos].reverse() })));
  for (const jogo of [...jogos, a, b, final])
    assert.deepEqual(invertido.posicoes.get(jogo), desenho.posicoes.get(jogo));
  assert.equal(desenho.conexoes.filter((conexao) => conexao.pulaFase).length, 2);
  // vínculos inválidos e jogos soltos continuam visíveis sem prender o desenho
  const soltos = [
    { id: 10, proximaPartidaId: 10 },
    { id: 11, proximaPartidaId: 99 },
  ];
  const independente = posicionarChave([{ jogos: soltos }]);
  assert.equal(independente.posicoes.size, 2);
  assert.equal(independente.conexoes.length, 0);

  const terceiro = { id: 12 };
  const finalAntesDoTerceiro = posicionarChave(
    [
      ...fases.slice(0, -1),
      { nome: "Final", jogos: [final] },
      { nome: "Terceiro lugar", tipo: "terceiro_lugar", jogos: [terceiro] },
    ],
    "dois-lados",
  );
  assert.equal(finalAntesDoTerceiro.colunaFinal, 3);
  assert.ok(
    finalAntesDoTerceiro.posicoes.get(jogos[3]).x > finalAntesDoTerceiro.posicoes.get(final).x,
  );
  assert.ok(
    finalAntesDoTerceiro.posicoes.get(terceiro).x > finalAntesDoTerceiro.posicoes.get(jogos[3]).x,
  );
});

// reproduz uma chave antiga em que um lado pulava a semifinal
test("a chave espelhada recupera o alinhamento de fases puladas sem mexer nos jogos salvos", async () => {
  const { posicionarChave } = await importarDominio("interclasse-utilitarios");
  const criarJogos = (linhas) =>
    linhas.map(([id, proximaPartidaId, proximaPosicao]) => ({
      id,
      proximaPartidaId,
      proximaPosicao,
    }));
  const fases = [
    {
      nome: "Dezesseis avos de final",
      jogos: criarJogos([
        [1, 12, "a"],
        [2, 12, "b"],
        [3, 13, "a"],
        [4, 13, "b"],
        [5, 18, "a"],
        [6, 14, "a"],
        [7, 14, "b"],
        [8, 15, "a"],
        [9, 15, "b"],
        [10, 16, "a"],
        [11, 16, "b"],
      ]),
    },
    {
      nome: "Oitavas de final",
      jogos: criarJogos([
        [12, 17, "a"],
        [13, 17, "b"],
        [14, 18, "b"],
        [15, 19, "a"],
        [16, 19, "b"],
      ]),
    },
    {
      nome: "Quartas de final",
      jogos: criarJogos([
        [17, 21, "a"],
        [18, 20, "a"],
        [19, 20, "b"],
      ]),
    },
    { nome: "Semifinais", jogos: criarJogos([[20, 21, "b"]]) },
    { nome: "Final", jogos: criarJogos([[21, null, ""]]) },
  ];
  const original = structuredClone(fases);
  const desenho = posicionarChave(fases, "dois-lados");
  const final = fases.at(-1).jogos[0];
  const pontoFinal = desenho.posicoes.get(final);
  assert.equal(desenho.posicoes.size, 21);
  assert.deepEqual(
    desenho.avancos.map(({ origem, indiceFase }) => [origem.id, indiceFase]),
    [
      [5, 1],
      [17, 3],
    ],
  );
  const caminhos = desenho.conexoes.filter(({ destino }) => destino === final);
  assert.equal(caminhos.length, 2);
  for (const { pontos } of caminhos) {
    assert.equal(pontos.length, 2);
    assert.equal(pontos[0].y, pontos[1].y);
  }
  const semifinalPorFolga = desenho.avancos.find((item) => item.indiceFase === 3);
  assert.equal(semifinalPorFolga.x, pontoFinal.x - desenho.passoColuna);
  assert.equal(semifinalPorFolga.y, pontoFinal.y + desenho.alturaJogo / 2);
  for (const direita of [false, true]) {
    const alturas = [...desenho.posicoes.values()]
      .filter(({ x }) => (direita ? x > pontoFinal.x : x < pontoFinal.x))
      .map(({ y }) => y);
    assert.ok(Math.abs((Math.min(...alturas) + Math.max(...alturas)) / 2 - pontoFinal.y) < 1e-9);
  }
  const umLado = posicionarChave(fases, "um-lado");
  assert.equal(umLado.avancos.length, 0);
  assert.equal(umLado.conexoes.filter(({ pulaFase }) => pulaFase).length, 2);
  assert.deepEqual(fases, original);
});

test("possui as páginas públicas e navegação acessível do sistema", async () => {
  const rotas = [
    "app/eventos/page.tsx",
    "app/eventos/internos/page.tsx",
    "app/eventos/internos/[slug]/page.tsx",
    "app/eventos/interclasses/page.tsx",
    "app/eventos/interclasses/[campeonato]/page.tsx",
    "app/eventos/interclasses/[campeonato]/jogos/[jogo]/page.tsx",
    "app/eventos/reunioes/page.tsx",
    "app/eventos/reunioes/[slug]/page.tsx",
    "app/representantes/page.tsx",
  ];
  for (const rota of rotas)
    assert.ok((await stat(path.join(raiz, rota))).isFile(), `${rota} deve existir`);

  const [menu, chavePublica, reunioes, representantes, estilos] = await Promise.all([
    readFile("app/componentes/EstruturaPortal.tsx", "utf8"),
    readFile("app/componentes/InterclassesPublicos.tsx", "utf8"),
    readFile("app/componentes/ReunioesPublicas.tsx", "utf8"),
    readFile("app/componentes/RepresentantesPublicos.tsx", "utf8"),
    readFile("app/eventos.css", "utf8"),
  ]);

  assert.match(menu, /nome:\s*["']Eventos["']/);
  for (const item of [
    "Visão geral",
    "Eventos internos",
    "Interclasses",
    "Reuniões e atas",
    "Representantes",
  ]) {
    assert.ok(menu.includes(item), `${item} deve estar na navegação`);
  }
  assert.match(menu, /onPointerEnter=/);
  assert.match(menu, /pointerType\s*===\s*["']mouse["']/);
  assert.match(menu, /onFocus=/);
  assert.match(menu, /onClick=/);
  assert.match(menu, /evento\.key\s*===\s*["']Escape["']/);
  assert.match(menu, /aria-expanded=/);
  assert.match(menu, /aria-controls=/);

  assert.match(chavePublica, /aria-label=/);
  assert.match(chavePublica, /avanç/i);
  assert.match(reunioes, /guia=/);
  assert.match(reunioes, /presenças/i);
  assert.match(representantes, /Ver tabela completa de representantes/i);
  assert.match(representantes, /<th/);
  assert.match(estilos, /@media\s*\(max-width:/);
  assert.match(estilos, /overflow-x:\s*auto/);
  assert.match(estilos, /:focus-visible/);
});

test("as coleções públicas priorizam conteúdo antes do arquivo de filtros", async () => {
  const [eventos, interclasses, reunioes, estilos] = await Promise.all([
    readFile("app/componentes/EventosInternosPublicos.tsx", "utf8"),
    readFile("app/componentes/InterclassesPublicos.tsx", "utf8"),
    readFile("app/componentes/ReunioesPublicas.tsx", "utf8"),
    readFile("app/eventos.css", "utf8"),
  ]);

  for (const [fonte, secoes, acao] of [
    [
      eventos,
      ["Acontecendo agora", "Próximos eventos", "Eventos recentes"],
      "Procurar outro evento",
    ],
    [
      interclasses,
      [
        "Interclasses acontecendo agora",
        "Próximos interclasses",
        "Últimos resultados",
        "Campeonatos encerrados",
      ],
      "Procurar campeonato",
    ],
    [
      reunioes,
      ["Últimas reuniões", "Próximas reuniões", "Reuniões internas do GECEP"],
      "Procurar reunião ou ata",
    ],
  ]) {
    for (const secao of secoes) assert.ok(fonte.includes(secao), `${secao} deve ser exibida.`);
    assert.ok(fonte.includes(acao), `${acao} deve abrir o arquivo da coleção.`);
    assert.ok(
      fonte.indexOf(secoes.at(-1)) < fonte.indexOf("filtros-eventos"),
      "As seções de conteúdo devem aparecer antes dos filtros.",
    );
    assert.match(fonte, /aria-expanded=/);
    assert.match(fonte, /limite=3/);
  }
  assert.match(estilos, /arquivo-colecao/);
  assert.match(estilos, /cartao-resultado-recente/);
});

test("migração aditiva mantém schema relacional, histórico e privacidade", async () => {
  const [migracao, schema, inicializador, dadosIniciais] = await Promise.all([
    readFile("drizzle/0004_sistema_eventos.sql", "utf8"),
    readFile("db/schema.ts", "utf8"),
    readFile("db/estrutura-eventos.ts", "utf8"),
    readFile("app/conteudo/dados-iniciais.ts", "utf8"),
  ]);
  const tabelas = [
    "eventos_internos",
    "documentos_eventos",
    "campeonatos",
    "participantes_campeonato",
    "fases_campeonato",
    "partidas",
    "historico_resultados_partida",
    "campeoes_campeonato",
    "representantes",
    "reunioes",
    "itens_reuniao",
    "votacoes_reuniao",
    "opcoes_votacao_reuniao",
    "documentos_reuniao",
    "presencas_reuniao",
  ];

  for (const tabela of tabelas) {
    assert.match(migracao, new RegExp(`CREATE TABLE [\\\"\`]${tabela}[\\\"\`]`));
    assert.ok(
      inicializador.includes(`\`${tabela}\``),
      `${tabela} deve existir também no inicializador`,
    );
  }
  assert.doesNotMatch(migracao, /\bDROP\s+(?:TABLE|COLUMN|INDEX)\b/i);
  assert.doesNotMatch(migracao, /\bDELETE\s+FROM\b/i);
  assert.match(migracao, /historico_resultados_partida/);
  assert.match(migracao, /nome_snapshot/);
  assert.match(migracao, /ON DELETE restrict/i);
  assert.match(schema, /observacoesInternas/);
  assert.match(schema, /observacaoInterna/);
  assert.match(dadosIniciais, /eventosIniciais[^=]*=\s*\[\s*\]/s);
});

async function importarDominio(nome) {
  const url = new URL(`../app/eventos/${nome}.ts`, import.meta.url);
  url.searchParams.set("teste", `${nome}-${Date.now()}-${Math.random()}`);
  return import(url.href);
}

// confirma que o diário não perdeu migrações anteriores e registra a próxima ordem
test("diário de migrações preserva 0003 e acrescenta 0004", async () => {
  const diario = JSON.parse(await readFile("drizzle/meta/_journal.json", "utf8"));
  const snapshotAnterior = JSON.parse(await readFile("drizzle/meta/0002_snapshot.json", "utf8"));
  const snapshotEventos = JSON.parse(await readFile("drizzle/meta/0004_snapshot.json", "utf8"));
  const nomes = diario.entries.map((entrada) => entrada.tag);
  assert.ok(nomes.includes("0003_reclassificar_mapa_2026"));
  assert.ok(nomes.includes("0004_sistema_eventos"));
  assert.equal(new Set(nomes).size, nomes.length);

  // evita que um arquivo sql seja esquecido fora do diário
  const migracoes = (await readdir("drizzle")).filter((nome) => /^\d{4}_.+\.sql$/.test(nome));
  for (const arquivo of migracoes)
    assert.ok(nomes.includes(arquivo.slice(0, -4)), `${arquivo} deve constar no diário`);
  assert.equal(
    snapshotEventos.prevId,
    snapshotAnterior.id,
    "a migração de dados 0003 não deve criar um snapshot falso",
  );
  assert.ok(
    Object.keys(snapshotEventos.tables).length >= 24,
    "o snapshot 0004 deve registrar todo o schema relacional",
  );
});

test("protege as APIs administrativas e uploads de rascunho por construção", async () => {
  const rotas = [
    "app/api/eventos/route.ts",
    "app/api/eventos/[id]/route.ts",
    "app/api/interclasses/route.ts",
    "app/api/interclasses/[id]/route.ts",
    "app/api/interclasses/[id]/partidas/route.ts",
    "app/api/interclasses/[id]/jogos/[jogo]/route.ts",
    "app/api/reunioes/route.ts",
    "app/api/reunioes/[id]/route.ts",
    "app/api/representantes/route.ts",
    "app/api/representantes/[id]/route.ts",
  ];
  for (const rota of rotas)
    assert.ok((await stat(path.join(raiz, rota))).isFile(), `${rota} deve existir`);

  const [apoio, painelEventos, rotaEventos, arquivos] = await Promise.all([
    readFile("app/api/eventos/apoio.ts", "utf8"),
    readFile("app/componentes/PainelEventosInternos.tsx", "utf8"),
    readFile("app/api/eventos/route.ts", "utf8"),
    readFile("app/api/arquivos/[chave]/route.ts", "utf8"),
  ]);
  assert.match(apoio, /exigirAdministradorApi/);
  assert.match(apoio, /origemValida/);
  assert.match(painelEventos, /enviarArquivoPainel\(arquivo,\s*["']privada["']\)/);
  assert.match(rotaEventos, /sincronizarArquivosDoEvento/);
  assert.match(arquivos, /!\(?await possuiReferenciaPublica\(chave\)/);
  assert.match(arquivos, /private, no-store/);
});

const json = async (resposta) => (await resposta).json();

// abre um portal com uma chave de mata-mata pronta para receber resultados
async function comChave(tarefa, { turmas = ["1A", "1B", "1C", "1D"], ...dados } = {}) {
  const portal = await abrirPortalMemoria();
  const { chamar, sqlite } = portal;
  const api = "/api/interclasses";
  const enviar = (corpo, esperado = 200) => json(chamar(api, { method: "PUT", corpo, esperado }));
  try {
    const { item } = await json(
      chamar(api, {
        method: "POST",
        esperado: 201,
        corpo: {
          dados: {
            nome: "Copa de teste",
            ano: anoVigente(),
            modalidade: "Futsal",
            participantes: turmas.map((nome) => ({ nome })),
            ...dados,
          },
        },
      }),
    );
    const abrir = () => json(chamar(`${api}/${item.id}?todos=1`));
    if (!dados.formato) await enviar({ acao: "gerar_chave", id: item.id });
    await enviar({ id: item.id, dados: { publicado: true, chavePublicada: true } });
    const jogos = async () => {
      const { partidas, fases } = await abrir();
      const primeira = partidas.filter((jogo) => jogo.faseId === fases[0]?.id);
      return { semis: primeira, final: partidas.find((jogo) => !jogo.proximaPartidaId) };
    };
    const registrar = (jogo, dados, extras = {}, esperado = 200) =>
      enviar(
        { acao: "registrar_resultado", id: item.id, partidaId: jogo.id, dados, ...extras },
        esperado,
      );
    const atualizar = (jogo, dados, extras = {}, esperado = 200) =>
      enviar(
        { acao: "atualizar_jogo", id: item.id, partidaId: jogo.id, dados, ...extras },
        esperado,
      );
    const editar = (jogo, dados, extras = {}, esperado = 200) =>
      enviar(
        { entidade: "partidas", campeonatoId: item.id, id: jogo.id, dados, ...extras },
        esperado,
      );
    // tudo o que uma gravação de resultado pode mudar
    const retrato = () =>
      ["partidas", "historico_resultados_partida", "campeonatos", "campeoes_campeonato"].map(
        (tabela) =>
          sqlite
            .prepare(`SELECT * FROM ${tabela}`)
            .all()
            .map((linha) => ({ ...linha })),
      );
    await tarefa({
      ...portal,
      api,
      id: item.id,
      abrir,
      jogos,
      enviar,
      registrar,
      atualizar,
      editar,
      retrato,
    });
  } finally {
    await portal.fechar();
  }
}
const vitoria = (jogo, a = 2, b = 1) => ({
  situacao: "encerrada",
  placarA: a,
  placarB: b,
  vencedorId: a > b ? jogo.participanteAId : jogo.participanteBId,
  formaVitoria: "Placar",
});

// executa outra ação no instante entre a leitura e a gravação do próximo lote
function antesDoLote(d1, tarefa) {
  const original = d1.batch;
  d1.batch = async (comandos) => {
    if (comandos.every(({ sql }) => /^\s*(SELECT|PRAGMA)/i.test(sql))) return original(comandos);
    d1.batch = original;
    await tarefa();
    return original(comandos);
  };
}

test("o resultado segue o placar, o desempate, o W.O. ou a folga", async () => {
  const { conferirResultado } = await importarDominio("validacao");
  const base = {
    situacao: "encerrada",
    formaVitoria: "Placar",
    participanteAId: 10,
    participanteBId: 11,
    vencedorId: 10,
    placarA: 2,
    placarB: 1,
    modalidade: "Futsal",
  };
  for (const [nome, dados, vencedorId] of [
    ["vitória por placar", {}, 10],
    ["vitória do segundo time", { placarA: 1, placarB: 9, vencedorId: 11 }, 11],
    ["placar sem a forma escrita", { formaVitoria: "" }, 10],
    [
      "empate com pênaltis",
      { placarA: 2, placarB: 2, vencedorId: 11, formaVitoria: "Pênaltis" },
      11,
    ],
    ["empate com desempate", { placarA: 0, placarB: 0, formaVitoria: "Desempate" }, 10],
    ["pênaltis somados ao placar", { placarA: 5, placarB: 4, formaVitoria: "Pênaltis" }, 10],
    ["desclassificação de quem fez mais", { vencedorId: 11, formaVitoria: "Desclassificação" }, 11],
    ["placar somado de dois jogos", { vencedorId: 11, formaVitoria: "Placar agregado" }, 11],
    ["W.O. sem placar", { situacao: "wo", formaVitoria: "W.O.", placarA: null, placarB: null }, 10],
    ["abandono com placar", { situacao: "wo", formaVitoria: "W.O.", vencedorId: 11 }, 11],
    ["folga", { formaVitoria: "bye", participanteBId: null, placarA: null, placarB: null }, 10],
    ["menor tempo", { modalidade: "Atletismo", placarA: 14, placarB: 12 }, 10],
    ["jogo em andamento", { situacao: "em_andamento", vencedorId: null, formaVitoria: "" }, null],
    [
      "jogo sem adversário",
      {
        situacao: "agendada",
        vencedorId: null,
        participanteBId: null,
        placarA: null,
        placarB: null,
      },
      null,
    ],
  ])
    assert.deepEqual(conferirResultado({ ...base, ...dados }), { vencedorId }, nome);

  for (const [nome, dados, aviso] of [
    ["9 a 1 com vitória de quem fez 1", { placarA: 9, vencedorId: 11 }, /placar/i],
    [
      "placar escrito por extenso",
      { vencedorId: 11, formaVitoria: "Vitória por placar" },
      /placar/i,
    ],
    ["sem a forma da vitória", { vencedorId: 11, formaVitoria: "" }, /placar/i],
    ["pênaltis sem empate", { vencedorId: 11, formaVitoria: "Pênaltis" }, /placar/i],
    ["empate sem desempate", { placarB: 2 }, /empate/i],
    ["empate sem vencedor", { placarB: 2, vencedorId: null }, /vencedor/i],
    ["vencedor de fora", { vencedorId: 99 }, /vencedor precisa participar/i],
    ["uma turma só", { participanteBId: null }, /duas turmas/i],
    ["W.O. com uma turma só", { situacao: "wo", participanteBId: null }, /duas turmas/i],
    ["um placar só", { placarB: null }, /dois placares/i],
    ["sem placar", { placarA: null, placarB: null }, /dois placares/i],
    [
      "um placar só na prorrogação",
      { placarB: null, formaVitoria: "Prorrogação" },
      /dois placares/i,
    ],
    ["folga com duas turmas", { formaVitoria: "bye" }, /folga/i],
    ["vencedor antes do fim", { situacao: "agendada" }, /encerre/i],
    ["empate no atletismo", { modalidade: "Atletismo", placarB: 2 }, /empate/i],
  ])
    assert.throws(
      () => conferirResultado({ ...base, ...dados }),
      (erro) => erro.status === 400 && aviso.test(erro.message),
      nome,
    );
});

test("nenhum caminho grava um resultado impossível nem mexe na chave", () =>
  comChave(async ({ chamar, api, id, jogos, registrar, atualizar, editar, retrato }) => {
    const { semis, final } = await jogos();
    const [jogo] = semis;
    const perdedor = { ...vitoria(jogo, 9, 1), vencedorId: jogo.participanteBId };
    const empate = { ...vitoria(jogo, 1, 1), vencedorId: jogo.participanteAId };
    const antes = retrato();
    const criar = (dados) =>
      chamar(api, {
        method: "POST",
        esperado: 400,
        corpo: {
          entidade: "partidas",
          campeonatoId: id,
          dados: {
            faseId: jogo.faseId,
            ordem: 90,
            participanteAId: jogo.participanteAId,
            participanteBId: jogo.participanteBId,
            ...dados,
          },
        },
      });
    for (const dados of [perdedor, empate]) {
      for (const gravar of [registrar, atualizar, editar]) await gravar(jogo, dados, {}, 400);
      await criar(dados);
    }
    assert.deepEqual(retrato(), antes);

    // a final ainda espera a outra semifinal
    await registrar(jogo, vitoria(jogo));
    const classificada = retrato();
    const [lado, vencedorId] =
      jogo.proximaPosicao === "a"
        ? ["placarA", jogo.participanteAId]
        : ["placarB", jogo.participanteAId];
    const sozinha = {
      situacao: "encerrada",
      placarA: 1,
      placarB: 1,
      [lado]: 2,
      vencedorId,
      formaVitoria: "Placar",
    };
    for (const dados of [
      sozinha,
      { situacao: "wo", formaVitoria: "W.O.", vencedorId },
      { situacao: "encerrada", formaVitoria: "bye", vencedorId },
    ])
      for (const gravar of [registrar, atualizar, editar]) await gravar(final, dados, {}, 400);
    await criar({ ...sozinha, participanteAId: vencedorId, participanteBId: null, vencedorId });
    assert.deepEqual(retrato(), classificada);
  }));

test("um placar antigo que hoje seria recusado continua abrindo e aceita outros ajustes", () =>
  comChave(async ({ sqlite, chamar, api, id, jogos, registrar, atualizar, editar }) => {
    const [jogo] = (await jogos()).semis;
    await registrar(jogo, { ...vitoria(jogo, 9, 1), placarPublicado: true });
    sqlite
      .prepare(
        "UPDATE partidas SET vencedor_id = participante_b_id, vencedor_nome = participante_b_nome WHERE id = ?",
      )
      .run(jogo.id);
    sqlite
      .prepare(`UPDATE partidas SET participante_${jogo.proximaPosicao}_id = ? WHERE id = ?`)
      .run(jogo.participanteBId, jogo.proximaPartidaId);
    const salvo = (await jogos()).semis.find((item) => item.id === jogo.id);
    assert.deepEqual(
      [salvo.placarA, salvo.placarB, salvo.vencedorId],
      [9, 1, jogo.participanteBId],
    );
    const publico = await json(chamar(`${api}/${id}/jogos/${jogo.id}`));
    assert.equal(publico.item.placarA, 9);
    const mesmo = { ...vitoria(jogo, 9, 1), vencedorId: jogo.participanteBId };
    const extras = { motivo: "Ajuste do local" };
    for (const [local, gravar] of [
      ["Quadra A", registrar],
      ["Quadra B", atualizar],
      ["Quadra C", editar],
    ]) {
      const { item } = await gravar(jogo, { ...mesmo, local }, extras);
      assert.equal(item.local, local);
      assert.equal(item.vencedorId, jogo.participanteBId);
    }
    // a correção continua pedindo o motivo e passa pela regra
    await registrar(jogo, { ...mesmo, placarA: 8 }, extras, 400);
    await registrar(jogo, vitoria(jogo, 9, 1), {}, 400);
    const corrigido = await registrar(jogo, vitoria(jogo, 9, 1), {
      motivo: "Vencedor corrigido",
      confirmarImpacto: true,
    });
    assert.equal(corrigido.item.vencedorId, jogo.participanteAId);
  }));

test("empate, W.O. e folga avançam a turma certa", () =>
  comChave(
    async ({ jogos, registrar, atualizar, abrir }) => {
      const { partidas } = await abrir();
      const folga = partidas.find((jogo) => jogo.formaVitoria === "bye");
      const alterada = await atualizar(folga, { resumo: "Avanço por folga", local: "Pátio" });
      assert.equal(alterada.item.vencedorId, folga.vencedorId);
      const jogo = partidas.find((item) => item.participanteAId && item.participanteBId);
      await registrar(jogo, {
        ...vitoria(jogo, 1, 1),
        vencedorId: jogo.participanteBId,
        formaVitoria: "Pênaltis",
      });
      const { final } = await jogos();
      assert.ok(final.participanteAId && final.participanteBId);
      await registrar(final, {
        situacao: "wo",
        formaVitoria: "W.O.",
        vencedorId: jogo.participanteBId,
      });
      assert.equal((await jogos()).final.vencedorNome, jogo.participanteBNome);
    },
    { turmas: ["1A", "1B", "1C"] },
  ));

test("no mata-mata um campeão diferente do vencedor da final pede confirmação", () =>
  comChave(async ({ sqlite, id, jogos, registrar, enviar, retrato, abrir }) => {
    const { semis } = await jogos();
    for (const jogo of semis) await registrar(jogo, vitoria(jogo));
    const definir = (participanteId, extras = {}, esperado = 200) =>
      enviar({ acao: "definir_campeao", id, participanteId, ...extras }, esperado);
    const eliminada = semis[0].participanteBId;
    let antes = retrato();
    const semFinal = await definir(semis[0].participanteAId, {}, 409);
    assert.match(semFinal.erro, /final ainda não tem vencedor/i);
    assert.deepEqual(retrato(), antes);

    const { final } = await jogos();
    await registrar(final, vitoria(final));
    antes = retrato();
    const aviso = await definir(eliminada, {}, 409);
    assert.equal(aviso.exigeConfirmacao, true);
    assert.match(aviso.erro, new RegExp(`final.*${final.participanteANome}`, "i"));
    assert.deepEqual(retrato(), antes);
    assert.equal((await abrir()).item.campeao, null);

    const { item } = await definir(eliminada, { confirmarDiferente: true });
    assert.equal(item.campeao.participanteId, eliminada);
    assert.equal(item.situacao, "encerrado");
    const registro = sqlite
      .prepare("SELECT * FROM historico_resultados_partida ORDER BY id DESC LIMIT 1")
      .get();
    assert.equal(registro.partida_id, final.id);
    assert.match(registro.motivo, /campeão.*diferente/i);
    assert.match(registro.motivo, new RegExp(semis[0].participanteBNome));
    const acao = () =>
      sqlite.prepare("SELECT resumo FROM acoes_painel ORDER BY id DESC LIMIT 1").get().resumo;
    assert.match(acao(), /diferente do vencedor da final/i);

    // o vencedor da final segue sem nenhuma pergunta
    const total = retrato()[1].length;
    await definir(final.participanteAId);
    assert.equal(retrato()[1].length, total);
    assert.equal(acao(), "Campeão do campeonato definido");
  }));

test("em outros formatos o campeão continua sendo escolhido livremente", () =>
  comChave(
    async ({ id, abrir, enviar, chamar, api }) => {
      const { participantes } = await abrir();
      const { item: fase } = await json(
        chamar(api, {
          method: "POST",
          esperado: 201,
          corpo: { entidade: "fases", campeonatoId: id, dados: { nome: "Final", ordem: 1 } },
        }),
      );
      await chamar(api, {
        method: "POST",
        esperado: 201,
        corpo: {
          entidade: "partidas",
          campeonatoId: id,
          dados: {
            faseId: fase.id,
            ordem: 1,
            situacao: "encerrada",
            placarA: 3,
            placarB: 0,
            participanteAId: participantes[0].id,
            participanteBId: participantes[1].id,
            vencedorId: participantes[0].id,
          },
        },
      });
      const { item } = await enviar({
        acao: "definir_campeao",
        id,
        participanteId: participantes[1].id,
      });
      assert.equal(item.campeao.participanteId, participantes[1].id);
    },
    { formato: "personalizada" },
  ));

test("duas edições do mesmo jogo não apagam uma à outra", () =>
  comChave(async ({ jogos, registrar, atualizar, editar, retrato }) => {
    const [jogo] = (await jogos()).semis;
    const { versao } = jogo;
    assert.ok(Number.isInteger(versao));
    const { item } = await atualizar(jogo, vitoria(jogo, 3, 1), { versao, original: jogo });
    assert.ok(item.versao > versao);
    const antes = retrato();
    // a segunda aba ainda guarda os dados de antes do resultado
    const formulario = { ...jogo, local: "Quadra B" };
    for (const gravar of [registrar, atualizar, editar])
      for (const extras of [
        { versao, original: jogo },
        { versao },
        // uma aba antiga não informa a versão
        { versao: undefined },
      ]) {
        const recusa = await gravar(jogo, formulario, { ...extras, motivo: "Local" }, 409);
        assert.equal(recusa.detalhes.conflito, true);
        assert.equal(recusa.exigeConfirmacao, undefined);
      }
    assert.deepEqual(retrato(), antes);
    assert.equal((await jogos()).semis.find(({ id }) => id === jogo.id).placarA, 3);
    // com a versão atual a alteração passa e mantém o placar
    const depois = await editar(jogo, { local: "Quadra B" }, { versao: item.versao });
    assert.deepEqual([depois.item.local, depois.item.placarA], ["Quadra B", 3]);
  }));

test("um resultado salvo durante a gravação de outra edição não se perde", () =>
  comChave(async ({ d1, jogos, registrar, editar, retrato }) => {
    const [jogo] = (await jogos()).semis;
    let antes;
    antesDoLote(d1, async () => {
      await registrar(jogo, vitoria(jogo, 4, 2), { versao: jogo.versao });
      antes = retrato();
    });
    await editar(jogo, { local: "Quadra B" }, { versao: jogo.versao }, 409);
    // nenhuma parte do pedido recusado fica gravada
    assert.deepEqual(retrato(), antes);
    const { semis, final } = await jogos();
    assert.equal(semis.find(({ id }) => id === jogo.id).placarA, 4);
    assert.ok([final.participanteAId, final.participanteBId].includes(jogo.participanteAId));
  }));

test("as duas semifinais encerradas juntas preenchem a final sem conflito", () =>
  comChave(async ({ d1, jogos, registrar }) => {
    const { semis } = await jogos();
    antesDoLote(d1, () => registrar(semis[1], vitoria(semis[1]), { versao: semis[1].versao }));
    await registrar(semis[0], vitoria(semis[0]), { versao: semis[0].versao });
    const { final } = await jogos();
    assert.deepEqual(
      new Set([final.participanteAId, final.participanteBId]),
      new Set(semis.map((jogo) => jogo.participanteAId)),
    );
  }));

test("a final encerrada no meio de uma correção não é apagada sem confirmação", () =>
  comChave(async ({ d1, jogos, registrar }) => {
    const { semis } = await jogos();
    for (const jogo of semis) await registrar(jogo, vitoria(jogo));
    const { final, semis: atuais } = await jogos();
    const alvo = atuais.find((jogo) => jogo.id === semis[0].id);
    antesDoLote(d1, () => registrar(final, vitoria(final, 5, 3)));
    const correcao = { ...vitoria(alvo, 3, 1) };
    await registrar(alvo, correcao, { versao: alvo.versao, motivo: "Placar corrigido" });
    // a mesma turma avança e o resultado da final permanece
    assert.equal((await jogos()).final.placarA, 5);

    const recente = (await jogos()).semis.find((jogo) => jogo.id === alvo.id);
    const aviso = await registrar(
      recente,
      vitoria(recente, 1, 3),
      { versao: recente.versao, motivo: "Vencedor corrigido" },
      409,
    );
    assert.equal(aviso.exigeConfirmacao, true);
    assert.equal((await jogos()).final.placarA, 5);
  }));

test("o avanço automático só recusa quem mexeu nos mesmos dados", () =>
  comChave(async ({ jogos, registrar, atualizar, editar }) => {
    const { semis, final } = await jogos();
    await registrar(semis[0], vitoria(semis[0]));
    // o formulário da final foi aberto antes de a turma avançar
    const aberto = { versao: final.versao, original: final };
    assert.notEqual((await jogos()).final.versao, final.versao);
    const rapido = await atualizar(final, { ...final, horario: "10:00" }, aberto);
    assert.equal(rapido.item.horario, "10:00");
    const meio = (await jogos()).final;
    await registrar(semis[1], vitoria(semis[1]));
    const completo = await editar(
      meio,
      { ...meio, resumo: "Final" },
      { versao: meio.versao, original: meio },
    );
    assert.deepEqual(
      new Set([completo.item.participanteAId, completo.item.participanteBId]),
      new Set(semis.map((jogo) => jogo.participanteAId)),
    );
    // escolher outra turma para a vaga já preenchida é uma disputa pelos mesmos dados
    await editar(final, { ...final, participanteAId: semis[0].participanteBId }, aberto, 409);

    // um placar digitado para outro confronto não vale para as turmas novas
    const pronta = (await jogos()).final;
    await registrar(
      (await jogos()).semis.find((jogo) => jogo.id === semis[0].id),
      vitoria(semis[0], 0, 2),
      { motivo: "Vencedor corrigido", confirmarImpacto: true },
    );
    await atualizar(
      pronta,
      { ...pronta, situacao: "em_andamento", placarA: 1, placarB: 0 },
      { versao: pronta.versao, original: pronta },
      409,
    );
  }));

test("toda gravação de jogo, evento e reunião aumenta a versão", async () => {
  await comChave(async ({ sqlite, chamar, api, id, abrir, jogos, enviar, registrar, editar }) => {
    const versoes = () =>
      Object.fromEntries(
        sqlite
          .prepare("SELECT id, versao FROM partidas")
          .all()
          .map((linha) => [linha.id, linha.versao]),
      );
    const mudou = async (tarefa, ids, nome) => {
      const antes = versoes();
      await tarefa();
      const depois = versoes();
      for (const jogo of ids) assert.ok(depois[jogo] > antes[jogo], nome);
    };
    let { semis, final } = await jogos();
    const todos = [...semis, final].map((jogo) => jogo.id);
    await mudou(
      () =>
        enviar({
          acao: "trocar_turmas",
          id,
          origem: { partidaId: semis[0].id, posicao: "a" },
          destino: { partidaId: semis[1].id, posicao: "a" },
        }),
      todos,
      "troca de turmas",
    );
    await mudou(() => editar(semis[0], { local: "Quadra" }), [semis[0].id], "edição");
    const { participantes } = await abrir();
    await mudou(
      () =>
        enviar({
          entidade: "participantes",
          id: participantes[0].id,
          dados: { nomeExibicao: "Time" },
        }),
      (await jogos()).semis
        .filter((jogo) =>
          [jogo.participanteAId, jogo.participanteBId].includes(participantes[0].id),
        )
        .map((jogo) => jogo.id),
      "nome da turma",
    );
    ({ semis, final } = await jogos());
    await mudou(() => registrar(semis[0], vitoria(semis[0])), [semis[0].id, final.id], "avanço");
    await mudou(
      () =>
        registrar(semis[0], vitoria(semis[0], 0, 1), {
          motivo: "Correção",
          confirmarImpacto: true,
        }),
      [semis[0].id, final.id],
      "correção",
    );
    await enviar({ id, dados: { chavePublicada: false } });
    await mudou(() => enviar({ id, dados: { chavePublicada: true } }), todos, "publicação");
    await mudou(() => enviar({ acao: "gerar_chave", id, confirmar: true }), todos, "nova chave");
    const novos = await jogos();
    await mudou(
      () => chamar(`${api}?entidade=partidas&id=${novos.semis[0].id}`, { method: "DELETE" }),
      [novos.semis[0].id],
      "arquivo do jogo",
    );
    await mudou(
      () => chamar(`${api}?entidade=fases&id=${novos.semis[0].faseId}`, { method: "DELETE" }),
      novos.semis.map((jogo) => jogo.id),
      "arquivo da fase",
    );
  });
});

test("só um motivo reconhecido explica o empate ou a vitória de quem fez menos", async () => {
  const { conferirResultado } = await importarDominio("validacao");
  const conferir = (formaVitoria, placarA, placarB) => () =>
    conferirResultado({
      situacao: "encerrada",
      formaVitoria,
      participanteAId: 10,
      participanteBId: 11,
      vencedorId: 11,
      placarA,
      placarB,
      modalidade: "Futsal",
    });
  const recusa = (erro) =>
    erro.status === 400 &&
    /Decisão da organização: …/.test(erro.message) &&
    /ênaltis|Desis/.test(erro.message);
  for (const texto of [
    "Desclassificação",
    "2B DESCLASSIFICADA pela arbitragem",
    "eliminacao por atraso",
    "Turma eliminada",
    "Desistência da outra equipe",
    "abandono de quadra",
    "Irregularidade na inscrição",
    "punição",
    "conforme o Regulamento, art. 4",
    "Recurso aceito",
    "Decisão da organização: troca de turno",
    "decisao da comissão organizadora por falta de luz",
    "Decisão da diretoria: quadra interditada",
    "Desclassificação, decisão da organização",
    "Placar final revisto por desclassificação",
    "Placar agregado",
  ]) {
    conferir(texto, 9, 1)();
    conferir(texto, 2, 2)();
  }
  for (const texto of [
    "Pênaltis",
    "3 a 2 nos PENALTIS",
    "prorrogacao",
    "Gol na prorrogação",
    "Desempate",
    "Sorteio",
    "set extra",
    "Ponto  extra",
    "dois sets extras",
    "pontos extras",
    "Melhor campanha",
    "Saldo de gols no grupo",
    "SALDO DE PONTOS",
    "saldo de sets",
    "Confronto direto",
    "indice tecnico",
    "tie-break",
  ]) {
    conferir(texto, 2, 2)();
    assert.throws(conferir(texto, 9, 1), recusa, texto);
  }
  for (const texto of [
    "",
    "Placar",
    "Placar final",
    "Gols",
    "Mais pontos",
    "Tempo normal",
    "Tempo regulamentar",
    "Resultado do jogo",
    "Vitória bonita",
    "No percurso",
    "Sem prorrogação nem pênaltis",
    "Não houve desempate",
    "Não houve nenhuma desclassificação. Vitória por placar",
    "Sem nenhum recurso",
    "Nenhuma punição",
  ]) {
    assert.throws(conferir(texto, 9, 1), recusa, texto);
    assert.throws(conferir(texto, 2, 2), recusa, texto);
  }
  // citar quem decidiu não basta para explicar o resultado
  for (const texto of [
    "Decisão da organização",
    "decisao da organização: …",
    "DECISÃO DA COMISSÃO ORGANIZADORA -",
    "Vitória por decisão da diretoria",
  ])
    for (const [a, b] of [
      [9, 1],
      [2, 2],
      [null, null],
    ])
      assert.throws(
        conferir(texto, a, b),
        (erro) => erro.status === 400 && /motivo depois de/.test(erro.message),
        texto,
      );
  // o placar que já aponta o vencedor aceita qualquer texto
  conferir("Vitória bonita", 1, 9)();
});

test("a forma da vitória é salva como foi escrita em todos os caminhos", () =>
  comChave(async ({ jogos, registrar, atualizar, editar }) => {
    const [jogo, outro] = (await jogos()).semis;
    for (const gravar of [registrar, atualizar, editar]) {
      await gravar(jogo, { ...vitoria(jogo, 2, 2), formaVitoria: "Placar final" }, {}, 400);
      await gravar(
        jogo,
        { ...vitoria(jogo, 9, 1), vencedorId: jogo.participanteBId, formaVitoria: "Placar final" },
        {},
        400,
      );
    }
    const texto = "3 a 2 nos PENALTIS, quadra 2";
    const { item } = await atualizar(jogo, { ...vitoria(jogo, 2, 2), formaVitoria: texto });
    assert.equal(item.formaVitoria, texto);
    const motivo = "decisao da organização: turma trocada";
    const invertido = await registrar(outro, {
      ...vitoria(outro, 9, 1),
      vencedorId: outro.participanteBId,
      formaVitoria: motivo,
    });
    assert.equal(invertido.item.formaVitoria, motivo);
  }));

test("W.O. e folga contraditórios dizem qual opção escolher", () =>
  comChave(async ({ chamar, api, id, jogos, registrar, atualizar, editar, retrato }) => {
    const [jogo] = (await jogos()).semis;
    const vencedorId = jogo.participanteAId;
    const antes = retrato();
    for (const [dados, aviso] of [
      [
        { situacao: "wo", formaVitoria: "Folga", vencedorId },
        /situação Vitória por W\.O\..*forma/i,
      ],
      [{ situacao: "wo", formaVitoria: "bye", vencedorId }, /situação Vitória por W\.O\..*forma/i],
      [{ situacao: "encerrada", formaVitoria: "Folga", vencedorId }, /escolha W\.O\./i],
      [
        { situacao: "encerrada", placarA: 1, placarB: 0, formaVitoria: "W.O.", vencedorId },
        /escolha a situação Vitória por W\.O\./i,
      ],
      [
        {
          situacao: "encerrada",
          placarA: 1,
          placarB: 0,
          formaVitoria: "Vitória por WO",
          vencedorId,
        },
        /escolha a situação Vitória por W\.O\./i,
      ],
    ]) {
      for (const gravar of [registrar, atualizar, editar])
        assert.match((await gravar(jogo, dados, {}, 400)).erro, aviso);
      await chamar(api, {
        method: "POST",
        esperado: 400,
        corpo: {
          entidade: "partidas",
          campeonatoId: id,
          dados: {
            faseId: jogo.faseId,
            ordem: 90,
            participanteAId: jogo.participanteAId,
            participanteBId: jogo.participanteBId,
            ...dados,
          },
        },
      });
    }
    assert.deepEqual(retrato(), antes);
    // o botão de W.O. da tela limpa o placar e escreve a forma
    await atualizar(jogo, {
      situacao: "wo",
      placarA: null,
      placarB: null,
      formaVitoria: "W.O.",
      vencedorId,
    });
  }));

for (const modalidade of [
  "Atletismo",
  "Corrida de rua",
  "Natação",
  "Revezamento 4x100",
  "Xadrez",
  "Damas",
  "Jogo de damas",
  "Jogos de tabuleiro",
])
  test(`${modalidade} aceita vencedor sem placar`, () =>
    comChave(
      async ({ jogos, registrar, atualizar }) => {
        const [jogo, outro] = (await jogos()).semis;
        const semPlacar = (alvo) => ({
          situacao: "encerrada",
          placarA: null,
          placarB: null,
          vencedorId: alvo.participanteBId,
          formaVitoria: "",
        });
        const { item } = await registrar(jogo, semPlacar(jogo));
        assert.equal(item.vencedorId, jogo.participanteBId);
        await atualizar(outro, semPlacar(outro));
      },
      { modalidade },
    ));

test("no xadrez o maior placar informado continua vencendo", () =>
  comChave(
    async ({ jogos, registrar, atualizar, editar }) => {
      const [jogo] = (await jogos()).semis;
      const invertido = { ...vitoria(jogo, 2, 1), vencedorId: jogo.participanteBId };
      for (const gravar of [registrar, atualizar, editar])
        assert.match((await gravar(jogo, invertido, {}, 400)).erro, /outra turma/);
      await registrar(jogo, { ...vitoria(jogo, 2, 1), formaVitoria: "Xeque-mate" });
    },
    { modalidade: "Xadrez" },
  ));

test("a folga fica sem placar e a antiga continua aceitando detalhes", () =>
  comChave(
    async ({ sqlite, chamar, api, id, abrir, registrar, atualizar, editar }) => {
      const ler = async () => (await abrir()).partidas.find((jogo) => jogo.formaVitoria === "bye");
      const folga = await ler();
      const turma = folga.participanteAId ?? folga.participanteBId;
      const comPlacar = {
        situacao: "encerrada",
        formaVitoria: "Folga",
        vencedorId: turma,
        placarA: 8,
        placarB: 0,
      };
      const motivo = { motivo: "Correção" };
      for (const gravar of [registrar, editar])
        assert.match((await gravar(folga, comPlacar, motivo, 400)).erro, /placar em branco/);
      // a atualização rápida só recebe os detalhes da folga
      assert.equal((await atualizar(folga, comPlacar)).item.placarA, null);
      const criar = (dados, esperado) =>
        json(
          chamar(api, {
            method: "POST",
            esperado,
            corpo: {
              entidade: "partidas",
              campeonatoId: id,
              dados: { faseId: folga.faseId, ordem: 90, participanteAId: turma, ...dados },
            },
          }),
        );
      assert.match((await criar(comPlacar, 400)).erro, /placar em branco/);
      await criar({ ...comPlacar, placarA: null, placarB: null }, 201);
      // o placar antigo da folga não impede mudar os detalhes
      sqlite.prepare("UPDATE partidas SET placar_a = 8, placar_b = 0 WHERE id = ?").run(folga.id);
      const detalhes = { local: "Pátio", data: `${anoVigente()}-06-10`, resumo: "Folga" };
      for (const gravar of [registrar, atualizar, editar]) {
        const { item } = await gravar(await ler(), detalhes, motivo);
        assert.equal(item.local, "Pátio");
        assert.deepEqual([item.placarA, item.vencedorId], [8, turma]);
        sqlite.prepare("UPDATE partidas SET local = '' WHERE id = ?").run(folga.id);
      }
    },
    { turmas: ["1A", "1B", "1C"] },
  ));

test("a criação de partida sem placar só aceita uma decisão fora de quadra", () =>
  comChave(async ({ chamar, api, id, jogos }) => {
    const [jogo] = (await jogos()).semis;
    let ordem = 90;
    const criar = (formaVitoria, esperado) =>
      chamar(api, {
        method: "POST",
        esperado,
        corpo: {
          entidade: "partidas",
          campeonatoId: id,
          dados: {
            faseId: jogo.faseId,
            ordem: ordem++,
            situacao: "encerrada",
            participanteAId: jogo.participanteAId,
            participanteBId: jogo.participanteBId,
            vencedorId: jogo.participanteAId,
            formaVitoria,
          },
        },
      });
    for (const forma of ["", "Placar", "Pênaltis", "Vitória bonita"]) await criar(forma, 400);
    for (const forma of ["Desistência", "Sorteio", "Melhor campanha"]) await criar(forma, 201);
  }));

test("o que é arquivado ou excluído no meio de uma gravação de jogo não muda nada", async () => {
  for (const alvo of ["campeonato", "fase", "jogo"])
    for (const caminho of ["registrar", "atualizar", "editar", "resultado completo", "criar"])
      await comChave(async (portal) => {
        const { sqlite, d1, chamar, api, id, jogos, retrato } = portal;
        const { final } = await jogos();
        const { semis } = await jogos();
        // a final não alimenta ninguém e pode ser arquivada
        const jogo = alvo === "jogo" ? final : semis[0];
        if (alvo === "jogo")
          for (const semi of semis)
            sqlite
              .prepare(
                "UPDATE partidas SET proxima_partida_id = NULL, proxima_posicao = '' WHERE id = ?",
              )
              .run(semi.id);
        const destino = {
          campeonato: `${api}?id=${id}`,
          fase: `${api}?entidade=fases&id=${jogo.faseId}`,
          jogo: `${api}?entidade=partidas&id=${jogo.id}`,
        }[alvo];
        let antes;
        antesDoLote(d1, async () => {
          await chamar(destino, { method: "DELETE" });
          antes = retrato();
        });
        const aberto = { versao: jogo.versao, original: jogo };
        const nome = `${caminho} com ${alvo} arquivado`;
        let resposta;
        const resultado = alvo === "jogo" ? { situacao: "em_andamento" } : vitoria(jogo);
        if (caminho === "registrar")
          resposta = await portal.registrar(jogo, resultado, aberto, 409);
        if (caminho === "atualizar")
          resposta = await portal.atualizar(jogo, { local: "Pátio" }, aberto, 409);
        if (caminho === "editar")
          resposta = await portal.editar(jogo, { local: "Pátio" }, aberto, 409);
        if (caminho === "resultado completo")
          resposta = await portal.editar(jogo, resultado, aberto, 409);
        if (caminho === "criar") {
          if (alvo === "jogo") return;
          resposta = await json(
            chamar(api, {
              method: "POST",
              esperado: 409,
              corpo: {
                entidade: "partidas",
                campeonatoId: id,
                dados: { faseId: jogo.faseId, ordem: 90 },
              },
            }),
          );
        }
        assert.match(resposta.erro, /arquivado/i, nome);
        assert.equal(resposta.exigeConfirmacao, undefined, nome);
        assert.deepEqual(retrato(), antes, nome);
      });
});

test("a chave e o campeão não mudam em um campeonato arquivado no meio do pedido", () =>
  comChave(async ({ d1, sqlite, chamar, api, id, jogos, enviar, abrir, retrato }) => {
    const { semis } = await jogos();
    const { participantes } = await abrir();
    for (const corpo of [
      {
        acao: "trocar_turmas",
        origem: { partidaId: semis[0].id, posicao: "a" },
        destino: { partidaId: semis[1].id, posicao: "a" },
      },
      { acao: "gerar_chave", confirmar: true },
      { acao: "definir_campeao", participanteId: participantes[0].id, confirmarDiferente: true },
      { dados: { descricao: "Texto novo", publicado: true } },
    ]) {
      let antes;
      antesDoLote(d1, async () => {
        await chamar(`${api}?id=${id}`, { method: "DELETE" });
        antes = retrato();
      });
      const recusa = await enviar({ id, ...corpo }, 409);
      assert.match(recusa.erro, /arquivado/i);
      assert.deepEqual(retrato(), antes);
      sqlite.exec("UPDATE campeonatos SET ativo = 1, publicado = 1, arquivado_em = NULL");
    }
  }));

for (const alvo of ["fases", "partidas"])
  test(`o que sai de ${alvo} no meio do pedido não é ignorado pela chave nem pelo campeão`, async () => {
    for (const acao of ["definir_campeao", "trocar_turmas", "gerar_chave"])
      await comChave(async ({ d1, sqlite, chamar, api, id, jogos, registrar, enviar, retrato }) => {
        const { semis, final } = await jogos();
        const campeao = semis[0].participanteAId;
        if (acao === "definir_campeao") {
          for (const jogo of semis) await registrar(jogo, vitoria(jogo));
          const atual = (await jogos()).final;
          await registrar(atual, { ...vitoria(atual), vencedorId: campeao });
        }
        const corpo = {
          definir_campeao: { participanteId: campeao },
          trocar_turmas: {
            origem: { partidaId: semis[0].id, posicao: "a" },
            destino: { partidaId: semis[1].id, posicao: "a" },
          },
          gerar_chave: { confirmar: true },
        }[acao];
        // a final só pode ser arquivada quando nenhum jogo leva até ela
        if (alvo === "partidas")
          sqlite.exec("UPDATE partidas SET proxima_partida_id = NULL, proxima_posicao = ''");
        let antes;
        antesDoLote(d1, async () => {
          const alvoId = alvo === "fases" ? final.faseId : final.id;
          await chamar(`${api}?entidade=${alvo}&id=${alvoId}`, { method: "DELETE" });
          antes = retrato();
        });
        const recusa = await enviar({ id, acao, ...corpo }, 409);
        assert.match(recusa.erro, /arquivado/i, acao);
        assert.equal(recusa.detalhes.conflito, true, acao);
        assert.deepEqual(retrato(), antes, acao);
      });
  });

test("um jogo excluído com o rascunho no meio do pedido não deixa histórico", () =>
  comChave(async ({ d1, sqlite, chamar, api }) => {
    const { item } = await json(
      chamar(api, {
        method: "POST",
        esperado: 201,
        corpo: {
          dados: {
            nome: "Rascunho",
            ano: anoVigente(),
            modalidade: "Futsal",
            participantes: [{ nome: "1A" }, { nome: "1B" }],
          },
        },
      }),
    );
    await chamar(api, { method: "PUT", corpo: { acao: "gerar_chave", id: item.id } });
    const { partidas } = await json(chamar(`${api}/${item.id}?todos=1`));
    antesDoLote(d1, () => chamar(`${api}?id=${item.id}&acao=excluir`, { method: "DELETE" }));
    const total = () =>
      sqlite.prepare("SELECT COUNT(*) total FROM historico_resultados_partida").get().total;
    await chamar(api, {
      method: "PUT",
      esperado: 404,
      corpo: { entidade: "partidas", id: partidas[0].id, dados: { local: "Pátio" } },
    });
    assert.equal(total(), 0);
  }));

const registros = [
  {
    api: "/api/eventos",
    tabela: "eventos_internos",
    novo: { titulo: "Gincana", dataInicial: `${anoVigente()}-05-10` },
    texto: "descricao",
  },
  {
    api: "/api/reunioes",
    tabela: "reunioes",
    novo: { titulo: "Assembleia", tipo: "representantes", data: `${anoVigente()}-05-10` },
    texto: "ata",
  },
];
for (const { api, tabela, novo, texto } of registros)
  test(`duas abas editando ${tabela} recebem 200 e 409`, async () => {
    const { chamar, sqlite, d1, fechar } = await abrirPortalMemoria();
    try {
      const { item } = await json(
        chamar(api, { method: "POST", corpo: { dados: novo }, esperado: 201 }),
      );
      const abrir = async () => (await json(chamar(`${api}/${item.id}?todos=1`))).item;
      const lido = await abrir();
      const aberto = lido.item ?? lido;
      const ler = async () => {
        const atual = await abrir();
        return atual.item ?? atual;
      };
      assert.equal(item.versao, aberto.versao);
      const salvar = (dados, extras = {}, esperado = 200) =>
        json(chamar(api, { method: "PUT", corpo: { id: item.id, dados, ...extras }, esperado }));
      const { versao } = aberto;
      const { item: salvo } = await salvar(
        { ...aberto, [texto]: "Primeira aba" },
        { versao, original: aberto },
      );
      assert.ok(salvo.versao > versao);
      const linha = () => ({ ...sqlite.prepare(`SELECT * FROM ${tabela}`).get() });
      const antes = linha();
      for (const extras of [{ versao, original: aberto }, { versao }, { versao: undefined }]) {
        const recusa = await salvar({ ...aberto, local: "Pátio" }, extras, 409);
        assert.equal(recusa.detalhes.conflito, true);
      }
      assert.deepEqual(linha(), antes);

      // um atalho que muda outro campo não apaga nem recusa à toa
      const { item: situado } = await salvar(
        { situacao: "em_andamento" },
        { versao, original: aberto },
      );
      assert.equal(situado[texto], "Primeira aba");

      // a disputa no instante da gravação também é recusada
      const disputa = await ler();
      antesDoLote(d1, () => salvar({ [texto]: "Chegou antes" }, { versao: disputa.versao }));
      const documento = { titulo: "Anexo", url: "https://exemplo.com/anexo.pdf" };
      const lote =
        tabela === "reunioes" ? { documentosNovos: [documento] } : { documentos: [documento.url] };
      await salvar({ [texto]: "Chegou depois", ...lote }, { versao: disputa.versao }, 409);
      assert.equal((await ler())[texto], "Chegou antes");
      const anexos = tabela === "reunioes" ? "documentos_reuniao" : "documentos_eventos";
      assert.equal(sqlite.prepare(`SELECT COUNT(*) total FROM ${anexos}`).get().total, 0);

      // publicar, trocar a área e arquivar também contam
      let ultima = (await ler()).versao;
      for (const acao of [
        () => salvar({ publicado: true }),
        () => salvar({ areaResponsavel: "cultura" }),
        () => chamar(`${api}?id=${item.id}&acao=arquivar`, { method: "DELETE" }),
      ]) {
        const resposta = await acao();
        const atual = await ler();
        assert.ok(atual.versao > ultima);
        if (resposta.item) assert.equal(resposta.item.versao, atual.versao);
        ultima = atual.versao;
      }
      // o formulário aberto antes do arquivo não coloca o registro de volta no ar
      await salvar(
        { ...disputa, publicado: true, arquivado: false },
        { versao: disputa.versao, original: disputa },
        409,
      );
      assert.equal((await ler()).publicado, false);

      // o site público não mostra a versão
      await salvar({ publicado: true, ativo: true, arquivado: false });
      assert.doesNotMatch(await (await chamar(`${api}/${item.id}`)).text(), /"versao"/);
    } finally {
      await fechar();
    }
  });

for (const { api, tabela, novo } of registros) {
  const eventos = tabela === "eventos_internos";
  const anexos = eventos ? "documentos_eventos" : "documentos_reuniao";
  const anexar = (nome) => {
    const url = `https://exemplo.com/${nome}.pdf`;
    return eventos
      ? { documentos: [url] }
      : { documentosNovos: [{ titulo: nome, linkExterno: url }] };
  };
  // abre o portal com um registro e as ações usadas nas disputas
  const comRegistro = (tarefa) => async () => {
    const portal = await abrirPortalMemoria();
    const { chamar, sqlite, senhaAdmin } = portal;
    try {
      const criar = async (dados, extras = {}) =>
        (
          await json(
            chamar(api, {
              method: "POST",
              esperado: 201,
              corpo: { dados: { ...novo, ...dados } },
              ...extras,
            }),
          )
        ).item;
      const salvar = (id, dados, extras = {}, esperado = 200, opcoes = {}) =>
        json(chamar(api, { method: "PUT", corpo: { id, dados, ...extras }, esperado, ...opcoes }));
      const linhas = (nome) =>
        sqlite
          .prepare(`SELECT * FROM ${nome}`)
          .all()
          .map((linha) => ({ ...linha }));
      const entrar = async (cargo) => {
        const conta = await json(
          chamar("/api/acessos", {
            method: "POST",
            esperado: 201,
            corpo: {
              cargo,
              nome: "Pessoa",
              login: "restrito",
              senhaAtual: senhaAdmin,
              confirmado: true,
            },
          }),
        );
        return entrarNoTeste(chamar, conta.login, conta.senha);
      };
      await tarefa({
        ...portal,
        criar,
        salvar,
        linhas,
        entrar,
        item: await criar(anexar("original")),
      });
    } finally {
      await portal.fechar();
    }
  };

  test(
    `${tabela}: o endereço reaproveitado no meio do pedido não troca os anexos`,
    comRegistro(async ({ d1, chamar, criar, salvar, linhas, item }) => {
      let antes;
      antesDoLote(d1, async () => {
        await chamar(`${api}?id=${item.id}&acao=excluir`, { method: "DELETE" });
        const outro = await criar({ slug: item.slug, ...anexar("outro") });
        assert.equal(outro.slug, item.slug);
        antes = [linhas(tabela), linhas(anexos)];
      });
      await salvar(item.id, { local: "Pátio", ...anexar("pedido") }, { versao: item.versao }, 404);
      assert.deepEqual([linhas(tabela), linhas(anexos)], antes);
    }),
  );

  test(
    `${tabela}: o arquivo feito no meio do pedido recusa a gravação`,
    comRegistro(async ({ d1, chamar, salvar, linhas, item }) => {
      await salvar(item.id, { publicado: true });
      const versao = linhas(tabela)[0].versao;
      let antes;
      antesDoLote(d1, async () => {
        await chamar(`${api}?id=${item.id}&acao=arquivar`, { method: "DELETE" });
        antes = [linhas(tabela), linhas(anexos)];
      });
      // o atalho da situação não envia o campo do arquivo
      const recusa = await salvar(
        item.id,
        { situacao: "em_andamento" },
        { versao, original: { situacao: item.situacao } },
        409,
      );
      assert.match(recusa.erro, /arquivado/i);
      assert.equal(recusa.detalhes.conflito, true);
      assert.deepEqual([linhas(tabela), linhas(anexos)], antes);
    }),
  );

  test(
    `${tabela}: a área muda junto com o registro e na mesma versão`,
    comRegistro(async ({ d1, criar, salvar, linhas, item }) => {
      // a criação já nasce na área escolhida
      const social = await criar({ titulo: "Da área social", areaResponsavel: "social" });
      assert.deepEqual([social.areaResponsavel, social.versao], ["social", 1]);
      const { item: editado } = await salvar(item.id, {
        local: "Pátio",
        areaResponsavel: "cultura",
      });
      assert.deepEqual([editado.areaResponsavel, editado.versao], ["cultura", item.versao + 1]);

      // duas pessoas escolhem áreas diferentes ao mesmo tempo
      const aberto = { versao: editado.versao, original: editado };
      antesDoLote(d1, () => salvar(item.id, { areaResponsavel: "social" }, aberto));
      const recusa = await salvar(item.id, { areaResponsavel: "esportes" }, aberto, 409);
      assert.equal(recusa.detalhes.conflito, true);
      const linha = () => linhas(tabela).find(({ id }) => id === item.id);
      assert.equal(linha().area_responsavel, "social");
      // uma gravação recusada não deixa a área mudada
      const antes = linha();
      await salvar(item.id, { titulo: "", areaResponsavel: "cultura" }, {}, 400);
      assert.deepEqual(linha(), antes);
    }),
  );

  test(
    `${tabela}: o cargo restrito só grava na própria área`,
    comRegistro(async ({ d1, criar, salvar, linhas, entrar }) => {
      const jar = await entrar("coe-presidente");
      const proprio = await criar({ titulo: "Eleição", areaResponsavel: "social" }, { jar });
      const area = proprio.areaResponsavel;
      assert.notEqual(area, "social");
      const { item: editado } = await salvar(
        proprio.id,
        { local: "Pátio", areaResponsavel: "social" },
        {},
        200,
        { jar },
      );
      assert.equal(editado.areaResponsavel, area);
      // o registro foi para outra área depois da conferência do acesso
      let antes;
      antesDoLote(d1, async () => {
        await salvar(proprio.id, { areaResponsavel: "social" });
        antes = linhas(tabela);
      });
      await salvar(
        proprio.id,
        { local: "Quadra" },
        { versao: editado.versao, original: { local: editado.local } },
        403,
        { jar },
      );
      assert.deepEqual(linhas(tabela), antes);
    }),
  );

  test(
    `${tabela}: o erro da versão de outra tabela não vira conflito`,
    comRegistro(async ({ d1, salvar, item }) => {
      const { batch } = d1;
      for (const [texto, esperado] of [
        ["NOT NULL constraint failed: outra.versao", 500],
        [`D1_ERROR: NOT NULL constraint failed: ${tabela}.versao: SQLITE_CONSTRAINT`, 409],
      ]) {
        d1.batch = async (comandos) => {
          if (comandos.every(({ sql }) => /^\s*SELECT/i.test(sql))) return batch(comandos);
          throw new Error(texto);
        };
        const resposta = await salvar(
          item.id,
          { local: "Pátio" },
          { versao: item.versao },
          esperado,
        );
        assert.equal(Boolean(resposta.detalhes?.conflito), esperado === 409);
      }
      d1.batch = batch;
    }),
  );
}

test("a coluna de versão chega aos registros antigos sem perder dados", async () => {
  const { garantirBanco } = await import(`../db/inicializar.ts?versao=${Math.random()}`);
  const { ambienteDaRequisicao } = await import("../worker/ambiente.ts");
  const { lerEstrutura } = await import("../scripts/lib/compatibilidade-migracoes.mjs");
  const previa = async (sqlite) => {
    const prepare = (sql, valores = []) => ({
      bind: (...recebidos) => prepare(sql, recebidos),
      first: async () => sqlite.prepare(sql).get(...valores) ?? null,
      all: async () => ({ results: sqlite.prepare(sql).all(...valores) }),
      run: async () => sqlite.prepare(sql).run(...valores),
    });
    const DB = { prepare, batch: async (lista) => Promise.all(lista.map((item) => item.all())) };
    await ambienteDaRequisicao.run({ DB }, () => garantirBanco());
  };
  const tabelas = ["partidas", "eventos_internos", "reunioes"];
  const estruturas = [];
  for (const atualizar of [migrar, previa]) {
    const sqlite = new DatabaseSync(":memory:");
    try {
      await migrar(sqlite, "0025");
      sqlite.exec(`INSERT INTO campeonatos (id, slug, nome, modalidade) VALUES (1, 'copa', 'Copa', 'Futsal');
        INSERT INTO fases_campeonato (id, campeonato_id, nome) VALUES (1, 1, 'Final');
        INSERT INTO participantes_campeonato (id, campeonato_id, nome, nome_normalizado) VALUES (1, 1, '1A', '1a'), (2, 1, '1B', '1b');
        INSERT INTO partidas (id, campeonato_id, fase_id, participante_a_id, participante_b_id, placar_a, placar_b, vencedor_id, situacao)
          VALUES (1, 1, 1, 1, 2, 9, 1, 2, 'encerrada');
        INSERT INTO eventos_internos (slug, titulo) VALUES ('gincana', 'Gincana');
        INSERT INTO reunioes (slug, titulo, tipo) VALUES ('ata', 'Ata', 'representantes');`);
      const contar = () =>
        lerEstrutura(sqlite).map(({ nome }) => [
          nome,
          sqlite.prepare(`SELECT COUNT(*) total FROM "${nome}"`).get().total,
        ]);
      const lista = (nome) =>
        sqlite
          .prepare(`SELECT * FROM ${nome}`)
          .all()
          .map((linha) => ({ ...linha }));
      const antes = { total: contar(), linhas: tabelas.map(lista) };
      await atualizar(sqlite);
      if (atualizar === migrar) assert.deepEqual(contar(), antes.total);
      assert.deepEqual(
        tabelas.map(lista),
        antes.linhas.map((linhas) => linhas.map((linha) => ({ ...linha, versao: 1 }))),
      );
      // uma nova abertura mantém a versão e a mesma contagem
      sqlite.exec("UPDATE partidas SET versao = 7");
      const pronto = contar();
      await atualizar(sqlite);
      assert.equal(sqlite.prepare("SELECT versao FROM partidas").get().versao, 7);
      assert.deepEqual(contar(), pronto);
      estruturas.push(
        lerEstrutura(sqlite).map((tabela) => ({
          ...tabela,
          colunas: tabela.colunas.toSorted((a, b) => a.nome.localeCompare(b.nome)),
        })),
      );
    } finally {
      sqlite.close();
    }
  }
  assert.deepEqual(estruturas[0], estruturas[1]);
});

// abre um portal vazio com os pedidos usados no cadastro de um interclasse
async function comCadastro(tarefa) {
  const portal = await abrirPortalMemoria();
  const { chamar, sqlite, responder, cookies } = portal;
  const api = "/api/interclasses";
  const pedir = (method, corpo, esperado) => json(chamar(api, { method, corpo, esperado }));
  const incluir = (campeonatoId, dados) => ({ entidade: "participantes", campeonatoId, dados });
  const lote = (id, nomes) => ({
    acao: "adicionar_turmas",
    id,
    turmas: nomes.map((nome) => ({ nome })),
  });
  try {
    await tarefa({
      ...portal,
      api,
      criar: (dados = {}, esperado = 201) =>
        pedir(
          "POST",
          { dados: { nome: "Copa", ano: anoVigente(), modalidade: "Futsal", ...dados } },
          esperado,
        ),
      editar: (id, dados, esperado = 200) => pedir("PUT", { id, dados }, esperado),
      incluir: (id, dados, esperado = 201) => pedir("POST", incluir(id, dados), esperado),
      emLote: (id, nomes, esperado = 201) => pedir("POST", lote(id, nomes), esperado),
      alterar: (id, dados, esperado = 200) =>
        pedir("PUT", { entidade: "participantes", id, dados }, esperado),
      // envia tudo ao mesmo tempo e devolve a situação de cada resposta
      juntos: (id, listas) =>
        Promise.all(
          listas.map(async (nomes) => {
            const corpo = Array.isArray(nomes) ? lote(id, nomes) : incluir(id, { nome: nomes });
            const resposta = await responder(
              new Request(`http://localhost${api}`, {
                method: "POST",
                headers: {
                  origin: "http://localhost",
                  "content-type": "application/json",
                  cookie: [...cookies].map((par) => par.join("=")).join("; "),
                },
                body: JSON.stringify(corpo),
              }),
            );
            return { status: resposta.status, ...(await resposta.json()) };
          }),
        ),
      ativas: (id) =>
        sqlite
          .prepare(
            "SELECT * FROM participantes_campeonato WHERE campeonato_id = ? AND ativo = 1 ORDER BY id",
          )
          .all(id),
      // guarda todas as linhas que um cadastro pode mudar
      retrato: () =>
        ["campeonatos", "participantes_campeonato", "partidas", "acoes_painel"].map((tabela) =>
          sqlite
            .prepare(`SELECT * FROM ${tabela}`)
            .all()
            .map((linha) => ({ ...linha })),
        ),
    });
  } finally {
    await portal.fechar();
  }
}
const nomesDeTurmas = (total) =>
  Array.from(
    { length: total },
    (_, i) =>
      `${1 + (i % 3)}${String.fromCharCode(65 + Math.floor(i / 26), 65 + (i % 26))}${i % 2 ? "X" : "Y"}`,
  );

test("trinta cadastros simultâneos da mesma turma deixam uma", () =>
  comCadastro(async ({ criar, juntos, ativas }) => {
    const { item } = await criar();
    const respostas = await juntos(
      item.id,
      Array.from({ length: 30 }, (_, i) => (i % 2 ? "3A" : [" 3a "])),
    );
    assert.equal(ativas(item.id).length, 1);
    assert.equal(respostas.filter(({ status }) => status === 201).length, 1);
    for (const { status, erro } of respostas.filter((resposta) => resposta.status !== 201)) {
      assert.equal(status, 409);
      assert.match(erro, /participante ativo com esse nome|já está cadastrada/i);
    }
  }));

test("a turma incluída por outra pessoa no meio do pedido é recusada sem gravar o lote", () =>
  comCadastro(async ({ d1, criar, incluir, emLote, alterar, ativas, retrato }) => {
    const { item } = await criar({ participantes: [{ nome: "1A" }] });
    const [primeira] = ativas(item.id);
    for (const [nome, aviso, pedido] of [
      ["2A", /participante ativo com esse nome/i, () => incluir(item.id, { nome: " 2a " }, 409)],
      ["2B", /já está cadastrada/i, () => emLote(item.id, ["3C", "2B"], 409)],
      ["2C", /participante ativo com esse nome/i, () => alterar(primeira.id, { nome: "2C" }, 409)],
    ]) {
      let antes;
      antesDoLote(d1, async () => {
        await incluir(item.id, { nome });
        antes = retrato();
      });
      assert.match((await pedido()).erro, aviso);
      assert.deepEqual(retrato(), antes);
    }
  }));

test("a turma retirada pode voltar enquanto ninguém usa o mesmo nome", () =>
  comCadastro(async ({ criar, incluir, alterar, ativas }) => {
    const { item } = await criar({ participantes: [{ nome: "1A" }, { nome: "1B" }] });
    const [antiga] = ativas(item.id);
    await alterar(antiga.id, { ativo: false });
    await alterar(antiga.id, { ativo: true });
    assert.equal(ativas(item.id).length, 2);
    await alterar(antiga.id, { ativo: false });
    const nova = await incluir(item.id, { nome: "1A" });
    assert.match((await alterar(antiga.id, { ativo: true }, 409)).erro, /já existe/i);
    await alterar(nova.item.id, { ativo: false });
    await alterar(antiga.id, { ativo: true });
    // o mesmo nome continua livre em outra edição
    const outra = await criar({ nome: "Outra copa", participantes: [{ nome: "1A" }] });
    assert.equal(ativas(outra.item.id).length, 1);
  }));

test("o limite de 128 turmas vale em todos os caminhos, também com pedidos juntos", () =>
  comCadastro(async ({ criar, incluir, emLote, alterar, juntos, ativas, retrato }) => {
    const nomes = nomesDeTurmas(131);
    assert.equal(new Set(nomes).size, nomes.length);
    const lista = (inicio, fim) => nomes.slice(inicio, fim).map((nome) => ({ nome }));
    await criar({ participantes: lista(0, 129) }, 400);
    const { item } = await criar({ participantes: lista(0, 127) });
    const [retirada] = ativas(item.id);
    await alterar(retirada.id, { ativo: false });
    await emLote(item.id, [nomes[127]]);
    const respostas = await juntos(item.id, [nomes[128], [nomes[129]], nomes[130]]);
    assert.deepEqual(respostas.map(({ status }) => status).sort(), [201, 400, 400]);
    assert.equal(ativas(item.id).length, 128);
    const antes = retrato();
    for (const recusa of [
      ...respostas.filter(({ status }) => status === 400),
      await incluir(item.id, { nome: "9A" }, 400),
      await emLote(item.id, ["9A"], 400),
      await alterar(retirada.id, { ativo: true }, 400),
    ])
      assert.match(recusa.erro, /128 turmas/);
    assert.deepEqual(retrato(), antes);
    // com a edição cheia ainda dá para corrigir o nome de uma turma
    await alterar(ativas(item.id)[0].id, { nomeExibicao: "Time" });
  }));

test("dois lotes simultâneos não repetem a posição inicial", () =>
  comCadastro(async ({ d1, criar, emLote, ativas }) => {
    const { item } = await criar({ participantes: [{ nome: "1A", posicaoInicial: 1 }] });
    antesDoLote(d1, () => emLote(item.id, ["2A", "2B"]));
    await emLote(item.id, ["3A", "3B"]);
    assert.deepEqual(
      ativas(item.id).map((turma) => `${turma.nome} ${turma.posicao_inicial}`),
      ["1A 1", "2A 2", "2B 3", "3A 4", "3B 5"],
    );
  }));

test("campeonato e turmas entram juntos ou não entram", () =>
  comCadastro(async ({ d1, sqlite, criar, ativas, retrato }) => {
    const turma = Number(
      sqlite
        .prepare(
          `INSERT INTO turmas_atividades (nome, nome_normalizado, turno, tipo, ano, publicado)
          VALUES ('1Z', '1z', 'manha', 'aula_regular', ?, 0)`,
        )
        .run(anoVigente()).lastInsertRowid,
    );
    const participantes = (turmaAtividadeId) => [
      { nome: "1A" },
      { nome: "1Z", turmaAtividadeId },
      { nome: "2A" },
    ];
    let antes = retrato();
    const recusas = [await criar({ participantes: participantes(999999) }, 400)];
    assert.deepEqual(retrato(), antes);
    // a turma some depois da conferência e antes da gravação
    antesDoLote(d1, () => sqlite.prepare("DELETE FROM turmas_atividades WHERE id = ?").run(turma));
    antes = retrato();
    recusas.push(await criar({ participantes: participantes(turma) }, 400));
    assert.deepEqual(retrato(), antes);
    for (const { erro } of recusas) assert.match(erro, /turma relacionada não existe/i);

    const { item } = await criar({ participantes: participantes(null) });
    assert.equal(item.slug, "copa");
    assert.deepEqual(
      ativas(item.id).map(({ nome }) => nome),
      ["1A", "1Z", "2A"],
    );
    antes = retrato();
    assert.match((await criar({}, 409)).erro, /campeonato com esse endereço/i);
    assert.deepEqual(retrato(), antes);
  }));

test("o que é arquivado no meio de um cadastro de turma não muda", async () => {
  for (const alvo of ["campeonato", "participante"])
    for (const caminho of ["incluir", "lote", "alterar"])
      await comCadastro(async (portal) => {
        if (alvo === "participante" && caminho !== "alterar") return;
        const { d1, api, chamar, criar, incluir, emLote, alterar, ativas, retrato } = portal;
        const { item } = await criar({ participantes: [{ nome: "1A" }] });
        const [turma] = ativas(item.id);
        let antes;
        antesDoLote(d1, async () => {
          const entidade = alvo === "participante" ? `entidade=participantes&id=${turma.id}` : "";
          await chamar(`${api}?${entidade || `id=${item.id}`}`, { method: "DELETE" });
          antes = retrato();
        });
        const recusa = await {
          incluir: () => incluir(item.id, { nome: "2A" }, 409),
          lote: () => emLote(item.id, ["2A", "2B"], 409),
          alterar: () => alterar(turma.id, { nomeExibicao: "Time" }, 409),
        }[caminho]();
        assert.match(recusa.erro, /arquivado/i, `${alvo} em ${caminho}`);
        assert.deepEqual(retrato(), antes, `${alvo} em ${caminho}`);
      });
});

test("cada posição da chave recebe só um jogo, também com pedidos juntos", () =>
  comChave(async ({ d1, chamar, api, id, jogos, registrar, editar, retrato }) => {
    const { semis, final } = await jogos();
    const [jogo, outro] = semis;
    const ligado = { proximaPartidaId: final.id, proximaPosicao: jogo.proximaPosicao };
    const criar = (ordem, esperado, dados = ligado) =>
      json(
        chamar(api, {
          method: "POST",
          esperado,
          corpo: {
            entidade: "partidas",
            campeonatoId: id,
            dados: { faseId: jogo.faseId, ordem, ...dados },
          },
        }),
      );
    const solto = { proximaPartidaId: null, proximaPosicao: "" };
    const recusar = async (pedido) => {
      await editar(jogo, solto, { confirmarImpacto: true });
      let antes;
      antesDoLote(d1, async () => {
        await editar(jogo, ligado, { confirmarImpacto: true });
        antes = retrato();
      });
      const recusa = await pedido();
      assert.match(recusa.erro, /já envia seu vencedor/i);
      assert.deepEqual(retrato(), antes);
    };
    await recusar(() => criar(90, 409));
    const livre = (await criar(91, 201, {})).item;
    await recusar(() => editar(livre, ligado, {}, 409));
    // com resultado salvo o vínculo passa por outro caminho
    await editar(outro, solto);
    const atual = (await jogos()).semis.find((item) => item.id === outro.id);
    await recusar(() => registrar(atual, { ...vitoria(atual), ...ligado }, {}, 409));
    await registrar(atual, vitoria(atual));
    await recusar(() => editar(atual, ligado, { confirmarImpacto: true }, 409));
  }));

test("a lista de partidas aceita o endereço e o número e segue a publicação do detalhe", () =>
  comCadastro(async ({ api, chamar, criar, editar }) => {
    const lista = async (alvo, esperado = 200, final = "") =>
      json(
        chamar(`${api}/${alvo}/partidas${final}`, { jar: final ? undefined : new Map(), esperado }),
      );
    const { item } = await criar({ participantes: [{ nome: "1A" }, { nome: "1B" }] });
    const alvos = [item.slug, item.id];
    const desconhecido = await lista("nao-existe", 404);
    assert.deepEqual(await lista(99999, 404), desconhecido);
    for (const alvo of alvos) {
      assert.deepEqual(await lista(alvo, 404), desconhecido);
      assert.deepEqual(await lista(alvo, 200, "?todos=1"), { itens: [] });
    }
    await lista("nao-existe", 404, "?todos=1");
    await editar(item.id, { publicado: true });
    // campeonato publicado e ainda sem jogos
    for (const alvo of alvos) assert.deepEqual(await lista(alvo), { itens: [] });
    await chamar(api, { method: "PUT", corpo: { acao: "gerar_chave", id: item.id } });
    // a chave montada continua reservada até ser publicada
    for (const alvo of alvos) {
      assert.deepEqual(await lista(alvo), { itens: [] });
      assert.equal((await lista(alvo, 200, "?todos=1")).itens.length, 1);
    }
    await editar(item.id, { publicado: true, chavePublicada: true });
    const detalhe = await json(chamar(`${api}/${item.slug}`, { jar: new Map() }));
    assert.equal(detalhe.partidas.length, 1);
    for (const alvo of alvos) assert.deepEqual((await lista(alvo)).itens, detalhe.partidas);
    await chamar(`${api}?id=${item.id}`, { method: "DELETE" });
    for (const alvo of alvos) assert.deepEqual(await lista(alvo, 404), desconhecido);
  }));

test("o ano do campeonato vai de 2000 a 2100, informado ou tirado da data", async () => {
  const { validarCampeonato, ANO_MINIMO, ANO_MAXIMO } = await importarDominio("validacao");
  assert.deepEqual([ANO_MINIMO, ANO_MAXIMO], [2000, 2100]);
  const base = { nome: "Copa", modalidade: "Futsal" };
  for (const ano of [2000, 2100]) {
    assert.equal(validarCampeonato({ ...base, ano }).ano, ano);
    assert.equal(validarCampeonato({ ...base, dataInicial: `${ano}-03-01` }).ano, ano);
  }
  for (const ano of [1999, 2101])
    for (const dados of [{ ano }, { ano: String(ano) }, { dataInicial: `${ano}-03-01` }])
      assert.throws(
        () => validarCampeonato({ ...base, ...dados }),
        (erro) => erro.status === 400 && /2000 e 2100/.test(erro.message),
      );
  assert.throws(() => validarCampeonato({ ...base, ano: 2026.5 }), /2000 e 2100/);
});

test("um campeonato antigo fora da faixa continua editável sem mudar o ano", () =>
  comCadastro(async ({ sqlite, api, chamar, criar, editar, retrato }) => {
    for (const ano of [1999, 2101]) await criar({ ano }, 400);
    const { item } = await criar();
    const guardar = (ano, data) =>
      sqlite
        .prepare("UPDATE campeonatos SET ano = ?, data_inicial = ? WHERE id = ?")
        .run(ano, data, item.id);
    for (const [ano, data] of [
      [1999, ""],
      [1999, "1999-03-01"],
      [2150, "2026-03-01"],
      [null, "1999-03-01"],
    ]) {
      guardar(ano, data);
      const aberto = (await json(chamar(`${api}/${item.id}?todos=1`))).item;
      assert.equal(aberto.ano, ano);
      // a tela devolve o formulário inteiro
      const salvo = (await editar(item.id, { ...aberto, descricao: `De ${ano}` })).item;
      assert.deepEqual([salvo.ano, salvo.descricao], [ano, `De ${ano}`]);
      assert.equal((await editar(item.id, { locais: "Quadra" })).item.ano, ano);
      const antes = retrato();
      for (const outro of [1998, 2101]) await editar(item.id, { ano: outro }, 400);
      assert.deepEqual(retrato(), antes);
    }
    assert.equal((await editar(item.id, { ano: 2026 })).item.ano, 2026);
  }));

// atualiza uma base com cadastros repetidos pela hospedagem e pelo caminho local
test("a migração retira as repetidas sem apagar nada nem deixar jogo sem turma", async () => {
  const { garantirBanco } = await import(`../db/inicializar.ts?repetidas=${Math.random()}`);
  const { ambienteDaRequisicao } = await import("../worker/ambiente.ts");
  const { lerEstrutura } = await import("../scripts/lib/compatibilidade-migracoes.mjs");
  const previa = async (sqlite) => {
    const prepare = (sql, valores = []) => ({
      bind: (...recebidos) => prepare(sql, recebidos),
      first: async () => sqlite.prepare(sql).get(...valores) ?? null,
      all: async () => ({ results: sqlite.prepare(sql).all(...valores) }),
      run: async () => sqlite.prepare(sql).run(...valores),
    });
    const DB = { prepare, batch: async (lista) => Promise.all(lista.map((item) => item.all())) };
    await ambienteDaRequisicao.run({ DB }, () => garantirBanco());
  };
  const estruturas = [];
  for (const atualizar of [migrar, previa]) {
    const sqlite = new DatabaseSync(":memory:");
    const ler = (sql) =>
      sqlite
        .prepare(sql)
        .all()
        .map((linha) => ({ ...linha }));
    const contar = () =>
      lerEstrutura(sqlite).map(({ nome }) => [
        nome,
        sqlite.prepare(`SELECT COUNT(*) total FROM "${nome}"`).get().total,
      ]);
    try {
      await migrar(sqlite, "0026");
      // a carga inicial fica pronta antes para a contagem ver só a atualização
      if (atualizar === previa) {
        await previa(sqlite);
        sqlite.exec("DROP INDEX participantes_campeonato_turma_uq; DROP INDEX partidas_origem_uq");
      }
      sqlite.exec(`INSERT INTO campeonatos (id, slug, nome, modalidade)
          VALUES (1, 'copa', 'Copa', 'Futsal'), (2, 'outra', 'Outra', 'Futsal');
        INSERT INTO fases_campeonato (id, campeonato_id, nome, ordem)
          VALUES (1, 1, 'Semifinais', 1), (2, 1, 'Final', 2);
        INSERT INTO participantes_campeonato (id, campeonato_id, nome, nome_normalizado, nome_exibicao, ativo)
          VALUES (1, 1, '1A', '1a', '', 1), (2, 1, '1A', '1a', 'Primeiro A', 1),
            (3, 1, '1B', '1b', '', 1), (4, 1, '1B', '1b', '', 1), (5, 1, '1B', '1b', '', 0),
            (6, 1, '1C', '1c', '', 1), (7, 1, '1C', '1c', '', 1), (8, 2, '1A', '1a', '', 1),
            (9, 1, '1D', '1d', '', 1), (10, 1, '1D', '1d', '', 1);
        INSERT INTO partidas (id, campeonato_id, fase_id, ordem, participante_a_id, participante_b_id,
            participante_a_nome, participante_b_nome, placar_a, placar_b, vencedor_id, vencedor_nome, situacao, ativo, versao)
          VALUES (20, 1, 2, 1, 2, NULL, 'Primeiro A', '', NULL, NULL, NULL, '', 'data_a_definir', 1, 3),
            (21, 1, 1, 1, 6, 4, '1C', '1B', 2, 1, 6, '1C', 'encerrada', 1, 1),
            (22, 1, 1, 2, 2, 3, 'Primeiro A', '1B', 3, 0, 2, 'Primeiro A', 'encerrada', 1, 4),
            (23, 1, 1, 3, 4, 3, '1B', '1B', NULL, NULL, NULL, '', 'data_a_definir', 1, 1),
            (24, 1, 1, 4, 10, NULL, '1D', '', NULL, NULL, NULL, '', 'data_a_definir', 0, 1);
        UPDATE partidas SET proxima_partida_id = 20, proxima_posicao = 'a' WHERE id IN (21, 22, 24);
        UPDATE partidas SET proxima_partida_id = 20, proxima_posicao = 'b' WHERE id = 23;
        INSERT INTO partidas (id, campeonato_id, fase_id, ordem, proxima_partida_id, proxima_posicao)
          VALUES (25, 1, 1, 5, 20, 'b');
        INSERT INTO campeoes_campeonato (campeonato_id, participante_id, nome) VALUES (1, 2, 'Primeiro A');`);
      const jogos = () => ler("SELECT * FROM partidas ORDER BY id");
      const antes = {
        total: contar(),
        jogos: jogos(),
        campeoes: ler("SELECT * FROM campeoes_campeonato"),
      };
      await atualizar(sqlite);
      assert.deepEqual(contar(), antes.total, atualizar.name);
      // fica a turma com mais jogos em uso, depois a que já jogou e por fim a mais antiga
      assert.deepEqual(
        ler("SELECT id FROM participantes_campeonato WHERE ativo = 1 ORDER BY id").map(
          ({ id }) => id,
        ),
        [2, 3, 6, 8, 10],
      );
      assert.equal(
        ler("SELECT id FROM participantes_campeonato WHERE ativo = 0 AND arquivado_em IS NULL")
          .length,
        1,
      );
      // 21 e 25 só perdem o vínculo de avanço e o resto dos jogos fica como estava
      assert.deepEqual(
        jogos(),
        antes.jogos.map((jogo) =>
          [21, 25].includes(jogo.id)
            ? { ...jogo, proxima_partida_id: null, proxima_posicao: "", versao: jogo.versao + 1 }
            : jogo,
        ),
      );
      assert.deepEqual(ler("SELECT * FROM campeoes_campeonato"), antes.campeoes);
      assert.deepEqual(ler("PRAGMA foreign_key_check"), []);

      // os índices recusam novas repetições e não olham o que saiu de uso
      const incluir = (ativo) =>
        sqlite.exec(`INSERT INTO participantes_campeonato (campeonato_id, nome, nome_normalizado, ativo)
          VALUES (1, '1A', '1a', ${ativo})`);
      const ligar = (ordem, ativo) =>
        sqlite.exec(`INSERT INTO partidas (campeonato_id, fase_id, ordem, proxima_partida_id, proxima_posicao, ativo)
          VALUES (1, 1, ${ordem}, 20, 'a', ${ativo})`);
      assert.throws(() => incluir(1), /UNIQUE/);
      assert.throws(() => ligar(30, 1), /UNIQUE/);
      incluir(0);
      ligar(31, 0);
      const pronto = [contar(), jogos()];
      await atualizar(sqlite);
      assert.deepEqual([contar(), jogos()], pronto);
      estruturas.push(
        lerEstrutura(sqlite).map((tabela) => ({
          ...tabela,
          colunas: tabela.colunas.toSorted((a, b) => a.nome.localeCompare(b.nome)),
        })),
      );
    } finally {
      sqlite.close();
    }
  }
  assert.deepEqual(estruturas[0], estruturas[1]);
});
