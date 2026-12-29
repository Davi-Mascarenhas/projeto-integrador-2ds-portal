import assert from "node:assert/strict";
import { readFile, readdir, stat } from "node:fs/promises";
import "../scripts/registrar-typescript-testes.mjs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { migrar } from "./apoio/portal-memoria.mjs";
import { comRelogio } from "./apoio/relogio.mjs";
import { ambienteDaRequisicao } from "../worker/ambiente.ts";
import { garantirBanco } from "../db/inicializar.ts";
import { CHAVE_CARGA_MAPA_2026 } from "../db/dados-mapa-2026.ts";

// guarda a pasta principal do projeto
const raiz = process.cwd();
const tabelasMapa = ["categorias_mapa", "locais_colegio", "turmas_atividades", "ensalamentos"];

// verifica a limpeza dos textos usados na busca
test("normaliza variações de turma, sala, acentos e espaços", async () => {
  // carrega as funções de normalização
  const { normalizarNumeroSala, normalizarSlug, normalizarTextoBusca } =
    await importarNormalizacao();

  // compara as diferentes formas da mesma turma
  for (const forma of ["3º J", "3° J", "3 J", "3J", "terceiro J"]) {
    assert.equal(normalizarTextoBusca(forma), "3j", `${forma} deve encontrar 3J`);
  }

  assert.equal(normalizarNumeroSala("214"), "214");
  assert.equal(normalizarNumeroSala("Sala 214"), "214");
  assert.equal(normalizarNumeroSala("  sala    214  "), "214");
  assert.equal(
    normalizarTextoBusca("  Laboratório   de   Informática  "),
    normalizarTextoBusca("laboratorio de informatica"),
  );
  assert.equal(normalizarTextoBusca("Coordenação do CELEM"), "coordenacaodocelem");
  assert.equal(normalizarSlug("Aula regular"), "aula_regular");
  assert.equal(normalizarSlug("aula_regular"), "aula_regular");
});

// verifica as alas aceitas pelo cadastro
test("restringe a ala dos locais às três opções administráveis", async () => {
  // carrega a validação dos locais
  const { validarLocalMapa } = await importarValidacao("alas-permitidas");
  const localBase = { nome: "Local de teste", tipo: "outro", ativo: true, publicado: true };

  // aceita as três alas oferecidas pelo painel
  for (const ala of ["Par", "Ímpar", "Fora do prédio"]) {
    assert.equal(validarLocalMapa({ ...localBase, ala }).ala, ala);
  }
  assert.equal(validarLocalMapa({ ...localBase, ala: "Impar" }).ala, "Ímpar");
  assert.equal(validarLocalMapa({ ...localBase, ala: "fora do predio" }).ala, "Fora do prédio");
  assert.equal(validarLocalMapa({ ...localBase, ala: "", publicado: false }).ala, "");

  // rejeita um local publicado sem ala
  assert.throws(
    () => validarLocalMapa({ ...localBase, ala: "" }),
    /ala/i,
    "um local publicado deve possuir uma das três alas",
  );

  // rejeita uma ala fora da lista
  assert.throws(
    () => validarLocalMapa({ ...localBase, ala: "Ala de teste" }),
    /ala/i,
    "a API não deve aceitar uma ala fora das opções do painel",
  );
});

// verifica as quantidades da carga do mapa
test("mantém as quantidades verificadas da carga do PDF de 2026", async () => {
  // carrega os dados usados na contagem
  const dados = await importarDadosMapa("quantidades");

  assert.equal(dados.locaisMapa2026.length, 67);
  assert.equal(dados.turmasMapa2026.length, 100);
  assert.equal(dados.ensalamentosMapa2026.length, 112);

  // conta os ensalamentos por turno
  const porTurno = contarPor(dados.ensalamentosMapa2026, (item) => item.turno);
  assert.deepEqual(porTurno, { manha: 45, tarde: 45, noite: 22 });
});

// verifica a classificação das atividades
test("classifica as turmas do PDF como aula regular e preserva somente Reforço em Outro", async () => {
  // carrega os dados usados na classificação
  const dados = await importarDadosMapa("classificacao-atualizada");

  assert.deepEqual(
    contarPor(dados.turmasMapa2026, (item) => item.tipo),
    {
      outro: 2,
      aula_regular: 95,
      idiomas: 3,
    },
  );
  assert.deepEqual(
    contarPor(dados.ensalamentosMapa2026, (item) => item.tipo),
    {
      outro: 4,
      aula_regular: 96,
      idiomas: 12,
    },
  );

  // encontra os nomes classificados como outro
  const nomesEmOutro = [
    ...new Set(
      dados.turmasMapa2026.filter((item) => item.tipo === "outro").map((item) => item.nome),
    ),
  ];
  assert.deepEqual(nomesEmOutro, ["Reforço"]);

  // confere a categoria de cada turma
  for (const turma of dados.turmasMapa2026) {
    if (turma.nome === "CELEM") {
      assert.equal(turma.tipo, "idiomas");
    } else if (turma.nome === "Reforço") {
      assert.equal(turma.tipo, "outro");
    } else {
      assert.equal(turma.tipo, "aula_regular", `${turma.nome} deve aparecer em Aula regular`);
    }
  }

  // confere turmas que precisam ser aulas regulares
  for (const nome of ["2PD", "3DS", "2TT", "4TE", "1SB", "CURCEP", "PAV"]) {
    assert.ok(
      dados.turmasMapa2026.some((item) => item.nome === nome && item.tipo === "aula_regular"),
      `${nome} deve estar disponível em Aula regular`,
    );
  }

  // confere a categoria de cada ligação
  const tiposPorTurma = new Map(
    dados.turmasMapa2026.map((item) => [item.chaveImportacao, item.tipo]),
  );
  for (const ensalamento of dados.ensalamentosMapa2026) {
    assert.equal(ensalamento.tipo, tiposPorTurma.get(ensalamento.chaveTurma));
  }
});

