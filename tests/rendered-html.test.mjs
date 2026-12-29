import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { abrirPortalMemoria } from "./apoio/portal-memoria.mjs";
import { anoVigente } from "./apoio/relogio.mjs";

const textosIngles =
  /This page could not be found|This page couldn['’]t load|A server error occurred|Internal Server Error|404: This page/i;

function tituloHtml(html) {
  const trecho = html.match(/<title>([^<]*)<\/title>/i);
  return trecho ? trecho[1] : "";
}

async function prepararItensPublicos(portal) {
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
            titulo: "Notícia publicada de verificação",
            data: `${ano}-05-10`,
            categoria: "Comunicado",
            resumo: "Resumo público da notícia.",
            conteudo: "Texto completo da notícia publicada.",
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
            titulo: "Semana Cultural Publicada",
            descricaoCurta: "Descrição curta do evento.",
            descricao: "Programação pública do evento.",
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
            titulo: "Assembleia Geral Publicada",
            tipo: "representantes",
            data: `${ano}-08-20`,
            horarioInicial: "14:00",
            horarioFinal: "15:30",
            situacao: "agendada",
            resumo: "Resumo público da reunião.",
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
            nome: "Copa Interclasse Publicada",
            edicao: `${ano}`,
            ano,
            modalidade: "Futsal",
            formato: "mata_mata",
            situacao: "em_andamento",
            descricao: "Descrição pública do campeonato.",
            publicado: true,
            chavePublicada: true,
          },
        },
      })
    ).json()
  ).item;

  const participanteA = (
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

  const participanteB = (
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
            participanteAId: participanteA.id,
            participanteBId: participanteB.id,
            situacao: "agendada",
            publicado: true,
          },
        },
      })
    ).json()
  ).item;

  return { noticia, evento, reuniao, campeonato, fase, partida };
}

// verifica a resposta da tela inicial
test("renderiza a página inicial do GECEP", async () => {
  // monta um endereço único para o servidor criado
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  // carrega o servidor compilado
  const { default: worker } = await import(workerUrl.href);

  // pede a tela inicial ao servidor
  const response = await worker.fetch(
    new Request("http://localhost/", {
      headers: { accept: "text/html" },
    }),
    {
      ASSETS: {
        fetch: async () => new Response("Not found", { status: 404 }),
      },
    },
    {
      // fornece os controles esperados pelo servidor
      waitUntil() {},
      passThroughOnException() {},
    },
  );

  // confirma o resultado e o tipo da resposta
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);
  // confirma que a página contém o nome do grêmio
  const html = await response.text();
  assert.match(html, /GECEP/);
});

test("endereços e itens inexistentes respondem 404 em português com main#conteudo", async (t) => {
  const portal = await abrirPortalMemoria();
  t.after(() => portal.fechar());
  const { campeonato } = await prepararItensPublicos(portal);

  const rotas = [
    "/nao-existe",
    "/noticias/999999",
    "/eventos/internos/nao-existe",
    "/eventos/reunioes/nao-existe",
    "/eventos/interclasses/nao-existe",
    "/eventos/interclasses/nao-existe/jogos/1",
    `/eventos/interclasses/${campeonato.slug}/jogos/999999`,
    `/eventos/interclasses/${campeonato.slug}/jogos/invalido`,
  ];

  for (const rota of rotas) {
    const resposta = await portal.chamar(rota, { jar: new Map(), esperado: 404 });
    const html = await resposta.text();
    assert.match(html, /<main[^>]+id="conteudo"/, rota);
    assert.match(html, /Página não encontrada/, rota);
    assert.match(html, /href="\/"/, rota);
    assert.match(tituloHtml(html), /Página não encontrada/, rota);
    assert.doesNotMatch(html, textosIngles, rota);
  }
});

test("módulo desligado responde 404 com a página em português", async (t) => {
  const portal = await abrirPortalMemoria();
  t.after(() => portal.fechar());

  await portal.chamar("/api/modulos", {
    method: "PUT",
    corpo: {
      modulos: {
        calendario: false,
        cantina: false,
        merenda: false,
        apmf: false,
        gecep: false,
        robotica: false,
      },
    },
  });

  for (const rota of ["/calendario", "/cantina"]) {
    const resposta = await portal.chamar(rota, { jar: new Map(), esperado: 404 });
    const html = await resposta.text();
    assert.match(html, /<main[^>]+id="conteudo"/, rota);
    assert.match(html, /Página não encontrada/, rota);
    assert.match(html, /href="\/"/, rota);
    assert.match(tituloHtml(html), /GECEP/, rota);
    assert.doesNotMatch(tituloHtml(html), textosIngles, rota);
    assert.doesNotMatch(html, textosIngles, rota);
  }
});

