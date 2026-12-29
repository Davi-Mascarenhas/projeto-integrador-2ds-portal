// confere as buscas com textos longos e as listas carregadas por página
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";
import typescript from "typescript";
import { getPlatformProxy } from "wrangler";
import { ultimaMigracao } from "../db/inicializar.ts";
import { abrirPortalMemoria } from "./apoio/portal-memoria.mjs";
import { anoVigente } from "./apoio/relogio.mjs";

const ler = async (resposta) => (await resposta).json();
const visitante = () => ({ jar: new Map() });

// o banco local da cloudflare tem o mesmo limite de busca da hospedagem
async function abrirComD1(t) {
  const pasta = await mkdtemp(path.join(tmpdir(), "gecep-buscas-"));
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
  const portal = await abrirPortalMemoria({ variaveis: { DB: env.DB } });
  t.after(async () => {
    await portal.fechar();
    await dispose();
    await rm(pasta, { recursive: true, force: true });
  });
  return { ...portal, DB: env.DB };
}

function gravarNoticia(sqlite, dados, { publicado = 1, criadoEm = "2026-01-01 12:00:00" } = {}) {
  const completos = {
    data: `${anoVigente()}-01-01`,
    categoria: "Comunicado",
    resumo: "Resumo",
    ...dados,
  };
  return Number(
    sqlite
      .prepare(
        "INSERT INTO conteudos (tipo, titulo, dados_json, publicado, criado_em) VALUES ('noticias', ?, ?, ?, ?)",
      )
      .run(completos.titulo, JSON.stringify(completos), publicado, criadoEm).lastInsertRowid,
  );
}

async function abrirSemNoticias(t) {
  const portal = await abrirPortalMemoria();
  t.after(() => portal.fechar());
  portal.sqlite.exec("UPDATE conteudos SET publicado = 0 WHERE tipo = 'noticias'");
  const pagina = (parametros = {}) =>
    ler(
      portal.chamar(
        `/api/conteudo?${new URLSearchParams({ tipo: "noticias", pagina: 1, ...parametros })}`,
        visitante(),
      ),
    );
  return {
    ...portal,
    pagina,
    html: async (caminho) => (await portal.chamar(caminho, visitante())).text(),
  };
}

