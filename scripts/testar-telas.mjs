// abre o portal compilado em uma cópia descartável e testa as telas no navegador
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import "../tests/apoio/relogio.mjs";
import { abrirServidorTeste } from "./lib/servidor-teste.mjs";

// a diferença até a data pedida em PORTAL_TESTE_AGORA vale para o servidor e para o navegador
const diferenca = Date.now() - Math.round(performance.timeOrigin + performance.now());

await conferirNavegador();
await executar("scripts/comando-local.mjs", ["vite", "build"]);

const servidor = await abrirServidorTeste({
  compilado: true,
  porta: await portaLivre(),
  instante: new Date().toISOString(),
});
try {
  await servidor.esperar();
  const pastaContas = join(servidor.pasta, "contas");
  await mkdir(pastaContas, { mode: 0o700 });
  await executar(
    "node_modules/@playwright/test/cli.js",
    ["test", ...process.argv.slice(2)],
    {
      GECEP_TELAS_ENDERECO: servidor.endereco,
      GECEP_TELAS_LOGIN: servidor.login,
      GECEP_TELAS_SENHA: servidor.senha,
      GECEP_TELAS_CONTAS: pastaContas,
      GECEP_TELAS_DIFERENCA: String(diferenca),
      // a diferença já leva a data para cada parte do teste
      PORTAL_TESTE_AGORA: "",
    },
  );
} catch (erro) {
  console.error(erro.message);
  process.exitCode = 1;
} finally {
  // encerra o servidor mesmo quando um teste falha
  await servidor.encerrar();
}

// explica como instalar antes de gastar tempo com a compilação
async function conferirNavegador() {
  try {
    await (await chromium.launch()).close();
  } catch (erro) {
    const ausente = /Executable doesn't exist/i.test(erro.message);
    console.error(
      ausente
        ? "O navegador dos testes de tela ainda não está instalado neste computador."
        : "O navegador dos testes de tela não abriu. Pode faltar alguma biblioteca do sistema.",
    );
    console.error(
      ausente
        ? "Instale uma vez com: npx playwright install chromium"
        : "No Linux, instale o que falta com: npx playwright install --with-deps chromium",
    );
    console.error("Depois, rode de novo: npm run test:telas");
    if (!ausente) console.error(`\nDetalhe: ${erro.message.split("\n")[0]}`);
    process.exit(1);
  }
}

// deixa o sistema escolher uma porta que ninguém está usando
async function portaLivre() {
  const reserva = createServer();
  await new Promise((resolver, recusar) => {
    reserva.once("error", recusar);
    reserva.listen(0, "127.0.0.1", resolver);
  });
  const { port } = reserva.address();
  await new Promise((resolver) => reserva.close(resolver));
  return port;
}

async function executar(programa, argumentos, variaveis = {}) {
  const processo = spawn(process.execPath, [programa, ...argumentos], {
    stdio: "inherit",
    env: { ...process.env, ...variaveis },
  });
  const codigo = await new Promise((resolver, recusar) => {
    processo.once("error", recusar);
    processo.once("exit", (saida) => resolver(saida ?? 1));
  });
  if (codigo) throw new Error(`Os testes de tela pararam (código ${codigo}).`);
}
