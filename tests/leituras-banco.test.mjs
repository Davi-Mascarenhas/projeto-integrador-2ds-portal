// confere quanto cada página lê do banco sem mudar o que ela mostra
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { getPlatformProxy } from "wrangler";
import { cargosPainel, cargosProtegidos } from "../app/lib/cargos.ts";
import { abrirPortalMemoria } from "./apoio/portal-memoria.mjs";
import { anoVigente } from "./apoio/relogio.mjs";

const ano = anoVigente();
const visitante = () => ({ jar: new Map() });
const ler = async (resposta) => (await resposta).json();
const contador = (total) =>
  `WITH RECURSIVE k(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM k WHERE i < ${total})`;
const dia = `printf('${ano}-%02d-%02d', 1 + (i % 12), 1 + (i % 28))`;

// conta as idas ao banco e, no d1 local, também as linhas lidas
function contarLeituras(banco) {
  const custo = { idas: 0, linhas: 0 };
  const originais = new WeakMap();
  const somar = (recebido) => {
    custo.idas += 1;
    for (const item of [recebido].flat()) custo.linhas += item?.meta?.rows_read ?? 0;
    return recebido;
  };
  const acompanhar = (comando) => {
    const novo = {
      bind: (...valores) => acompanhar(comando.bind(...valores)),
      all: async () => somar(await comando.all()),
      run: async () => somar(await comando.run()),
      async first(coluna) {
        const linha = somar(await comando.all()).results[0] ?? null;
        return coluna ? linha?.[coluna] : linha;
      },
    };
    originais.set(novo, comando);
    return novo;
  };
  return {
    custo,
    DB: {
      prepare: (sql) => acompanhar(banco.prepare(sql)),
      batch: async (comandos) =>
        somar(await banco.batch(comandos.map((item) => originais.get(item)))),
    },
  };
}

async function abrirComD1(t) {
  const pasta = await mkdtemp(path.join(tmpdir(), "gecep-leituras-"));
  const configPath = path.join(pasta, "wrangler.json");
  await writeFile(
    configPath,
    JSON.stringify({
      name: "teste",
      compatibility_date: "2026-05-20",
      d1_databases: [{ binding: "DB", database_name: "teste", database_id: "teste" }],
    }),
  );
  const { env, dispose } = await getPlatformProxy({
    configPath,
    persist: false,
    remoteBindings: false,
  });
  const { DB, custo } = contarLeituras(env.DB);
  const portal = await abrirPortalMemoria({ variaveis: { DB } });
  t.after(async () => {
    await portal.fechar();
    await dispose();
    await rm(pasta, { recursive: true, force: true });
  });
  const medir = async (caminho, opcoes = visitante()) => {
    Object.assign(custo, { idas: 0, linhas: 0 });
    const resposta = await portal.chamar(caminho, opcoes);
    const texto = await resposta.text();
    return { ...custo, texto };
  };
  return { ...portal, DB: env.DB, medir };
}

