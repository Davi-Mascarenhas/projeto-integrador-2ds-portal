import { realpathSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vinext from "vinext";
import { defineConfig, type Plugin } from "vite";

const raizProjeto = dirname(fileURLToPath(import.meta.url));

// libera só as pastas do portal necessárias no desenvolvimento, inclusive node_modules por link
function pastasPermitidasNoServidor() {
  const pastas = new Set([
    resolve(raizProjeto, "app"),
    resolve(raizProjeto, "db"),
    resolve(raizProjeto, "public"),
    resolve(raizProjeto, "worker"),
  ]);
  const dependencias = resolve(raizProjeto, "node_modules");
  pastas.add(dependencias);
  try {
    pastas.add(realpathSync(dependencias));
  } catch {
    // ignora quando as dependências ainda não foram instaladas
  }
  return [...pastas];
}

// monta a configuração do servidor local
export default defineConfig(async ({ mode }) => {
  const { cloudflare } = await import("@cloudflare/vite-plugin");
  // omite exemplos de desenvolvimento nos pacotes de produção e homologação
  const ambienteCloudflare = process.env.CLOUDFLARE_ENV;
  const pacoteProducao =
    mode === "producao" ||
    ambienteCloudflare === "producao" ||
    ambienteCloudflare === "homologacao";

  // define o servidor e as integrações usadas
  return {
    define: {
      "process.env.GECEP_PACOTE_PRODUCAO": JSON.stringify(pacoteProducao ? "1" : ""),
    },
    // limita o servidor ao computador local
    server: {
      host: "127.0.0.1",
      // permite servir só as pastas usadas pelo portal no desenvolvimento
      fs: {
        strict: true,
        allow: pastasPermitidasNoServidor(),
        deny: [
          ".env",
          ".env.*",
          ".dev.vars",
          ".dev.vars.*",
          "*.{crt,pem,key,p12,pfx,cer,der}",
          ".npmrc",
          ".yarnrc.yml",
          "**/.git/**",
          "**/.wrangler/**",
          "**/copias/**",
          "**/docs-dev/**",
          "**/*.sqlite*",
        ],
      },
    },
    // ativa as páginas e os recursos da plataforma
    plugins: [
      vinext(),
      // configura o ambiente das páginas no servidor
      cloudflare({
        viteEnvironment: { name: "rsc", childEnvironments: ["ssr"] },
        inspectorPort: false,
      }),
      // mantém os segredos da prévia fora dos arquivos de publicação
      {
        name: "gecep-segredos-locais",
        generateBundle: {
          order: "post",
          handler(_, arquivos) {
            delete arquivos[".dev.vars"];
          },
        },
      } satisfies Plugin,
    ],
  };
});