test("todas as buscas aceitam textos longos com e sem acento", { timeout: 120000 }, async (t) => {
  const { chamar, DB } = await abrirComD1(t);
  const ano = anoVigente();
  const rodar = (sql, ...valores) =>
    DB.prepare(sql)
      .bind(...valores)
      .run();
  const textos = {
    comum: "projeto cultural da escola ".repeat(8),
    acentos: "ação de integração à memória estudantil ".repeat(6),
    simbolos: "100% _de_ a\\b ".repeat(16),
  };
  let numero = 9000;
  for (const texto of Object.values(textos)) {
    const id = ++numero;
    const dados = JSON.stringify({ titulo: texto, data: `${ano}-05-05`, ano });
    for (const tipo of ["noticias", "projetos"])
      await rodar(
        "INSERT INTO conteudos (tipo, titulo, dados_json, publicado) VALUES (?, ?, ?, 1)",
        tipo,
        texto,
        dados,
      );
    await rodar(
      "INSERT INTO eventos_internos (slug, titulo, publico_destinado, data_inicial, publicado) VALUES (?, ?, ?, ?, 1)",
      `evento-${id}`,
      texto,
      texto,
      `${ano}-12-31`,
    );
    await rodar(
      "INSERT INTO reunioes (slug, titulo, tipo, niveis_ensino, data, publicado) VALUES (?, ?, 'representantes', ?, ?, 1)",
      `reuniao-${id}`,
      texto,
      texto,
      `${ano}-12-31`,
    );
    await rodar(
      "INSERT INTO campeonatos (id, slug, nome, modalidade, ano, publicado, chave_publicada) VALUES (?, ?, ?, 'Futsal', ?, 1, 1)",
      id,
      `interclasse-${id}`,
      texto,
      ano,
    );
    await rodar(
      "INSERT INTO fases_campeonato (id, campeonato_id, nome, publicado) VALUES (?, ?, ?, 1)",
      id,
      id,
      texto,
    );
    await rodar(
      "INSERT INTO partidas (campeonato_id, fase_id, participante_a_nome, participante_b_nome, publicado) VALUES (?, ?, 'A', 'B', 1)",
      id,
      id,
    );
    await rodar("INSERT INTO entradas_painel (acesso_id, nome, cargo) VALUES (1, ?, 'apoio')", texto);
  }
  const { normalizarTextoBusca, normalizarTurma } = await import("../app/eventos/normalizacao.ts");
  await rodar(
    `INSERT INTO representantes (nome, nome_normalizado, nivel_ensino, serie, turma, turma_normalizada, turno, funcao, ano)
     VALUES (?, ?, 'medio', '3', ?, ?, 'manha', 'titular', ?)`,
    textos.acentos,
    normalizarTextoBusca(textos.acentos),
    textos.comum,
    normalizarTurma(textos.comum),
    ano,
  );

  const rotas = {
    "notícias do painel": `/api/conteudo?tipo=noticias&todos=1&visao=ativas&ano=${ano}&busca=`,
    "destino notícias": `/api/paginas?grupo=noticias&ano=${ano}&busca=`,
    "destino projetos": `/api/paginas?grupo=projetos&ano=${ano}&busca=`,
    "destino eventos": `/api/paginas?grupo=eventos&ano=${ano}&busca=`,
    "destino reuniões": `/api/paginas?grupo=reunioes&ano=${ano}&busca=`,
    "destino interclasses": `/api/paginas?grupo=interclasses&ano=${ano}&busca=`,
    histórico: "/api/historico-acessos?busca=",
    eventos: `/api/eventos?ano=${ano}&busca=`,
    "público do evento": `/api/eventos?ano=${ano}&publico=`,
    interclasses: `/api/interclasses?ano=${ano}&busca=`,
    reuniões: `/api/reunioes?ano=${ano}&busca=`,
    "níveis da reunião": `/api/reunioes?ano=${ano}&nivel=`,
    "notícias públicas": `/api/conteudo?tipo=noticias&pagina=1&ano=${ano}&busca=`,
  };
  for (const [area, rota] of Object.entries(rotas))
    for (const [nome, texto] of Object.entries(textos))
      for (const tamanho of [48, 49, 180]) {
        const lista = await ler(chamar(rota + encodeURIComponent(texto.slice(0, tamanho))));
        assert.equal(lista.total ?? lista.itens.length, 1, `${area}, ${nome}, ${tamanho}`);
      }
  for (const [indice, texto] of Object.values(textos).entries()) {
    const rota = `/api/paginas?grupo=jogos&ano=${ano}&campeonato=${9001 + indice}&busca=`;
    for (const tamanho of [48, 49, 180]) {
      const jogos = await ler(chamar(rota + encodeURIComponent(texto.slice(0, tamanho))));
      assert.equal(jogos.total, 1, `jogos, ${tamanho}`);
    }
  }
  for (const consulta of [
    `busca=${encodeURIComponent(textos.acentos.slice(0, 100))}`,
    `turma=${encodeURIComponent(textos.comum.slice(0, 100))}`,
  ]) {
    const lista = await ler(chamar(`/api/representantes?todos=1&${consulta}`));
    assert.equal(lista.total ?? lista.itens.length, 1, consulta);
  }
});

