// confere se as páginas já chegam com os dados e sem pedidos a mais
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import typescript from "typescript";
import { abrirPortalMemoria } from "./apoio/portal-memoria.mjs";
import { anoVigente } from "./apoio/relogio.mjs";

async function abrir(t) {
  const portal = await abrirPortalMemoria();
  t.after(() => portal.fechar());
  const { chamar } = portal;
  const publico = (caminho) => chamar(caminho, { jar: new Map() });
  return {
    ...portal,
    publico,
    html: async (caminho) => (await publico(caminho)).text(),
    json: async (caminho) => (await publico(caminho)).json(),
    async criar(rota, corpo) {
      const resposta = await chamar(rota, { method: "POST", esperado: 201, corpo });
      return (await resposta.json()).item;
    },
    arquivar: (id) => chamar("/api/conteudo", { method: "PUT", corpo: { id, acao: "arquivar" } }),
  };
}

const lancamento = (descricao, valor, tipo = "entrada", extras = {}) => ({
  tipo: "movimentos",
  publicado: true,
  dados: {
    descricao,
    data: `${anoVigente()}-01-01`,
    tipo,
    categoria: "Teste",
    valor,
    comprovanteUrl: "",
    ...extras,
  },
});
const salaDe = (nome, extras = {}) => ({
  entidade: "locais",
  dados: { nome, tipo: "sala_aula", ala: "Par", ativo: true, publicado: true, ...extras },
});
const turmaDe = (nome, extras = {}) => ({
  entidade: "turmas",
  dados: {
    nome,
    ano: anoVigente(),
    turno: "manha",
    tipo: "aula_regular",
    ativo: true,
    publicado: true,
    ...extras,
  },
});
// grava direto no banco porque o painel não aceita exercícios encerrados
function gravarAntigo(sqlite, descricao, ano) {
  const { dados } = lancamento(descricao, 3, "entrada", { data: `${ano}-05-05` });
  sqlite
    .prepare(
      "INSERT INTO conteudos (tipo, titulo, dados_json, publicado) VALUES ('movimentos', ?, ?, 1)",
    )
    .run(descricao, JSON.stringify(dados));
}
// lê também os dados que acompanham o html
const semEscapes = (texto) => texto.replaceAll('\\"', '"');
const internos =
  /"(ativo|publicado|jaPublicado|visivelNoHistorico|criadoEm|arquivadoAno|agendado|areaResponsavel|observacaoInterna)"|criado_em|dados_json|anotação reservada/;

test("a Transparência chega com os totais e os lançamentos na ordem do portal", async (t) => {
  const { arquivar, criar, html, publico } = await abrir(t);
  assert.match(await html("/transparencia"), /Nenhuma movimentação publicada neste período/);
  await criar("/api/conteudo", lancamento("Rifa fictícia", 1120.5));
  const material = await criar("/api/conteudo", lancamento("Material fictício", 20.25, "saida"));
  const texto = await html("/transparencia");
  assert.match(texto, /R\$\u00a01\.100,25/);
  assert.match(texto, /\+ (<!-- -->)?R\$\u00a01\.120,50/);
  assert.ok(texto.indexOf("<td>Material fictício") < texto.indexOf("<td>Rifa fictícia"));
  assert.ok(texto.includes("<td>Rifa fictícia"));
  assert.doesNotMatch(texto, /Carregando as movimentações/);
  // o que sai do ar some já na visita seguinte
  await arquivar(material.id);
  const resposta = await publico("/transparencia");
  assert.equal(resposta.headers.get("cache-control"), "private, no-store");
  const depois = await resposta.text();
  assert.doesNotMatch(depois, /Material fictício/);
  assert.match(depois, /<td>Rifa fictícia/);
});

test("o mapa chega com os mesmos dados da consulta pública", async (t) => {
  const { chamar, criar, html, json, publico } = await abrir(t);
  const sala = await criar("/api/mapa", salaDe("Sala do carregamento"));
  const turma = await criar("/api/mapa", turmaDe("3Z", { salaId: sala.id }));
  const mapa = await json("/api/mapa");
  assert.ok(mapa.turmas.some((item) => item.id === turma.id));
  const texto = semEscapes(await html("/mapa-do-colegio"));
  assert.match(texto, /Preencha os três campos/);
  assert.doesNotMatch(texto, /Carregando informações do colégio/);
  for (const [grupo, itens] of Object.entries(mapa))
    for (const item of itens)
      assert.ok(texto.includes(JSON.stringify(item)), `${grupo} ${item.id}`);
  await chamar("/api/mapa", {
    method: "PUT",
    corpo: { entidade: "locais", id: sala.id, dados: { publicado: false } },
  });
  const resposta = await publico("/mapa-do-colegio");
  assert.match(resposta.headers.get("cache-control"), /no-store/);
  assert.doesNotMatch(await resposta.text(), /Sala do carregamento/);
});

