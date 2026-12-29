/** entrada do servidor do portal */
import handler from "vinext/server/app-router-entry";
import {
  botaoSair,
  conferirEnvio,
  paginaDeAviso,
  politicaDaPagina,
  protegerResposta,
} from "./seguranca";
// registra as alterações feitas por cada entrada no painel
import {
  prepararHistoricoAcao,
  concluirHistoricoAcao,
  CABECALHO_HISTORICO_SEM_ALTERACAO,
} from "../app/lib/historico-painel";
import {
  conferenciaDaSessao,
  conferirSessaoDoPedido,
  type UsuarioPainel,
} from "../app/lib/sessao";
import { ambienteDaRequisicao, type AmbientePortal } from "./ambiente";
import { BancoDesatualizado, conferirMigracoes } from "../db/inicializar";
import {
  comContextoRegistro,
  gerarCodigoOcorrencia,
  registrar,
  tipoDoErro,
} from "../app/lib/registro";
import { ehIndisponibilidadeServico, responderErro } from "../app/lib/erros-api";

// descreve os recursos recebidos pelo servidor
interface Env extends AmbientePortal {
  ASSETS?: Fetcher;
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
    registrar("servico_indisponivel", {
      rota: new URL(request.url).pathname,
      status: 503,
      id: gerarCodigoOcorrencia(),
      tipoErro: "BancoDesatualizado",
      ponto: "migracoes",
    });
  }
  return responderIndisponivel(
    request,
    api,
    "O portal está em preparação. Tente novamente em alguns minutos.",
    "O portal está em preparação",
    "<p>Tente novamente em alguns minutos.</p>",
    "Portal em preparação",
  );
}

// avisa que o banco não respondeu sem apagar o cookie nem mandar para o login
function avisoDaSessao(request: Request, url: URL, api: boolean) {
  const saida = url.pathname === "/api/logout";
  return responderIndisponivel(
    request,
    api,
    "Não foi possível conferir seu acesso agora. Você continua conectado. Tente novamente em alguns instantes.",
    saida ? "Não foi possível sair agora" : "Não foi possível conferir seu acesso",
    saida
      ? `<p>Você continua conectado neste navegador. Tente sair novamente em alguns instantes.</p>
      ${botaoSair}`
      : `<p>Você continua conectado. Tente novamente em alguns instantes.</p>
      <p><a href="/painel">Abrir o painel</a></p>`,
  );
}

function responderIndisponivel(
  request: Request,
  api: boolean,
  erro: string,
  titulo: string,
  conteudo: string,
  aba = titulo,
) {
  const opcoes = {
    status: 503,
    headers: { "cache-control": "private, no-store", "retry-after": "60" },
  };
  // os formulários enviados sem javascript também recebem uma página
  if (api && !request.headers.get("accept")?.includes("text/html"))
    return Response.json({ erro }, opcoes);
  return paginaDeAviso(request, titulo, conteudo, opcoes, aba);
}

// avisa que nada mudou porque a ação não pôde ser anotada antes
function avisoDoHistorico(request: Request) {
  return responderIndisponivel(
    request,
    true,
    "Não foi possível registrar esta ação no histórico do painel. Nada foi alterado. Tente novamente em alguns instantes.",
    "Não foi possível registrar a ação",
    `<p>Nada foi alterado. Tente novamente em alguns instantes.</p>
      <p><a href="/painel">Abrir o painel</a></p>`,
  );
}