test("a busca trata símbolos como texto e ignora maiúsculas com e sem acento", async () => {
  const { contemTexto } = await import("../app/lib/busca.ts");
  const banco = new DatabaseSync(":memory:");
  banco.exec("CREATE TABLE itens (titulo TEXT, resumo TEXT)");
  const achar = (titulo, termo, resumo = null) => {
    banco.exec("DELETE FROM itens");
    banco.prepare("INSERT INTO itens VALUES (?, ?)").run(titulo, resumo);
    const { sql, valores } = contemTexto(["titulo", "resumo"], termo);
    return banco.prepare(`SELECT COUNT(*) AS total FROM itens WHERE ${sql}`).get(...valores).total;
  };
  for (const [titulo, termo, esperado] of [
    ["AÇÃO SOLIDÁRIA", "ação solidária", 1],
    ["Ação", "AÇÃO", 1],
    ["ÁÀÂÃÉÊÍÓÔÕÚÜÇ", "áàâãéêíóôõúüç", 1],
    ["MUÑOZ", "muñoz", 1],
    // sem o acento a busca continua sem encontrar, como antes
    ["Ação", "acao", 0],
    ["Sala 100", "100%", 0],
    ["Sala 100%", "100%", 1],
    ["sala a", "sala_a", 0],
    ["sala_a", "SALA_A", 1],
    ["a\\b", "a\\b", 1],
    ["ab", "a\\b", 0],
    ["d'água", "D'ÁGUA", 1],
    ["日本 Ω", "日本 Ω", 1],
  ])
    assert.equal(achar(titulo, termo), esperado, `${termo} em ${titulo}`);
  assert.equal(achar("Título", "resumo", "No RESUMO"), 1);
  // o conjunto fica entre parênteses para combinar com os outros filtros
  const { sql, valores } = contemTexto(["titulo", "resumo"], "x");
  assert.match(sql, /^\(.*\)$/);
  assert.deepEqual(valores, ["x", "x"]);
  banco.close();
});

test("nenhuma consulta usa LIKE com o texto digitado", async () => {
  const arquivos = (await readdir("app", { recursive: true })).filter((nome) =>
    /\.tsx?$/.test(nome),
  );
  const comLike = [];
  for (const nome of arquivos)
    if (/\bLIKE\b/i.test(await readFile(path.join("app", nome), "utf8"))) comLike.push(nome);
  // os limites procuram só o próprio prefixo
  assert.deepEqual(comLike, [path.join("lib", "limites.ts")]);
});

test("as notícias públicas chegam por página com a mesma ordem e o total do acervo", async (t) => {
  const { chamar, pagina, sqlite } = await abrirSemNoticias(t);
  const ano = anoVigente();
  for (let numero = 1; numero <= 300; numero++)
    gravarNoticia(sqlite, {
      titulo: `Notícia ${numero}.`,
      data: `${ano}-${String(Math.ceil(numero / 25)).padStart(2, "0")}-${String((numero % 25) + 1).padStart(2, "0")}`,
      resumo: "resumo da publicação ".repeat(20),
      conteudo: "texto completo ".repeat(200),
      areaResponsavel: "social",
      destaque: true,
    });
  gravarNoticia(sqlite, { titulo: "Rascunho" }, { publicado: 0 });
  // conta quantas linhas saem do banco em cada consulta
  const preparar = sqlite.prepare.bind(sqlite);
  let lidas = 0;
  sqlite.prepare = (sql) => {
    const consulta = preparar(sql);
    if (!/FROM conteudos/.test(sql)) return consulta;
    const todas = consulta.all.bind(consulta);
    consulta.all = (...valores) => {
      const linhas = todas(...valores);
      lidas = Math.max(lidas, linhas.length);
      return linhas;
    };
    return consulta;
  };
  const resposta = await chamar(
    `/api/conteudo?tipo=noticias&pagina=1&ano=${ano}`,
    visitante(),
  );
  const texto = await resposta.text();
  assert.ok(Buffer.byteLength(texto) < 50 * 1024, `${Buffer.byteLength(texto)} bytes`);
  assert.ok(lidas <= 13, `${lidas} linhas`);
  sqlite.prepare = preparar;
  const primeira = JSON.parse(texto);
  assert.deepEqual(
    { ...primeira, itens: primeira.itens.length, proximo: typeof primeira.proximo },
    { itens: 12, total: 300, pagina: 1, porPagina: 12, proximo: "string" },
  );
  assert.doesNotMatch(texto, /texto completo|areaResponsavel|destaque|criadoEm|criado_em/);

  // a sequência das páginas é igual à lista inteira que as outras telas usam
  const { itens } = await ler(chamar("/api/conteudo?tipo=noticias", visitante()));
  assert.equal(itens.length, 300);
  assert.match(JSON.stringify(itens[0]), /texto completo/);
  const esperada = itens
    .sort((a, b) => b.dados.data.localeCompare(a.dados.data) || b.id - a.id)
    .map((item) => item.id);
  const seguidas = [];
  let atual = primeira;
  for (;;) {
    seguidas.push(...atual.itens.map((item) => item.id));
    if (!atual.proximo) break;
    atual = await pagina({ ano, apos: atual.proximo });
  }
  assert.deepEqual(seguidas, esperada);
  assert.deepEqual(
    (await pagina({ ano, pagina: 2 })).itens.map((item) => item.id),
    esperada.slice(12, 24),
  );
  await chamar("/api/conteudo?tipo=noticias&pagina=1&ano=99", { ...visitante(), esperado: 400 });
  await chamar("/api/conteudo?tipo=noticias&pagina=1&apos=x", { ...visitante(), esperado: 400 });
});

