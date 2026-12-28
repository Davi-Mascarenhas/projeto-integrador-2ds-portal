/** entrada do servidor do portal */
import {
  handleImageOptimization,
  DEFAULT_DEVICE_SIZES,
  DEFAULT_IMAGE_SIZES,
} from "vinext/server/image-optimization";
import handler from "vinext/server/app-router-entry";
import { conferirEnvio, politicaDaPagina, protegerResposta } from "./seguranca";
// registra as alterações concluídas por cada entrada no painel
import { prepararHistoricoAcao, concluirHistoricoAcao } from "../app/lib/historico-painel";
import { ambienteDaRequisicao, type AmbientePortal } from "./ambiente";
import { BancoDesatualizado, conferirMigracoes } from "../db/inicializar";

// descreve os recursos obrigatórios do servidor
interface Env extends AmbientePortal {
  ASSETS: Fetcher;
  DB: D1Database;
  BUCKET: R2Bucket;
}

// descreve o controle de tarefas do servidor
interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

// avisa que o portal volta assim que o banco receber a última migração
async function avisoDePreparacao(request: Request, api: boolean) {
  try {
    await conferirMigracoes();
    return null;
  } catch (erro) {
    // outras falhas do banco continuam com cada página
    if (!(erro instanceof BancoDesatualizado)) return null;
    console.error(erro.message);
  }
  const aviso = "O portal está em preparação. Tente novamente em alguns minutos.";
  const opcoes = {
    status: 503,
    headers: {
      "cache-control": "private, no-store",
      "content-type": "text/html; charset=utf-8",
      "retry-after": "60",
    },
  };
  // os formulários enviados sem javascript também recebem uma página
  if (api && !request.headers.get("accept")?.includes("text/html"))
    return Response.json(
      { erro: aviso },
      { ...opcoes, headers: { ...opcoes.headers, "content-type": "application/json" } },
    );
  return new Response(
    request.method === "HEAD"
      ? null
      : `<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Portal em preparação | GECEP</title>
  </head>
  <body style="margin: 0; padding: 3rem 1.5rem; font: 1.125rem/1.6 system-ui, sans-serif; text-align: center">
    <main>
      <h1>O portal está em preparação</h1>
      <p>Tente novamente em alguns minutos.</p>
    </main>
  </body>
</html>`,
    opcoes,
  );
}

// recebe todos os pedidos do portal
const worker = {
  // decide como cada pedido será atendido
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    // separa o endereço do pedido
    const url = new URL(request.url);

    // trata os pedidos de otimização de imagem
    if (url.pathname === "/_vinext/image") {
      // reúne os tamanhos de imagem permitidos
      const allowedWidths = [...DEFAULT_DEVICE_SIZES, ...DEFAULT_IMAGE_SIZES];
      // busca e transforma a imagem pedida
      const imagens = env.IMAGES;
      const imagem = await handleImageOptimization(
        request,
        {
          // busca o arquivo original
          fetchAsset: (path) => env.ASSETS.fetch(new Request(new URL(path, request.url))),
          // ajusta o tamanho e o formato da imagem
          transformImage: !imagens
            ? undefined
            : async (body, { width, format, quality }) => {
                // aplica a transformação disponível no servidor
                const result = await imagens
                  .input(body)
                  .transform(width > 0 ? { width } : {})
                  .output({ format, quality });
                return result.response();
              },
        },
        allowedWidths,
      );
      return protegerResposta(imagem, url);
    }

    // confere os dados antes de abrir o pedido ou registrar a ação
    const api = url.pathname.startsWith("/api/");
    if (api && !["GET", "HEAD", "OPTIONS"].includes(request.method)) {
      const envio = await conferirEnvio(request, url.pathname);
      if (envio instanceof Response) return protegerResposta(envio, url);
      request = envio;
    }

    // o servidor coloca o mesmo código nos scripts e na resposta da página
    let politica = "";
    if (!api && request.method === "GET" && process.env.NODE_ENV !== "development") {
      politica = politicaDaPagina();
      const headers = new Headers(request.headers);
      headers.set("content-security-policy", politica);
      request = new Request(request, { headers });
    }

    // entrega os outros pedidos ao servidor das páginas
    return ambienteDaRequisicao.run(env, async () => {
      const aviso = await avisoDePreparacao(request, api);
      if (aviso) return protegerResposta(aviso, url, politica || politicaDaPagina());
      // uma falha no histórico não repete uma alteração já salva no portal
      let historico = null;
      try {
        historico = await prepararHistoricoAcao(request);
      } catch (erro) {
        console.error("Não foi possível preparar o histórico da ação.", erro);
      }
      const resposta = await handler.fetch(request, env, ctx);
      try {
        await concluirHistoricoAcao(historico, resposta);
      } catch (erro) {
        console.error("Não foi possível registrar a ação concluída.", erro);
      }
      return protegerResposta(resposta, url, politica);
    });
  },
};

// exporta o servidor para a plataforma
export default worker;
