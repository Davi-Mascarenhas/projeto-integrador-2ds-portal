import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readdir, readFile, rm, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import test from "node:test";
import { abrirPortalMemoria } from "./apoio/portal-memoria.mjs";
import { anoVigente } from "./apoio/relogio.mjs";
import { ambienteDaRequisicao } from "../worker/ambiente.ts";
import { garantirBanco } from "../db/inicializar.ts";
import { conferirPacote } from "../scripts/lib/validar-publicacao.mjs";
import {
  canaisIniciais,
  documentosIniciais,
  noticiasIniciais,
  projetosIniciais,
} from "../app/conteudo/dados-iniciais.ts";

const executar = promisify(execFile);

const trechosExemploDesenvolvimento = [
  "Nome a inserir",
  "Turma a inserir",
  "Apoio a uma atividade estudantil",
  "Doação destinada a projeto",
  "Materiais para evento",
  "Materiais gráficos",
  "Arrecadação de campanha estudantil",
];

async function lerArquivosJs(pasta) {
  const arquivos = await readdir(pasta, { recursive: true });
  const saida = [];
  for (const relativo of arquivos) {
    if (!/\.(m?js|cjs)$/.test(relativo)) continue;
    const completo = path.join(pasta, relativo);
    saida.push([relativo, await readFile(completo, "utf8")]);
  }
  return saida;
}

test("pacote do navegador nunca contém integrantes nem finanças fictícias", async () => {
  const arquivos = await lerArquivosJs("dist/client");
  assert.ok(arquivos.length > 0, "dist/client precisa ter arquivos compilados");
  for (const [nome, conteudo] of arquivos) {
    for (const trecho of trechosExemploDesenvolvimento) {
      assert.equal(conteudo.includes(trecho), false, `dist/client/${nome} não pode conter "${trecho}"`);
    }
  }
});

test("configuração do Vite ativa o modo sem exemplos em produção e homologação e mantém em desenvolvimento", async () => {
  const { default: obterConfig } = await import("../vite.config.ts");
  const anterior = process.env.CLOUDFLARE_ENV;

  try {
    delete process.env.CLOUDFLARE_ENV;
    const dev = await obterConfig({ command: "serve", mode: "development" });
    assert.equal(dev.define?.["process.env.GECEP_PACOTE_PRODUCAO"], JSON.stringify(""));

    const buildLocal = await obterConfig({ command: "build", mode: "production" });
    assert.equal(buildLocal.define?.["process.env.GECEP_PACOTE_PRODUCAO"], JSON.stringify(""));

    const buildProducao = await obterConfig({ command: "build", mode: "producao" });
    assert.equal(buildProducao.define?.["process.env.GECEP_PACOTE_PRODUCAO"], JSON.stringify("1"));

    process.env.CLOUDFLARE_ENV = "homologacao";
    const buildHomologacao = await obterConfig({ command: "build", mode: "production" });
    assert.equal(
      buildHomologacao.define?.["process.env.GECEP_PACOTE_PRODUCAO"],
      JSON.stringify("1"),
    );
  } finally {
    if (anterior === undefined) delete process.env.CLOUDFLARE_ENV;
    else process.env.CLOUDFLARE_ENV = anterior;
  }
});

test("dados-iniciais omite exemplos quando GECEP_PACOTE_PRODUCAO=1 e preserva o conteúdo real", async () => {
  const codigo = `
    import {
      membrosIniciais,
      movimentosIniciais,
      dadosIniciais,
      noticiasIniciais,
      projetosIniciais,
      documentosIniciais,
      canaisIniciais,
    } from "./app/conteudo/dados-iniciais.ts";
    console.log(JSON.stringify({
      membros: membrosIniciais.length,
      movimentos: movimentosIniciais.length,
      dadosMembros: dadosIniciais.membros.length,
      dadosMovimentos: dadosIniciais.movimentos.length,
      noticias: noticiasIniciais.length,
      projetos: projetosIniciais.length,
      documentos: documentosIniciais.length,
      canais: canaisIniciais.length,
    }));
  `;

  const lerContagens = async (envExtra) => {
    const { stdout } = await executar(
      process.execPath,
      ["--import", "./scripts/registrar-typescript-testes.mjs", "--input-type=module", "-e", codigo],
      { env: { ...process.env, ...envExtra } },
    );
    return JSON.parse(stdout.trim());
  };

  const producao = await lerContagens({ GECEP_PACOTE_PRODUCAO: "1" });
  assert.deepEqual(producao, {
    membros: 0,
    movimentos: 0,
    dadosMembros: 0,
    dadosMovimentos: 0,
    noticias: 8,
    projetos: 4,
    documentos: 2,
    canais: 3,
  });

  const local = await lerContagens({ GECEP_PACOTE_PRODUCAO: "" });
  assert.deepEqual(local, {
    membros: 3,
    movimentos: 5,
    dadosMembros: 3,
    dadosMovimentos: 5,
    noticias: 8,
    projetos: 4,
    documentos: 2,
    canais: 3,
  });
});