// um ano movimentado, com muito mais presenças do que qualquer outra coisa
const acervo = [
  `INSERT INTO conteudos (tipo, titulo, dados_json, publicado) ${contador(300)}
    SELECT 'noticias', 'Notícia ' || i, json_object('titulo', 'Notícia ' || i, 'data', ${dia},
      'categoria', 'Grêmio', 'resumo', 'Resumo',
      'destaque', json(CASE WHEN i % 100 = 0 THEN 'true' ELSE 'false' END)), 1 FROM k`,
  `INSERT INTO eventos_internos (slug, titulo, data_inicial, situacao, publicado) ${contador(75)}
    SELECT 'evento-' || i, 'Evento ' || i, ${dia},
      CASE i % 3 WHEN 0 THEN 'proximo' WHEN 1 THEN 'em_andamento' ELSE 'encerrado' END, 1 FROM k`,
  `INSERT INTO documentos_eventos (evento_id, titulo, publicado) ${contador(2)}
    SELECT e.id, 'Anexo ' || i, 1 FROM k, eventos_internos e`,
  `INSERT INTO campeonatos (slug, nome, ano, modalidade, situacao, publicado, chave_publicada, data_inicial)
    ${contador(12)} SELECT 'torneio-' || i, 'Torneio ' || i, ${ano}, 'Futsal',
      CASE i % 3 WHEN 0 THEN 'proximo' WHEN 1 THEN 'em_andamento' ELSE 'encerrado' END, 1, 1, ${dia} FROM k`,
  `INSERT INTO participantes_campeonato (campeonato_id, nome, nome_normalizado, posicao_inicial)
    ${contador(16)} SELECT c.id, 'Turma ' || i, 'turma ' || i, i FROM k, campeonatos c`,
  `INSERT INTO fases_campeonato (campeonato_id, nome, ordem, publicado)
    ${contador(4)} SELECT c.id, 'Fase ' || i, i, 1 FROM k, campeonatos c`,
  `INSERT INTO partidas (campeonato_id, fase_id, ordem, data, situacao, publicado) ${contador(8)}
    SELECT f.campeonato_id, f.id, i, ${dia}, CASE WHEN f.ordem = 1 THEN 'encerrada' ELSE 'agendada' END, 1
    FROM k, fases_campeonato f WHERE i <= 16 >> f.ordem`,
  `INSERT INTO reunioes (slug, titulo, tipo, data, situacao, publicado) ${contador(80)}
    SELECT 'reuniao-' || i, 'Reunião ' || i,
      CASE WHEN i % 4 = 0 THEN 'interna_gecep' ELSE 'representantes' END, ${dia},
      CASE WHEN i % 5 = 0 THEN 'agendada' ELSE 'encerrada' END, 1 FROM k`,
  `INSERT INTO presencas_reuniao (reuniao_id, nome_snapshot, situacao, publicado) ${contador(100)}
    SELECT r.id, 'Pessoa ' || i, 'presente', 1 FROM k, reunioes r`,
];

// os pedidos que cada página faz ao abrir
const paginas = {
  "/eventos": ["/api/eventos?central=1"],
  "/eventos/internos": [
    "/api/eventos?situacao=em_andamento&limite=6",
    "/api/eventos?situacao=proximo&limite=6",
    "/api/eventos?situacao=encerrado&limite=6",
    `/api/eventos?limite=24&ano=${ano}`,
  ],
  "/eventos/internos/evento-1": ["/api/eventos/evento-1"],
  "/eventos/interclasses": [
    "/api/interclasses?situacao=em_andamento&limite=24",
    "/api/interclasses?situacao=proximo&limite=3",
    "/api/interclasses?situacao=encerrado&limite=6",
    `/api/interclasses?limite=24&ano=${ano}`,
  ],
  "/eventos/interclasses/torneio-1": [],
  "/eventos/reunioes": [
    "/api/reunioes?situacao=encerrada&limite=3",
    "/api/reunioes?situacao=agendada&limite=3",
    "/api/reunioes?tipo=interna_gecep&limite=3",
    `/api/reunioes?limite=24&ano=${ano}`,
  ],
  "/eventos/reunioes/reuniao-1": ["/api/reunioes/reuniao-1"],
  "/noticias": [],
  "/transparencia": [],
  "/mapa-do-colegio": [],
};

