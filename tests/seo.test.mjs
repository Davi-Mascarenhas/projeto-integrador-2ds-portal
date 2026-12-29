import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { unstable_readConfig } from "wrangler";
import { ambienteDaRequisicao } from "../worker/ambiente.ts";
import { enderecoPortal } from "../app/lib/endereco-portal.ts";
import { abrirPortalMemoria } from "./apoio/portal-memoria.mjs";
import { anoVigente } from "./apoio/relogio.mjs";

const DOMINIO = "https://portal.gecep.exemplo.br";

function extrairLinksRel(html, rel) {
  const encontrados = [];
  const padrao = new RegExp(`<link\\b[^>]*\\brel="${rel}"[^>]*>`, "gi");
  for (const tag of html.match(padrao) ?? []) {
    const href = tag.match(/\bhref="([^"]*)"/i)?.[1];
    if (href !== undefined) encontrados.push(href);
  }
  return encontrados;
}

function extrairMeta(html, atributo, nome) {
  const encontrados = [];
  const padrao = new RegExp(`<meta\\b[^>]*\\b${atributo}="${nome}"[^>]*>`, "gi");
  for (const tag of html.match(padrao) ?? []) {
    const content = tag.match(/\bcontent="([^"]*)"/i)?.[1];
    if (content !== undefined) encontrados.push(content);
  }
  return encontrados;
}

function extrairLocsSitemap(xml) {
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
}

function pngMinimoValido() {
  return Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a8r8AAAAASUVORK5CYII=",
    "base64",
  );
}

test("enderecoPortal aceita apenas https completo sem usuário, senha, caminho, busca ou fragmento", () => {
  assert.equal(enderecoPortal(), null);

  for (const [entrada, esperado] of [
    ["https://gecep.exemplo.edu.br", "https://gecep.exemplo.edu.br"],
    ["https://gecep.exemplo.edu.br/", "https://gecep.exemplo.edu.br"],
    ["  https://portal.gecep.pr.gov.br  ", "https://portal.gecep.pr.gov.br"],
    ["https://gecep.exemplo.edu.br:8443", "https://gecep.exemplo.edu.br:8443"],
  ]) {
    const resultado = ambienteDaRequisicao.run({ ENDERECO_PORTAL: entrada }, () =>
      enderecoPortal(),
    );
    assert.ok(resultado instanceof URL, `deveria aceitar ${entrada}`);
    assert.equal(resultado.origin, esperado);
  }

  for (const invalido of [
    undefined,
    "",
    "   ",
    "http://gecep.exemplo.edu.br",
    "ftp://gecep.exemplo.edu.br",
    "gecep.exemplo.edu.br",
    "https://usuario@gecep.exemplo.edu.br",
    "https://usuario:senha@gecep.exemplo.edu.br",
    "https://@gecep.exemplo.edu.br",
    "https://gecep.exemplo.edu.br/portal",
    "https://gecep.exemplo.edu.br//",
    "https://gecep.exemplo.edu.br?a=1",
    "https://gecep.exemplo.edu.br/?",
    "https://gecep.exemplo.edu.br#topo",
    "https://gecep.exemplo.edu.br/#",
    "https://gecep.exemplo.edu.br\\caminho",
    "javascript:alert(1)",
  ]) {
    const resultado = ambienteDaRequisicao.run(
      invalido === undefined ? {} : { ENDERECO_PORTAL: invalido },
      () => enderecoPortal(),
    );
    assert.equal(resultado, null, `deveria rejeitar ${String(invalido)}`);
  }
});

