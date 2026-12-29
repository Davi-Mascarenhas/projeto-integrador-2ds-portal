// abre o portal em uma cópia descartável, sem os dados nem as senhas do site
import { cp, mkdtemp, rename, rm, symlink, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { stripVTControlCharacters } from "node:util";

const janelas = process.platform === "win32";

// começa pela data pedida e encerra tudo mesmo quando o teste é interrompido
export async function abrirServidorTeste({ compilado = false, porta, instante }) {
  const pasta = await mkdtemp(join(tmpdir(), "gecep-teste-"));
  const endereco = `http://127.0.0.1:${porta}`;
  const login = "gestaoteste";
  const senha = randomBytes(24).toString("hex");
  try {
    const itens = [
      "app",
      "db",
      "drizzle",
      "public",
      "scripts",
      "worker",
      "package.json",
      "vite.config.ts",
      "next.config.ts",
      "postcss.config.mjs",
      "tsconfig.json",
      "wrangler.jsonc",
    ];
    if (compilado) itens.push("dist", ".wrangler/deploy/config.json");
    for (const item of itens) await cp(item, join(pasta, item), { recursive: true });
    await prepararRelogio(pasta, compilado, instante);
    await symlink(resolve("node_modules"), join(pasta, "node_modules"), "junction");
    await writeFile(
      join(pasta, ".dev.vars"),
      [
        `ADMIN_LOGIN=${login}`,
        `ADMIN_PASSWORD=${senha}`,
        `SESSION_SECRET=${randomBytes(32).toString("hex")}`,
      ].join("\n"),
      { mode: 0o600 },
    );
  } catch (erro) {
    await rm(pasta, { recursive: true, force: true });
    throw erro;
  }

  // em grupo próprio para o servidor não sobrar quando o encerramento demora
  const processo = spawn(
    process.execPath,
    [
      "scripts/comando-local.mjs",
      compilado ? "start" : "vite",
      "--port",
      String(porta),
      "--strictPort",
    ],
    // simula um valor herdado do ambiente para garantir que o explorador continue desligado
    {
      cwd: pasta,
      env: { ...process.env, X_LOCAL_EXPLORER: "true" },
      stdio: ["ignore", "pipe", "pipe"],
      detached: !janelas,
    },
  );
  let registro = "";
  for (const saida of [processo.stdout, processo.stderr])
    saida.on("data", (parte) => {
      registro += parte.toString();
    });

  let encerramento;
  function encerrar() {
    encerramento ??= (async () => {
      for (const sinal of ["SIGINT", "SIGTERM"]) process.off(sinal, interromper);
      if (processo.exitCode === null && processo.signalCode === null) {
        const saiu = new Promise((resolver) => processo.once("exit", resolver));
        processo.kill("SIGTERM");
        await Promise.race([saiu, new Promise((resolver) => setTimeout(resolver, 3000))]);
      }
      if (!janelas)
        try {
          process.kill(-processo.pid, "SIGKILL");
        } catch {
          // o grupo já terminou
        }
      await rm(pasta, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    })();
    return encerramento;
  }
  function interromper(sinal) {
    void encerrar().finally(() => process.exit(sinal === "SIGINT" ? 130 : 143));
  }
  for (const sinal of ["SIGINT", "SIGTERM"]) process.on(sinal, interromper);

  const falhou = () =>
    new Error(
      `O servidor foi encerrado antes de iniciar (código ${processo.exitCode}).\nÚltimas linhas do registro:\n${resumirRegistro(registro, senha)}`,
    );

  // tenta acessar o servidor dentro do prazo total sem atrasar máquinas rápidas
  async function esperar() {
    const prazoFinal = Date.now() + 60_000;
    let ultimoMotivo = "o endereço local ainda não apareceu";
    while (Date.now() < prazoFinal) {
      if (processo.exitCode !== null) throw falhou();
      // espera a porta do nosso processo para nunca usar outro site que já esteja aberto
      if (stripVTControlCharacters(registro).includes("Local:")) {
        try {
          const restante = Math.max(1, prazoFinal - Date.now());
          const resposta = await fetch(`${endereco}/`, {
            signal: AbortSignal.timeout(Math.min(10_000, restante)),
          });
          if (resposta.ok) return;
          ultimoMotivo = `HTTP ${resposta.status}`;
        } catch (erro) {
          ultimoMotivo = erro instanceof Error ? erro.message : String(erro);
        }
        if (processo.exitCode !== null) throw falhou();
      }
      await new Promise((resolver) => setTimeout(resolver, 250));
    }
    throw new Error(
      `O servidor local não respondeu dentro do tempo esperado (${ultimoMotivo}).\nÚltimas linhas do registro:\n${resumirRegistro(registro, senha)}`,
    );
  }

  return { endereco, pasta, login, senha, esperar, encerrar, registro: () => registro };
}

// troca a entrada só na cópia descartável para o servidor aceitar outra data
async function prepararRelogio(pasta, compilado, instante) {
  const entrada = join(pasta, compilado ? "dist/server/index.js" : "worker/index.ts");
  const original = compilado ? "portal-original.js" : "portal-original.ts";
  await rename(entrada, join(entrada, "..", original));
  await cp("tests/apoio/relogio.mjs", join(entrada, "../relogio.mjs"));
  await writeFile(
    entrada,
    `import { acertarRelogio } from "./relogio.mjs";
import portal from "./${original}";
let acertado = false;
export default {
  fetch(request, env, ctx) {
    // a hospedagem só informa a hora depois que chega um pedido
    if (!acertado) acertarRelogio("${instante}");
    acertado = true;
    const url = new URL(request.url);
    if (url.pathname !== "/relogio-de-teste") return portal.fetch(request, env, ctx);
    acertarRelogio(url.searchParams.get("agora"));
    return new Response(new Date().toISOString());
  },
};
`,
  );
}

// devolve as últimas linhas úteis do registro sem expor senhas ou segredos
export function resumirRegistro(texto, senha) {
  const limpas = stripVTControlCharacters(texto)
    .replace(/\r/g, "")
    .split("\n")
    .map((linha) => linha.trimEnd())
    .filter(Boolean)
    .slice(-12)
    .map((linha) =>
      linha
        .replace(
          /\b(ADMIN_PASSWORD|SESSION_SECRET|gecep_sessao|cookie|authorization)\s*[:=]\s*[^\s;]+/gi,
          "$1=[oculto]",
        )
        .replaceAll(senha, "[oculto]"),
    );
  return limpas.length ? limpas.join("\n") : "(sem saída do servidor)";
}