test("conferirPacote recusa pacote de produção que inclua exemplos fictícios", async (t) => {
  const pasta = await mkdtemp(joinTmp("gecep-u71-"));
  t.after(() => rm(pasta, { recursive: true, force: true }));
  await mkdir(path.join(pasta, "server"), { recursive: true });
  await writeFile(
    path.join(pasta, "server", "wrangler.json"),
    JSON.stringify({
      name: "portal-gecep",
      workers_dev: false,
      preview_urls: false,
      vars: { AMBIENTE: "producao" },
      d1_databases: [{ binding: "DB", database_name: "portal-gecep" }],
      r2_buckets: [{ binding: "BUCKET", bucket_name: "portal-gecep-arquivos" }],
      secrets: { required: ["ADMIN_LOGIN", "ADMIN_PASSWORD", "SESSION_SECRET"] },
      ratelimits: [{ name: "LIMITE_LOGIN", simple: { limit: 12, period: 60 } }],
    }),
  );

  for (const trecho of ["Nome a inserir", "Apoio a uma atividade estudantil"]) {
    const arquivo = path.join(pasta, "server", "inicializar.js");
    await writeFile(arquivo, `export const exemplo = ${JSON.stringify(trecho)};\n`);
    await assert.rejects(conferirPacote(pasta, true), /exemplo|fictíci/i);
    await rm(arquivo);
  }
});

function joinTmp(prefixo) {
  return path.join(tmpdir(), prefixo);
}

test("informacoesSite não mantém textos provisórios sem uso", async () => {
  const fonte = await readFile("app/conteudo/dados-iniciais.ts", "utf8");
  assert.doesNotMatch(fonte, /A publicar|nome a publicar|Período a publicar/i);
});

test("banco novo de produção inicia sem equipe e sem finanças, com aviso de lista vazia", async (t) => {
  const portal = await abrirPortalMemoria({ variaveis: { AMBIENTE: "producao" } });
  t.after(() => portal.fechar());
  const { chamar, sqlite } = portal;

  const contar = (tipo) =>
    sqlite.prepare("SELECT COUNT(*) AS total FROM conteudos WHERE tipo = ?").get(tipo).total;

  assert.equal(contar("membros"), 0);
  assert.equal(contar("movimentos"), 0);
  assert.equal(contar("noticias"), 8);
  assert.equal(contar("projetos"), 4);
  assert.equal(contar("documentos"), 2);
  assert.equal(contar("canais"), 3);

  const gestao = (await (await chamar("/gestao", { jar: new Map() })).text()).replace(
    /<!--[\s\S]*?-->/g,
    "",
  );
  assert.match(gestao, new RegExp(`Nenhum integrante publicado em ${anoVigente()}\\.`));
  assert.doesNotMatch(gestao, /Nome a inserir|Turma a inserir/);

  const transparencia = await (await chamar("/transparencia", { jar: new Map() })).text();
  assert.match(transparencia, /Portal da transparência/);
  assert.doesNotMatch(transparencia, /Apoio a uma atividade|Doação destinada|519,45/);

  const movimentos = await (
    await chamar("/api/conteudo?tipo=movimentos", { jar: new Map() })
  ).json();
  assert.deepEqual(movimentos.itens, []);

  const anosMovimentos = await (
    await chamar("/api/conteudo?tipo=movimentos&anos=1", { jar: new Map() })
  ).json();
  assert.deepEqual(anosMovimentos.anos, []);

  for (const anoConsulta of new Set([anoVigente(), 2026, anoVigente() - 1])) {
    const porAno = await (
      await chamar(`/api/conteudo?tipo=movimentos&ano=${anoConsulta}`, { jar: new Map() })
    ).json();
    assert.deepEqual(porAno.itens, [], `ano ${anoConsulta} deveria começar vazio`);
  }

  const fonteTransparencia = await readFile("app/componentes/TransparenciaInterativa.tsx", "utf8");
  assert.match(
    fonteTransparencia,
    /Nenhuma movimentação publicada neste período com o filtro escolhido\./,
  );
});