test("as páginas públicas leem pouco mesmo com o acervo cheio", async (t) => {
  const { DB, medir } = await abrirComD1(t);
  for (const sql of acervo) await DB.prepare(sql).run();
  // a primeira visita do dia prepara o banco
  await medir("/");

  await t.test("o início fica abaixo de mil linhas", async () => {
    const { linhas, texto } = await medir("/");
    assert.match(texto, /class="evento-inicial"/);
    assert.ok(linhas < 1000, `${linhas} linhas`);
  });
  for (const [pagina, pedidos] of Object.entries(paginas))
    await t.test(`${pagina} fica abaixo de duas mil`, async () => {
      let total = 0;
      for (const caminho of [pagina, ...pedidos]) total += (await medir(caminho)).linhas;
      assert.ok(total < 2000, `${total} linhas`);
    });
  await t.test("abrir um registro não lê os vizinhos", async () => {
    for (const [caminho, limite] of [
      ["/api/eventos/evento-1", 20],
      ["/api/interclasses/torneio-1", 300],
      ["/api/interclasses/torneio-1/partidas", 100],
    ]) {
      const { linhas } = await medir(caminho);
      assert.ok(linhas < limite, `${caminho}: ${linhas} linhas`);
    }
  });
  await t.test("contar presenças custa só pelas reuniões da página", async () => {
    await DB.prepare("UPDATE reunioes SET quantidade_participantes_publicada = 1").run();
    const { linhas, texto } = await medir("/api/reunioes?situacao=encerrada&limite=3");
    assert.deepEqual(
      JSON.parse(texto).itens.map((item) => item.quantidadeParticipantes),
      [100, 100, 100],
    );
    assert.ok(linhas < 700, `${linhas} linhas`);
  });
});

test("uma lista maior não faz mais idas ao banco", async (t) => {
  const { DB, cookies, medir } = await abrirComD1(t);
  for (const sql of acervo) await DB.prepare(sql).run();
  await DB.prepare(
    `INSERT INTO campeonatos (slug, nome, ano, modalidade, publicado, chave_publicada)
     ${contador(20)} SELECT 'outro-' || i, 'Outro ' || i, ${ano}, 'Vôlei', 1, i % 2 FROM k`,
  ).run();
  await medir("/");
  for (const recurso of ["eventos", "interclasses", "reunioes"])
    for (const [visao, sufixo, opcoes] of [
      ["público", "", visitante()],
      ["painel", "&todos=1", { jar: cookies }],
    ])
      await t.test(`${recurso} no ${visao}`, async () => {
        const custos = [];
        for (const limite of [6, 24]) {
          const { idas, texto } = await medir(
            `/api/${recurso}?limite=${limite}${sufixo}`,
            opcoes,
          );
          assert.equal(JSON.parse(texto).itens.length, limite);
          custos.push(idas);
        }
        assert.equal(custos[0], custos[1]);
        // a conferência do acesso ao painel vem antes da lista
        assert.ok(custos[0] <= 5, `${custos[0]} idas`);
      });
  await t.test("central e detalhes", async () => {
    for (const caminho of [
      "/api/eventos?central=1",
      "/api/eventos/evento-1",
      "/api/interclasses/torneio-1",
      "/api/reunioes/reuniao-1",
    ]) {
      const { idas } = await medir(caminho);
      assert.ok(idas <= 5, `${caminho}: ${idas} idas`);
    }
  });
  await t.test("permissões dos cargos", async () => {
    const { idas } = await medir("/api/cargos", { jar: cookies });
    assert.ok(idas <= 5, `${idas} idas`);
  });
});

async function abrir(t) {
  const portal = await abrirPortalMemoria();
  t.after(() => portal.fechar());
  const { sqlite, chamar, cookies } = portal;
  const inserir = (tabela, dados) =>
    Number(
      sqlite
        .prepare(
          `INSERT INTO ${tabela} (${Object.keys(dados)}) VALUES (${Object.keys(dados).map(() => "?")})`,
        )
        .run(...Object.values(dados)).lastInsertRowid,
    );
  const publico = (caminho) => ler(chamar(caminho, visitante()));
  const painel = (caminho) => ler(chamar(caminho, { jar: cookies }));
  return { ...portal, inserir, publico, painel };
}

