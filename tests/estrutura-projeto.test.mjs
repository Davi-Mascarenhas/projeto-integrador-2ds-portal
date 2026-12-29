import test from "node:test";
import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import typescript from "typescript";

// verifica as ligações com o banco e os arquivos
test("declara banco e armazenamento do portal", async () => {
  const configuracao = await readFile("wrangler.jsonc", "utf8");
  assert.match(configuracao, /"binding": "DB"/);
  assert.match(configuracao, /"binding": "BUCKET"/);
});

// verifica os arquivos principais do portal
test("possui as rotas principais e o painel", async () => {
  // reúne os arquivos que precisam existir
  const arquivos = [
    "app/page.tsx",
    "app/calendario/page.tsx",
    "app/transparencia/page.tsx",
    "app/sugestoes/page.tsx",
    "app/painel/page.tsx",
    "app/login/page.tsx",
    "app/api/login/route.ts",
    "app/api/logout/route.ts",
    "app/api/conteudo/route.ts",
    "app/api/mensagens/route.ts",
    "app/api/arquivos/route.ts",
  ];
  // confirma cada arquivo da lista
  for (const arquivo of arquivos)
    assert.ok((await stat(arquivo)).isFile(), `${arquivo} deve existir`);
});

// verifica os dados iniciais disponíveis
test("mantém os dados fáceis de editar em um só lugar", async () => {
  const fonte = await readFile("app/conteudo/dados-iniciais.ts", "utf8");
  // confirma cada grupo de dados esperado
  for (const nome of [
    "membrosIniciais",
    "eventosIniciais",
    "noticiasIniciais",
    "projetosIniciais",
    "documentosIniciais",
    "movimentosIniciais",
  ]) {
    assert.match(fonte, new RegExp(`export const ${nome}`));
  }
});

// verifica a migração inicial do banco
test("inclui a migração das tabelas principais", async () => {
  const migracao = await readFile("drizzle/0000_smart_quasar.sql", "utf8");
  assert.match(migracao, /CREATE TABLE `conteudos`/);
  assert.match(migracao, /CREATE TABLE `mensagens`/);
});

// segue as importações do projeto a partir de um arquivo, com os atalhos do tsconfig
async function arquivosCarregados(inicio) {
  const raiz = process.cwd();
  const { config } = typescript.readConfigFile("tsconfig.json", typescript.sys.readFile);
  const { options } = typescript.parseJsonConfigFileContent(config, typescript.sys, raiz);
  const vistos = new Set([path.resolve(inicio)]);
  for (const arquivo of vistos) {
    const { importedFiles } = typescript.preProcessFile(await readFile(arquivo, "utf8"));
    for (const { fileName } of importedFiles) {
      const { resolvedModule } = typescript.resolveModuleName(
        fileName,
        arquivo,
        options,
        typescript.sys,
      );
      if (resolvedModule && !resolvedModule.isExternalLibraryImport)
        vistos.add(path.resolve(resolvedModule.resolvedFileName));
    }
  }
  return [...vistos].map((nome) => path.relative(raiz, nome).replaceAll(path.sep, "/"));
}

test("editar presença não importa o módulo de campeonatos", async () => {
  const daPasta = async (rota) =>
    (await arquivosCarregados(rota))
      .filter((nome) => /^app\/eventos\/banco[./]/.test(nome))
      .sort();
  assert.deepEqual(await daPasta("app/api/reunioes/route.ts"), [
    "app/eventos/banco/comum.ts",
    "app/eventos/banco/presencas.ts",
    "app/eventos/banco/reunioes.ts",
  ]);
  assert.deepEqual(await daPasta("app/api/reunioes/[id]/route.ts"), [
    "app/eventos/banco/comum.ts",
    "app/eventos/banco/reunioes.ts",
  ]);
  // confirma que a busca encontra o módulo quando ele é mesmo usado
  assert.ok(
    (await daPasta("app/api/interclasses/route.ts")).includes("app/eventos/banco/campeonatos.ts"),
  );
});