test("sem ENDERECO_PORTAL não emite canônico nem Open Graph, bloqueia robôs e responde 404 no sitemap", async () => {
  const portal = await abrirPortalMemoria();
  try {
    const visitante = new Map();

    for (const rota of ["/", "/noticias?busca=copa&ano=2025", "/transparencia?ano=2025", "/privacidade"]) {
      const resposta = await portal.responder(
        new Request(`http://localhost${rota}`, {
          headers: { host: "malicioso.exemplo.com", "x-forwarded-host": "malicioso.exemplo.com" },
        }),
      );
      assert.equal(resposta.status, 200, `esperava 200 em ${rota}`);
      const html = await resposta.text();
      assert.deepEqual(extrairLinksRel(html, "canonical"), [], `não deve ter canônico em ${rota}`);
      assert.deepEqual(extrairMeta(html, "property", "og:url"), [], `não deve ter og:url em ${rota}`);
      assert.deepEqual(extrairMeta(html, "property", "og:image"), [], `não deve ter og:image em ${rota}`);
      assert.doesNotMatch(html, /localhost:3000|malicioso\.exemplo\.com/i);
    }

    const robots = await portal.chamar("/robots.txt", { jar: visitante, esperado: 200 });
    assert.match(robots.headers.get("content-type") ?? "", /^text\/plain/i);
    const textoRobots = await robots.text();
    assert.match(textoRobots, /User-Agent:\s*\*/i);
    assert.match(textoRobots, /Disallow:\s*\/\s*$/m);
    assert.doesNotMatch(textoRobots, /Sitemap:/i);
    assert.doesNotMatch(textoRobots, /malicioso\.exemplo\.com/i);

    await portal.chamar("/sitemap.xml", { jar: visitante, esperado: 404 });
  } finally {
    await portal.fechar();
  }
});

test("com ENDERECO_PORTAL emite canônico limpo, Open Graph, robots.txt correto e nunca usa Host", async () => {
  const portal = await abrirPortalMemoria({
    variaveis: { ENDERECO_PORTAL: DOMINIO },
    assets: true,
  });
  try {
    const visitante = new Map();

    const casos = [
      ["/", DOMINIO],
      ["/noticias?busca=copa&ano=2025", `${DOMINIO}/noticias`],
      ["/transparencia?ano=2025", `${DOMINIO}/transparencia`],
      ["/privacidade", `${DOMINIO}/privacidade`],
      ["/gestao?ano=2025", `${DOMINIO}/gestao`],
      ["/eventos/reunioes?ano=2025", `${DOMINIO}/eventos/reunioes`],
    ];

    for (const [rota, canonicoEsperado] of casos) {
      const resposta = await portal.responder(
        new Request(`http://localhost${rota}`, {
          headers: {
            host: "malicioso.exemplo.com",
            "x-forwarded-host": "malicioso.exemplo.com",
            "user-agent": "TelegramBot (like TwitterBot)",
          },
        }),
      );
      assert.equal(resposta.status, 200, `esperava 200 em ${rota}`);
      const html = await resposta.text();
      const head = html.match(/<head>[\s\S]*?<\/head>/i)?.[0] ?? "";
      assert.doesNotMatch(html, /malicioso\.exemplo\.com/i);

      const canonicos = extrairLinksRel(head, "canonical");
      assert.deepEqual(canonicos, [canonicoEsperado], `canônico incorreto no head em ${rota}`);

      const ogTitle = extrairMeta(head, "property", "og:title");
      const ogDescription = extrairMeta(head, "property", "og:description");
      const ogUrl = extrairMeta(head, "property", "og:url");
      const ogImage = extrairMeta(head, "property", "og:image");
      assert.equal(ogTitle.length, 1, `esperava og:title em ${rota}`);
      assert.ok(ogTitle[0].length > 0);
      assert.equal(ogDescription.length, 1, `esperava og:description em ${rota}`);
      assert.ok(ogDescription[0].length > 0);
      assert.deepEqual(ogUrl, [canonicoEsperado], `og:url incorreto em ${rota}`);
      assert.equal(ogImage.length, 1, `esperava og:image em ${rota}`);
      assert.ok(ogImage[0].startsWith(`${DOMINIO}/`), `og:image deve usar o domínio oficial: ${ogImage[0]}`);

      const caminhoImagem = new URL(ogImage[0]).pathname;
      const arquivo = await stat(path.join(process.cwd(), "public", caminhoImagem.replace(/^\/+/, "")));
      assert.ok(arquivo.isFile() && arquivo.size > 0, `imagem de prévia deve existir em public/: ${caminhoImagem}`);
      await portal.chamar(caminhoImagem, { jar: visitante, esperado: 200 });
    }

    // ícone responde 200
    await portal.chamar("/icone-gecep-32-v1.png", { jar: visitante, esperado: 200 });

    // robots.txt aponta para sitemap, bloqueia /api/, libera /api/arquivos/ e não bloqueia login nem painel
    const robots = await portal.responder(
      new Request("http://localhost/robots.txt", {
        headers: { host: "malicioso.exemplo.com" },
      }),
    );
    assert.equal(robots.status, 200);
    assert.match(robots.headers.get("content-type") ?? "", /^text\/plain/i);
    const textoRobots = await robots.text();
    assert.match(textoRobots, /User-Agent:\s*\*/i);
    assert.match(textoRobots, /Allow:\s*\/api\/arquivos\/\s*$/m);
    assert.match(textoRobots, /Disallow:\s*\/api\/\s*$/m);
    assert.match(textoRobots, new RegExp(`Sitemap:\\s*${DOMINIO.replace(/\./g, "\\.")}/sitemap\\.xml`, "i"));
    assert.doesNotMatch(textoRobots, /Disallow:\s*\/(?:login|painel)\b/i);
    assert.doesNotMatch(textoRobots, /Disallow:\s*\/\s*$/m);
    assert.doesNotMatch(textoRobots, /malicioso\.exemplo\.com/i);

    // login e painel mantêm noindex (HTML e cabeçalho), sem canônico
    const login = await portal.chamar("/login", { jar: visitante, esperado: 200 });
    assert.match(login.headers.get("x-robots-tag") ?? "", /noindex/i);
    const htmlLogin = await login.text();
    assert.ok(extrairMeta(htmlLogin, "name", "robots").some((v) => /noindex/i.test(v)));
    assert.deepEqual(extrairLinksRel(htmlLogin, "canonical"), []);

    const painelSemSessao = await portal.chamar("/painel", { jar: visitante, esperado: 307 });
    assert.match(painelSemSessao.headers.get("x-robots-tag") ?? "", /noindex/i);

    const painelComSessao = await portal.chamar("/painel", { esperado: 200 });
    assert.match(painelComSessao.headers.get("x-robots-tag") ?? "", /noindex/i);
    const htmlPainel = await painelComSessao.text();
    assert.ok(extrairMeta(htmlPainel, "name", "robots").some((v) => /noindex/i.test(v)));
    assert.deepEqual(extrairLinksRel(htmlPainel, "canonical"), []);
  } finally {
    await portal.fechar();
  }
});

