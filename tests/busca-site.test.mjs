// confere busca do cabeçalho, estado na url de notícias, A+, aviso de saída e login após erro
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import typescript from "typescript";
import { abrirPortalMemoria } from "./apoio/portal-memoria.mjs";
import { anoVigente } from "./apoio/relogio.mjs";

const visitante = () => ({ jar: new Map() });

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

test("cabeçalho anuncia busca nas notícias no rótulo e no campo", async (t) => {
  const portal = await abrirPortalMemoria();
  t.after(() => portal.fechar());
  for (const rota of ["/", "/noticias", "/sugestoes"]) {
    const html = await (await portal.chamar(rota, visitante())).text();
    assert.match(html, /<label[^>]*for="busca-site"[^>]*>Buscar nas notícias<\/label>/, rota);
    assert.match(
      html,
      /<input[^>]*id="busca-site"[^>]*placeholder="Buscar nas notícias"|<input[^>]*placeholder="Buscar nas notícias"[^>]*id="busca-site"/,
      rota,
    );
    assert.doesNotMatch(html, /Buscar no portal|Do que você precisa hoje\?/, rota);
  }
});

test("endereço de notícias trata busca sem resultado, parâmetros repetidos e termo muito longo", async (t) => {
  const portal = await abrirPortalMemoria();
  t.after(() => portal.fechar());
  portal.sqlite.exec("UPDATE conteudos SET publicado = 0 WHERE tipo = 'noticias'");
  const ano = anoVigente();
  gravarNoticia(portal.sqlite, { titulo: "Feira de Ciências", data: `${ano}-05-10` });
  gravarNoticia(portal.sqlite, { titulo: "Semana Cultural", data: `${ano - 1}-05-10` });

  const html = async (caminho) => (await portal.chamar(caminho, visitante())).text();

  // busca sem resultados mostra o campo preenchido e nenhum cartão
  const semResultado = await html("/noticias?busca=zzzznada");
  assert.equal(semResultado.split('class="cartao-noticia"').length - 1, 0);
  assert.match(
    semResultado,
    /<input[^>]*id="busca-noticias"[^>]*value="zzzznada"|<input[^>]*value="zzzznada"[^>]*id="busca-noticias"/,
  );

  // busca repetida usa a primeira e não gera 500
  const buscaRepetida = await html("/noticias?busca=feira&busca=cultural");
  assert.equal(buscaRepetida.split('class="cartao-noticia"').length - 1, 1);
  assert.match(buscaRepetida, /Feira de Ciências/);
  assert.match(
    buscaRepetida,
    /<input[^>]*id="busca-noticias"[^>]*value="feira"|<input[^>]*value="feira"[^>]*id="busca-noticias"/,
  );

  // ano repetido usa o primeiro e não gera 500
  const anoRepetido = await html(`/noticias?ano=${ano - 1}&ano=${ano}`);
  assert.equal(anoRepetido.split('class="cartao-noticia"').length - 1, 1);
  assert.match(anoRepetido, /Semana Cultural/);
  assert.doesNotMatch(anoRepetido, /Feira de Ciências/);

  // termo muito longo responde 200 sem quebrar a página
  const termoLongo = "a".repeat(2000);
  const longa = await html(`/noticias?busca=${termoLongo}`);
  assert.equal(longa.split('class="cartao-noticia"').length - 1, 0);
});

