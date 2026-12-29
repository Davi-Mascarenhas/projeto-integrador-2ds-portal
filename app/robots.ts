import type { MetadataRoute } from "next";
import { enderecoPortal } from "./lib/endereco-portal";

// lê o endereço oficial a cada pedido para bloquear indexação quando não configurado
export const dynamic = "force-dynamic";

export default function robots(): MetadataRoute.Robots {
  const base = enderecoPortal();
  if (!base) {
    return {
      rules: {
        userAgent: "*",
        disallow: "/",
      },
    };
  }
  return {
    rules: {
      userAgent: "*",
      // libera apenas os arquivos públicos usados nas imagens das notícias enviadas pelo painel
      allow: ["/api/arquivos/"],
      disallow: ["/api/"],
    },
    sitemap: new URL("/sitemap.xml", base).href,
  };
}