test("notícia com foto pública usa a própria foto no Open Graph e páginas 404 mantêm noindex sem canônico", async () => {
  const portal = await abrirPortalMemoria({
    variaveis: { ENDERECO_PORTAL: DOMINIO },
  });
  try {
    const visitante = new Map();
    const ano = anoVigente();

    // envia uma foto pelo painel
    const form = new FormData();
    form.append("arquivo", new File([pngMinimoValido()], "capa-noticia.png", { type: "image/png" }));
    const envio = await (
      await portal.chamar("/api/arquivos", { method: "POST", arquivo: form, esperado: 201 })
    ).json();

    // notícia publicada com foto do painel
    const noticiaComFoto = (
      await (
        await portal.chamar("/api/conteudo", {
          method: "POST",
          esperado: 201,
          corpo: {
            tipo: "noticias",
            publicado: true,
            dados: {
              titulo: "Notícia com foto enviada pelo painel",
              data: `${ano}-06-10`,
              categoria: "Comunicado",
              resumo: "Resumo da notícia com foto própria.",
              conteudo: "Conteúdo completo.",
              imagemUrl: envio.url,
              imagemAlt: "Foto enviada pelo painel",
              creditoImagem: "Acervo GECEP",
            },
          },
        })
      ).json()
    ).item;

    // notícia publicada sem foto (deve usar a imagem padrão de public/)
    const noticiaSemFoto = (
      await (
        await portal.chamar("/api/conteudo", {
          method: "POST",
          esperado: 201,
          corpo: {
            tipo: "noticias",
            publicado: true,
            dados: {
              titulo: "Notícia sem foto própria",
              data: `${ano}-06-11`,
              categoria: "Aviso",
              resumo: "Resumo da notícia sem foto.",
              conteudo: "Conteúdo completo.",
            },
          },
        })
      ).json()
    ).item;

    const htmlComFoto = await (
      await portal.chamar(`/noticias/${noticiaComFoto.id}`, { jar: visitante, esperado: 200 })
    ).text();
    assert.deepEqual(extrairLinksRel(htmlComFoto, "canonical"), [
      `${DOMINIO}/noticias/${noticiaComFoto.id}`,
    ]);
    assert.deepEqual(extrairMeta(htmlComFoto, "property", "og:image"), [
      `${DOMINIO}${envio.url}`,
    ]);
    assert.deepEqual(extrairMeta(htmlComFoto, "property", "og:type"), ["article"]);
    // foto enviada pelo painel continua abrindo sem login com 200
    await portal.chamar(envio.url, { jar: visitante, esperado: 200 });

    const htmlSemFoto = await (
      await portal.chamar(`/noticias/${noticiaSemFoto.id}`, { jar: visitante, esperado: 200 })
    ).text();
    assert.deepEqual(extrairLinksRel(htmlSemFoto, "canonical"), [
      `${DOMINIO}/noticias/${noticiaSemFoto.id}`,
    ]);
    const ogSemFoto = extrairMeta(htmlSemFoto, "property", "og:image");
    assert.equal(ogSemFoto.length, 1);
    assert.ok(ogSemFoto[0].startsWith(`${DOMINIO}/`));
    assert.notEqual(ogSemFoto[0], `${DOMINIO}${envio.url}`);

    // páginas 404 continuam em 404 com noindex e sem canônico
    for (const rota404 of [
      "/rota-que-nao-existe",
      "/noticias/999999",
      "/eventos/internos/evento-que-nao-existe",
      "/eventos/reunioes/reuniao-que-nao-existe",
      "/eventos/interclasses/campeonato-que-nao-existe",
      "/eventos/interclasses/campeonato-que-nao-existe/jogos/1",
    ]) {
      const resp = await portal.chamar(rota404, { jar: visitante, esperado: 404 });
      const html = await resp.text();
      assert.ok(
        extrairMeta(html, "name", "robots").some((v) => /noindex/i.test(v)),
        `esperava noindex em ${rota404}`,
      );
      assert.deepEqual(
        extrairLinksRel(html, "canonical"),
        [],
        `não deve ter canônico em 404: ${rota404}`,
      );
    }
  } finally {
    await portal.fechar();
  }
});