test("quantidade de notícias abertas no endereço respeita limite seguro e valores inválidos", async (t) => {
  const portal = await abrirPortalMemoria();
  t.after(() => portal.fechar());
  portal.sqlite.exec("UPDATE conteudos SET publicado = 0 WHERE tipo = 'noticias'");
  const ano = anoVigente();
  for (let i = 1; i <= 140; i++) {
    gravarNoticia(portal.sqlite, {
      titulo: `Publicação ${i}`,
      data: `${ano}-${String(Math.ceil(i / 25)).padStart(2, "0")}-${String((i % 25) + 1).padStart(2, "0")}`,
    });
  }

  const contarCartoes = async (caminho) =>
    (await (await portal.chamar(caminho, visitante())).text()).split('class="cartao-noticia"')
      .length - 1;

  assert.equal(await contarCartoes("/noticias"), 12);
  assert.equal(await contarCartoes("/noticias?pagina=2"), 24);
  assert.equal(await contarCartoes("/noticias?pagina=2&pagina=4"), 24);

  // limite seguro impede pedir o acervo inteiro por um link adulterado
  const maximo = await contarCartoes("/noticias?pagina=9999");
  assert.ok(maximo > 24 && maximo < 140, `esperava limite seguro entre 25 e 139, veio ${maximo}`);
  assert.equal(maximo, 120);

  // valores inválidos caem para o padrão de 12 notícias
  for (const invalido of ["0", "-2", "abc", "1.5", "NaN", "Infinity"]) {
    assert.equal(await contarCartoes(`/noticias?pagina=${invalido}`), 12, invalido);
  }

  // a api também limita a quantidade de páginas abertas em uma única consulta
  const apiLimite = await (
    await portal.chamar(
      `/api/conteudo?tipo=noticias&pagina=1&paginas=9999&ano=${ano}`,
      visitante(),
    )
  ).json();
  assert.equal(apiLimite.itens.length, 120);
  assert.equal(apiLimite.total, 140);
  assert.ok(apiLimite.proximo);

  const apiInvalida = await (
    await portal.chamar(`/api/conteudo?tipo=noticias&pagina=1&paginas=abc&ano=${ano}`, visitante())
  ).json();
  assert.equal(apiInvalida.itens.length, 12);
});

// monta useNoticiasPublicas com histórico simulado no navegador
async function montarListaComNavegador(t, urlInicial, ...argumentos) {
  const casas = [];
  let posicao = 0;
  const limpezas = [];
  const ouvintes = new Map();
  let atual = new URL(urlInicial, "http://localhost");
  const historico = {
    entradas: [atual.pathname + atual.search],
    indice: 0,
    pushCount: 0,
    replaceCount: 0,
  };

  const janelaAnterior = globalThis.window;
  const customEventAnterior = globalThis.CustomEvent;
  globalThis.window = {
    get location() {
      return atual;
    },
    history: {
      pushState(_estado, _titulo, url) {
        atual = new URL(String(url), "http://localhost");
        historico.entradas = historico.entradas.slice(0, historico.indice + 1);
        historico.entradas.push(atual.pathname + atual.search);
        historico.indice = historico.entradas.length - 1;
        historico.pushCount++;
      },
      replaceState(_estado, _titulo, url) {
        atual = new URL(String(url), "http://localhost");
        historico.entradas[historico.indice] = atual.pathname + atual.search;
        historico.replaceCount++;
      },
    },
    addEventListener(tipo, fn) {
      if (!ouvintes.has(tipo)) ouvintes.set(tipo, new Set());
      ouvintes.get(tipo).add(fn);
    },
    removeEventListener(tipo, fn) {
      ouvintes.get(tipo)?.delete(fn);
    },
    dispatchEvent(evento) {
      for (const fn of ouvintes.get(evento.type) ?? []) fn(evento);
      return true;
    },
  };
  if (!globalThis.CustomEvent) {
    globalThis.CustomEvent = class CustomEvent extends Event {
      constructor(type, init) {
        super(type, init);
        this.detail = init?.detail;
      }
    };
  }
  t.after(() => {
    globalThis.window = janelaAnterior;
    globalThis.CustomEvent = customEventAnterior;
  });

  globalThis.__reactDaListaBusca = {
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

  const react = `data:text/javascript,export const { useState, useRef, useEffect } = globalThis.__reactDaListaBusca;//${Math.random()}`;
  const fonte = (await readFile("app/conteudo/useNoticiasPublicas.ts", "utf8"))
    .replace('from "react"', `from "${react}"`)
    .replace(
      /from "(\.\.?\/[^"]+)"/g,
      (_, nome) => `from "${pathToFileURL(path.resolve("app/conteudo", `${nome}.ts`)).href}"`,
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
  const irNoHistorico = (delta) => {
    const proximo = historico.indice + delta;
    assert.ok(proximo >= 0 && proximo < historico.entradas.length, "fora do histórico");
    historico.indice = proximo;
    atual = new URL(historico.entradas[proximo], "http://localhost");
    globalThis.window.dispatchEvent(new Event("popstate"));
  };
  return {
    tela,
    pedidos,
    esperar,
    historico,
    urlAtual: () => atual.pathname + atual.search,
    voltar: () => irNoHistorico(-1),
    avancar: () => irNoHistorico(1),
    sair: () => limpezas.forEach((limpar) => limpar?.()),
  };
}