test("a busca pública vale para o acervo e junta título, resumo e categoria", async (t) => {
  const { html, pagina, sqlite } = await abrirSemNoticias(t);
  const ano = anoVigente();
  gravarNoticia(sqlite, { titulo: "AÇÃO SOCIAL", resumo: "Doações", categoria: "Cultura" });
  gravarNoticia(sqlite, { titulo: "Antiga", data: `${ano - 3}-02-02`, resumo: "ação de antes" });
  for (let numero = 0; numero < 15; numero++)
    gravarNoticia(sqlite, { titulo: `Outra ${numero}`, data: `${ano}-06-01` });
  const titulos = async (parametros) => (await pagina(parametros)).itens.map((i) => i.titulo);
  assert.deepEqual(await titulos({ ano, busca: "ação" }), ["AÇÃO SOCIAL"]);
  assert.deepEqual(await titulos({ ano, busca: " Social doações CULTURA " }), ["AÇÃO SOCIAL"]);
  assert.deepEqual(await titulos({ ano: "todos", busca: "ação" }), ["AÇÃO SOCIAL", "Antiga"]);
  assert.equal((await pagina({ ano, busca: "outra" })).total, 15);
  assert.equal((await pagina({ ano, busca: "%" })).total, 0);

  // o endereço com busca e ano já abre filtrado e com a contagem do acervo
  const filtrada = await html("/noticias?busca=a%C3%A7%C3%A3o&ano=todos");
  assert.equal(filtrada.split('class="cartao-noticia"').length - 1, 2);
  const texto = (await html("/noticias?busca=outra")).replaceAll("<!-- -->", "");
  assert.match(texto, /15 resultado\(s\) para “outra”/);
  assert.match(texto, /Ver mais notícias/);
  assert.doesNotMatch(filtrada, /Ver mais notícias/);
});

test("o seletor recebe do servidor os anos de todo o acervo", async (t) => {
  const { html, pagina, sqlite } = await abrirSemNoticias(t);
  const ano = anoVigente();
  gravarNoticia(sqlite, { titulo: "Atual" });
  gravarNoticia(sqlite, { titulo: "Antiga", data: `${ano - 9}-02-02` });
  gravarNoticia(sqlite, { titulo: "Preparada", data: `${ano + 4}-02-02` });
  gravarNoticia(sqlite, { titulo: "Rascunho", data: `${ano - 6}-02-02` }, { publicado: 0 });
  const seletor = (await html("/noticias")).split('id="ano-noticias"')[1].split("</select>")[0];
  assert.deepEqual(
    [...seletor.matchAll(/<option[^>]*>([^<]+)</g)].map((item) => item[1]),
    ["Todos os anos", ...[ano + 4, ano + 1, ano, ano - 1, ano - 9].map(String)],
  );
  assert.deepEqual((await pagina({ anos: 1 })).anos, [ano + 4, ano, ano - 9]);
  assert.equal("anos" in (await pagina()), false);
});

