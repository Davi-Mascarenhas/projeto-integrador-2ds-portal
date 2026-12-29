import vinext from "vinext";
import { defineConfig, type Plugin } from "vite";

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
      // impede que o servidor local entregue arquivos privados do computador
      fs: {
        deny: [
          "**/.aws/**",
          "**/.codex/**",
          "**/.agents/**",
          "**/.vinext/**",
          "**/output/**",
          "**/copias/**",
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