test("rascunhos, campos internos e nomes completos ficam fora das duas páginas", async (t) => {
  const { criar, html, sqlite } = await abrir(t);
  await criar(
    "/api/conteudo",
    lancamento("Lançamento aberto", 10, "entrada", { observacaoInterna: "anotação reservada" }),
  );
  await criar("/api/conteudo", {
    ...lancamento("Fora: lançamento em rascunho", 999),
    publicado: false,
  });
  gravarAntigo(sqlite, "Fora: outro exercício", anoVigente() - 1);
  const sala = await criar("/api/mapa", salaDe("Sala aberta"));
  await criar("/api/mapa", salaDe("Fora: sala em rascunho", { publicado: false }));
  await criar("/api/mapa", turmaDe("Fora: turma em rascunho", { publicado: false }));
  const turma = await criar("/api/mapa", turmaDe("3Z", { salaId: sala.id, serie: "3", turma: "Z" }));
  await criar("/api/representantes", {
    dados: {
      nome: "Ana Clara Zanetti",
      turmaAtividadeId: turma.id,
      turma: "3Z",
      turno: "manha",
      nivelEnsino: "medio",
      serie: "3",
      funcao: "titular",
      ativo: true,
      inicioMandato: `${anoVigente()}-01-01`,
      contatos: [{ tipo: "email", valor: "contato@example.com" }],
      contatosPublicos: false,
    },
  });
  const paginas = {
    "/transparencia": /Lançamento aberto/,
    "/mapa-do-colegio": /Sala aberta/,
    [`/mapa-do-colegio?turmaId=${turma.id}`]: /Sala aberta/,
  };
  for (const [rota, esperado] of Object.entries(paginas)) {
    const texto = semEscapes(await html(rota));
    assert.match(texto, esperado, rota);
    assert.doesNotMatch(texto, /Fora: |Zanetti|contato@example/, rota);
    assert.doesNotMatch(texto, internos, rota);
  }
});

test("sem o banco as páginas avisam e não mostram valores zerados", async (t) => {
  const { criar, d1, html } = await abrir(t);
  await criar("/api/conteudo", lancamento("Rifa fictícia", 120.5));
  const preparar = d1.prepare;
  t.mock.method(console, "error", () => {});
  const falhar = (condicao) => {
    d1.prepare = (sql, valores) => {
      if (condicao(sql)) throw new Error("banco fora do ar");
      return preparar(sql, valores);
    };
  };
  falhar(() => true);
  for (const rota of ["/transparencia", "/mapa-do-colegio"]) {
    const texto = await html(rota);
    assert.match(texto, /role="alert"/, rota);
    assert.match(texto, /Tentar novamente/, rota);
    assert.doesNotMatch(
      texto,
      /R\$\u00a0|Sem registros|Nenhuma movimentação|Preencha os três campos|banco fora do ar/,
      rota,
    );
  }
  // a falha só na lista de anos não esconde o exercício atual
  falhar((sql) => /SELECT DISTINCT ano/.test(sql));
  const texto = await html("/transparencia");
  assert.match(texto, /Não foi possível buscar os outros anos/);
  assert.match(texto, /<td>Rifa fictícia/);
});

test("o link do mapa já traz a turma pedida", async (t) => {
  const { criar, html } = await abrir(t);
  const sala = await criar("/api/mapa", salaDe("Sala da turma pedida"));
  const turma = await criar("/api/mapa", turmaDe("3Z", { salaId: sala.id }));
  const pedida = await html(`/mapa-do-colegio?turmaId=${turma.id}`);
  assert.match(pedida, /<h3>3Z<\/h3>/);
  assert.doesNotMatch(pedida, /Preencha os três campos/);
  for (const numero of ["abc", "0", "-1", "999999999", "99999999999999999999"])
    assert.match(
      await html(`/mapa-do-colegio?turmaId=${numero}`),
      /Preencha os três campos/,
      numero,
    );
});