const cartao = (id, titulo = `Notícia ${id}`, ano = anoVigente()) => ({
  id,
  titulo,
  data: `${ano}-01-01`,
  resumo: "",
  categoria: "",
});

test("digitar não cria histórico por letra, busca do topo sincroniza e voltar/avançar restauram estado", async (t) => {
  const ano = String(anoVigente());
  const iniciais = {
    itens: [cartao(3), cartao(2)],
    total: 4,
    pagina: 1,
    porPagina: 12,
    proximo: `${ano}-01-01_2`,
    anos: [anoVigente(), anoVigente() - 1],
  };
  const { tela, pedidos, esperar, historico, urlAtual, voltar, avancar, sair } =
    await montarListaComNavegador(t, "/noticias", iniciais, "", ano);

  // monta os ouvintes de janela
  tela();

  // digitar letra por letra espera a pausa antes de gravar no endereço e nunca cria histórico por letra
  tela().mudarBusca("c");
  tela().mudarBusca("co");
  tela().mudarBusca("cop");
  tela().mudarBusca("copa");
  assert.equal(historico.pushCount, 0);
  assert.equal(historico.replaceCount, 0);
  assert.equal(urlAtual(), "/noticias");
  await esperar(350);
  assert.equal(historico.pushCount, 0);
  assert.equal(historico.replaceCount, 1);
  assert.equal(urlAtual(), "/noticias?busca=copa");
  assert.equal(pedidos.length, 1);
  pedidos[0].responder({ ...iniciais, itens: [cartao(10, "Copa")], total: 1, proximo: null });
  await esperar();
  assert.equal(tela().total, 1);

  // buscar pelo cabeçalho já em /noticias atualiza campo, lista, contagem e histórico
  globalThis.window.dispatchEvent(
    new CustomEvent("gecep-busca-noticias", { detail: { busca: "esporte" } }),
  );
  await esperar();
  assert.equal(tela().busca, "esporte");
  assert.equal(urlAtual(), "/noticias?busca=esporte");
  assert.equal(historico.pushCount, 1);
  assert.equal(pedidos.length, 2);
  assert.equal(pedidos[1].url.get("busca"), "esporte");
  pedidos[1].responder({
    ...iniciais,
    itens: [cartao(20, "Esporte")],
    total: 15,
    proximo: `${ano}-01-01_20`,
  });
  await esperar();
  assert.deepEqual(
    tela().noticias.map((n) => n.id),
    [20],
  );
  assert.equal(tela().total, 15);

  // ver mais grava a página aberta na url sem criar histórico extra
  tela().verMais();
  await esperar();
  pedidos[2].responder({ ...iniciais, itens: [cartao(19, "Esporte 2")], total: 15, proximo: null });
  await esperar();
  assert.equal(urlAtual(), "/noticias?busca=esporte&pagina=2");
  assert.equal(historico.pushCount, 1);

  // repetir exatamente o mesmo termo no cabeçalho continua sincronizando
  tela().mudarBusca("outro");
  globalThis.window.dispatchEvent(
    new CustomEvent("gecep-busca-noticias", { detail: { busca: "esporte" } }),
  );
  await esperar();
  assert.equal(tela().busca, "esporte");
  assert.equal(urlAtual(), "/noticias?busca=esporte");
  pedidos.at(-1).responder({ ...iniciais, itens: [cartao(20, "Esporte")], total: 15, proximo: null });
  await esperar();

  // enviar busca vazia pelo cabeçalho limpa filtro, campo e endereço
  globalThis.window.dispatchEvent(
    new CustomEvent("gecep-busca-noticias", { detail: { busca: "" } }),
  );
  await esperar();
  assert.equal(tela().busca, "");
  assert.equal(urlAtual(), "/noticias");
  pedidos.at(-1).responder({ ...iniciais, itens: [cartao(3), cartao(2)], total: 4, proximo: null });
  await esperar();

  // mudar o ano grava no endereço e cria ponto no histórico
  tela().mudarAno(String(anoVigente() - 1));
  await esperar();
  assert.equal(urlAtual(), `/noticias?ano=${anoVigente() - 1}`);
  pedidos.at(-1).responder({ ...iniciais, itens: [cartao(5, "Antiga", anoVigente() - 1)], total: 1, proximo: null });
  await esperar();
  assert.equal(tela().ano, String(anoVigente() - 1));

  // voltar restaura o estado anterior (ano vigente, sem busca)
  voltar();
  await esperar();
  assert.equal(tela().ano, ano);
  assert.equal(tela().busca, "");
  pedidos.at(-1).responder({ ...iniciais, itens: [cartao(3), cartao(2)], total: 4, proximo: null });
  await esperar();
  assert.deepEqual(
    tela().noticias.map((n) => n.id),
    [3, 2],
  );

  // avançar restaura o ano anterior novamente
  avancar();
  await esperar();
  assert.equal(tela().ano, String(anoVigente() - 1));
  pedidos.at(-1).responder({ ...iniciais, itens: [cartao(5, "Antiga", anoVigente() - 1)], total: 1, proximo: null });
  await esperar();
  assert.deepEqual(
    tela().noticias.map((n) => n.id),
    [5],
  );

  sair();
});

