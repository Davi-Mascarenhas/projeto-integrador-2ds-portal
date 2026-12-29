import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";

const executar = promisify(execFile);

// gera o mesmo identificador de título usado pelo GitHub
function gerarAncora(titulo) {
  return titulo
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[`*~]/g, "")
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/ /g, "-");
}

function extrairAncoras(markdown) {
  const textoSemCodigo = markdown.replace(/```[\s\S]*?```/g, "");
  const contagem = new Map();
  const ancoras = new Set();
  for (const linha of textoSemCodigo.split("\n")) {
    const titulo = linha.match(/^#{1,6}\s+(.+?)\s*#*\s*$/)?.[1];
    if (!titulo) continue;
    const base = gerarAncora(titulo);
    const repeticao = contagem.get(base) ?? 0;
    contagem.set(base, repeticao + 1);
    ancoras.add(repeticao ? `${base}-${repeticao}` : base);
  }
  return ancoras;
}

function extrairLinksLocais(markdown) {
  const limpo = markdown.replace(/```[\s\S]*?```/g, "").replace(/`[^`\n]+`/g, "");
  const destinos = [];
  for (const achado of limpo.matchAll(/!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
    destinos.push(achado[1]);
  }
  for (const achado of limpo.matchAll(/<img\b[^>]*\bsrc="([^"]+)"/gi)) {
    destinos.push(achado[1]);
  }
  return destinos.filter((item) => !/^(https?:|mailto:|data:)/i.test(item));
}

async function conferirLinksDoArquivo(arquivo, { permitirDocsDev = false } = {}) {
  const conteudo = await readFile(arquivo, "utf8");
  const pastaBase = path.dirname(arquivo);
  const cacheAncoras = new Map([[path.resolve(arquivo), extrairAncoras(conteudo)]]);

  for (const destino of extrairLinksLocais(conteudo)) {
    const [caminhoBruto, ancoraBruta] = destino.split("#");
    const caminhoAlvo = caminhoBruto
      ? path.resolve(pastaBase, decodeURIComponent(caminhoBruto))
      : path.resolve(arquivo);

    if (!permitirDocsDev) {
      const relativoRaiz = path.relative(process.cwd(), caminhoAlvo).replace(/\\/g, "/");
      assert.equal(
        relativoRaiz.startsWith("docs-dev/") || relativoRaiz === "docs-dev",
        false,
        `${arquivo} não pode apontar para docs-dev/: ${destino}`,
      );
    }

    assert.ok(existsSync(caminhoAlvo), `link quebrado em ${arquivo}: ${destino}`);

    if (ancoraBruta && caminhoAlvo.endsWith(".md")) {
      if (!cacheAncoras.has(caminhoAlvo)) {
        cacheAncoras.set(caminhoAlvo, extrairAncoras(await readFile(caminhoAlvo, "utf8")));
      }
      const ancora = decodeURIComponent(ancoraBruta);
      assert.ok(
        cacheAncoras.get(caminhoAlvo).has(ancora),
        `âncora quebrada em ${arquivo}: ${destino}`,
      );
    }
  }
}

test("docs-dev/ fica no .gitignore, fora do Git e bloqueada no servidor local", async () => {
  const gitignore = await readFile(".gitignore", "utf8");
  assert.match(gitignore, /^\/docs-dev\/$/m);

  const viteConfig = await readFile("vite.config.ts", "utf8");
  assert.match(viteConfig, /"\*\*\/docs-dev\/\*\*"/);

  if (existsSync(".git")) {
    const { stdout } = await executar("git", ["ls-files", "docs-dev"]);
    assert.equal(stdout.trim(), "", "nenhum arquivo de docs-dev/ pode estar no Git");
  }
});

test("README.md e docs/ não têm links quebrados nem apontam para guias fora do GitHub", async () => {
  const arquivosDocs = (await readdir("docs"))
    .filter((nome) => nome.endsWith(".md"))
    .map((nome) => path.join("docs", nome));

  assert.deepEqual(arquivosDocs.sort(), ["docs/guia-da-gestao.md", "docs/licencas.md"]);

  for (const arquivo of ["README.md", ...arquivosDocs]) {
    await conferirLinksDoArquivo(arquivo, { permitirDocsDev: false });
  }

  const guiaGestao = await readFile("docs/guia-da-gestao.md", "utf8");
  assert.doesNotMatch(guiaGestao, /recuperacao\.md/i);
});

test("docs-dev/ tem índice e links íntegros quando presente neste computador", async (t) => {
  if (!existsSync("docs-dev")) {
    t.skip("docs-dev/ não está presente nesta cópia (pasta local fora do GitHub)");
    return;
  }
  const arquivos = (await readdir("docs-dev"))
    .filter((nome) => nome.endsWith(".md"))
    .map((nome) => path.join("docs-dev", nome));

  for (const esperado of [
    "docs-dev/README.md",
    "docs-dev/arquitetura.md",
    "docs-dev/conteudo-inicial.md",
    "docs-dev/publicacao.md",
    "docs-dev/recuperacao.md",
  ]) {
    assert.ok(arquivos.includes(esperado), `faltou ${esperado}`);
  }

  for (const arquivo of arquivos) {
    await conferirLinksDoArquivo(arquivo, { permitirDocsDev: true });
  }
});
