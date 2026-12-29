// confere se as páginas públicas entregam só o que está publicado no banco
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { abrirPortalMemoria } from "./apoio/portal-memoria.mjs";
import { anoVigente, comRelogio } from "./apoio/relogio.mjs";

const paginas = ["/", "/gestao", "/noticias", "/projetos", "/contato", "/documentos"];
const vazias = {
  "/": "Nenhuma notícia em destaque no momento.",
  "/gestao": "Nenhum integrante publicado",
  "/noticias": "Nenhuma notícia corresponde a essa busca.",
  "/projetos": "Nenhum projeto publicado neste ano.",
  "/documentos": "Nenhum documento publicado no momento.",
};

async function abrir(t) {
  const portal = await abrirPortalMemoria();
  t.after(() => portal.fechar());
  const { chamar, sqlite } = portal;
  return {
    ...portal,
    html: async (caminho) => (await chamar(caminho, { jar: new Map() })).text(),
    publicos: async (busca) =>
      (await (await chamar(`/api/conteudo?${busca}`, { jar: new Map() })).json()).itens,
    async criar(tipo, dados, extras = {}) {
      const resposta = await chamar("/api/conteudo", {
        method: "POST",
        esperado: 201,
        corpo: { tipo, dados, publicado: true, ...extras },
      });
      return (await resposta.json()).item;
    },
    arquivar: (id) => chamar("/api/conteudo", { method: "PUT", corpo: { id, acao: "arquivar" } }),
    idDe: (titulo) => sqlite.prepare("SELECT id FROM conteudos WHERE titulo = ?").get(titulo).id,
  };
}

const noticia = (titulo, ano = anoVigente()) => ({
  titulo,
  data: `${ano}-01-01`,
  categoria: "Comunicado",
  resumo: "Resumo da publicação",
});
const destaque = (titulo) => ({
  ...noticia(titulo),
  destaque: true,
  destaqueAte: `${anoVigente()}-12-31`,
});
const projeto = (titulo, ano = anoVigente()) => ({
  titulo,
  ano,
  categoria: "Cultura",
  estado: "Em andamento",
  texto: "Descrição do projeto",
});

test("o que foi retirado do portal some do HTML das páginas", async (t) => {
  await comRelogio("2026-12-28T12:00:00-03:00", async () => {
    const { chamar, arquivar, html, idDe } = await abrir(t);
    const casos = [
      ["Encontro no CEP aproxima teatro e audiovisual", ["/", "/noticias"]],
      ["CEP Sustentável", ["/projetos"]],
      ["Canal do WhatsApp", ["/contato"]],
    ];
    for (const [titulo, rotas] of casos)
      for (const rota of rotas) assert.ok((await html(rota)).includes(titulo), rota);
    await arquivar(idDe(casos[0][0]));
    await arquivar(idDe(casos[1][0]));
    await chamar(`/api/conteudo?id=${idDe(casos[2][0])}`, { method: "DELETE" });
    for (const [titulo, rotas] of casos)
      for (const rota of rotas) assert.equal((await html(rota)).includes(titulo), false, rota);
  });
});

test("uma publicação nova aparece na visita seguinte sem depender do navegador", async (t) => {
  const { arquivar, chamar, criar, html } = await abrir(t);
  const ano = anoVigente();
  // abre tudo antes para mostrar que nenhuma página fica guardada
  for (const rota of paginas) await html(rota);
  const itens = [
    [
      await criar("noticias", { ...destaque("Notícia recém-publicada"), data: `${ano}-12-31` }),
      ["/", "/noticias"],
    ],
    [await criar("projetos", projeto("Projeto recém-publicado")), ["/projetos"]],
    [
      await criar("membros", { nome: "Integrante Fictício", cargoChave: "apoio", vaga: "apoio" }),
      ["/gestao"],
    ],
    [await criar("chapas", { nome: "Chapa Fictícia", resumo: "Propostas", ano }), ["/gestao"]],
    [
      await criar("canais", {
        titulo: "Canal recém-publicado",
        descricao: "Atendimento",
        link: "https://example.org/canal",
      }),
      ["/contato"],
    ],
    [
      await criar("documentos", {
        titulo: "Ata recém-publicada",
        categoria: "Atas",
        tipo: "PDF",
        texto: "Descrição",
        link: "https://example.org/ata.pdf",
        dataDocumento: `${ano}-01-01`,
      }),
      ["/documentos"],
    ],
  ];
  for (const [item, rotas] of itens)
    for (const rota of rotas) assert.ok((await html(rota)).includes(item.titulo), rota);
  // o estatuto e o regimento continuam na lista em qualquer ano
  assert.match(await html("/documentos"), /Última versão/);
  for (const [item] of itens) await arquivar(item.id);
  for (const [item, rotas] of itens)
    for (const rota of rotas) {
      const resposta = await chamar(rota, { jar: new Map() });
      assert.equal(resposta.headers.get("cache-control"), "private, no-store");
      assert.equal((await resposta.text()).includes(item.titulo), false, rota);
    }
});