test("publicar ou arquivar entre duas páginas não repete nem pula notícias", async (t) => {
  const { pagina, sqlite } = await abrirSemNoticias(t);
  const ano = anoVigente();
  const ids = [];
  // a mesma data obriga a página a continuar pelo id
  for (let numero = 1; numero <= 30; numero++)
    ids.unshift(gravarNoticia(sqlite, { titulo: `Notícia ${numero}`, data: `${ano}-05-05` }));
  const primeira = await pagina({ ano });
  gravarNoticia(sqlite, { titulo: "Nova", data: `${ano}-06-06` });
  const arquivar = sqlite.prepare("UPDATE conteudos SET publicado = 0 WHERE id = ?");
  // a última da página também pode sair do ar
  arquivar.run(ids[2]);
  arquivar.run(ids[11]);
  const segunda = await pagina({ ano, apos: primeira.proximo });
  assert.deepEqual(
    [...primeira.itens, ...segunda.itens].map((item) => item.id),
    ids.slice(0, 24),
  );
  assert.equal(segunda.total, 29);
});

test("as mensagens por situação usam o índice sem ordenar à parte", async (t) => {
  const portal = await abrirPortalMemoria();
  t.after(() => portal.fechar());
  const { chamar, d1, sqlite } = portal;
  for (let numero = 0; numero < 50; numero++)
    sqlite
      .prepare(
        "INSERT INTO mensagens (nome, turma, assunto, titulo, mensagem, status) VALUES ('', '', 'a', 't', 'm', ?)",
      )
      .run(["nova", "arquivada"][numero % 2]);
  const consultas = [];
  const preparar = d1.prepare;
  d1.prepare = (sql, valores) => {
    if (/FROM mensagens/.test(sql)) consultas.push(sql);
    return preparar(sql, valores);
  };
  await chamar("/api/mensagens?status=nova");
  const plano = (sql, ...valores) =>
    sqlite
      .prepare(`EXPLAIN QUERY PLAN ${sql}`)
      .all(...valores)
      .map((linha) => linha.detail)
      .join("\n");
  const lista = plano(consultas.find((sql) => /ORDER BY/.test(sql)), "nova", 6, 0);
  assert.match(lista, /USING INDEX mensagens_status_criado_em_idx \(status=\?\)/);
  assert.doesNotMatch(lista, /TEMP B-TREE/);

  // o protocolo completo vai direto ao registro
  consultas.length = 0;
  await chamar("/api/mensagens?status=todas&busca=GECEP-2026-00007");
  for (const sql of consultas) assert.match(plano(sql, 7, "2026"), /USING INTEGER PRIMARY KEY/);
});

test("o protocolo completo confere o ano e o pedaço continua encontrando", async (t) => {
  const portal = await abrirPortalMemoria();
  t.after(() => portal.fechar());
  const gravar = portal.sqlite.prepare(
    "INSERT INTO mensagens (id, nome, turma, assunto, titulo, mensagem, status, criado_em) VALUES (?, '', '', 'a', 't', 'm', ?, ?)",
  );
  gravar.run(7, "nova", "2025-03-03 12:00:00");
  gravar.run(12, "nova", "2026-03-03 12:00:00");
  gravar.run(123456, "arquivada", "2026-03-04 12:00:00");
  const achar = async (busca, status = "todas") =>
    (
      await ler(portal.chamar(`/api/mensagens?status=${status}&busca=${encodeURIComponent(busca)}`))
    ).mensagens.map((item) => item.id);
  for (const [busca, esperado] of [
    ["GECEP-2025-00007", [7]],
    ["gecep-2025-00007 ", [7]],
    ["GECEP-2026-00007", []],
    ["GECEP-2026-123456", [123456]],
    // o protocolo não tem zeros a mais
    ["GECEP-2026-000012", []],
    ["GECEP-2026-99999999999999999999", []],
    ["00012", [12]],
    ["2026-", [123456, 12]],
    ["gecep-2025", [7]],
    ["_", [123456, 12, 7]],
  ])
    assert.deepEqual(await achar(busca), esperado, busca);
  assert.deepEqual(await achar("GECEP-2026-123456", "nova"), []);
  assert.deepEqual(await achar("GECEP-2026-123456", "arquivada"), [123456]);
});

