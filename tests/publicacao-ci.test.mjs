import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import test from "node:test";
import yaml from "js-yaml";
import semver from "semver";
import { unstable_readConfig } from "wrangler";
import * as validador from "../scripts/lib/validar-publicacao.mjs";

const uuidValido = () => crypto.randomUUID();

function configBaseProducao(comId = true) {
  return {
    name: "portal-gecep",
    workers_dev: false,
    preview_urls: false,
    vars: { AMBIENTE: "producao" },
    d1_databases: [
      {
        binding: "DB",
        database_name: "portal-gecep",
        ...(comId ? { database_id: uuidValido() } : {}),
      },
    ],
    r2_buckets: [{ binding: "BUCKET", bucket_name: "portal-gecep-arquivos" }],
    secrets: { required: ["ADMIN_LOGIN", "ADMIN_PASSWORD", "SESSION_SECRET"] },
    ratelimits: [
      { name: "LIMITE_LOGIN", namespace_id: "20261218", simple: { limit: 12, period: 60 } },
    ],
  };
}

function configBaseHomologacao(comId = true) {
  return {
    name: "portal-gecep-homologacao",
    workers_dev: true,
    preview_urls: false,
    vars: { AMBIENTE: "producao" },
    d1_databases: [
      {
        binding: "DB",
        database_name: "portal-gecep-homologacao",
        ...(comId ? { database_id: uuidValido() } : {}),
      },
    ],
    r2_buckets: [{ binding: "BUCKET", bucket_name: "portal-gecep-homologacao-arquivos" }],
    secrets: { required: ["ADMIN_LOGIN", "ADMIN_PASSWORD", "SESSION_SECRET"] },
    ratelimits: [
      { name: "LIMITE_LOGIN", namespace_id: "20261219", simple: { limit: 12, period: 60 } },
    ],
  };
}

test(".nvmrc fixa 26.15.1 e package.json recusa versões antigas da linha 26", async () => {
  const nvmrc = (await readFile(".nvmrc", "utf8")).trim();
  assert.equal(nvmrc, "26.15.1");

  const pkg = JSON.parse(await readFile("package.json", "utf8"));
  assert.equal(pkg.license, "MIT");
  const faixa = pkg.engines?.node;
  assert.ok(faixa, "engines.node precisa estar definido");

  for (const aceita of ["22.19.0", "22.22.0", "24.0.0", "24.10.0", "26.15.1", "26.16.0"]) {
    assert.equal(semver.satisfies(aceita, faixa), true, `${aceita} deve ser aceita por ${faixa}`);
  }
  for (const recusada of ["22.18.9", "23.11.0", "25.0.0", "26.0.0", "26.13.0", "26.15.0", "27.0.0"]) {
    assert.equal(
      semver.satisfies(recusada, faixa),
      false,
      `${recusada} deve ser recusada por ${faixa}`,
    );
  }
});

test("wrangler.jsonc separa homologação e produção e declara política de endereços", async () => {
  const producao = unstable_readConfig({ config: "wrangler.jsonc", env: "producao" });
  const homologacao = unstable_readConfig({ config: "wrangler.jsonc", env: "homologacao" });

  assert.equal(producao.name, "portal-gecep");
  assert.equal(producao.workers_dev, false);
  assert.equal(producao.preview_urls, false);
  assert.equal(producao.vars.AMBIENTE, "producao");
  assert.equal(producao.d1_databases[0].database_id, undefined);

  assert.equal(homologacao.name, "portal-gecep-homologacao");
  assert.equal(homologacao.workers_dev, true);
  assert.equal(homologacao.preview_urls, false);
  assert.equal(homologacao.vars.AMBIENTE, "producao");
  assert.equal(homologacao.d1_databases[0].database_id, undefined);
  assert.notEqual(homologacao.d1_databases[0].database_name, producao.d1_databases[0].database_name);
  assert.notEqual(homologacao.r2_buckets[0].bucket_name, producao.r2_buckets[0].bucket_name);
  assert.notEqual(homologacao.ratelimits[0].namespace_id, producao.ratelimits[0].namespace_id);

  assert.equal(typeof validador.conferirHomologacao, "function");
  assert.doesNotThrow(() => validador.conferirProducao(producao, true));
  assert.doesNotThrow(() => validador.conferirHomologacao(homologacao, producao, true));
});