test("A+ aplica antes da página aparecer usando o nonce já existente sem afrouxar a CSP", async (t) => {
  const portal = await abrirPortalMemoria();
  t.after(() => portal.fechar());
  const resposta = await portal.chamar("/", visitante());
  const politica = resposta.headers.get("content-security-policy") ?? "";
  assert.match(politica, /script-src 'self' 'nonce-([^']+)'/);
  assert.doesNotMatch(politica, /script-src[^;]*'unsafe-inline'/);
  const nonce = politica.match(/script-src 'self' 'nonce-([^']+)'/)[1];
  const html = await resposta.text();

  // script de A+ vem no head com o nonce da resposta e protegido contra armazenamento bloqueado
  const cabeca = html.match(/<head>[\s\S]*?<\/head>/)?.[0] ?? "";
  assert.ok(cabeca.includes(`nonce="${nonce}"`), "script inicial de A+ precisa usar o nonce da CSP");
  assert.match(cabeca, /texto-maior/);
  assert.match(cabeca, /try\s*\{[\s\S]*?localStorage[\s\S]*?\}\s*catch/);

  // o estilo aceita a classe em html antes de o corpo existir e mantém a regra anterior
  const css = await readFile("app/estilos/base.css", "utf8");
  assert.match(css, /html\.texto-maior\s*\{\s*font-size:\s*112\.5%;\s*--fator-texto:\s*1\.125;/);
});