test("o índice das mensagens faz parte da última migração", async () => {
  const [arquivo] = (await readdir("drizzle")).filter((nome) => nome.startsWith("0028_"));
  assert.equal(ultimaMigracao >= "0028", true);
  assert.match(
    await readFile(`drizzle/${arquivo}`, "utf8"),
    /^CREATE INDEX `mensagens_status_criado_em_idx` ON `mensagens` \(`status`,`criado_em`\);$/m,
  );
});

// executa a lista com uma versão mínima dos controles de estado
async function montarLista(t, ...argumentos) {
  const casas = [];
  let posicao = 0;
  const limpezas = [];
  globalThis.__reactDaLista = {
    useState(inicial) {
      const casa = posicao++;
      casas[casa] ??= { valor: typeof inicial === "function" ? inicial() : inicial };
      const mudar = (novo) => {
        casas[casa].valor = typeof novo === "function" ? novo(casas[casa].valor) : novo;
      };
      return [casas[casa].valor, mudar];
    },
    useRef: (inicial) => (casas[posicao++] ??= { current: inicial }),
    useEffect(funcao) {
      if (!casas[posicao]) {
        casas[posicao] = true;
        limpezas.push(funcao());
      }
      posicao++;
    },
  };
  const react = `data:text/javascript,export const { useState, useRef, useEffect } = globalThis.__reactDaLista;//${Math.random()}`;
  const fonte = (await readFile("app/conteudo/useNoticiasPublicas.ts", "utf8"))
    .replace('from "react"', `from "${react}"`)
    .replace(
      /from "(\.\.?\/[^"]+)"/g,
      (_, nome) =>
        `from "${pathToFileURL(path.resolve("app/conteudo", `${nome}.ts`)).href}"`,
    );
  const { outputText } = typescript.transpileModule(fonte, {
    compilerOptions: {
      module: typescript.ModuleKind.ESNext,
      target: typescript.ScriptTarget.ES2022,
    },
  });
  const { useNoticiasPublicas: usar } = await import(
    `data:text/javascript,${encodeURIComponent(outputText)}`
  );
  // cada pedido espera o teste responder
  const pedidos = [];
  t.mock.method(globalThis, "fetch", (url, { signal }) => {
    return new Promise((resolver, rejeitar) => {
      const pedido = {
        url: new URL(url, "http://localhost").searchParams,
        cancelado: false,
        responder: (dados, status = 200) => resolver(Response.json(dados, { status })),
      };
      signal.addEventListener("abort", () => {
        pedido.cancelado = true;
        rejeitar(new DOMException("cancelado", "AbortError"));
      });
      pedidos.push(pedido);
    });
  });
  const tela = () => {
    posicao = 0;
    return usar(...argumentos);
  };
  const esperar = (tempo = 5) => new Promise((pronto) => setTimeout(pronto, tempo));
  return { tela, pedidos, esperar, sair: () => limpezas.forEach((limpar) => limpar?.()) };
}

const cartao = (id, titulo = `Notícia ${id}`, ano = 2026) => ({
  id,
  titulo,
  data: `${ano}-01-01`,
  resumo: "",
  categoria: "",
});
const iniciais = {
  itens: [cartao(3), cartao(2)],
  total: 4,
  pagina: 1,
  porPagina: 12,
  proximo: "2026-01-01_2",
  anos: [2026],
};
const idsDe = (tela) => tela.noticias.map((item) => item.id);

test("digitar espera uma pausa e só mostra a resposta do último texto", async (t) => {
  const { tela, pedidos, esperar } = await montarLista(t, iniciais, "", "2026");
  tela().mudarBusca("a");
  await esperar(20);
  tela().mudarBusca("ação");
  assert.equal(pedidos.length, 0);
  assert.equal(tela().completa, false);
  assert.deepEqual(idsDe(tela()), []);
  await esperar(400);
  assert.equal(pedidos.length, 1);
  assert.equal(pedidos[0].url.get("busca"), "ação");
  tela().mudarBusca("festa");
  assert.equal(pedidos[0].cancelado, true);
  await esperar(400);
  // a resposta atrasada do texto anterior é descartada
  pedidos[0].responder({ ...iniciais, itens: [cartao(9, "Ação")], total: 1, proximo: null });
  pedidos[1].responder({ ...iniciais, itens: [cartao(8, "Festa")], total: 31, proximo: null });
  await esperar();
  assert.deepEqual(idsDe(tela()), [8]);
  assert.deepEqual(
    [tela().busca, tela().total, tela().completa, tela().carregando],
    ["festa", 31, true, false],
  );
  // voltar ao texto anterior antes do pedido não consulta de novo
  tela().mudarBusca("festas");
  tela().mudarBusca("festa ");
  await esperar(400);
  assert.equal(pedidos.length, 2);
  assert.deepEqual([tela().completa, tela().carregando], [true, false]);
});