test("cada evento da lista leva só os próprios anexos e só os publicados", async (t) => {
  const { sqlite, inserir, publico, painel } = await abrir(t);
  const evento = (slug, dados = {}) =>
    inserir("eventos_internos", {
      slug,
      titulo: slug,
      data_inicial: `${ano}-06-01`,
      publicado: 1,
      observacoes_internas: "Nota interna",
      ...dados,
    });
  const primeiro = evento("primeiro");
  const segundo = evento("segundo");
  evento("sem-anexos");
  evento("rascunho", { publicado: 0 });
  evento("arquivado", { arquivado_em: `${ano}-01-01` });
  const anexo = (evento_id, titulo, dados = {}) =>
    inserir("documentos_eventos", {
      evento_id,
      titulo,
      arquivo_chave: "chave",
      publicado: 1,
      ...dados,
    });
  anexo(primeiro, "Depois", { ordem: 2 });
  anexo(segundo, "Do segundo");
  anexo(primeiro, "Antes", { ordem: 1 });
  anexo(primeiro, "Foto", { tipo: "imagem" });
  anexo(primeiro, "Oculto", { publicado: 0 });
  anexo(segundo, "Retirado", { ativo: 0 });

  const resumo = ({ itens }) =>
    Object.fromEntries(
      itens.map((item) => [
        item.slug,
        [...item.documentos, ...item.imagens].map((documento) => documento.titulo),
      ]),
    );
  const lista = await publico("/api/eventos?limite=24");
  assert.deepEqual(resumo(lista), {
    primeiro: ["Antes", "Depois", "Foto"],
    segundo: ["Do segundo"],
    "sem-anexos": [],
  });
  assert.equal(lista.paginacao.total, 3);
  assert.doesNotMatch(JSON.stringify(lista), /Nota interna|arquivoChave|jaPublicado/);
  const central = await publico("/api/eventos?central=1");
  assert.deepEqual(resumo({ itens: central.proximosEventos }), resumo(lista));

  const completa = resumo(await painel("/api/eventos?todos=1&limite=24"));
  assert.deepEqual(completa.primeiro, ["Oculto", "Antes", "Depois", "Foto"]);
  assert.deepEqual(completa.segundo, ["Do segundo"]);
  assert.ok("rascunho" in completa && "arquivado" in completa);

  // retirar do ar vale na consulta seguinte
  sqlite.exec("UPDATE documentos_eventos SET publicado = 0 WHERE titulo = 'Antes'");
  sqlite.exec("UPDATE eventos_internos SET publicado = 0 WHERE slug = 'segundo'");
  assert.deepEqual(resumo(await publico("/api/eventos?limite=24")), {
    primeiro: ["Depois", "Foto"],
    "sem-anexos": [],
  });
});