test("recusa do replaceState não impede a busca e sair antes da pausa grava o termo no endereço", async (t) => {
  const ano = String(anoVigente());
  const iniciais = {
    itens: [cartao(3), cartao(2)],
    total: 4,
    pagina: 1,
    porPagina: 12,
    proximo: null,
    anos: [anoVigente()],
  };

  // 1. se o navegador recusar replaceState (como o limite do Safari), a busca continua funcionando
  const cenarioErro = await montarListaComNavegador(t, "/noticias", iniciais, "", ano);
  cenarioErro.tela();
  const originalReplace = globalThis.window.history.replaceState;
  globalThis.window.history.replaceState = () => {
    throw new DOMException("Limite de trocas de endereço atingido", "SecurityError");
  };
  cenarioErro.tela().mudarBusca("robótica");
  await cenarioErro.esperar(350);
  assert.equal(cenarioErro.pedidos.length, 1);
  assert.equal(cenarioErro.pedidos[0].url.get("busca"), "robótica");
  cenarioErro.pedidos[0].responder({
    ...iniciais,
    itens: [cartao(77, "Robótica")],
    total: 1,
    proximo: null,
  });
  await cenarioErro.esperar();
  assert.deepEqual(
    cenarioErro.tela().noticias.map((n) => n.id),
    [77],
  );
  assert.equal(cenarioErro.tela().total, 1);
  assert.equal(cenarioErro.tela().completa, true);
  globalThis.window.history.replaceState = originalReplace;
  cenarioErro.sair();

  // 2. clicar/sair antes da pausa grava o texto digitado no endereço para o voltar restaurar
  const cenarioSaida = await montarListaComNavegador(t, "/noticias", iniciais, "", ano);
  cenarioSaida.tela();
  cenarioSaida.tela().mudarBusca("feira");
  assert.equal(cenarioSaida.historico.replaceCount, 0);
  assert.equal(cenarioSaida.urlAtual(), "/noticias");
  globalThis.window.dispatchEvent(new Event("pagehide"));
  assert.equal(cenarioSaida.historico.replaceCount, 1);
  assert.equal(cenarioSaida.urlAtual(), "/noticias?busca=feira");
  cenarioSaida.sair();
});

test("tentar novamente repete a quantidade de páginas do pedido que falhou", async (t) => {
  const ano = String(anoVigente());
  const iniciais = {
    itens: [cartao(3), cartao(2)],
    total: 40,
    pagina: 1,
    porPagina: 12,
    proximo: `${ano}-01-01_2`,
    anos: [anoVigente()],
  };
  const { tela, pedidos, esperar, sair } = await montarListaComNavegador(
    t,
    "/noticias",
    iniciais,
    "",
    ano,
    1,
  );
  tela();

  // simula volta no histórico para uma URL com 3 páginas abertas cujo pedido falha
  globalThis.window.history.pushState(null, "", "/noticias?pagina=3");
  globalThis.window.dispatchEvent(new Event("popstate"));
  await esperar();
  assert.equal(pedidos.length, 1);
  assert.equal(pedidos[0].url.get("paginas"), "3");
  pedidos[0].responder({ erro: "falha" }, 500);
  await esperar();
  assert.equal(tela().falha, true);

  // tentar novamente precisa pedir 3 páginas (e não paginasIniciais=1)
  tela().tentar();
  await esperar();
  assert.equal(pedidos.length, 2);
  assert.equal(pedidos[1].url.get("paginas"), "3");
  pedidos[1].responder({ ...iniciais, itens: [cartao(3), cartao(2), cartao(1)] });
  await esperar();
  assert.equal(tela().falha, false);

  // depois de nova busca (1 página) que falha, tentar novamente pede 1 página (e não 3)
  tela().mudarBusca("festa");
  await esperar(350);
  assert.equal(pedidos.length, 3);
  assert.equal(pedidos[2].url.has("paginas"), false);
  pedidos[2].responder({ erro: "falha" }, 500);
  await esperar();
  tela().tentar();
  await esperar();
  assert.equal(pedidos.length, 4);
  assert.equal(pedidos[3].url.has("paginas"), false);
  sair();
});