// recebe todos os pedidos do portal
const worker = {
  // decide como cada pedido será atendido
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    // separa o endereço do pedido
    const url = new URL(request.url);

    // na hospedagem nada é lido nem respondido fora do https
    if (env.AMBIENTE === "producao" && url.protocol === "http:") {
      const destino = new URL(url);
      destino.protocol = "https:";
      destino.port = "";
      return protegerResposta(
        new Response(null, { status: 308, headers: { location: destino.href } }),
        url,
      );
    }

    // o portal entrega as imagens prontas e não usa o otimizador
    if (url.pathname === "/_vinext/image") {
      return protegerResposta(
        new Response(request.method === "HEAD" ? null : "Recurso não encontrado.", {
          status: 404,
          headers: {
            "cache-control": "private, no-store",
            "content-type": "text/plain; charset=utf-8",
          },
        }),
        url,
      );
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
    const arquivoRobo = url.pathname === "/robots.txt" || url.pathname === "/sitemap.xml";
    if (!api && !arquivoRobo && request.method === "GET" && process.env.NODE_ENV !== "development") {
      politica = politicaDaPagina();
      const headers = new Headers(request.headers);
      headers.set("content-security-policy", politica);
      request = new Request(request, { headers });
    }

    // entrega os outros pedidos ao servidor das páginas
    const ambiente = { ...env, ENDERECO_PEDIDO: request.url };
    return ambienteDaRequisicao.run(ambiente, () =>
      comContextoRegistro(async () => {
        const aviso = await avisoDePreparacao(request, api);
        if (aviso) return protegerResposta(aviso, url, politica || politicaDaPagina());
        const conferencia: {
          falha?: Error;
          usuario?: UsuarioPainel | null;
          provisoria?: boolean;
        } = {};
        const semSessao = () => {
          registrar("servico_indisponivel", {
            rota: url.pathname,
            status: 503,
            id: gerarCodigoOcorrencia(),
            tipoErro: tipoDoErro(conferencia.falha?.cause ?? conferencia.falha),
            ponto: "sessao",
          });
          const resposta = avisoDaSessao(request, url, api);
          return protegerResposta(resposta, url, politica || politicaDaPagina());
        };
        let historico = null;
        try {
          historico = await conferenciaDaSessao.run(conferencia, async () => {
            if (/^\/painel([./]|$)/.test(url.pathname))
              conferencia.usuario = await conferirSessaoDoPedido(request);
            return prepararHistoricoAcao(request);
          });
        } catch (erro) {
          if (!conferencia.falha) {
            registrar("servico_indisponivel", {
              rota: url.pathname,
              status: 503,
              id: gerarCodigoOcorrencia(),
              tipoErro: tipoDoErro(erro),
              ponto: "historico_preparar",
            });
            return protegerResposta(avisoDoHistorico(request), url, politicaDaPagina());
          }
        }
        // para aqui antes de a rota alterar alguma coisa
        if (conferencia.falha) return semSessao();
        let resposta: Response;
        try {
          resposta = await conferenciaDaSessao.run(conferencia, () =>
            handler.fetch(request, env, ctx),
          );
        } catch (erro) {
          if (conferencia.falha) return semSessao();
          if (api) {
            const escrita = !["GET", "HEAD", "OPTIONS"].includes(request.method);
            return protegerResposta(
              responderErro(erro, url.pathname, { escrita, ponto: "worker_api" }),
              url,
            );
          }
          throw erro;
        }
        if (conferencia.falha) return semSessao();
        // a rota recusou a senha provisória como faria com um visitante
        if (conferencia.provisoria && resposta.status === 401)
          return protegerResposta(
            Response.json({ erro: "Conclua o primeiro acesso para continuar." }, { status: 403 }),
            url,
          );
        const semAlteracao = resposta.headers.get(CABECALHO_HISTORICO_SEM_ALTERACAO) === "1";
        let respostaFinal = resposta;
        if (semAlteracao) {
          const cabecalhos = new Headers(resposta.headers);
          cabecalhos.delete(CABECALHO_HISTORICO_SEM_ALTERACAO);
          respostaFinal = new Response(resposta.body, {
            status: resposta.status,
            statusText: resposta.statusText,
            headers: cabecalhos,
          });
        }
        // uma falha aqui não repete a alteração já salva e a ação fica em conferência
        try {
          await concluirHistoricoAcao(historico, respostaFinal, semAlteracao);
        } catch (erro) {
          registrar(
            ehIndisponibilidadeServico(erro) ? "servico_indisponivel" : "falha_interna",
            {
              rota: url.pathname,
              status: respostaFinal.status,
              id: gerarCodigoOcorrencia(),
              tipoErro: tipoDoErro(erro),
              ponto: "historico_concluir",
            },
          );
        }
        // a confirmação de saída e avisos de login em html recebem a mesma política
        if (
          url.pathname === "/api/logout" ||
          (api && respostaFinal.headers.get("content-type")?.startsWith("text/html"))
        )
          politica = politicaDaPagina();
        return protegerResposta(respostaFinal, url, politica);
      }),
    );
  },
};

// exporta o servidor para a plataforma
export default worker;