test("cada campeonato da lista leva o próprio campeão, turmas e jogos públicos", async (t) => {
  const { sqlite, inserir, publico, painel } = await abrir(t);
  const criar = (slug, dados = {}) => {
    const id = inserir("campeonatos", {
      slug,
      nome: `Torneio ${slug}`,
      ano,
      modalidade: "Futsal",
      situacao: "em_andamento",
      publicado: 1,
      chave_publicada: 1,
      observacoes_internas: "Nota interna",
      ...dados,
    });
    const turma = (nome, posicao_inicial, extra = {}) =>
      inserir("participantes_campeonato", {
        campeonato_id: id,
        nome,
        nome_normalizado: nome,
        posicao_inicial,
        ...extra,
      });
    turma(`${slug} B`, 2);
    turma(`${slug} A`, 1, { nome_exibicao: `${slug} exibida` });
    turma(`${slug} fora`, 0, { ativo: 0 });
    const fase = (ordem, publicado) =>
      inserir("fases_campeonato", {
        campeonato_id: id,
        nome: `Fase ${ordem} ${slug}`,
        ordem,
        publicado,
      });
    const aberta = fase(1, 1);
    const oculta = fase(2, 0);
    const jogo = (fase_id, ordem, participante_a_nome, extra) =>
      inserir("partidas", {
        campeonato_id: id,
        fase_id,
        ordem,
        participante_a_nome,
        situacao: "agendada",
        publicado: 1,
        observacoes_internas: "Nota interna",
        ...extra,
      });
    jogo(aberta, 1, `${slug} sem data`, {});
    jogo(aberta, 2, `${slug} depois`, { data: `${ano}-06-02`, horario: "08:00" });
    jogo(aberta, 3, `${slug} próximo`, { data: `${ano}-06-01`, horario: "10:00" });
    jogo(aberta, 4, `${slug} rascunho`, { data: `${ano}-01-01`, publicado: 0 });
    jogo(oculta, 1, `${slug} fase oculta`, { data: `${ano}-01-01` });
    jogo(aberta, 5, `${slug} antigo`, { data: `${ano}-03-01`, situacao: "encerrada" });
    jogo(aberta, 6, `${slug} último`, {
      data: `${ano}-04-01`,
      situacao: "wo",
      placar_a: 91,
      placar_b: 92,
    });
    inserir("campeoes_campeonato", { campeonato_id: id, nome: `${slug} campeã` });
    return id;
  };
  criar("um");
  criar("dois");
  criar("fechado", { chave_publicada: 0 });
  criar("rascunho", { publicado: 0 });
  inserir("campeonatos", {
    slug: "vazio",
    nome: "Torneio vazio",
    ano,
    modalidade: "Xadrez",
    situacao: "em_andamento",
    publicado: 1,
    chave_publicada: 1,
  });

  const lista = await publico("/api/interclasses?limite=24");
  const itens = Object.fromEntries(lista.itens.map((item) => [item.slug, item]));
  assert.deepEqual(Object.keys(itens).sort(), ["dois", "fechado", "um", "vazio"]);
  for (const slug of ["um", "dois"]) {
    const { quantidadeEquipes, turmas, campeao, proximaPartida, ultimoResultado } = itens[slug];
    assert.equal(quantidadeEquipes, 2);
    assert.deepEqual(turmas, [`${slug} exibida`, `${slug} B`]);
    assert.equal(campeao.nome, `${slug} campeã`);
    assert.equal(proximaPartida.participanteANome, `${slug} próximo`);
    assert.equal(proximaPartida.campeonatoSlug, slug);
    assert.equal(proximaPartida.campeonatoNome, `Torneio ${slug}`);
    assert.equal(proximaPartida.faseNome, `Fase 1 ${slug}`);
    assert.equal(ultimoResultado.participanteANome, `${slug} último`);
    // o placar ainda não foi publicado
    assert.equal(ultimoResultado.placarA, null);
  }
  // com a chave fechada só a quantidade de turmas aparece
  assert.equal(itens.fechado.quantidadeEquipes, 2);
  assert.deepEqual(itens.fechado.turmas, []);
  assert.equal(itens.fechado.proximaPartida, null);
  assert.equal(itens.fechado.ultimoResultado, null);
  assert.deepEqual(
    [itens.vazio.quantidadeEquipes, itens.vazio.turmas, itens.vazio.campeao],
    [0, [], null],
  );
  assert.doesNotMatch(
    JSON.stringify(lista),
    /Nota interna|jaPublicado|rascunho|oculta|fechado (exibida|próximo|último)/,
  );
  for (const item of lista.itens)
    assert.deepEqual((await publico(`/api/interclasses/${item.slug}`)).item, item);
  const central = await publico("/api/eventos?central=1");
  assert.deepEqual(
    central.interclassesEmAndamento.map((item) => item.slug).sort(),
    ["dois", "fechado", "um", "vazio"],
  );
  assert.doesNotMatch(JSON.stringify(central), /Nota interna|rascunho|fase oculta|fechado próximo/);

  const completa = await painel("/api/interclasses?todos=1&limite=24");
  const doPainel = completa.itens.find((item) => item.slug === "fechado");
  assert.equal(doPainel.proximaPartida.participanteANome, "fechado rascunho");
  assert.equal(doPainel.ultimoResultado.placarA, 91);

  // fechar a chave ou retirar o campeonato vale na consulta seguinte
  sqlite.exec("UPDATE campeonatos SET chave_publicada = 0 WHERE slug = 'um'");
  sqlite.exec("UPDATE campeonatos SET publicado = 0 WHERE slug = 'dois'");
  const depois = await publico("/api/interclasses?limite=24");
  assert.equal(depois.itens.find((item) => item.slug === "um").proximaPartida, null);
  assert.equal(depois.paginacao.total, 3);
  assert.doesNotMatch(
    JSON.stringify((await publico("/api/eventos?central=1")).proximosJogos),
    /um |dois /,
  );
});