test("erro de login mantém login e Acesso geral sem expor login na URL nem devolver senha", async (t) => {
  const portal = await abrirPortalMemoria();
  t.after(() => portal.fechar());

  // 1. login existente com senha errada e acesso geral marcado
  const jarExistente = new Map();
  const senhaErrada = "SenhaErradaSuperSecreta99!";
  const resExistente = await portal.chamar("/api/login", {
    method: "POST",
    jar: jarExistente,
    esperado: 303,
    formulario: {
      login: "admin",
      senha: senhaErrada,
      geral: "1",
      returnTo: "/painel",
    },
  });
  const destinoExistente = resExistente.headers.get("location") ?? "";
  assert.equal(destinoExistente.includes("admin"), false, "login nunca pode ir na URL");
  assert.equal(destinoExistente.includes(senhaErrada), false, "senha nunca pode ir na URL");
  assert.match(destinoExistente, /geral=1/);

  const cookieTentativa = resExistente.headers
    .getSetCookie()
    .find((item) => item.startsWith("gecep_login_tentativa="));
  assert.ok(cookieTentativa, "cookie temporário do login precisa ser enviado");
  assert.match(cookieTentativa, /HttpOnly/i);
  assert.match(cookieTentativa, /SameSite=Lax/i);
  assert.match(cookieTentativa, /Path=\/login/i);
  assert.match(cookieTentativa, /Max-Age=60/i);

  const urlExistente = new URL(destinoExistente, "http://localhost");
  const htmlExistente = await (
    await portal.chamar(`${urlExistente.pathname}${urlExistente.search}`, {
      jar: jarExistente,
      esperado: 200,
    })
  ).text();
  assert.match(
    htmlExistente,
    /<input[^>]*name="login"[^>]*value="admin"|<input[^>]*value="admin"[^>]*name="login"/,
  );
  assert.match(htmlExistente, /<input[^>]*name="geral"[^>]*checked/i);
  assert.equal(htmlExistente.includes(senhaErrada), false, "senha nunca volta no HTML");

  // 2. login inexistente recebe exatamente a mesma mensagem e também volta preenchido
  const jarInexistente = new Map();
  const resInexistente = await portal.chamar("/api/login", {
    method: "POST",
    jar: jarInexistente,
    esperado: 303,
    formulario: {
      login: "andré",
      senha: senhaErrada,
      returnTo: "/painel",
    },
  });
  const destinoInexistente = resInexistente.headers.get("location") ?? "";
  assert.equal(destinoInexistente.includes("andr"), false, "login nunca pode ir na URL");
  const urlInexistente = new URL(destinoInexistente, "http://localhost");
  const htmlInexistente = await (
    await portal.chamar(`${urlInexistente.pathname}${urlInexistente.search}`, {
      jar: jarInexistente,
      esperado: 200,
    })
  ).text();
  assert.match(
    htmlInexistente,
    /<input[^>]*name="login"[^>]*value="andré"|<input[^>]*value="andré"[^>]*name="login"/,
  );
  const extrairErro = (html) => html.match(/class="erro-login">([^<]+)<\/p>/)?.[1];
  assert.equal(extrairErro(htmlExistente), extrairErro(htmlInexistente));

  // 3. visitar /login sem erro não reaproveita o login antigo
  const semErro = await (
    await portal.chamar("/login", { jar: jarExistente, esperado: 200 })
  ).text();
  assert.doesNotMatch(
    semErro,
    /<input[^>]*name="login"[^>]*value="admin"|<input[^>]*value="admin"[^>]*name="login"/,
  );

  // 4. cookie adulterado ou malformado nunca vira código na página
  for (const adulterado of [
    encodeURIComponent('"><script>alert(1)</script>'),
    "%ZZinvalido",
    "a".repeat(200),
  ]) {
    const jarAdulterado = new Map([["gecep_login_tentativa", adulterado]]);
    const htmlAdulterado = await (
      await portal.chamar("/login?erro=1", { jar: jarAdulterado, esperado: 200 })
    ).text();
    assert.equal(htmlAdulterado.includes("<script>alert(1)</script>"), false);
  }

  // 5. parâmetros repetidos em /login não quebram a página
  await portal.chamar("/login?erro=1&erro=2&geral=1&geral=0&returnTo=/painel&returnTo=/", {
    jar: new Map(),
    esperado: 200,
  });
});
