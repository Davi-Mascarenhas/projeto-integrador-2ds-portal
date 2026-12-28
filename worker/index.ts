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