test("banco já existente não ganha nem perde registros ao abrir novamente", async (t) => {
  for (const ambiente of ["local", "producao"]) {
    const portal = await abrirPortalMemoria({ variaveis: { AMBIENTE: ambiente } });
    t.after(() => portal.fechar());
    const { chamar, sqlite, d1 } = portal;

    await chamar("/api/conteudo", {
      method: "POST",
      esperado: 201,
      corpo: {
        tipo: "canais",
        publicado: true,
        dados: {
          titulo: `Canal preservado ${ambiente}`,
          descricao: "Atendimento",
          link: "https://example.org/canal",
        },
      },
    });

    const antes = sqlite
      .prepare("SELECT id, tipo, titulo, dados_json, publicado FROM conteudos ORDER BY id")
      .all();

    // simula uma nova instância abrindo o mesmo banco já existente
    const outraInstancia = { ...d1 };
    await ambienteDaRequisicao.run({ DB: outraInstancia, AMBIENTE: ambiente }, () =>
      garantirBanco(),
    );

    const depois = sqlite
      .prepare("SELECT id, tipo, titulo, dados_json, publicado FROM conteudos ORDER BY id")
      .all();
    assert.deepEqual(depois, antes, `conteudos mudou no ambiente ${ambiente}`);
  }
});

test("/documentos substitui texto provisório de atas por aviso verdadeiro com link para reuniões", async (t) => {
  const portal = await abrirPortalMemoria();
  t.after(() => portal.fechar());

  const html = await (await portal.chamar("/documentos", { jar: new Map() })).text();
  assert.doesNotMatch(html, /Nenhuma ata adicionada nesta versão/i);
  assert.doesNotMatch(html, /Esta área permitirá consultar atas/i);
  assert.match(html, /id="atas"/);
  assert.match(html, /class="caixa-vazia caixa-vazia-clara"/);
  assert.match(html, /href="\/eventos\/reunioes"/);
});

test("docs-dev/conteudo-inicial.md lista todo o conteúdo inicial e docs-dev/publicacao.md aponta para ele", async (t) => {
  if (!existsSync("docs-dev/conteudo-inicial.md") || !existsSync("docs-dev/publicacao.md")) {
    t.skip("docs-dev/ não está presente nesta cópia (pasta local fora do GitHub)");
    return;
  }
  const guia = await readFile("docs-dev/conteudo-inicial.md", "utf8");

  assert.match(guia, /Aprovado por \/ data/);
  assert.match(guia, /\.\.\/docs\/licencas\.md/);
  assert.match(guia, /arquivar/i);
  assert.match(guia, /2026/);
  assert.match(guia, /2027/);

  for (const noticia of noticiasIniciais) {
    assert.ok(guia.includes(noticia.titulo), `faltou notícia no guia: ${noticia.titulo}`);
    assert.ok(guia.includes(noticia.link), `faltou link da notícia: ${noticia.link}`);
  }
  for (const projeto of projetosIniciais) {
    assert.ok(guia.includes(projeto.titulo), `faltou projeto no guia: ${projeto.titulo}`);
    assert.ok(guia.includes(projeto.link), `faltou link do projeto: ${projeto.link}`);
  }
  for (const documento of documentosIniciais) {
    assert.ok(guia.includes(documento.titulo), `faltou documento no guia: ${documento.titulo}`);
    assert.ok(guia.includes(documento.link), `faltou link do documento: ${documento.link}`);
  }
  for (const canal of canaisIniciais) {
    assert.ok(guia.includes(canal.titulo), `faltou canal no guia: ${canal.titulo}`);
    assert.ok(guia.includes(canal.link), `faltou link do canal: ${canal.link}`);
  }

  const publicacao = await readFile("docs-dev/publicacao.md", "utf8");
  const secao1 = publicacao.match(/## 1\.[\s\S]*?(?=\n## 2\.)/)?.[0] ?? "";
  assert.match(secao1, /conteudo-inicial\.md/);
});