// verifica as chaves e as ligações da carga
test("usa chaves únicas, determinísticas e relacionamentos válidos no seed", async () => {
  // cria duas cargas independentes para comparação
  const primeiraCarga = await importarDadosMapa("idempotencia-a");
  const segundaCarga = await importarDadosMapa("idempotencia-b");

  // verifica as chaves de cada grupo
  for (const [nome, itens] of [
    ["locais", primeiraCarga.locaisMapa2026],
    ["turmas", primeiraCarga.turmasMapa2026],
    ["ensalamentos", primeiraCarga.ensalamentosMapa2026],
  ]) {
    const chaves = itens.map((item) => item.chaveImportacao);
    assert.equal(new Set(chaves).size, chaves.length, `as chaves de ${nome} devem ser únicas`);
    assert.ok(chaves.every(Boolean), `todos os registros de ${nome} devem possuir chave`);
  }

  assert.deepEqual(
    extrairChaves(primeiraCarga),
    extrairChaves(segundaCarga),
    "reexecutar a carga deve produzir as mesmas chaves",
  );
  assert.match(primeiraCarga.CHAVE_CARGA_MAPA_2026, /^mapa-colegio-pdf-2026-fe7c105a-v\d+$/);

  // confirma que todas as ligações apontam para itens reais
  const chavesLocais = new Set(primeiraCarga.locaisMapa2026.map((item) => item.chaveImportacao));
  const chavesTurmas = new Set(primeiraCarga.turmasMapa2026.map((item) => item.chaveImportacao));
  for (const ensalamento of primeiraCarga.ensalamentosMapa2026) {
    assert.ok(chavesLocais.has(ensalamento.chaveLocal), `${ensalamento.chaveLocal} deve existir`);
    assert.ok(chavesTurmas.has(ensalamento.chaveTurma), `${ensalamento.chaveTurma} deve existir`);
  }

  // confirma a sala conhecida da turma 3j
  const turma3J = primeiraCarga.turmasMapa2026.find(
    (item) => item.nome === "3J" && item.turno === "manha",
  );
  assert.ok(turma3J, "3J da manhã deve existir");
  const uso3J = primeiraCarga.ensalamentosMapa2026.find(
    (item) => item.chaveTurma === turma3J.chaveImportacao,
  );
  assert.equal(uso3J?.chaveLocal, "pdf2026:local:216");
});

// interrompe cada chamada ao banco para conferir se a visita seguinte termina a carga
test("a visita seguinte conclui a carga depois de uma falha em qualquer chamada", async () => {
  const semFalha = await criarBancoMigrado();
  let total = 0;
  await abrirPortal(semFalha, () => void total++);
  semFalha.close();
  assert.ok(total > 10);

  const presas = [];
  for (let falha = 1; falha <= total; falha++) {
    const sqlite = await criarBancoMigrado();
    let chamada = 0;
    await assert.rejects(
      abrirPortal(sqlite, () => {
        if (++chamada === falha) throw new Error("falha simulada");
      }),
      /falha simulada/,
    );
    try {
      await abrirPortal(sqlite);
      conferirCargaCompleta(sqlite);
    } catch (erro) {
      presas.push(`chamada ${falha}: ${erro.message}`);
    }
    sqlite.close();
  }
  assert.deepEqual(presas, []);
});

test("duas primeiras visitas ao mesmo tempo fazem uma única carga", async () => {
  const sqlite = await criarBancoMigrado();
  const revezar = () => new Promise((continuar) => setImmediate(continuar));
  await Promise.all([abrirPortal(sqlite, revezar), abrirPortal(sqlite, revezar)]);
  conferirCargaCompleta(sqlite);
  sqlite.close();
});

// a visita lenta para em cada chamada enquanto a outra termina e a gestão já exclui itens
test("uma primeira visita atrasada não recria o que foi excluído", async () => {
  const semPausa = await criarBancoMigrado();
  let total = 0;
  await abrirPortal(semPausa, () => void total++);
  semPausa.close();

  const problemas = [];
  for (let pausa = 1; pausa <= total; pausa++) {
    const sqlite = await criarBancoMigrado();
    let chamada = 0;
    let antes;
    try {
      await abrirPortal(sqlite, async () => {
        if (++chamada !== pausa) return;
        await abrirPortal(sqlite);
        editarMapa(sqlite);
        antes = retratoDoMapa(sqlite);
      });
      assert.deepEqual(retratoDoMapa(sqlite), antes);
    } catch (erro) {
      problemas.push(`chamada ${pausa}: ${erro.message.split("\n")[0]}`);
    }
    sqlite.close();
  }
  assert.deepEqual(problemas, []);
});