test("enquanto a resposta não chega a lista já filtra o que está na tela", async (t) => {
  const { tela } = await montarLista(t, iniciais, "", "2026");
  tela().mudarBusca("notícia 3");
  assert.deepEqual(idsDe(tela()), [3]);
  assert.equal(tela().carregando, true);
  tela().mudarBusca("");
  assert.deepEqual(idsDe(tela()), [3, 2]);
  assert.equal(tela().carregando, false);
});

test("ver mais acrescenta sem repetir e a falha mantém a lista", async (t) => {
  const { tela, pedidos, esperar } = await montarLista(t, iniciais, "", "2026");
  assert.equal(tela().temMais, true);
  tela().verMais();
  await esperar();
  assert.equal(pedidos[0].url.get("apos"), "2026-01-01_2");
  assert.equal(tela().carregandoMais, true);
  // o segundo clique não faz outro pedido
  tela().verMais();
  await esperar();
  assert.equal(pedidos.length, 1);
  pedidos[0].responder({ erro: "falhou" }, 500);
  await esperar();
  assert.deepEqual([idsDe(tela()), tela().falhaMais, tela().falha], [[3, 2], true, false]);
  assert.equal(tela().temMais, true);
  tela().verMais();
  await esperar();
  // o aviso continua no lugar até a resposta para o foco não se perder
  assert.equal(tela().falhaMais, true);
  pedidos[1].responder({ ...iniciais, itens: [cartao(2), cartao(1)], total: 5, proximo: null });
  await esperar();
  assert.deepEqual(idsDe(tela()), [3, 2, 1]);
  assert.deepEqual(
    [tela().temMais, tela().falhaMais, tela().total, tela().novas],
    [false, false, 5, { inicio: 2, quantidade: 1 }],
  );
});

test("trocar a busca ou sair da página cancela o ver mais", async (t) => {
  const { tela, pedidos, esperar, sair } = await montarLista(t, iniciais, "", "2026");
  tela().verMais();
  await esperar();
  tela().mudarAno("todos");
  assert.equal(pedidos[0].cancelado, true);
  await esperar();
  assert.equal(pedidos[1].url.get("ano"), "todos");
  pedidos[1].responder({ ...iniciais, itens: [cartao(5)], total: 1, proximo: null });
  await esperar();
  assert.deepEqual([idsDe(tela()), tela().temMais], [[5], false]);
  tela().mudarBusca("x");
  sair();
  await esperar(400);
  assert.equal(pedidos.length, 2);
});

test("quando a página abre com falha a nova tentativa traz a lista e os anos", async (t) => {
  const { tela, pedidos, esperar } = await montarLista(t, null, "copa", "2026");
  assert.deepEqual([tela().falha, tela().completa, tela().carregando], [true, false, false]);
  tela().tentar();
  await esperar();
  assert.deepEqual([tela().falha, tela().carregando], [true, true]);
  assert.equal(pedidos[0].url.get("anos"), "1");
  assert.equal(pedidos[0].url.get("busca"), "copa");
  pedidos[0].responder({ ...iniciais, anos: [2026, 2024] });
  await esperar();
  assert.deepEqual([tela().falha, tela().anos], [false, [2026, 2024]]);
  assert.deepEqual(idsDe(tela()), [3, 2]);
  // os anos já recebidos não são pedidos de novo
  tela().mudarAno("2024");
  await esperar();
  assert.equal(pedidos[1].url.has("anos"), false);
});