test("validador recusa produção sem HTTPS, limite de login, banco ou arquivos", () => {
  const base = configBaseProducao();
  assert.doesNotThrow(() => validador.conferirProducao(base));

  // sem HTTPS via AMBIENTE ou rota http://
  assert.throws(
    () => validador.conferirProducao({ ...base, vars: { AMBIENTE: "local" } }),
    /HTTPS|produção/i,
  );
  assert.throws(
    () => validador.conferirProducao({ ...base, routes: ["http://gecep.exemplo.edu.br/*"] }),
    /HTTPS/i,
  );
  assert.throws(
    () =>
      validador.conferirProducao({
        ...base,
        routes: [{ pattern: "http://gecep.exemplo.edu.br/*" }],
      }),
    /HTTPS/i,
  );
  assert.throws(() => validador.conferirProducao({ ...base, preview_urls: true }), /preview_urls/i);

  // sem limite de login ou limite zerado
  assert.throws(() => validador.conferirProducao({ ...base, ratelimits: [] }), /login/i);
  assert.throws(
    () =>
      validador.conferirProducao({
        ...base,
        ratelimits: [{ name: "LIMITE_LOGIN", simple: { limit: 0, period: 60 } }],
      }),
    /login/i,
  );

  // sem banco ou com banco local
  assert.throws(() => validador.conferirProducao({ ...base, d1_databases: [] }), /D1|banco/i);
  assert.throws(
    () =>
      validador.conferirProducao({
        ...base,
        d1_databases: [{ binding: "DB", database_name: "portal-gecep-local", database_id: uuidValido() }],
      }),
    /banco|produção/i,
  );

  // sem arquivos
  assert.throws(() => validador.conferirProducao({ ...base, r2_buckets: [] }), /arquivos/i);
  assert.throws(
    () => validador.conferirProducao({ ...base, r2_buckets: [{ binding: "BUCKET", bucket_name: "" }] }),
    /arquivos/i,
  );
});

test("validador recusa homologação ligada ao banco, arquivos ou recursos de produção", () => {
  assert.equal(typeof validador.conferirHomologacao, "function");
  const producao = configBaseProducao();
  const homologacao = configBaseHomologacao();
  assert.doesNotThrow(() => validador.conferirHomologacao(homologacao, producao));

  // mesmo banco por nome ou por id
  assert.throws(
    () =>
      validador.conferirHomologacao(
        {
          ...homologacao,
          d1_databases: [{ binding: "DB", database_name: "portal-gecep", database_id: uuidValido() }],
        },
        producao,
      ),
    /produção|banco/i,
  );
  assert.throws(
    () =>
      validador.conferirHomologacao(
        {
          ...homologacao,
          d1_databases: [
            {
              binding: "DB",
              database_name: "portal-gecep-homologacao",
              database_id: producao.d1_databases[0].database_id,
            },
          ],
        },
        producao,
      ),
    /produção|database_id/i,
  );

  // mesmo bucket de arquivos
  assert.throws(
    () =>
      validador.conferirHomologacao(
        {
          ...homologacao,
          r2_buckets: [{ binding: "BUCKET", bucket_name: "portal-gecep-arquivos" }],
        },
        producao,
      ),
    /arquivos|produção/i,
  );

  // mesmo nome de worker ou mesmo namespace de rate limit
  assert.throws(
    () => validador.conferirHomologacao({ ...homologacao, name: producao.name }, producao),
    /nome|produção/i,
  );
  assert.throws(
    () =>
      validador.conferirHomologacao(
        {
          ...homologacao,
          ratelimits: [{ name: "LIMITE_LOGIN", namespace_id: "20261218", simple: { limit: 12, period: 60 } }],
        },
        producao,
      ),
    /limite|produção/i,
  );

  // ambiente local em homologação
  assert.throws(
    () => validador.conferirHomologacao({ ...homologacao, vars: { AMBIENTE: "local" } }, producao),
    /HTTPS|AMBIENTE|produção/i,
  );
});