test("rascunhos, outros anos e campos do painel ficam fora do HTML", async (t) => {
  const { criar, html, publicos, senhaAdmin } = await abrir(t);
  const ano = anoVigente();
  const integrante = { cargoChave: "apoio", vaga: "apoio" };
  await criar("noticias", { ...destaque("Notícia do ano"), areaResponsavel: "social" });
  await criar("projetos", {
    ...projeto("Projeto do ano"),
    observacaoInterna: "anotação reservada",
  });
  await criar("membros", { nome: "Pessoa do Ano", ...integrante });
  await criar("noticias", noticia("Fora: notícia em rascunho"), { publicado: false });
  await criar("projetos", projeto("Fora: projeto em rascunho"), { publicado: false });
  await criar("noticias", noticia("Fora: notícia antiga", ano - 1));
  await criar("projetos", projeto("Fora: projeto antigo", ano - 1));
  await criar(
    "membros",
    { nome: "Fora: próxima gestão", ano: ano + 1, ...integrante },
    { senhaProximaGestao: senhaAdmin },
  );
  await criar("documentos", {
    titulo: "Fora: documento antigo",
    categoria: "Atas",
    tipo: "PDF",
    texto: "Descrição",
    link: "https://example.org/antigo.pdf",
    dataDocumento: `${ano - 1}-05-05`,
  });
  const internos =
    /areaResponsavel|arquivadoAno|agendado|jaPublicad[ao]|arquivada\W|anoGestaoAutorizado|criadoEm|atualizadoEm|criado_em|observacaoInterna|anotação reservada/;
  for (const rota of paginas) {
    const texto = await html(rota);
    assert.doesNotMatch(texto, /Fora: /, rota);
    assert.doesNotMatch(texto, internos, rota);
  }
  assert.match(await html("/projetos"), /Projeto do ano/);
  // o seletor de ano continua recebendo o histórico publicado
  const noticias = await publicos("tipo=noticias");
  assert.ok(noticias.some((item) => item.titulo === "Fora: notícia antiga"));
  assert.ok(
    (await publicos("tipo=membros&ano=todos")).some(
      (item) => item.titulo === "Fora: próxima gestão",
    ),
  );
  for (const tipo of ["noticias", "projetos"])
    assert.doesNotMatch(
      JSON.stringify(await publicos(`tipo=${tipo}&ano=todos`)),
      /em rascunho/,
      tipo,
    );
});

// grava direto no banco para montar uma lista grande ou uma ordem específica
function gravar(sqlite, tipo, dados, criadoEm = `${anoVigente()}-01-01 12:00:00`) {
  return Number(
    sqlite
      .prepare(
        "INSERT INTO conteudos (tipo, titulo, dados_json, publicado, criado_em) VALUES (?, ?, ?, 1, ?)",
      )
      .run(tipo, dados.titulo, JSON.stringify(dados), criadoEm).lastInsertRowid,
  );
}
const contar = (texto, trecho) => texto.split(trecho).length - 1;

test("muitas notícias não deixam as páginas pesadas", async (t) => {
  const { html, sqlite } = await abrir(t);
  const ano = anoVigente();
  sqlite.exec("UPDATE conteudos SET publicado = 0 WHERE tipo = 'noticias'");
  for (let numero = 1; numero <= 300; numero++) {
    const mes = String(Math.ceil(numero / 25)).padStart(2, "0");
    const dia = String(((numero - 1) % 25) + 1).padStart(2, "0");
    gravar(sqlite, "noticias", {
      ...destaque(`Notícia número ${numero}.`),
      data: `${ano}-${mes}-${dia}`,
      destaque: numero % 2 === 0,
      conteudo: "texto da notícia ".repeat(90),
    });
  }
  const inicio = await html("/");
  assert.ok(Buffer.byteLength(inicio) <= 60 * 1024, `/ tem ${Buffer.byteLength(inicio)} bytes`);
  assert.equal(contar(inicio, 'class="cartao-noticia"'), 3);
  for (const numero of [300, 298, 296]) assert.ok(inicio.includes(`Notícia número ${numero}.`));
  assert.equal(inicio.includes("Notícia número 299."), false);

  const lista = await html("/noticias");
  assert.ok(Buffer.byteLength(lista) <= 100 * 1024, `/noticias tem ${Buffer.byteLength(lista)}`);
  assert.equal(contar(lista, 'class="cartao-noticia"'), 12);
  assert.ok(lista.includes("Notícia número 289.") && !lista.includes("Notícia número 288."));
  for (const texto of [inicio, lista]) assert.doesNotMatch(texto, /texto da notícia/);

  // a busca do endereço vale para todas as notícias do ano
  const antiga = await html("/noticias?busca=N%C3%9AMERO%207.");
  assert.equal(contar(antiga, 'class="cartao-noticia"'), 1);
  assert.ok(antiga.includes("Notícia número 7."));
  // a contagem é a do acervo mesmo com só a primeira página na tela
  const parcial = await html("/noticias?busca=n%C3%BAmero");
  assert.equal(contar(parcial, 'class="cartao-noticia"'), 12);
  assert.match(parcial.replaceAll("<!-- -->", ""), /300 resultado\(s\) para “número”/);
  assert.doesNotMatch(parcial, /Nenhuma notícia corresponde/);
});