test("sitemap lista só páginas públicas 200, exclui rascunhos, arquivados, módulos desligados, login e painel", async () => {
  const portal = await abrirPortalMemoria({
    variaveis: { ENDERECO_PORTAL: DOMINIO },
  });
  try {
    const visitante = new Map();
    const ano = anoVigente();

    // cria itens publicados, rascunhos e arquivados em cada área
    const noticiaPublicada = (
      await (
        await portal.chamar("/api/conteudo", {
          method: "POST",
          esperado: 201,
          corpo: {
            tipo: "noticias",
            publicado: true,
            dados: {
              titulo: "Notícia publicada no sitemap",
              data: `${ano}-07-01`,
              categoria: "Comunicado",
              resumo: "Resumo.",
              conteudo: "Texto.",
            },
          },
        })
      ).json()
    ).item;

    const noticiaRascunho = (
      await (
        await portal.chamar("/api/conteudo", {
          method: "POST",
          esperado: 201,
          corpo: {
            tipo: "noticias",
            publicado: false,
            dados: {
              titulo: "Notícia rascunho fora do sitemap",
              data: `${ano}-07-02`,
              categoria: "Comunicado",
              resumo: "Resumo.",
              conteudo: "Texto.",
            },
          },
        })
      ).json()
    ).item;

    const noticiaArquivada = (
      await (
        await portal.chamar("/api/conteudo", {
          method: "POST",
          esperado: 201,
          corpo: {
            tipo: "noticias",
            publicado: true,
            dados: {
              titulo: "Notícia para arquivar",
              data: `${ano}-07-03`,
              categoria: "Comunicado",
              resumo: "Resumo.",
              conteudo: "Texto.",
            },
          },
        })
      ).json()
    ).item;
    await portal.chamar("/api/conteudo", {
      method: "PUT",
      esperado: 200,
      corpo: {
        id: noticiaArquivada.id,
        tipo: "noticias",
        publicado: false,
        dados: noticiaArquivada,
      },
    });

    const eventoPublicado = (
      await (
        await portal.chamar("/api/eventos", {
          method: "POST",
          esperado: 201,
          corpo: {
            dados: {
              titulo: "Evento publicado no sitemap",
              descricaoCurta: "Descrição curta.",
              dataInicial: `${ano}-08-10`,
              situacao: "proximo",
              publicado: true,
            },
          },
        })
      ).json()
    ).item;

    const eventoRascunho = (
      await (
        await portal.chamar("/api/eventos", {
          method: "POST",
          esperado: 201,
          corpo: {
            dados: {
              titulo: "Evento rascunho fora do sitemap",
              dataInicial: `${ano}-08-11`,
              situacao: "proximo",
              publicado: false,
            },
          },
        })
      ).json()
    ).item;

    const eventoArquivado = (
      await (
        await portal.chamar("/api/eventos", {
          method: "POST",
          esperado: 201,
          corpo: {
            dados: {
              titulo: "Evento arquivado fora do sitemap",
              dataInicial: `${ano}-08-12`,
              situacao: "encerrado",
              publicado: true,
            },
          },
        })
      ).json()
    ).item;
    await portal.chamar("/api/eventos", {
      method: "PUT",
      esperado: 200,
      corpo: { id: eventoArquivado.id, dados: { publicado: false, arquivar: true } },
    });

    const reuniaoPublicada = (
      await (
        await portal.chamar("/api/reunioes", {
          method: "POST",
          esperado: 201,
          corpo: {
            dados: {
              titulo: "Reunião publicada no sitemap",
              tipo: "representantes",
              data: `${ano}-08-20`,
              situacao: "agendada",
              publicado: true,
            },
          },
        })
      ).json()
    ).item;

    const reuniaoRascunho = (
      await (
        await portal.chamar("/api/reunioes", {
          method: "POST",
          esperado: 201,
          corpo: {
            dados: {
              titulo: "Reunião rascunho fora do sitemap",
              tipo: "representantes",
              data: `${ano}-08-21`,
              situacao: "agendada",
              publicado: false,
            },
          },
        })
      ).json()
    ).item;

    const interclassePublicado = (
      await (
        await portal.chamar("/api/interclasses", {
          method: "POST",
          esperado: 201,
          corpo: {
            dados: {
              nome: "Interclasse publicado no sitemap",
              edicao: `${ano}`,
              ano,
              modalidade: "Futsal",
              formato: "mata_mata",
              situacao: "em_andamento",
              publicado: true,
            },
          },
        })
      ).json()
    ).item;

    const interclasseRascunho = (
      await (
        await portal.chamar("/api/interclasses", {
          method: "POST",
          esperado: 201,
          corpo: {
            dados: {
              nome: "Interclasse rascunho fora do sitemap",
              edicao: `${ano}`,
              ano,
              modalidade: "Vôlei",
              formato: "mata_mata",
              situacao: "proximo",
              publicado: false,
            },
          },
        })
      ).json()
    ).item;

    // desliga o módulo de cantina e mantém calendário ligado
    await portal.chamar("/api/modulos", {
      method: "PUT",
      esperado: 200,
      corpo: {
        modulos: {
          calendario: true,
          cantina: false,
          merenda: true,
          apmf: true,
          gecep: true,
          robotica: true,
        },
      },
    });

    // página do módulo desligado deve responder 404 com noindex e sem canônico
    const cantinaDesligada = await portal.chamar("/cantina", { jar: visitante, esperado: 404 });
    const htmlCantina = await cantinaDesligada.text();
    assert.ok(extrairMeta(htmlCantina, "name", "robots").some((v) => /noindex/i.test(v)));
    assert.deepEqual(extrairLinksRel(htmlCantina, "canonical"), []);

    const respSitemap = await portal.chamar("/sitemap.xml", { jar: visitante, esperado: 200 });
    assert.match(respSitemap.headers.get("content-type") ?? "", /xml/i);
    const xml = await respSitemap.text();
    const urls = extrairLocsSitemap(xml);

    assert.ok(urls.length > 0, "sitemap não pode estar vazio");
    for (const u of urls) {
      assert.ok(u.startsWith(DOMINIO), `URL fora do domínio oficial: ${u}`);
    }

    const caminhos = new Set(urls.map((u) => new URL(u).pathname));

    // incluídos
    assert.ok(caminhos.has("/"));
    assert.ok(caminhos.has("/noticias"));
    assert.ok(caminhos.has("/transparencia"));
    assert.ok(caminhos.has("/privacidade"));
    assert.ok(caminhos.has("/calendario"));
    assert.ok(caminhos.has(`/noticias/${noticiaPublicada.id}`));
    assert.ok(caminhos.has(`/eventos/internos/${eventoPublicado.slug}`));
    assert.ok(caminhos.has(`/eventos/reunioes/${reuniaoPublicada.slug}`));
    assert.ok(caminhos.has(`/eventos/interclasses/${interclassePublicado.slug}`));

    // excluídos
    assert.equal(caminhos.has("/cantina"), false);
    assert.equal(caminhos.has("/login"), false);
    assert.equal(caminhos.has("/painel"), false);
    assert.equal(caminhos.has(`/noticias/${noticiaRascunho.id}`), false);
    assert.equal(caminhos.has(`/noticias/${noticiaArquivada.id}`), false);
    assert.equal(caminhos.has(`/eventos/internos/${eventoRascunho.slug}`), false);
    assert.equal(caminhos.has(`/eventos/internos/${eventoArquivado.slug}`), false);
    assert.equal(caminhos.has(`/eventos/reunioes/${reuniaoRascunho.slug}`), false);
    assert.equal(caminhos.has(`/eventos/interclasses/${interclasseRascunho.slug}`), false);

    // toda URL listada no sitemap precisa abrir com 200 sem login
    for (const u of urls) {
      const caminho = new URL(u).pathname;
      await portal.chamar(caminho, { jar: visitante, esperado: 200 });
    }

    // detalhe aberto pelo id numérico deve apontar o canônico para o slug
    const eventoPorId = await (
      await portal.chamar(`/eventos/internos/${eventoPublicado.id}`, {
        jar: visitante,
        esperado: 200,
      })
    ).text();
    assert.deepEqual(extrairLinksRel(eventoPorId, "canonical"), [
      `${DOMINIO}/eventos/internos/${eventoPublicado.slug}`,
    ]);
  } finally {
    await portal.fechar();
  }
});

