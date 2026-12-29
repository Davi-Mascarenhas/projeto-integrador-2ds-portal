import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import zlib from "node:zlib";
import { abrirPortalMemoria } from "./apoio/portal-memoria.mjs";
import { anoVigente } from "./apoio/relogio.mjs";

const LIMITE_BROTLI_PUBLICO = 20 * 1024;
const PASTA_CSS_BUILD = path.resolve("dist/client/_next/static/css");

// extrai os endereços únicos de folhas de estilo emitidos no html renderizado
function extrairFolhasHtml(html) {
  const encontradas = [];
  for (const trecho of html.matchAll(/<link\b[^>]*rel=["']stylesheet["'][^>]*>/gi)) {
    const href = trecho[0].match(/href=["']([^"']+\.css(?:\?[^"']*)?)["']/i)?.[1];
    if (!href) continue;
    const limpo = href.split("?")[0];
    if (!encontradas.includes(limpo)) encontradas.push(limpo);
  }
  return encontradas;
}

// lê o manifesto gerado pelo build para conferir os chunks de cada rota
async function lerManifestoAtivos() {
  const texto = await readFile("dist/server/__vite_rsc_assets_manifest.js", "utf8");
  return JSON.parse(texto.replace(/^export default\s+/, "").replace(/;\s*$/, ""));
}

// mede o tamanho total em brotli de uma lista de folhas do build
async function medirBrotliFolhas(folhas, cache) {
  let total = 0;
  for (const href of folhas) {
    if (!cache.has(href)) {
      const arquivo = path.join("dist/client", href.replace(/^\/+/, ""));
      const buf = await readFile(arquivo);
      cache.set(href, {
        texto: buf.toString("utf8"),
        brotli: zlib.brotliCompressSync(buf).length,
      });
    }
    total += cache.get(href).brotli;
  }
  return total;
}

// prepara itens públicos para medir também as rotas de detalhe
async function prepararRotasDetalhe(portal) {
  const ano = anoVigente();
  const { chamar } = portal;

  const noticia = (
    await (
      await chamar("/api/conteudo", {
        method: "POST",
        esperado: 201,
        corpo: {
          tipo: "noticias",
          publicado: true,
          dados: {
            titulo: "Notícia para conferência de estilos",
            data: `${ano}-05-10`,
            categoria: "Comunicado",
            resumo: "Resumo curto.",
            conteudo: "Conteúdo completo.",
          },
        },
      })
    ).json()
  ).item;

  const evento = (
    await (
      await chamar("/api/eventos", {
        method: "POST",
        esperado: 201,
        corpo: {
          dados: {
            titulo: "Evento para conferência de estilos",
            descricaoCurta: "Descrição curta.",
            dataInicial: `${ano}-08-15`,
            situacao: "proximo",
            publicado: true,
          },
        },
      })
    ).json()
  ).item;

  const reuniao = (
    await (
      await chamar("/api/reunioes", {
        method: "POST",
        esperado: 201,
        corpo: {
          dados: {
            titulo: "Reunião para conferência de estilos",
            tipo: "representantes",
            data: `${ano}-08-20`,
            situacao: "agendada",
            publicado: true,
          },
        },
      })
    ).json()
  ).item;

  const campeonato = (
    await (
      await chamar("/api/interclasses", {
        method: "POST",
        esperado: 201,
        corpo: {
          dados: {
            nome: "Interclasse para conferência de estilos",
            edicao: `${ano}`,
            ano,
            modalidade: "Futsal",
            formato: "mata_mata",
            situacao: "em_andamento",
            publicado: true,
            chavePublicada: true,
          },
        },
      })
    ).json()
  ).item;

  const pA = (
    await (
      await chamar("/api/interclasses", {
        method: "POST",
        esperado: 201,
        corpo: {
          entidade: "participantes",
          campeonatoId: campeonato.id,
          dados: { nome: "3A", nomeExibicao: "3A", posicaoInicial: 1 },
        },
      })
    ).json()
  ).item;

  const pB = (
    await (
      await chamar("/api/interclasses", {
        method: "POST",
        esperado: 201,
        corpo: {
          entidade: "participantes",
          campeonatoId: campeonato.id,
          dados: { nome: "2B", nomeExibicao: "2B", posicaoInicial: 2 },
        },
      })
    ).json()
  ).item;

  const fase = (
    await (
      await chamar("/api/interclasses", {
        method: "POST",
        esperado: 201,
        corpo: {
          entidade: "fases",
          campeonatoId: campeonato.id,
          dados: { nome: "Final", ordem: 1, tipo: "eliminatoria", publicado: true },
        },
      })
    ).json()
  ).item;

  const partida = (
    await (
      await chamar("/api/interclasses", {
        method: "POST",
        esperado: 201,
        corpo: {
          entidade: "partidas",
          campeonatoId: campeonato.id,
          dados: {
            faseId: fase.id,
            ordem: 1,
            participanteAId: pA.id,
            participanteBId: pB.id,
            situacao: "agendada",
            publicado: true,
          },
        },
      })
    ).json()
  ).item;

  return { noticia, evento, reuniao, campeonato, partida };
}

test("cada página pública carrega menos de 20 KB em brotli de CSS no build", async (t) => {
  const portal = await abrirPortalMemoria();
  t.after(() => portal.fechar());
  const { noticia, evento, reuniao, campeonato, partida } = await prepararRotasDetalhe(portal);

  const rotasPublicas = [
    ["/", 200],
    ["/noticias", 200],
    [`/noticias/${noticia.id}`, 200],
    ["/o-gecep", 200],
    ["/gestao", 200],
    ["/estatuto", 200],
    ["/crt", 200],
    ["/representantes", 200],
    ["/calendario", 200],
    ["/cantina", 200],
    ["/eventos", 200],
    ["/eventos/internos", 200],
    [`/eventos/internos/${evento.slug}`, 200],
    ["/eventos/interclasses", 200],
    [`/eventos/interclasses/${campeonato.slug}`, 200],
    [`/eventos/interclasses/${campeonato.slug}/jogos/${partida.id}`, 200],
    ["/eventos/reunioes", 200],
    [`/eventos/reunioes/${reuniao.slug}`, 200],
    ["/projetos", 200],
    ["/transparencia", 200],
    ["/sugestoes", 200],
    ["/contato", 200],
    ["/documentos", 200],
    ["/mapa-do-colegio", 200],
    ["/privacidade", 200],
    ["/login", 200],
    ["/nao-existe", 404],
  ];

  const cache = new Map();
  for (const [rota, statusEsperado] of rotasPublicas) {
    const resposta = await portal.chamar(rota, { jar: new Map(), esperado: statusEsperado });
    const html = await resposta.text();
    const folhas = extrairFolhasHtml(html);
    assert.ok(folhas.length >= 1, `${rota} deve carregar pelo menos a folha base`);
    const bytesBrotli = await medirBrotliFolhas(folhas, cache);
    assert.ok(
      bytesBrotli < LIMITE_BROTLI_PUBLICO,
      `${rota} carregou ${(bytesBrotli / 1024).toFixed(2)} KB brotli de CSS (limite: 20 KB): ${folhas.join(", ")}`,
    );
  }
});

test("folhas exclusivas do painel não são carregadas em nenhuma página pública", async (t) => {
  const manifesto = await lerManifestoAtivos();
  const folhasExclusivasPainel = new Set(manifesto.serverResources?.["app/painel/page.tsx"]?.css ?? []);
  assert.ok(
    folhasExclusivasPainel.size >= 1,
    "o build deve gerar folha própria para app/painel/page.tsx",
  );

  // inclui também as folhas exclusivas de componentes do painel (app/componentes/*.css)
  for (const deps of Object.values(manifesto.clientReferenceDeps ?? {})) {
    for (const css of deps.css ?? []) {
      const arquivo = path.join("dist/client", css.replace(/^\/+/, ""));
      const texto = await readFile(arquivo, "utf8");
      if (
        /\.lista-mensagens-painel\b|\.cargos-busca\b|\.consulta-filtros\b|\.membros-presentes__escolha\b/.test(
          texto,
        )
      ) {
        folhasExclusivasPainel.add(css);
      }
    }
  }

  const portal = await abrirPortalMemoria();
  t.after(() => portal.fechar());
  const { noticia, evento, reuniao, campeonato, partida } = await prepararRotasDetalhe(portal);

  const rotasPublicas = [
    ["/", 200],
    ["/noticias", 200],
    [`/noticias/${noticia.id}`, 200],
    ["/o-gecep", 200],
    ["/gestao", 200],
    ["/estatuto", 200],
    ["/crt", 200],
    ["/representantes", 200],
    ["/calendario", 200],
    ["/cantina", 200],
    ["/eventos", 200],
    ["/eventos/internos", 200],
    [`/eventos/internos/${evento.slug}`, 200],
    ["/eventos/interclasses", 200],
    [`/eventos/interclasses/${campeonato.slug}`, 200],
    [`/eventos/interclasses/${campeonato.slug}/jogos/${partida.id}`, 200],
    ["/eventos/reunioes", 200],
    [`/eventos/reunioes/${reuniao.slug}`, 200],
    ["/projetos", 200],
    ["/transparencia", 200],
    ["/sugestoes", 200],
    ["/contato", 200],
    ["/documentos", 200],
    ["/mapa-do-colegio", 200],
    ["/privacidade", 200],
    ["/login", 200],
    ["/nao-existe", 404],
  ];

  const seletoresExclusivosPainel = [
    /\.menu-painel\b/,
    /\.area-painel\b/,
    /\.pev-painel\b/,
    /\.pev-cartao\b/,
    /\.lista-mensagens-painel\b/,
    /\.grade-documentos-oficiais\b/,
    /\.entrada-historico\b/,
    /\.cargos-busca\b/,
  ];

  const cacheTexto = new Map();
  for (const [rota, statusEsperado] of rotasPublicas) {
    const resposta = await portal.chamar(rota, { jar: new Map(), esperado: statusEsperado });
    const html = await resposta.text();
    const folhas = extrairFolhasHtml(html);

    for (const href of folhas) {
      assert.equal(
        folhasExclusivasPainel.has(href),
        false,
        `${rota} não pode carregar folha do painel: ${href}`,
      );
      if (!cacheTexto.has(href)) {
        const arquivo = path.join("dist/client", href.replace(/^\/+/, ""));
        cacheTexto.set(href, await readFile(arquivo, "utf8"));
      }
      const css = cacheTexto.get(href);
      for (const padrao of seletoresExclusivosPainel) {
        assert.doesNotMatch(
          css,
          padrao,
          `${rota} carregou seletor exclusivo do painel (${padrao}) em ${href}`,
        );
      }
    }
  }
});

test("regras órfãs removidas não aparecem no CSS compilado", async () => {
  const arquivos = (await readdir(PASTA_CSS_BUILD)).filter((nome) => nome.endsWith(".css"));
  assert.ok(arquivos.length > 0, "o build deve gerar folhas css");
  const conteudo = (
    await Promise.all(arquivos.map((nome) => readFile(path.join(PASTA_CSS_BUILD, nome), "utf8")))
  ).join("\n");

  for (const removida of [
    /\.banner-principal\b/,
    /\.pontos-banner\b/,
    /\.chave-mobile\b/,
    /\.cabecalho-chave\b/,
    /\.lista-metas-exemplo\b/,
    /\.pev-nota-privacidade\b/,
  ]) {
    assert.doesNotMatch(conteudo, removida, `regra órfã ainda presente no build: ${removida}`);
  }
});

// exceções documentadas de regras em folhas não carregadas que têm cobertura própria na página pública
const EXCECOES_CLASSES_NAO_CARREGADAS = [
  {
    folha: "app/painel-eventos.css",
    seletor: /^\.pev-botao(?::(?:hover|focus-visible|disabled))?$/,
    paginas: /^app\/eventos\/interclasses\//,
    motivo:
      "o único botão público com .pev-botao fica dentro de .ic-tela-cheia-barra em ChaveInterativa.tsx e é coberto por app/interclasses.css",
  },
];

function listarArquivosRecursivo(pasta, filtro) {
  const encontrados = [];
  for (const entrada of readdirSync(pasta)) {
    const caminho = path.posix.join(pasta, entrada);
    if (statSync(caminho).isDirectory()) {
      encontrados.push(...listarArquivosRecursivo(caminho, filtro));
    } else if (filtro(caminho)) {
      encontrados.push(caminho);
    }
  }
  return encontrados.sort();
}

function dividirSeletoresCss(texto) {
  const partes = [];
  let atual = "";
  let nivel = 0;
  for (const ch of texto) {
    if (ch === "(") nivel++;
    else if (ch === ")") nivel--;
    if (ch === "," && nivel === 0) {
      partes.push(atual.trim().replace(/\s+/g, " "));
      atual = "";
    } else {
      atual += ch;
    }
  }
  if (atual.trim()) partes.push(atual.trim().replace(/\s+/g, " "));
  return partes;
}

function extrairRegrasCss(texto) {
  const limpo = texto.replace(/\/\*[\s\S]*?\*\//g, "");
  const regras = [];
  let i = 0;

  function ler(contexto) {
    while (i < limpo.length) {
      while (i < limpo.length && /\s/.test(limpo[i])) i++;
      if (i >= limpo.length) break;
      if (limpo[i] === "}") {
        i++;
        return;
      }
      const ini = i;
      while (i < limpo.length && limpo[i] !== "{" && limpo[i] !== ";" && limpo[i] !== "}") i++;
      if (i >= limpo.length) break;
      if (limpo[i] === ";") {
        i++;
        continue;
      }
      if (limpo[i] === "}") {
        i++;
        return;
      }
      const cab = limpo.slice(ini, i).trim().replace(/\s+/g, " ");
      i++;
      if (cab.startsWith("@media") || cab.startsWith("@supports")) {
        ler(cab);
        continue;
      }
      const cIni = i;
      let prof = 1;
      while (i < limpo.length && prof > 0) {
        if (limpo[i] === "{") prof++;
        else if (limpo[i] === "}") prof--;
        i++;
      }
      if (!cab.startsWith("@")) {
        regras.push({ contexto, seletores: dividirSeletoresCss(cab), corpo: limpo.slice(cIni, i - 1).trim() });
      }
    }
  }

  ler("");
  return regras;
}

function coletarDependenciasPagina(arquivo, visitados, folhas) {
  if (visitados.has(arquivo) || !existsSync(arquivo)) return;
  visitados.add(arquivo);
  const texto = readFileSync(arquivo, "utf8");
  const dir = path.posix.dirname(arquivo);
  for (const m of texto.matchAll(/(?:import|export)\s+(?:[^;]*?\bfrom\s+)?["'](\.[^"']+)["']/g)) {
    const base = path.posix.normalize(path.posix.join(dir, m[1]));
    if (base.endsWith(".css")) {
      if (existsSync(base)) folhas.add(base);
      continue;
    }
    for (const ext of ["", ".tsx", ".ts", "/index.tsx", "/index.ts"]) {
      const candidato = base + ext;
      if (existsSync(candidato) && statSync(candidato).isFile()) {
        coletarDependenciasPagina(candidato, visitados, folhas);
        break;
      }
    }
  }
}

test("nenhuma página pública deixa de carregar folha com regra para classes que ela usa", () => {
  const todasFolhas = listarArquivosRecursivo("app", (f) => f.endsWith(".css"));
  const regrasPorFolha = new Map(
    todasFolhas.map((f) => [f, extrairRegrasCss(readFileSync(f, "utf8"))]),
  );

  const paginasPublicas = [
    ...listarArquivosRecursivo("app", (f) => f.endsWith("/page.tsx") || f === "app/page.tsx"),
    "app/not-found.tsx",
    "app/error.tsx",
    "app/global-error.tsx",
  ].filter((f) => !f.startsWith("app/painel/"));

  const faltantes = [];

  for (const pagina of paginasPublicas) {
    const visitados = new Set();
    const folhasCarregadas = new Set();
    coletarDependenciasPagina(pagina, visitados, folhasCarregadas);

    if (pagina !== "app/global-error.tsx") {
      let pasta = path.posix.dirname(pagina);
      while (true) {
        const layout = path.posix.join(pasta, "layout.tsx");
        if (existsSync(layout)) coletarDependenciasPagina(layout, visitados, folhasCarregadas);
        if (pasta === "app") break;
        pasta = path.posix.dirname(pasta);
      }
    }

    // coleta identificadores citados nas strings dos componentes .tsx da página
    const tokens = new Set();
    for (const arq of visitados) {
      if (!arq.endsWith(".tsx")) continue;
      const semComentarios = readFileSync(arq, "utf8")
        .replace(/\/\/[^\n]*/g, "")
        .replace(/\/\*[\s\S]*?\*\//g, "");
      for (const m of semComentarios.matchAll(/"([^"\n]*)"|'([^'\n]*)'|`([^`]*)`/g)) {
        const literal = m[1] ?? m[2] ?? m[3] ?? "";
        for (const tok of literal.matchAll(/[A-Za-z_][\w-]*/g)) {
          tokens.add(tok[0]);
        }
      }
    }

    for (const [folha, regras] of regrasPorFolha.entries()) {
      if (folhasCarregadas.has(folha)) continue;
      for (const regra of regras) {
        for (const sel of regra.seletores) {
          const classes = [...sel.matchAll(/\.(-?[A-Za-z_][\w-]*)/g)].map((m) => m[1]);
          const ids = [...sel.matchAll(/#([A-Za-z][\w-]*)/g)].map((m) => m[1]);
          const casaClasses = classes.length > 0 && classes.every((c) => tokens.has(c));
          const semClasseNemId =
            classes.length === 0 &&
            ids.length === 0 &&
            !/^(from|to|\d)/.test(sel) &&
            !regra.contexto.startsWith("@keyframes");
          if (!casaClasses && !semClasseNemId) continue;

          const excecao = EXCECOES_CLASSES_NAO_CARREGADAS.some(
            (e) => e.folha === folha && e.seletor.test(sel) && e.paginas.test(pagina),
          );
          if (excecao) continue;

          faltantes.push(
            `${pagina} usa ${sel} (${regra.contexto || "base"}), mas não carrega ${folha}`,
          );
        }
      }
    }
  }

  assert.deepEqual(
    faltantes,
    [],
    `regras em folhas não carregadas para classes usadas nas páginas públicas:\n${faltantes.join("\n")}`,
  );
});