test("os anos do seletor chegam com a página", async (t) => {
  const { html, sqlite } = await abrir(t);
  const ano = anoVigente();
  gravarAntigo(sqlite, "Lançamento antigo", ano - 2);
  const opcoes = (texto, id) =>
    [...texto.split(`id="${id}"`)[1].split("</select>")[0].matchAll(/<option[^>]*>(\d{4})</g)].map(
      (item) => Number(item[1]),
    );
  assert.deepEqual(opcoes(await html("/transparencia"), "ano-transparencia"), [ano, ano - 2]);
  assert.ok(opcoes(await html("/mapa-do-colegio"), "ano-turmas-mapa").includes(ano));
});

test("só a primeira foto da lista de notícias tem prioridade", async (t) => {
  const { criar, html } = await abrir(t);
  for (const titulo of ["Primeira", "Segunda", "Terceira"])
    await criar("/api/conteudo", {
      tipo: "noticias",
      publicado: true,
      dados: {
        titulo,
        data: `${anoVigente()}-12-31`,
        categoria: "Comunicado",
        resumo: "Resumo",
        destaque: true,
        destaqueAte: `${anoVigente()}-12-31`,
        imagemUrl: "/noticias/copa-cep-2026.jpg",
        imagemAlt: "Foto fictícia",
        creditoImagem: "Foto: gestão",
      },
    });
  const fotos = (texto) =>
    texto
      .split('class="cartao-noticia"')
      .slice(1)
      .map((cartao) => cartao.match(/<img[^>]*>/)[0]);
  const [primeira, ...outras] = fotos(await html("/noticias"));
  assert.match(primeira, /loading="eager"/);
  assert.match(primeira, /fetchPriority="high"/i);
  assert.ok(outras.length >= 2);
  // no início as fotos ficam abaixo da primeira tela
  for (const foto of [...outras, ...fotos(await html("/"))]) {
    assert.match(foto, /loading="lazy"/);
    assert.doesNotMatch(foto, /fetchPriority/i);
  }
});