// repete o que as versões anteriores deixavam quando a primeira instalação parava no meio
test("uma primeira instalação interrompida em qualquer etapa termina sozinha", async () => {
  const modelo = await criarBancoCarregado();
  const [categorias, locais, turmas, vinculos] = retratoDoMapa(modelo);
  modelo.close();
  for (const etapa of [
    [categorias],
    [categorias, locais],
    [categorias, locais, turmas],
    [categorias, locais, turmas, vinculos.slice(0, 50)],
    [categorias, locais, turmas, vinculos.slice(-50)],
    [categorias, locais, turmas, vinculos],
  ]) {
    const sqlite = await criarBancoMigrado();
    copiarMapa(sqlite, etapa);
    await abrirPortal(sqlite);
    conferirCargaCompleta(sqlite);
    // o que já estava gravado continua igual
    const depois = retratoDoMapa(sqlite);
    etapa.forEach((itens, indice) => {
      const ids = new Set(itens.map((item) => item.id));
      assert.deepEqual(
        depois[indice].filter((item) => ids.has(item.id)),
        itens,
      );
    });
    sqlite.close();
  }
});

test("vínculos antigos já excluídos não impedem a primeira carga", async () => {
  const sqlite = await criarBancoMigrado();
  sqlite.exec(`
    INSERT INTO locais_colegio (nome, numero) VALUES ('Sala X', '999');
    INSERT INTO turmas_atividades (nome, nome_normalizado, turno, tipo) VALUES ('Turma X', 'turmax', 'manha', 'aula_regular');
    INSERT INTO ensalamentos (id, turma_atividade_id, local_id, turno, tipo) VALUES (112, 1, 1, 'manha', 'aula_regular');
    DELETE FROM ensalamentos;
  `);
  await abrirPortal(sqlite);
  const [, locais, turmas, vinculos] = retratoDoMapa(sqlite);
  assert.deepEqual([locais.length, turmas.length, vinculos.length], [68, 101, 112]);
  assert.ok(marcadores(sqlite).includes(CHAVE_CARGA_MAPA_2026));
  sqlite.close();
});

test("um portal antigo com conteúdos e sem mapa recebe a carga inteira", async () => {
  const sqlite = await criarBancoMigrado();
  sqlite.exec("INSERT INTO conteudos (tipo, titulo, dados_json) VALUES ('noticias', 'Antiga', '{}')");
  await abrirPortal(sqlite);
  const [, locais, turmas, vinculos] = retratoDoMapa(sqlite);
  assert.deepEqual([locais.length, turmas.length, vinculos.length], [67, 100, 112]);
  assert.ok(marcadores(sqlite).includes(CHAVE_CARGA_MAPA_2026));
  sqlite.close();
});

test("a primeira carga com quantidade errada para com erro claro e não grava nada", async () => {
  const sqlite = await criarBancoMigrado();
  sqlite.exec("INSERT INTO locais_colegio (chave_importacao) VALUES ('pdf2026:local:sobra')");
  const antes = retratoDoMapa(sqlite);
  for (let visita = 0; visita < 2; visita++) {
    await assert.rejects(abrirPortal(sqlite), /carga verificada do mapa de 2026/);
    assert.deepEqual(retratoDoMapa(sqlite), antes);
    assert.deepEqual(marcadores(sqlite), []);
  }
  sqlite.close();
});

test("um banco vazio aberto em 2027 termina a carga e arquiva o ano anterior", async () => {
  const sqlite = await criarBancoMigrado();
  await abrirPortal(sqlite, undefined, "2027-01-02T12:00:00-03:00");
  conferirCargaCompleta(sqlite);
  const [, , turmas, vinculos] = retratoDoMapa(sqlite);
  assert.ok([...turmas, ...vinculos].every((item) => !item.ativo && !item.publicado));
  sqlite.close();
});

test("um item excluído depois da carga não volta", async () => {
  const sqlite = await criarBancoMigrado();
  await abrirPortal(sqlite);
  editarMapa(sqlite);
  const antes = retratoDoMapa(sqlite);
  // uma nova versão do portal repete a preparação
  sqlite.exec("DELETE FROM cargas_iniciais WHERE chave LIKE 'portal-%'");
  await abrirPortal(sqlite);
  assert.deepEqual(retratoDoMapa(sqlite), antes);
  sqlite.close();
});