test("falha ao ler módulos mantém calendário e cantina fora e abre /sugestoes", async (t) => {
  const portal = await abrirPortalMemoria();
  t.after(() => portal.fechar());
  t.mock.method(console, "error", () => {});

  await portal.chamar("/api/modulos", {
    method: "PUT",
    corpo: {
      modulos: {
        calendario: false,
        cantina: false,
        merenda: false,
        apmf: false,
        gecep: false,
        robotica: false,
      },
    },
  });

  const preparar = portal.d1.prepare;
  portal.d1.prepare = (sql, valores) => {
    if (/FROM modulos_portal/.test(sql)) throw new Error("SQLITE_BUSY: /tmp/modulos.db");
    return preparar(sql, valores);
  };

  const resposta = await portal.chamar("/sugestoes", { jar: new Map(), esperado: 200 });
  const html = await resposta.text();
  assert.match(html, /<main[^>]+id="conteudo"/);
  assert.match(html, /Sugestões e participação/);
  assert.doesNotMatch(html, /href="\/(calendario|cantina)"/);
  assert.doesNotMatch(html, /SQLITE_BUSY|\/tmp\/modulos\.db/);
  assert.doesNotMatch(html, textosIngles);
});

test("falha do banco nas páginas de detalhe responde erro em português e nunca 404", async (t) => {
  const portal = await abrirPortalMemoria();
  t.after(() => portal.fechar());
  t.mock.method(console, "error", () => {});
  const { noticia, evento, reuniao, campeonato, partida } = await prepararItensPublicos(portal);

  const casos = [
    [`/noticias/${noticia.id}`, /FROM conteudos/],
    [`/eventos/internos/${evento.slug}`, /FROM eventos_internos/],
    [`/eventos/reunioes/${reuniao.slug}`, /FROM reunioes/],
    [`/eventos/interclasses/${campeonato.slug}`, /FROM campeonatos/],
    [`/eventos/interclasses/${campeonato.slug}/jogos/${partida.id}`, /FROM partidas/],
  ];

  const preparar = portal.d1.prepare;
  for (const [rota, padraoSql] of casos) {
    portal.d1.prepare = (sql, valores) => {
      if (padraoSql.test(sql)) throw new Error("SQLITE_IOERR em /srv/segredo/banco.sqlite");
      return preparar(sql, valores);
    };
    const resposta = await portal.responder(
      new Request(`http://localhost${rota}`, { headers: { accept: "text/html" } }),
    );
    const html = await resposta.text();
    assert.notEqual(resposta.status, 404, `${rota} não pode virar 404`);
    assert.ok(resposta.status >= 500, `${rota} deve responder erro 5xx, veio ${resposta.status}`);
    assert.doesNotMatch(html, /SQLITE_IOERR|\/srv\/segredo\/banco\.sqlite/, rota);
  }
  portal.d1.prepare = preparar;

  // confirma que a página de erro compilada está em português, tem Tentar novamente e não mostra detalhes do erro
  const fonteErro = await readFile("app/error.tsx", "utf8");
  assert.doesNotMatch(fonteErro, /error\.(message|stack|digest)/);
  const pastaSsr = path.resolve("dist/server/ssr/_next/static");
  const arquivoErro = (await readdir(pastaSsr)).find((nome) =>
    /^error-(?!boundary)[^.]+\.js$/.test(nome),
  );
  assert.ok(arquivoErro, "chunk compilado de app/error.tsx deve existir");
  const codigoErro = await readFile(path.join(pastaSsr, arquivoErro), "utf8");
  assert.match(codigoErro, /id:\s*["'`]conteudo["'`]/);
  assert.match(codigoErro, /Tentar novamente/);
  assert.match(codigoErro, /Erro temporário \| GECEP/);
  assert.match(codigoErro, /href:\s*["'`]\/["'`]/);
  assert.doesNotMatch(codigoErro, textosIngles);
});

test("título da aba traz o nome do item sem repetir consulta e sem vazar itens ocultos", async (t) => {
  const portal = await abrirPortalMemoria();
  t.after(() => portal.fechar());
  const { noticia, evento, reuniao, campeonato, fase, partida } =
    await prepararItensPublicos(portal);

  const preparar = portal.d1.prepare;
  const casosPublicos = [
    {
      rota: `/noticias/${noticia.id}`,
      esperadoNoTitulo: "Notícia publicada de verificação",
      padraoPrincipal: /FROM conteudos WHERE id = \? AND tipo = 'noticias'/,
    },
    {
      rota: `/eventos/internos/${evento.slug}`,
      esperadoNoTitulo: "Semana Cultural Publicada",
      padraoPrincipal: /FROM eventos_internos WHERE/,
    },
    {
      rota: `/eventos/reunioes/${reuniao.slug}`,
      esperadoNoTitulo: "Assembleia Geral Publicada",
      padraoPrincipal: /FROM reunioes WHERE/,
    },
    {
      rota: `/eventos/interclasses/${campeonato.slug}`,
      esperadoNoTitulo: "Copa Interclasse Publicada",
      padraoPrincipal: /FROM campeonatos WHERE/,
    },
    {
      rota: `/eventos/interclasses/${campeonato.slug}/jogos/${partida.id}`,
      esperadoNoTitulo: "3A × 2B",
      padraoPrincipal: /FROM campeonatos WHERE/,
    },
  ];

  for (const caso of casosPublicos) {
    let consultas = 0;
    portal.d1.prepare = (sql, valores) => {
      if (caso.padraoPrincipal.test(sql)) consultas += 1;
      return preparar(sql, valores);
    };
    const resposta = await portal.chamar(caso.rota, { jar: new Map(), esperado: 200 });
    const html = await resposta.text();
    assert.ok(
      tituloHtml(html).includes(caso.esperadoNoTitulo),
      `${caso.rota}: título "${tituloHtml(html)}" deveria conter "${caso.esperadoNoTitulo}"`,
    );
    assert.equal(consultas, 1, `${caso.rota} repetiu a consulta principal (${consultas}x)`);
  }
  portal.d1.prepare = preparar;

  // cria rascunhos, despublicados e arquivados à mão e garante que o nome não vaza
  const ano = anoVigente();
  const noticiaRascunho = (
    await (
      await portal.chamar("/api/conteudo", {
        method: "POST",
        esperado: 201,
        corpo: {
          tipo: "noticias",
          publicado: false,
          dados: {
            titulo: "Segredo Rascunho Noticia",
            data: `${ano}-05-11`,
            categoria: "Comunicado",
            resumo: "Resumo oculto da notícia.",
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
            titulo: "Segredo Rascunho Evento",
            dataInicial: `${ano}-08-18`,
            situacao: "proximo",
            publicado: false,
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
            titulo: "Segredo Rascunho Reuniao",
            tipo: "representantes",
            data: `${ano}-08-22`,
            situacao: "agendada",
            publicado: false,
          },
        },
      })
    ).json()
  ).item;
  const campeonatoRascunho = (
    await (
      await portal.chamar("/api/interclasses", {
        method: "POST",
        esperado: 201,
        corpo: {
          dados: {
            nome: "Segredo Rascunho Campeonato",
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
  const partidaRascunho = (
    await (
      await portal.chamar("/api/interclasses", {
        method: "POST",
        esperado: 201,
        corpo: {
          entidade: "partidas",
          campeonatoId: campeonato.id,
          dados: {
            faseId: fase.id,
            ordem: 2,
            situacao: "agendada",
            resumo: "Segredo Rascunho Partida",
            publicado: false,
          },
        },
      })
    ).json()
  ).item;

  // cria um evento publicado e depois despublica para cobrir despublicação
  const eventoDespublicado = (
    await (
      await portal.chamar("/api/eventos", {
        method: "POST",
        esperado: 201,
        corpo: {
          dados: {
            titulo: "Segredo Evento Despublicado",
            dataInicial: `${ano}-08-19`,
            situacao: "proximo",
            publicado: true,
          },
        },
      })
    ).json()
  ).item;
  await portal.chamar("/api/eventos", {
    method: "PUT",
    corpo: { id: eventoDespublicado.id, dados: { publicado: false } },
  });

  // arquiva à mão os itens que antes estavam publicados
  await portal.chamar("/api/conteudo", {
    method: "PUT",
    corpo: { id: noticia.id, acao: "arquivar" },
  });
  await portal.chamar(`/api/eventos?id=${evento.id}`, { method: "DELETE" });
  await portal.chamar(`/api/reunioes?id=${reuniao.id}`, { method: "DELETE" });
  await portal.chamar(`/api/interclasses?id=${campeonato.id}`, { method: "DELETE" });

  const ocultos = [
    [`/noticias/${noticiaRascunho.id}`, "Segredo Rascunho Noticia"],
    [`/noticias/${noticia.id}`, "Notícia publicada de verificação"],
    [`/eventos/internos/${eventoRascunho.slug}`, "Segredo Rascunho Evento"],
    [`/eventos/internos/${eventoDespublicado.slug}`, "Segredo Evento Despublicado"],
    [`/eventos/internos/${evento.slug}`, "Semana Cultural Publicada"],
    [`/eventos/reunioes/${reuniaoRascunho.slug}`, "Segredo Rascunho Reuniao"],
    [`/eventos/reunioes/${reuniao.slug}`, "Assembleia Geral Publicada"],
    [`/eventos/interclasses/${campeonatoRascunho.slug}`, "Segredo Rascunho Campeonato"],
    [`/eventos/interclasses/${campeonato.slug}`, "Copa Interclasse Publicada"],
    [`/eventos/interclasses/${campeonato.slug}/jogos/${partidaRascunho.id}`, "Copa Interclasse Publicada"],
    [`/eventos/interclasses/${campeonato.slug}/jogos/${partida.id}`, "3A × 2B"],
  ];

  for (const [rota, segredo] of ocultos) {
    const resposta = await portal.chamar(rota, { jar: new Map(), esperado: 404 });
    const html = await resposta.text();
    assert.equal(html.includes(segredo), false, `${rota} não pode revelar "${segredo}"`);
    assert.match(tituloHtml(html), /Página não encontrada/, rota);
  }
});

test("global-error abre em português com lang pt-BR e sem depender do banco", async () => {
  const fonte = await readFile("app/global-error.tsx", "utf8");
  assert.doesNotMatch(fonte, /from\s+["'][^"']*(\/db|servicos\/banco|EstruturaPortal)/);

  const pastaSsr = path.resolve("dist/server/ssr/_next/static");
  const arquivoGlobal = (await readdir(pastaSsr)).find((nome) =>
    /^global-error-[^.]+\.js$/.test(nome),
  );
  assert.ok(arquivoGlobal, "chunk compilado de app/global-error.tsx deve existir");
  const { default: GlobalError } = await import(
    pathToFileURL(path.join(pastaSsr, arquivoGlobal)).href
  );
  const html = renderToStaticMarkup(
    createElement(GlobalError, {
      error: Object.assign(new Error("SQLITE_CORRUPT em /srv/segredo/app.ts"), {
        digest: "12345",
      }),
      reset: () => {},
    }),
  );
  assert.match(html, /<html[^>]+lang="pt-BR"/);
  assert.match(html, /<main[^>]+id="conteudo"/);
  assert.match(html, /Tentar novamente/);
  assert.match(html, /href="\/"/);
  assert.match(tituloHtml(html), /GECEP/);
  assert.doesNotMatch(html, /SQLITE_CORRUPT|\/srv\/segredo\/app\.ts|12345/);
  assert.doesNotMatch(html, textosIngles);
});

test("/gestao não exibe a seção de metas provisórias", async (t) => {
  const portal = await abrirPortalMemoria();
  t.after(() => portal.fechar());

  const resposta = await portal.chamar("/gestao", { jar: new Map(), esperado: 200 });
  const html = await resposta.text();
  assert.doesNotMatch(
    html,
    /serão adicionados aqui|Metas que podem ser acompanhadas|Meta da gestão|Projeto acompanhado|Resultado entregue/,
  );
  assert.match(html, /Integrantes da gestão/);
  assert.match(html, /Áreas de responsabilidade/);
  assert.match(html, /FALE COM A GESTÃO/);
});
