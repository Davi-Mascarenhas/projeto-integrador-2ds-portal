import assert from "node:assert/strict";
import { access, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { isFileServingAllowed, resolveConfig } from "vite";
import { abrirPortalMemoria } from "./apoio/portal-memoria.mjs";
import * as bancoEventos from "../app/eventos/banco.ts";

const raiz = process.cwd();

async function existe(caminho) {
  try {
    await access(path.join(raiz, caminho));
    return true;
  } catch {
    return false;
  }
}

async function listarArquivosCodigo(pastas) {
  const arquivos = [];
  for (const pasta of pastas) {
    const base = path.join(raiz, pasta);
    for (const entrada of await readdir(base, { recursive: true, withFileTypes: true })) {
      if (!entrada.isFile()) continue;
      if (!/\.(ts|tsx|js|mjs|cjs)$/.test(entrada.name)) continue;
      arquivos.push(path.join(entrada.parentPath, entrada.name));
    }
  }
  return arquivos;
}

function extrairExportacoes(fonte) {
  const nomes = new Set();
  for (const match of fonte.matchAll(
    /^export\s+(?:async\s+)?(?:function|const|let|var|type|interface|class)\s+([A-Za-z0-9_]+)/gm,
  )) {
    nomes.add(match[1]);
  }
  return [...nomes];
}

test("rota de interclasses continua recusando duplicação sem alterar o banco e função antiga não existe", async (t) => {
  assert.equal("duplicarCampeonato" in bancoEventos, false);

  const portal = await abrirPortalMemoria();
  t.after(() => portal.fechar());
  const { chamar, sqlite } = portal;

  const criado = (
    await (
      await chamar("/api/interclasses", {
        method: "POST",
        esperado: 201,
        corpo: { nome: "Copa teste", modalidade: "Futsal" },
      })
    ).json()
  ).item;

  const antes = sqlite.prepare("SELECT COUNT(*) AS total FROM campeonatos").get().total;
  const recusado = await chamar("/api/interclasses", {
    method: "POST",
    esperado: 400,
    corpo: { acao: "duplicar", id: criado.id },
  });
  const corpo = await recusado.json();
  assert.equal(corpo.erro, "A duplicação de edições foi desativada.");
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS total FROM campeonatos").get().total, antes);
});

test("arquivos sem uso foram removidos e documentação acompanha a mudança", async () => {
  for (const removido of [
    "app/componentes/CalendarioInterativo.tsx",
    "app/componentes/ListaEventosCompleta.tsx",
    "app/dados.ts",
    "public/file.svg",
    "public/globe.svg",
    "public/window.svg",
    "tests/duplicacao-campeonato.test.mjs",
  ]) {
    assert.equal(await existe(removido), false, `${removido} não deveria mais existir`);
  }

  const licencas = await readFile(path.join(raiz, "docs/licencas.md"), "utf8");
  for (const icone of ["file.svg", "globe.svg", "window.svg"]) {
    assert.equal(licencas.includes(icone), false, `docs/licencas.md ainda cita ${icone}`);
  }
});

test("nenhuma exportação sem uso permanece nos arquivos ajustados", async () => {
  const todosArquivos = await listarArquivosCodigo(["app", "db", "worker", "scripts", "tests"]);
  const fontes = new Map();
  for (const arquivo of todosArquivos) {
    fontes.set(arquivo, await readFile(arquivo, "utf8"));
  }

  for (const relativo of [
    "app/componentes/painel-eventos-comum.tsx",
    "app/conteudo/ciclos.ts",
  ]) {
    const completo = path.join(raiz, relativo);
    const exportacoes = extrairExportacoes(fontes.get(completo));
    assert.ok(exportacoes.length > 0, `${relativo} precisa manter exportações ativas`);
    for (const simbolo of exportacoes) {
      const padrao = new RegExp(`\\b${simbolo}\\b`);
      const usadoFora = todosArquivos.some(
        (outro) => outro !== completo && padrao.test(fontes.get(outro)),
      );
      assert.ok(usadoFora, `exportação sem uso em ${relativo}: ${simbolo}`);
    }
  }

  const ambiente = await readFile(path.join(raiz, "worker/ambiente.ts"), "utf8");
  assert.doesNotMatch(ambiente, /\b(IMAGES|ASSETS)\b/);
  const entradaWorker = await readFile(path.join(raiz, "worker/index.ts"), "utf8");
  assert.doesNotMatch(entradaWorker, /\bIMAGES\b/);
  assert.match(entradaWorker, /\/_vinext\/image/);
});

test("servidor local do Vite permite só pastas do projeto e recusa arquivos sensíveis e externos", async (t) => {
  const pastaExterna = await mkdtemp(path.join(tmpdir(), "gecep-fs-externo-"));
  t.after(() => rm(pastaExterna, { recursive: true, force: true }));
  const arquivoExterno = path.join(pastaExterna, "segredo.txt");
  await writeFile(arquivoExterno, "privado\n");

  const config = await resolveConfig(
    { configFile: path.join(raiz, "vite.config.ts") },
    "serve",
    "development",
  );

  assert.equal(config.server.fs.strict, true);
  assert.equal(config.server.fs.allow.includes(raiz), false, "a raiz inteira não deve ficar aberta");

  const nodeModulesReal = realpathSync(path.join(raiz, "node_modules"));
  for (const permitido of [
    path.join(raiz, "app/estilos/base.css"),
    path.join(raiz, "public/brasao-cep-v1.png"),
    path.join(raiz, "db/schema.ts"),
    path.join(raiz, "worker/index.ts"),
    path.join(nodeModulesReal, "react/package.json"),
  ]) {
    assert.equal(
      isFileServingAllowed(config, `/@fs/${permitido.replace(/^\/+/, "")}`),
      true,
      `deveria permitir ${permitido}`,
    );
  }

  for (const bloqueado of [
    path.join(raiz, ".dev.vars"),
    path.join(raiz, ".wrangler/state/v3/d1/miniflare-D1DatabaseObject/db.sqlite"),
    path.join(raiz, "copias/backup.sql"),
    path.join(raiz, "docs-dev/publicacao.md"),
    path.join(raiz, "package.json"),
    arquivoExterno,
  ]) {
    assert.equal(
      isFileServingAllowed(config, `/@fs/${bloqueado.replace(/^\/+/, "")}`),
      false,
      `deveria recusar ${bloqueado}`,
    );
  }
});