// uma cópia restaurada pode perder os marcadores e o contador de vínculos
test("um banco em uso que perdeu o marcador abre como está e recebe o marcador", async () => {
  const edicoes = {
    "itens editados e excluídos": editarMapa,
    "todos os vínculos excluídos": (sqlite) => sqlite.exec("DELETE FROM ensalamentos"),
    "só os 50 últimos vínculos": (sqlite) => sqlite.exec("DELETE FROM ensalamentos WHERE id <= 62"),
    "último vínculo e um local excluídos": (sqlite) => {
      editarMapa(sqlite);
      sqlite.exec("DELETE FROM ensalamentos WHERE id = 112");
    },
    // a turma ocupa a sala de um vínculo excluído
    "sala reaproveitada": (sqlite) =>
      sqlite.exec(`
        CREATE TEMP TABLE sala AS SELECT local_id, turno FROM ensalamentos WHERE id = 108;
        DELETE FROM ensalamentos WHERE id >= 108;
        UPDATE ensalamentos SET local_id = (SELECT local_id FROM sala), turno = (SELECT turno FROM sala),
          atualizado_em = '2026-08-11 10:00:00' WHERE id = 107;
      `),
  };
  for (const [nome, editar] of Object.entries(edicoes)) {
    const original = await criarBancoCarregado();
    editar(original);
    const antes = retratoDoMapa(original);
    const conteudos = original.prepare("SELECT * FROM conteudos ORDER BY id").all();
    original.close();

    const sqlite = await criarBancoMigrado();
    copiarMapa(sqlite, antes);
    inserirItens(sqlite, "conteudos", conteudos);
    await abrirPortal(sqlite);
    assert.deepEqual(retratoDoMapa(sqlite), antes, nome);
    assert.ok(marcadores(sqlite).includes(CHAVE_CARGA_MAPA_2026), nome);

    // uma nova versão do portal também deixa tudo como está
    sqlite.exec("DELETE FROM cargas_iniciais WHERE chave LIKE 'portal-%'");
    await abrirPortal(sqlite);
    assert.deepEqual(retratoDoMapa(sqlite), antes, nome);
    sqlite.close();
  }
});

test("a correção dos tipos antigos respeita o que o painel já editou", async () => {
  const sqlite = await criarBancoCarregado();
  sqlite.exec(`DELETE FROM cargas_iniciais;
    UPDATE turmas_atividades SET tipo = 'outro' WHERE nome IN ('2PD', '3DS');
    UPDATE turmas_atividades SET atualizado_em = '2026-08-11 10:00:00' WHERE nome = '2PD'`);
  await abrirPortal(sqlite);
  const tipo = sqlite.prepare("SELECT DISTINCT tipo FROM turmas_atividades WHERE nome = ?");
  assert.deepEqual(tipo.all("3DS").map((item) => item.tipo), ["aula_regular"]);
  assert.deepEqual(tipo.all("2PD").map((item) => item.tipo), ["outro"]);
  sqlite.close();
});