test("a quantidade de presentes continua certa e só aparece quando foi publicada", async (t) => {
  const { inserir, publico, painel } = await abrir(t);
  for (const [slug, total, publicada] of [
    ["mostra", 3, 1],
    ["esconde", 2, 0],
    ["vazia", 0, 1],
  ]) {
    const reuniao_id = inserir("reunioes", {
      slug,
      titulo: slug,
      tipo: "representantes",
      data: `${ano}-05-0${total + 1}`,
      publicado: 1,
      quantidade_participantes_publicada: publicada,
    });
    const presenca = (dados) =>
      inserir("presencas_reuniao", {
        reuniao_id,
        nome_snapshot: "Pessoa",
        situacao: "presente",
        ...dados,
      });
    for (let vez = 0; vez < total; vez += 1) presenca({ publicado: vez % 2 });
    presenca({ situacao: "ausente" });
    presenca({ ativo: 0 });
  }
  const quantidades = ({ itens }) =>
    itens.map((item) => [item.slug, item.quantidadeParticipantes]);
  assert.deepEqual(quantidades(await publico("/api/reunioes")), [
    ["mostra", 3],
    ["esconde", null],
    ["vazia", 0],
  ]);
  assert.deepEqual(quantidades(await painel("/api/reunioes?todos=1")), [
    ["mostra", 3],
    ["esconde", 2],
    ["vazia", 0],
  ]);
});

test("o início já chega com os três próximos eventos da central", async (t) => {
  const { sqlite, chamar, inserir, publico } = await abrir(t);
  const abrirInicio = async () => (await chamar("/", visitante())).text();
  const mostrados = (html) =>
    [...html.matchAll(/href="\/eventos\/internos\/([^"]+)" class="evento-inicial"/g)].map(
      ([, slug]) => slug,
    );
  assert.match(await abrirInicio(), /Nenhuma atividade publicada\./);
  for (const [slug, dados] of Object.entries({
    quarto: { data_inicial: `${ano}-09-01` },
    segundo: { data_inicial: `${ano}-07-01` },
    primeiro: { data_inicial: `${ano}-06-01`, local: "Pátio", horario_inicial: "10:00" },
    terceiro: { data_inicial: `${ano + 1}-01-10` },
    "sem-data": { data_inicial: "" },
    rascunho: { data_inicial: `${ano}-01-01`, publicado: 0 },
    retirado: { data_inicial: `${ano}-01-01`, ativo: 0 },
    arquivado: { data_inicial: `${ano}-01-01`, arquivado_em: `${ano}-01-01` },
    "ano-passado": { data_inicial: `${ano - 1}-12-01` },
    acontecendo: { data_inicial: `${ano}-01-01`, situacao: "em_andamento" },
  }))
    inserir("eventos_internos", {
      slug,
      titulo: `Evento ${slug}`,
      publicado: 1,
      observacoes_internas: "Nota interna",
      ...dados,
    });

  const html = await abrirInicio();
  assert.deepEqual(mostrados(html), ["primeiro", "segundo", "quarto"]);
  const central = await publico("/api/eventos?central=1");
  assert.deepEqual(
    mostrados(html),
    central.proximosEventos.slice(0, 3).map((item) => item.slug),
  );
  assert.match(html, /10:00 · Pátio/);
  assert.doesNotMatch(
    html,
    /Nota interna|Evento (rascunho|retirado|arquivado)|Carregando próximos/,
  );

  sqlite.exec("UPDATE eventos_internos SET publicado = 0 WHERE slug = 'primeiro'");
  assert.deepEqual(mostrados(await abrirInicio()), ["segundo", "quarto", "terceiro"]);
});