test("com o banco indisponível o sitemap responde 503 e nunca um sitemap vazio", async () => {
  const dbQuebrado = {
    prepare() {
      throw new Error("banco indisponível");
    },
    async batch() {
      throw new Error("banco indisponível");
    },
  };
  const portal = await abrirPortalMemoria({
    entrar: false,
    variaveis: { ENDERECO_PORTAL: DOMINIO, DB: dbQuebrado },
  });
  try {
    const resp = await portal.chamar("/sitemap.xml", { jar: new Map(), esperado: 503 });
    const texto = await resp.text();
    assert.doesNotMatch(texto, /<urlset/i);
  } finally {
    await portal.fechar();
  }
});

test("wrangler.jsonc mantém homologação sem ENDERECO_PORTAL e aceita produção ausente ou válida", async () => {
  const producao = unstable_readConfig({ config: "wrangler.jsonc", env: "producao" });
  const homologacao = unstable_readConfig({ config: "wrangler.jsonc", env: "homologacao" });
  if (producao.vars.ENDERECO_PORTAL !== undefined) {
    const validado = ambienteDaRequisicao.run(
      { ENDERECO_PORTAL: producao.vars.ENDERECO_PORTAL },
      () => enderecoPortal(),
    );
    assert.ok(
      validado instanceof URL,
      `ENDERECO_PORTAL de produção inválido: ${String(producao.vars.ENDERECO_PORTAL)}`,
    );
  }
  assert.equal(homologacao.vars.ENDERECO_PORTAL, undefined);
});

test("docs-dev/publicacao.md orienta ENDERECO_PORTAL em produção e homologação", async (t) => {
  if (!existsSync("docs-dev/publicacao.md")) {
    t.skip("docs-dev/ não está presente nesta cópia (pasta local fora do GitHub)");
    return;
  }
  const guia = await readFile("docs-dev/publicacao.md", "utf8");
  assert.match(guia, /ENDERECO_PORTAL/);
  assert.match(guia, /env\.producao/);
  assert.match(guia, /homologação/i);
  assert.match(guia, /robots\.txt/);
  assert.match(guia, /sitemap\.xml/);
});