test("workflow de verificação tem YAML válido, permissões mínimas e ações fixadas por hash", async () => {
  const texto = await readFile(".github/workflows/verificar.yml", "utf8");
  const fluxo = yaml.load(texto);
  assert.equal(typeof fluxo, "object");

  // sem segredos, artefatos ou comentários em PR
  assert.doesNotMatch(texto, /\bsecrets\./i);
  assert.doesNotMatch(texto, /upload-artifact/i);
  assert.doesNotMatch(texto, /pull-requests:\s*write/i);
  assert.doesNotMatch(texto, /issues:\s*write/i);

  // gatilhos em push e pull_request para correcoes e main
  assert.deepEqual([...fluxo.on.push.branches].sort(), ["correcoes", "main"]);
  assert.deepEqual([...fluxo.on.pull_request.branches].sort(), ["correcoes", "main"]);

  // permissão somente leitura e cancelamento de rodadas anteriores
  assert.deepEqual(fluxo.permissions, { contents: "read" });
  assert.equal(fluxo.concurrency?.["cancel-in-progress"], true);
  assert.ok(fluxo.concurrency?.group);

  // partes paralelas com tempo máximo, cache do npm e ações fixadas por SHA
  const jobs = Object.values(fluxo.jobs);
  // a entrega na main espera por estes nomes
  assert.deepEqual(
    jobs.map((job) => job.name),
    [
      "Lint, tipos e licenças",
      "Testes automatizados",
      "Servidor local (dev e start)",
      "Pacote de produção e dependências",
      "Testes das telas",
    ],
  );

  const comandos = [];
  for (const job of jobs) {
    assert.equal(job.needs, undefined, "as partes devem rodar em paralelo");
    assert.equal(job.permissions, undefined, "nenhuma parte deve elevar permissões");
    assert.ok(
      Number.isInteger(job["timeout-minutes"]) && job["timeout-minutes"] > 0 && job["timeout-minutes"] <= 30,
      "cada parte precisa de timeout-minutes razoável",
    );
    let usaCache = false;
    let usaNvmrc = false;
    for (const passo of job.steps) {
      if (passo.uses) {
        assert.match(passo.uses, /^[a-z0-9_.-]+\/[a-z0-9_.-]+@[0-9a-f]{40}$/i);
        if (passo.uses.startsWith("actions/setup-node@")) {
          usaCache = passo.with?.cache === "npm";
          usaNvmrc = passo.with?.["node-version-file"] === ".nvmrc";
        }
      }
      if (passo.run) comandos.push(passo.run);
    }
    assert.equal(usaCache, true, "cada parte deve usar cache do npm");
    assert.equal(usaNvmrc, true, "cada parte deve ler a versão do Node em .nvmrc");
  }

  // cada uses precisa ter o comentário de versão ao lado do hash
  for (const linha of texto.split("\n").filter((l) => /^\s*-?\s*uses:/.test(l))) {
    assert.match(linha, /@[0-9a-f]{40}\s+#\s*v\d+\.\d+\.\d+/);
  }

  // todos os comandos de verificação estão cobertos
  const todosComandos = comandos.join("\n");
  for (const esperado of [
    "npm ci",
    "npm run lint",
    "npm run typecheck",
    "npm test",
    "npm run test:local",
    "npm run test:start",
    "npx playwright install --with-deps chromium",
    "npm run test:telas",
    "npm run deploy:verificar",
    "npm audit --audit-level=high",
    "scripts/listar-licencas.mjs --conferir",
  ]) {
    assert.ok(todosComandos.includes(esperado), `faltou o comando ${esperado} no workflow`);
  }
});

test("lista de licenças é gerada a partir do lock sem diferença", async () => {
  const { gerarSecaoLicencas, atualizarDocumentoLicencas } = await import(
    "../scripts/listar-licencas.mjs"
  );
  const lock = JSON.parse(await readFile("package-lock.json", "utf8"));
  const atual = await readFile("docs/licencas.md", "utf8");
  const primeira = gerarSecaoLicencas(lock);
  const segunda = gerarSecaoLicencas(lock);
  assert.equal(primeira, segunda);
  assert.equal(atualizarDocumentoLicencas(atual, primeira), atual);

  // origem do brasão, autorizações pendentes e overrides documentados
  assert.ok(atual.includes("web.celepar.pr.gov.br/drupal/images/seed/logo-cep-105x105.png"));
  assert.match(atual, /autorizaç/i);
  assert.ok(atual.includes("fflate"));
  assert.ok(atual.includes("esbuild"));
  assert.ok(atual.includes("satori"));
  assert.ok(atual.includes("@esbuild-kit/core-utils"));
});

test("guia de publicação cobre HTTPS, homologação, medições, recuperacao e pendências do colégio", async (t) => {
  if (!existsSync("docs-dev/publicacao.md")) {
    t.skip("docs-dev/ não está presente nesta cópia (pasta local fora do GitHub)");
    return;
  }
  const guia = await readFile("docs-dev/publicacao.md", "utf8");
  assert.ok(guia.includes("Always Use HTTPS"));
  assert.match(guia, /http:\/\//);
  assert.ok(guia.includes("docs-dev/recuperacao.md"));
  assert.ok(guia.includes("app/conteudo/privacidade.ts"));
  assert.ok(guia.includes("homologacao"));
  assert.ok(guia.includes("workers_dev"));
  assert.ok(guia.includes("preview_urls"));
  assert.ok(guia.includes("developers.cloudflare.com"));
});