test("o detalhe do interclasse chega pronto e sem o que está oculto", async (t) => {
  const { sqlite, chamar, inserir } = await abrir(t);
  const campeonato_id = inserir("campeonatos", {
    slug: "torneio",
    nome: "Torneio pronto",
    ano,
    modalidade: "Futsal",
    descricao: "Descrição do torneio",
    publicado: 1,
    chave_publicada: 1,
    observacoes_internas: "Nota interna",
  });
  const fase_id = inserir("fases_campeonato", {
    campeonato_id,
    nome: "Fase aberta",
    ordem: 1,
    publicado: 1,
  });
  for (const [ordem, publicado] of [
    [1, 1],
    [2, 0],
  ])
    inserir("partidas", {
      campeonato_id,
      fase_id,
      ordem,
      participante_a_nome: publicado ? "Turma aberta" : "Turma reservada",
      publicado,
    });
  const abrirDetalhe = async (esperado = 200) =>
    (await chamar("/eventos/interclasses/torneio", { ...visitante(), esperado })).text();
  const html = await abrirDetalhe();
  assert.match(html, /<p class="ic-descricao">Descrição do torneio<\/p>/);
  assert.match(html, /Turma aberta/);
  assert.doesNotMatch(html, /Nota interna|Turma reservada|Carregando o campeonato/);

  sqlite.exec("UPDATE campeonatos SET chave_publicada = 0");
  assert.doesNotMatch(await abrirDetalhe(), /Turma aberta/);
  sqlite.exec("UPDATE campeonatos SET publicado = 0");
  assert.doesNotMatch(await abrirDetalhe(404), /Descrição do torneio/);
});

test("a consulta única dos cargos devolve as mesmas permissões", async (t) => {
  const { sqlite, painel } = await abrir(t);
  const [salvo, quebrado, trocado] = cargosPainel.filter(
    (cargo) => !cargosProtegidos.includes(cargo.chave),
  );
  const gravar = sqlite.prepare(
    "INSERT INTO permissoes_cargos (cargo, editar_json, consultar_json) VALUES (?, ?, ?)",
  );
  gravar.run(salvo.chave, '["noticias"]', '["eventos"]');
  // o banco já não aceita este texto e só uma linha antiga pode ter ficado assim
  const { sql } = sqlite
    .prepare("SELECT sql FROM sqlite_master WHERE name = 'permissoes_cargos_json_insert'")
    .get();
  sqlite.exec("DROP TRIGGER permissoes_cargos_json_insert");
  gravar.run(quebrado.chave, "não é json", "[]");
  sqlite.exec(sql);
  gravar.run(trocado.chave, "{}", "[]");
  gravar.run(cargosProtegidos[0], "[]", "[]");
  gravar.run("cargo-que-saiu", '["geral"]', "[]");
  const { itens } = await painel("/api/cargos");
  assert.deepEqual(
    itens.map((item) => item.chave),
    cargosPainel.map((cargo) => cargo.chave),
  );
  const acesso = (chave) => {
    const { editar, consultar, personalizado } = itens.find((item) => item.chave === chave);
    return { editar, consultar, personalizado };
  };
  assert.deepEqual(acesso(salvo.chave), {
    editar: ["noticias"],
    consultar: ["eventos"],
    personalizado: true,
  });
  // uma permissão ilegível não libera nada
  for (const { chave } of [quebrado, trocado])
    assert.deepEqual(acesso(chave), { editar: [], consultar: [], personalizado: true });
  const mudados = [salvo, quebrado, trocado];
  for (const cargo of cargosPainel.filter((item) => !mudados.includes(item)))
    assert.deepEqual(acesso(cargo.chave), {
      editar: cargo.editar,
      consultar: cargo.consultar,
      personalizado: cargo.chave === cargosProtegidos[0],
    });
});
