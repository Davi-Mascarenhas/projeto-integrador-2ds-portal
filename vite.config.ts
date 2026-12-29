import vinext from "vinext";
import { defineConfig, type Plugin } from "vite";

// monta a configuração do servidor local
export default defineConfig(async () => {
  const { cloudflare } = await import("@cloudflare/vite-plugin");

  // define o servidor e as integrações usadas
  return {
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