test("nenhum link do portal busca a página antes do clique", async () => {
  const arquivos = (await readdir("app", { recursive: true })).filter((nome) =>
    nome.endsWith(".tsx"),
  );
  const faltando = [];
  let total = 0;
  for (const nome of arquivos) {
    const fonte = await readFile(path.join("app", nome), "utf8");
    // o link do portal pode ser importado com qualquer nome
    const componente = fonte.match(/import\s+(\w+)[^;]*from\s+["']next\/link["']/)?.[1];
    if (!componente) continue;
    const arvore = typescript.createSourceFile(
      nome,
      fonte,
      typescript.ScriptTarget.Latest,
      true,
      typescript.ScriptKind.TSX,
    );
    const visitar = (no) => {
      const abertura =
        typescript.isJsxOpeningElement(no) || typescript.isJsxSelfClosingElement(no);
      if (abertura && no.tagName.getText() === componente) {
        total += 1;
        const desligado = no.attributes.properties.some(
          (item) => item.getText().replace(/\s/g, "") === "prefetch={false}",
        );
        const linha = arvore.getLineAndCharacterOfPosition(no.getStart()).line + 1;
        if (!desligado) faltando.push(`${nome}:${linha}`);
      }
      typescript.forEachChild(no, visitar);
    };
    visitar(arvore);
  }
  assert.ok(total > 50, `só ${total} links conferidos`);
  assert.deepEqual(faltando, []);
});

// executa a consulta com uma versão mínima dos controles de estado
async function montarConsulta(...argumentos) {
  const casas = [];
  let posicao = 0;
  let efeitos = [];
  const mudou = (antes, agora) => !antes || agora.some((valor, i) => !Object.is(valor, antes[i]));
  globalThis.__reactDaConsulta = {
    useState(inicial) {
      const casa = posicao++;
      casas[casa] ??= { valor: typeof inicial === "function" ? inicial() : inicial };
      const mudar = (novo) => {
        casas[casa].valor = typeof novo === "function" ? novo(casas[casa].valor) : novo;
      };
      return [casas[casa].valor, mudar];
    },
    useRef(inicial) {
      return (casas[posicao++] ??= { current: inicial });
    },
    useCallback: (funcao) => funcao,
    useEffect(funcao, dependencias) {
      const casa = posicao++;
      if (!mudou(casas[casa]?.dependencias, dependencias)) return;
      efeitos.push(() => {
        casas[casa]?.limpar?.();
        casas[casa] = { dependencias, limpar: funcao() };
      });
    },
  };
  const react = `data:text/javascript,export const { useState, useRef, useCallback, useEffect } = globalThis.__reactDaConsulta;//${Math.random()}`;
  const fonte = (await readFile("app/eventos/useConsultaPublica.ts", "utf8"))
    .replace('from "react"', `from "${react}"`)
    .replace(
      'from "../lib/requisicao"',
      `from "${pathToFileURL(path.resolve("app/lib/requisicao.ts")).href}"`,
    );
  const { outputText } = typescript.transpileModule(fonte, {
    compilerOptions: {
      module: typescript.ModuleKind.ESNext,
      target: typescript.ScriptTarget.ES2022,
    },
  });
  const { useConsultaPublica: consultar } = await import(
    `data:text/javascript,${encodeURIComponent(outputText)}`
  );
  let atuais = argumentos;
  const usar = async (...novos) => {
    if (novos.length) atuais = novos;
    const desenhar = () => {
      posicao = 0;
      return consultar(...atuais);
    };
    const primeira = desenhar();
    efeitos.forEach((efeito) => efeito());
    efeitos = [];
    await new Promise((pronto) => setTimeout(pronto, 5));
    return { primeira, final: desenhar() };
  };
  // sai da página e monta outra vez sem recarregar o portal
  usar.reabrir = () => {
    casas.length = 0;
    return usar();
  };
  return usar;
}

test("com os dados da página o navegador só consulta quando a pessoa pede", async (t) => {
  const pedidos = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    pedidos.push(url);
    return Response.json({ de: url });
  });
  const prontos = { de: "servidor" };
  const usar = await montarConsulta("/2026", true, prontos);
  let tela = await usar();
  assert.equal(tela.primeira.dados, prontos);
  assert.equal(tela.primeira.carregando, false);
  assert.deepEqual(pedidos, []);
  // a troca de ano e a volta consultam sem mostrar o ano errado
  for (const url of ["/2025", "/2026"]) {
    tela = await usar(url, true, prontos);
    assert.deepEqual([tela.primeira.dados, tela.primeira.carregando], [null, true]);
    assert.deepEqual(tela.final.dados, { de: url });
  }
  assert.deepEqual(pedidos, ["/2025", "/2026"]);
});

test("a volta do navegador não reaproveita os dados que já abriram a página", async (t) => {
  const pedidos = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    pedidos.push(url);
    return Response.json({ de: url });
  });
  const prontos = { de: "servidor" };
  const usar = await montarConsulta("/detalhe", true, prontos, "leitura-1");
  assert.equal((await usar()).final.dados, prontos);
  assert.deepEqual(pedidos, []);
  // o roteador entrega a mesma resposta ao voltar
  const volta = await usar.reabrir();
  assert.deepEqual([volta.primeira.dados, volta.primeira.carregando], [null, true]);
  assert.deepEqual(volta.final.dados, { de: "/detalhe" });
  assert.deepEqual(pedidos, ["/detalhe"]);
});

test("quando o servidor falha a consulta espera a nova tentativa", async (t) => {
  const pedidos = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    pedidos.push(url);
    return Response.json({ de: url });
  });
  const usar = await montarConsulta("/2026", true, null);
  let tela = await usar();
  assert.equal(tela.final.dados, null);
  assert.match(tela.final.erro, /Não foi possível/);
  assert.deepEqual(pedidos, []);
  tela.final.recarregar();
  tela = await usar();
  assert.deepEqual(tela.final, { ...tela.final, dados: { de: "/2026" }, erro: "" });
  assert.deepEqual(pedidos, ["/2026"]);
});

test("sem dados da página a consulta continua buscando ao abrir", async (t) => {
  const pedidos = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    pedidos.push(url);
    return Response.json({ de: url });
  });
  const tela = await (await montarConsulta("/lista"))();
  assert.equal(tela.primeira.carregando, true);
  assert.deepEqual(tela.final.dados, { de: "/lista" });
  assert.deepEqual(pedidos, ["/lista"]);
});