// verifica a página e os itens de navegação do mapa
test("possui página pública, Notícias e menu Mais acessível", async () => {
  // lê os arquivos usados pela página e pelo menu
  const [pagina, menu, estilos] = await Promise.all([
    readFile(path.join(raiz, "app/mapa-do-colegio/page.tsx"), "utf8"),
    readFile(path.join(raiz, "app/componentes/EstruturaPortal.tsx"), "utf8"),
    readFile(path.join(raiz, "app/estilos/base.css"), "utf8"),
  ]);

  assert.match(pagina, /title:\s*["']Mapa do Colégio \| GECEP["']/);
  assert.match(pagina, /MapaColegioInterativo/);
  assert.match(menu, /nome:\s*["']Notícias["']\s*,\s*destino:\s*["']\/noticias["']/);
  assert.match(menu, /nome:\s*["']Mais["']/);
  assert.match(menu, /nome:\s*["']Mapa do Colégio["'][\s\S]*destino:\s*["']\/mapa-do-colegio["']/);
  assert.match(menu, /aria-expanded=/);
  assert.match(menu, /aria-controls=/);
  assert.match(menu, /onFocus=/);
  assert.match(
    estilos,
    /\.item-menu-tem-submenu\s*\{[^}]*display:\s*grid[^}]*grid-template-columns:/s,
  );
  assert.match(estilos, /\.botao-submenu\s*\{[^}]*position:\s*static/s);
  assert.doesNotMatch(estilos, /\.submenu-aberto\s*>\s*\.botao-submenu\s+span\s*\{[^}]*rotate/s);
});

// verifica a exibição dos detalhes opcionais
test("não renderiza os detalhes opcionais quando eles estão vazios", async () => {
  // carrega a renderização e a interface do mapa
  const [{ renderToStaticMarkup }, interfaceMapa] = await Promise.all([
    import("react-dom/server"),
    importarInterfaceMapa("detalhes-opcionais"),
  ]);
  const dados = dadosMapaParaInterface();
  const turma = dados.turmas[0];
  const local = dados.locais[0];
  const ensalamento = dados.ensalamentos[0];

  // monta um cartão de turma sem detalhes
  const htmlTurmaVazia = renderToStaticMarkup(
    interfaceMapa.CartaoResultadoTurma({
      resultado: { turma, local, ensalamento },
      categorias: dados.categorias,
    }),
  );
  // confirma que rótulos vazios não aparecem
  for (const rotulo of [
    "Como chegar",
    "Descrição da turma ou atividade",
    "Descrição do local",
    "Observações",
    "Acessibilidade do local",
    "Funcionamento",
    "Início da validade",
    "Fim da validade",
  ]) {
    assert.ok(!htmlTurmaVazia.includes(rotulo), `${rotulo} não deve aparecer sem conteúdo`);
  }

  // monta um cartão de local sem detalhes
  const htmlLocalVazio = renderToStaticMarkup(
    interfaceMapa.CartaoResultadoLocal({
      resultado: { local, usos: [{ turma, ensalamento }] },
      categorias: dados.categorias,
    }),
  );
  for (const rotulo of [
    "Descrição",
    "Como chegar",
    "Observações do local",
    "Acessibilidade",
    "Funcionamento",
  ]) {
    assert.ok(
      !htmlLocalVazio.includes(rotulo),
      `${rotulo} do local não deve aparecer sem conteúdo`,
    );
  }

  // preenche os detalhes da turma
  const turmaPreenchida = {
    ...turma,
    descricao: "Descrição confirmada da atividade.",
    observacoes: "Observação da atividade.",
    inicioValidade: "2026-01-01",
    fimValidade: "2026-12-31",
  };
  // preenche os detalhes do local
  const localPreenchido = {
    ...local,
    imagemUrl: "/api/arquivos/foto-do-local.webp",
    descricao: "Descrição confirmada do local.",
    instrucoes: "Instruções confirmadas.",
    observacoes: "Observação do local.",
    acessibilidade: "Informação de acessibilidade.",
    horario: "Informação de funcionamento.",
  };
  // preenche os detalhes da ligação
  const ensalamentoPreenchido = { ...ensalamento, observacoes: "Observação do ensalamento." };
  // monta o cartão com todos os detalhes
  const htmlPreenchido = renderToStaticMarkup(
    interfaceMapa.CartaoResultadoTurma({
      resultado: {
        turma: turmaPreenchida,
        local: localPreenchido,
        ensalamento: ensalamentoPreenchido,
      },
      categorias: dados.categorias,
    }),
  );
  // confirma a presença de cada detalhe
  assert.match(htmlPreenchido, /src="\/api\/arquivos\/foto-do-local\.webp"/);
  assert.match(htmlPreenchido, /loading="lazy"/);
  for (const texto of [
    "Descrição confirmada da atividade.",
    "Descrição confirmada do local.",
    "Instruções confirmadas.",
    "Observação da atividade.",
    "Observação do ensalamento.",
    "Observação do local.",
    "Informação de acessibilidade.",
    "Informação de funcionamento.",
    "01/01/2026",
    "31/12/2026",
  ]) {
    assert.ok(htmlPreenchido.includes(texto), `${texto} deve aparecer quando cadastrado`);
  }
});

// verifica a pesquisa por atividades especiais
test("inclui locais especiais e Reforço na primeira pesquisa em Outro", async () => {
  // prepara os dados e os módulos da busca
  const dados = dadosMapaParaInterface();
  const [{ renderToStaticMarkup }, interfaceMapa, buscaPublica, carga] = await Promise.all([
    import("react-dom/server"),
    importarInterfaceMapa("locais-na-primeira-pesquisa"),
    importarTypeScript("app/mapa/busca-publica.ts", "buscas-especiais"),
    importarDadosMapa("locais-especiais-reais"),
  ]);
  // separa os locais que também funcionam como atividades
  const locaisEspeciaisReais = carga.locaisMapa2026.filter(
    buscaPublica.localPesquisavelComoAtividade,
  );
  assert.equal(locaisEspeciaisReais.length, 18);

  // confere locais especiais conhecidos
  for (const [termo, nomeEsperado] of [
    ["laboratórios", "Laboratório de Informática"],
    ["dancep", "DANCEP"],
    ["coro", "Sala do Coro"],
    ["SRM-DI", "SRM - DI / AHSD"],
  ]) {
    assert.ok(
      buscaPublica
        .buscarLocaisEspeciaisComoAtividade(carga.locaisMapa2026, termo)
        .some((local) => local.nome === nomeEsperado),
      `${termo} deve encontrar ${nomeEsperado}`,
    );
  }
  assert.ok(
    !buscaPublica.localPesquisavelComoAtividade(dados.locais[0]),
    "Sala 114 não é atividade especial",
  );

  // simula os filtros da primeira pesquisa
  globalThis.__estadosMapaColegioTeste = ["manha", "outro", "", "incompleto", []];
  try {
    const html = renderToStaticMarkup(interfaceMapa.BuscaTurma({ dados }));
    for (const opcao of [
      "Reforço",
      "Laboratório de Informática",
      "DANCEP",
      "Sala do Coro",
      "SRM - DI / AHSD",
    ]) {
      assert.ok(
        html.includes(opcao),
        `${opcao} deve estar disponível em Outro na primeira pesquisa`,
      );
    }
  } finally {
    // remove os dados usados pela simulação
    delete globalThis.__estadosMapaColegioTeste;
  }
});

// verifica a administração e a estrutura do mapa
test("possui painel protegido, APIs com publicação e migração do mapa", async () => {
  // lê a página, o painel, a api e as migrações
  const [paginaPainel, painel, painelMapa, tiposMapa, fontesApi, bancoMapa, migracoes] =
    await Promise.all([
      readFile(path.join(raiz, "app/painel/page.tsx"), "utf8"),
      readFile(path.join(raiz, "app/componentes/PainelAdministrativo.tsx"), "utf8"),
      readFile(path.join(raiz, "app/componentes/PainelMapaColegio.tsx"), "utf8"),
      readFile(path.join(raiz, "app/mapa/tipos.ts"), "utf8"),
      lerFontesRecursivamente(path.join(raiz, "app/api/mapa")),
      readFile(path.join(raiz, "app/mapa/banco.ts"), "utf8"),
      lerMigracoes(),
    ]);
  // junta os pontos que consultam o mapa
  const fontesMapa = `${fontesApi}\n${bancoMapa}`;

  // confere a proteção e os controles do painel
  assert.match(paginaPainel, /exigirUsuarioPainel\(["']\/painel["']\)/);
  assert.match(painel, /Mapa e ensalamento/);
  assert.match(painelMapa, /CampoSelecao\s+chave=["']ala["']/);
  assert.match(painelMapa, /opcoes=\{alas\}/);
  for (const ala of ["Par", "Ímpar", "Fora do prédio"]) assert.ok(tiposMapa.includes(ala));

  // confere as proteções e os filtros da api
  assert.match(fontesApi, /export async function GET/);
  assert.match(fontesApi, /export async function (?:POST|PUT|DELETE)/);
  assert.match(fontesApi, /exigirAdministradorApi/);
  assert.match(fontesApi, /origemValida/);
  assert.match(fontesMapa, /publicado\s*=\s*1/);
  assert.match(fontesMapa, /ativo\s*=\s*1/);

  // confere as tabelas necessárias
  for (const tabela of ["categorias_mapa", "locais_colegio", "turmas_atividades", "ensalamentos"]) {
    assert.match(
      migracoes,
      new RegExp(`CREATE TABLE (?:IF NOT EXISTS )?[\\\"\`]${tabela}[\\\"\`]`),
    );
  }
  assert.match(migracoes, /CREATE UNIQUE INDEX[^;]+chave_importacao/is);
});

// cria um banco vazio com todas as migrações da hospedagem
async function criarBancoMigrado() {
  const sqlite = new DatabaseSync(":memory:");
  await migrar(sqlite);
  return sqlite;
}

async function criarBancoCarregado() {
  const sqlite = await criarBancoMigrado();
  await abrirPortal(sqlite);
  return sqlite;
}

function inserirItens(sqlite, tabela, itens) {
  for (const item of itens) {
    const colunas = Object.keys(item);
    sqlite
      .prepare(`INSERT INTO ${tabela} (${colunas}) VALUES (${colunas.map(() => "?")})`)
      .run(...Object.values(item));
  }
}

// leva só os dados do mapa sem os marcadores
function copiarMapa(sqlite, grupos) {
  grupos.forEach((itens, indice) => inserirItens(sqlite, tabelasMapa[indice], itens));
}

// abre o portal como uma nova instância e avisa depois de cada chamada ao banco
function abrirPortal(
  sqlite,
  aposChamada = () => {},
  instante = "2026-08-10T12:00:00-03:00",
) {
  const concluir = async (resultado) => {
    await aposChamada();
    return resultado;
  };
  const preparar = (sql, valores = []) => ({
    bind: (...recebidos) => preparar(sql, recebidos),
    executar: () => ({ results: sqlite.prepare(sql).all(...valores), success: true }),
    first: async () => concluir(sqlite.prepare(sql).get(...valores) ?? null),
    async all() {
      return concluir(this.executar());
    },
    async run() {
      return concluir(this.executar());
    },
  });
  const banco = {
    prepare: preparar,
    async batch(comandos) {
      let resultados;
      sqlite.exec("BEGIN");
      try {
        resultados = comandos.map((comando) => comando.executar());
        sqlite.exec("COMMIT");
      } catch (erro) {
        sqlite.exec("ROLLBACK");
        throw erro;
      }
      return concluir(resultados);
    },
  };
  // mantém o ano da carga para a regra de ocupação continuar valendo
  return comRelogio(instante, () =>
    ambienteDaRequisicao.run({ DB: banco, AMBIENTE: "producao" }, () => garantirBanco()),
  );
}

// repete no banco o que o painel faz ao editar e excluir itens do mapa
function editarMapa(sqlite) {
  sqlite.exec(`
    DELETE FROM ensalamentos WHERE chave_importacao IN (
      SELECT chave_importacao FROM ensalamentos WHERE local_id = (
        SELECT id FROM locais_colegio WHERE chave_importacao = 'pdf2026:local:216'));
    DELETE FROM locais_colegio WHERE chave_importacao = 'pdf2026:local:216';
    UPDATE turmas_atividades SET tipo = 'outro', atualizado_em = '2026-08-11 10:00:00' WHERE nome = '2PD';
    UPDATE ensalamentos SET tipo = 'outro', atualizado_em = '2026-08-11 10:00:00'
      WHERE turma_atividade_id IN (SELECT id FROM turmas_atividades WHERE nome = '2PD');
    DELETE FROM categorias_mapa WHERE id = (SELECT max(id) FROM categorias_mapa);
  `);
}

function retratoDoMapa(sqlite) {
  return tabelasMapa.map((tabela) =>
    sqlite.prepare(`SELECT * FROM ${tabela} ORDER BY id`).all(),
  );
}

function marcadores(sqlite) {
  return sqlite
    .prepare("SELECT chave FROM cargas_iniciais ORDER BY chave")
    .all()
    .map(({ chave }) => chave);
}

// confere as quantidades, as ligações e os cinco marcadores
function conferirCargaCompleta(sqlite) {
  const [, locais, turmas, ensalamentos] = retratoDoMapa(sqlite);
  assert.deepEqual([locais.length, turmas.length, ensalamentos.length], [67, 100, 112]);
  assert.equal(new Set(ensalamentos.map((item) => item.chave_importacao)).size, 112);
  assert.ok(ensalamentos.every((item) => item.local_id));
  const chaves = marcadores(sqlite);
  assert.equal(chaves.length, 5);
  for (const chave of [CHAVE_CARGA_MAPA_2026, "conteudos-iniciais-v1", "canais-contato-v1", "virada-diaria"])
    assert.ok(chaves.includes(chave), `falta o marcador ${chave}`);
  assert.ok(chaves.some((chave) => chave.startsWith("portal-")));
}

// carrega as funções de limpeza de texto
async function importarNormalizacao(sufixo = "normalizacao") {
  return importarTypeScript("app/mapa/normalizacao.ts", sufixo);
}

// carrega os dados iniciais do mapa
async function importarDadosMapa(sufixo) {
  return importarTypeScript("db/dados-mapa-2026.ts", sufixo);
}

// prepara e carrega a validação do mapa
async function importarValidacao(sufixo) {
  // monta os caminhos dos módulos usados
  const caminho = path.join(raiz, "app/mapa/validacao.ts");
  const normalizacao = pathToFileURL(path.join(raiz, "app/mapa/normalizacao.ts")).href;
  // troca os imports locais por endereços completos
  const fonte = (await readFile(caminho, "utf8"))
    .replace('from "./normalizacao"', `from "${normalizacao}"`)
    .replace(
      'from "../conteudo/periodos"',
      `from "${pathToFileURL(path.join(raiz, "app/conteudo/periodos.ts")).href}"`,
    )
    .replace('from "./tipos"', `from "${pathToFileURL(path.join(raiz, "app/mapa/tipos.ts")).href}"`)
    .replace(
      'from "./dias-de-aula"',
      `from "${pathToFileURL(path.join(raiz, "app/mapa/dias-de-aula.ts")).href}"`,
    );
  const moduloTypeScript = await import("typescript");
  // aceita as duas formas de exportação do compilador
  const typescript = moduloTypeScript.default ?? moduloTypeScript;
  // transforma o código tipado em código comum
  const compilado = typescript.transpileModule(fonte, {
    compilerOptions: {
      module: typescript.ModuleKind.ESNext,
      target: typescript.ScriptTarget.ES2022,
    },
  }).outputText;
  // cria um endereço único para o módulo
  const url = `data:text/javascript,${encodeURIComponent(compilado)}#${encodeURIComponent(sufixo)}`;
  return import(url);
}

// prepara e carrega os cartões do mapa
async function importarInterfaceMapa(sufixo) {
  // encontra o arquivo da interface
  const caminho = path.join(raiz, "app/componentes/MapaColegioInterativo.tsx");
  // cria versões simples dos controles de estado
  const estados = `data:text/javascript,${encodeURIComponent(`
    export const FormEvent = undefined;
    export const ReactNode = undefined;
    export function useEffect() {}
    export function useMemo(calcular) { return calcular(); }
    export function useState(inicial) {
      const fila = globalThis.__estadosMapaColegioTeste;
      return [Array.isArray(fila) && fila.length ? fila.shift() : inicial, () => {}];
    }
  `)}`;
  // adapta os imports e libera os cartões para o teste
  const fonte = (await readFile(caminho, "utf8"))
    .replace('from "react"', `from "${estados}"`)
    .replace('from "next/link"', `from "${import.meta.resolve("next/link.js")}"`)
    .replace(
      'from "./ImagemPortal"',
      `from "${pathToFileURL(path.join(raiz, "app/componentes/ImagemPortal.tsx")).href}"`,
    )
    .replace(
      'from "../mapa/dias-de-aula"',
      `from "${pathToFileURL(path.join(raiz, "app/mapa/dias-de-aula.ts")).href}"`,
    )
    .replace(
      'from "../mapa/busca-publica"',
      `from "${pathToFileURL(path.join(raiz, "app/mapa/busca-publica.ts")).href}"`,
    )
    .replace(
      'from "../lib/requisicao"',
      `from "${pathToFileURL(path.join(raiz, "app/lib/requisicao.ts")).href}"`,
    )
    .replace(
      'from "../conteudo/periodos"',
      `from "${pathToFileURL(path.join(raiz, "app/conteudo/periodos.ts")).href}"`,
    )
    .replace(
      'from "../eventos/useConsultaPublica"',
      `from "${pathToFileURL(path.join(raiz, "app/eventos/useConsultaPublica.ts")).href}"`,
    )
    // o seletor de ano fica fora dos cartões conferidos aqui
    .replace(
      'import { SeletorAnoConsulta } from "./SeletorAno";',
      "const SeletorAnoConsulta = null;",
    )
    .replace("function BuscaTurma(", "export function BuscaTurma(")
    .replace("function CartaoResultadoTurma(", "export function CartaoResultadoTurma(")
    .replace("function CartaoResultadoLocal(", "export function CartaoResultadoLocal(");
  const moduloTypeScript = await import("typescript");
  // aceita as duas formas de exportação do compilador
  const typescript = moduloTypeScript.default ?? moduloTypeScript;
  // transforma a interface em código comum
  const compilado = typescript
    .transpileModule(fonte, {
      compilerOptions: {
        jsx: typescript.JsxEmit.ReactJSX,
        module: typescript.ModuleKind.ESNext,
        target: typescript.ScriptTarget.ES2022,
      },
    })
    .outputText.replace(
      // aponta a criação de elementos para o pacote instalado
      /["']react\/jsx-runtime["']/g,
      `"${pathToFileURL(path.join(raiz, "node_modules/react/jsx-runtime.js")).href}"`,
    );
  // cria um endereço único para o módulo
  const url = `data:text/javascript,${encodeURIComponent(compilado)}#${encodeURIComponent(sufixo)}`;
  return import(url);
}

// cria um mapa pequeno para testar a interface
function dadosMapaParaInterface() {
  // reúne os campos comuns dos locais
  const camposLocal = {
    numero: "",
    nomeAlternativo: "",
    ala: "Par",
    andar: "3º andar",
    bloco: "",
    setor: "",
    corredor: "",
    referencia: "",
    descricao: "",
    instrucoes: "",
    observacoes: "",
    acessibilidade: "",
    horario: "",
    imagemUrl: "",
    ordem: 1,
    atualizadoEm: "2026-01-01 12:00:00",
  };
  // cria locais comuns e especiais
  const locais = [
    { ...camposLocal, id: 1, nome: "Sala 114", numero: "114", tipo: "sala_aula" },
    {
      ...camposLocal,
      id: 2,
      nome: "Laboratório de Informática",
      numero: "312",
      tipo: "laboratorio",
    },
    { ...camposLocal, id: 3, nome: "DANCEP", numero: "302", tipo: "outro" },
    { ...camposLocal, id: 4, nome: "Sala do Coro", numero: "328", tipo: "outro" },
    { ...camposLocal, id: 5, nome: "SRM - DI / AHSD", numero: "326", tipo: "outro" },
  ];
  // cria uma atividade de reforço
  const turma = {
    id: 10,
    nome: "Reforço",
    nomeNormalizado: "reforco",
    aliases: "",
    turno: "manha",
    tipo: "outro",
    curso: "",
    serie: "",
    turma: "",
    descricao: "",
    observacoes: "",
    inicioValidade: "",
    fimValidade: "",
    ordem: 1,
    atualizadoEm: "2026-01-01 12:00:00",
  };
  // liga a atividade a uma sala
  const ensalamento = {
    id: 20,
    turmaAtividadeId: 10,
    localId: 1,
    turno: "manha",
    tipo: "outro",
    observacoes: "",
    inicioValidade: "",
    fimValidade: "",
    ordem: 1,
    atualizadoEm: "2026-01-01 12:00:00",
  };
  // entrega os dados no formato da interface
  return {
    categorias: [
      { id: 1, grupo: "atividade", slug: "aula_regular", nome: "Aula regular", ordem: 10 },
      { id: 2, grupo: "atividade", slug: "outro", nome: "Outro", ordem: 50 },
      { id: 3, grupo: "local", slug: "sala_aula", nome: "Sala de aula", ordem: 10 },
      { id: 4, grupo: "local", slug: "laboratorio", nome: "Laboratório", ordem: 20 },
      { id: 5, grupo: "local", slug: "outro", nome: "Outro", ordem: 70 },
    ],
    locais,
    turmas: [turma],
    ensalamentos: [ensalamento],
  };
}

function importarTypeScript(caminho, sufixo) {
  const url = pathToFileURL(path.join(raiz, caminho));
  url.searchParams.set("teste", sufixo);
  return import(url.href);
}

// conta itens pelo valor escolhido
function contarPor(itens, obterChave) {
  // soma os itens que possuem a mesma chave
  return itens.reduce((totais, item) => {
    const chave = obterChave(item);
    totais[chave] = (totais[chave] ?? 0) + 1;
    return totais;
  }, {});
}

// separa as chaves de cada grupo
function extrairChaves(dados) {
  // separa as chaves em listas
  return {
    locais: dados.locaisMapa2026.map((item) => item.chaveImportacao),
    turmas: dados.turmasMapa2026.map((item) => item.chaveImportacao),
    ensalamentos: dados.ensalamentosMapa2026.map((item) => item.chaveImportacao),
  };
}

// lê os arquivos de código de uma pasta
async function lerFontesRecursivamente(diretorio) {
  // guarda os itens encontrados na pasta
  let entradas;
  // tenta listar o conteúdo da pasta
  try {
    entradas = await readdir(diretorio, { withFileTypes: true });
  } catch (erro) {
    // trata uma pasta que ainda não existe
    if (erro && erro.code === "ENOENT") return "";
    throw erro;
  }

  // reúne o conteúdo dos arquivos encontrados
  const partes = [];
  for (const entrada of entradas) {
    // monta o caminho de cada item
    const destino = path.join(diretorio, entrada.name);
    // entra nas subpastas ou lê arquivos de código
    if (entrada.isDirectory()) partes.push(await lerFontesRecursivamente(destino));
    else if (/\.(?:ts|tsx)$/.test(entrada.name)) partes.push(await readFile(destino, "utf8"));
  }
  return partes.join("\n");
}

// lê todas as migrações do banco
async function lerMigracoes() {
  // encontra e ordena os arquivos de migração
  const diretorio = path.join(raiz, "drizzle");
  const arquivos = (await readdir(diretorio)).filter((arquivo) => arquivo.endsWith(".sql")).sort();
  // lê todas as migrações ao mesmo tempo
  const fontes = await Promise.all(
    arquivos.map((arquivo) => readFile(path.join(diretorio, arquivo), "utf8")),
  );
  return fontes.join("\n");
}

// confirma que este arquivo de teste existe
await stat(path.join(raiz, "tests/mapa-do-colegio.test.mjs"));