test("notícias da mesma data mantêm a ordem do portal no servidor", async (t) => {
  const { html, sqlite } = await abrir(t);
  const ano = anoVigente();
  sqlite.exec("UPDATE conteudos SET publicado = 0 WHERE tipo IN ('noticias', 'projetos')");
  // o último registro foi criado antes dos outros
  const horas = ["15", "14", "13", "12"];
  horas.forEach((hora, indice) =>
    gravar(sqlite, "noticias", destaque(`Empate ${indice + 1}.`), `${ano}-01-01 ${hora}:00:00`),
  );
  const ordem = (texto) =>
    [...texto.matchAll(/<a href="[^"]*">(Empate \d)\./g)].map((item) => item[1]);
  assert.deepEqual(ordem(await html("/")), ["Empate 4", "Empate 3", "Empate 2"]);
  assert.deepEqual(ordem(await html("/noticias")), [
    "Empate 4",
    "Empate 3",
    "Empate 2",
    "Empate 1",
  ]);
  // sem data própria os projetos continuam seguindo a criação
  gravar(sqlite, "projetos", projeto("Projeto criado depois"), `${ano}-01-02 12:00:00`);
  gravar(sqlite, "projetos", projeto("Projeto criado antes"), `${ano}-01-01 12:00:00`);
  const projetos = await html("/projetos");
  assert.ok(projetos.indexOf("criado depois") < projetos.indexOf("criado antes"));
});

test("sem a configuração das páginas o menu deixa calendário e cantina de fora", async (t) => {
  const { d1, html, responder } = await abrir(t);
  const preparar = d1.prepare;
  t.mock.method(console, "error", () => {});
  assert.match(await html("/contato"), /href="\/calendario"/);
  d1.prepare = (sql, valores) => {
    if (/FROM modulos_portal/.test(sql)) throw new Error("banco fora do ar");
    return preparar(sql, valores);
  };
  const texto = await html("/contato");
  assert.doesNotMatch(texto, /href="\/(calendario|cantina)"/);
  assert.match(texto, /href="\/noticias"/);
  assert.match(texto, /Canal do WhatsApp/);
  d1.prepare = preparar;
  assert.equal((await responder(new Request("http://localhost/contato"))).status, 200);
});

test("falha de leitura mostra o aviso e nunca uma lista antiga ou vazia", async (t) => {
  const { d1, html } = await abrir(t);
  const preparar = d1.prepare;
  t.mock.method(console, "error", () => {});
  const falhas = {
    "nas publicações": (sql) => /FROM conteudos/.test(sql),
    "no banco inteiro": () => true,
  };
  for (const [nome, falha] of Object.entries(falhas)) {
    d1.prepare = (sql, valores) => {
      if (falha(sql)) throw new Error("banco fora do ar");
      return preparar(sql, valores);
    };
    for (const rota of paginas) {
      const texto = await html(rota);
      assert.match(texto, /Tentar novamente/, `${rota} ${nome}`);
      assert.doesNotMatch(texto, /cartao-noticia|cartao-projeto|cartao-documento/, rota);
      assert.doesNotMatch(texto, /Canal do WhatsApp|banco fora do ar/, rota);
      if (vazias[rota]) assert.equal(texto.includes(vazias[rota]), false, `${rota} ${nome}`);
    }
  }
  d1.prepare = preparar;
  for (const rota of paginas) assert.doesNotMatch(await html(rota), /Tentar novamente/, rota);
});

test("banco vazio mostra a mensagem de lista vazia sem aviso de falha", async (t) => {
  const { html, sqlite } = await abrir(t);
  sqlite.exec("UPDATE conteudos SET publicado = 0");
  for (const rota of paginas) {
    const texto = await html(rota);
    assert.doesNotMatch(texto, /Tentar novamente/, rota);
    if (vazias[rota]) assert.ok(texto.includes(vazias[rota]), rota);
  }
});

test("os componentes públicos não carregam a lista escrita no código", async () => {
  const componentes = [
    "ListaNoticias",
    "NoticiasInicio",
    "GradeProjetos",
    "CanaisContato",
    "GradeDocumentos",
    "EquipeGecep",
  ];
  for (const nome of componentes) {
    const fonte = await readFile(`app/componentes/${nome}.tsx`, "utf8");
    assert.doesNotMatch(fonte, /from "\.\.\/(dados|conteudo\/dados-iniciais)"/, nome);
  }
  // títulos iguais não podem dividir o mesmo cartão durante a busca
  const lista = await readFile("app/componentes/ListaNoticias.tsx", "utf8");
  assert.match(lista, /key=\{noticia\.id \?\? noticia\.titulo\}/);
});
