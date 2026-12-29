// traduz falhas das rotas em respostas coerentes sem vazar detalhes internos
import { BancoDesatualizado } from "../../db/inicializar";
import { ErroArmazenamento, ErroArquivoPrivado } from "../arquivos/acesso";
import { ErroEventos } from "../eventos/validacao";
import { ErroMapa } from "../mapa/validacao";
import { ErroJsonInvalido } from "./corpo-json";
import { ErroEntrada } from "./entrada";
import { gerarCodigoOcorrencia, registrar, tipoDoErro } from "./registro";

export type OrigemIndisponibilidade = "banco" | "armazenamento" | "limitador";

export class ErroServicoIndisponivel extends Error {
  readonly origem: OrigemIndisponibilidade;

  constructor(
    mensagem: string,
    origem: OrigemIndisponibilidade = "banco",
    causa?: unknown,
  ) {
    super(mensagem, causa === undefined ? undefined : { cause: causa });
    this.name = "ErroServicoIndisponivel";
    this.origem = origem;
  }
}

export type OpcoesErroApi = {
  escrita?: boolean;
  ponto?: string;
  mensagemIndisponivel?: string;
  mensagemInterna?: string;
  cabecalhos?: HeadersInit;
  formato?: "json" | "texto";
};

const padraoRegraOuCodigo =
  /SQLITE_(?:CONSTRAINT|ERROR|MISMATCH|TOOBIG)|constraint failed|no such (?:table|column|index|function)|syntax error/i;
const padraoBancoIndisponivel =
  /banco (?:de dados do portal|D1) não está disponível|\bD1_(?:ERROR|RESET|TIMEOUT|OVERLOADED|UNAVAILABLE)\b|\bSQLITE_(?:BUSY|LOCKED|IOERR|CANTOPEN|FULL|PROTOCOL|CORRUPT|NOMEM|INTERRUPT|READONLY)\b/i;
const padraoConexaoIndisponivel =
  /network connection lost|connection (?:lost|reset|refused)|temporarily unavailable|service unavailable|overloaded|timed?\s*out|tempo esgotado|limite indispon[ií]vel|armazenamento indispon[ií]vel/i;
const codigosSqliteTransitorios = new Set([5, 6, 7, 8, 9, 10, 11, 13, 14, 15]);
const codigosRedeTransitorios = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "ETIMEDOUT",
  "EAI_AGAIN",
  "EPIPE",
  "ERR_NETWORK",
]);

// reconhece queda de banco, armazenamento ou limitador pelo tipo da falha
export function ehIndisponibilidadeServico(erro: unknown): boolean {
  if (
    erro instanceof BancoDesatualizado ||
    erro instanceof ErroArmazenamento ||
    erro instanceof ErroServicoIndisponivel
  ) {
    return true;
  }
  if (!(erro instanceof Error)) return false;
  if (erro.name === "SessaoIndisponivel") return true;

  // defeitos de código e erros de validação nunca viram indisponibilidade
  if (
    erro instanceof TypeError ||
    erro instanceof ReferenceError ||
    erro instanceof RangeError ||
    erro instanceof URIError ||
    erro instanceof EvalError ||
    erro instanceof SyntaxError ||
    erro instanceof ErroJsonInvalido ||
    erro instanceof ErroEventos ||
    erro instanceof ErroMapa
  ) {
    return false;
  }

  const dados = erro as Error & { errcode?: unknown; code?: unknown };
  if (typeof dados.errcode === "number") {
    const base = dados.errcode & 0xff;
    // restrições e erros de lógica SQL são regras do banco ou defeito de consulta
    if (base === 19 || dados.errcode === 1) return false;
    if (codigosSqliteTransitorios.has(base)) return true;
  }

  if (padraoRegraOuCodigo.test(erro.message)) return false;
  if (typeof dados.code === "string" && codigosRedeTransitorios.has(dados.code)) return true;
  if (erro.name === "D1Error" || erro.name === "R2Error" || erro.name === "TimeoutError") {
    return true;
  }
  return padraoBancoIndisponivel.test(erro.message) || padraoConexaoIndisponivel.test(erro.message);
}

// isola falhas do armazenamento de arquivos para distingui-las de bugs do código
export async function executarArmazenamento<T>(
  operacao: () => Promise<T>,
  mensagem?: string,
): Promise<T> {
  try {
    return await operacao();
  } catch (erro) {
    if (erro instanceof ErroArmazenamento) throw erro;
    const falha = new ErroArmazenamento(erro);
    if (mensagem) falha.message = mensagem;
    throw falha;
  }
}

function combinarCabecalhos(extras: Record<string, string>, base?: HeadersInit) {
  const cabecalhos = new Headers(base);
  for (const [chave, valor] of Object.entries(extras)) {
    if (!cabecalhos.has(chave)) cabecalhos.set(chave, valor);
  }
  return cabecalhos;
}

function responderFormato(
  formato: "json" | "texto",
  erro: string,
  status: number,
  headers: HeadersInit | undefined,
  extras?: Record<string, unknown>,
) {
  if (formato === "texto") {
    const cabecalhos = combinarCabecalhos({ "content-type": "text/plain; charset=utf-8" }, headers);
    return new Response(erro, { status, headers: cabecalhos });
  }
  return Response.json({ erro, ...extras }, { status, headers });
}

export function responderErro(erro: unknown, rota: string, opcoes: OpcoesErroApi = {}): Response {
  const {
    escrita = false,
    ponto,
    mensagemIndisponivel,
    mensagemInterna,
    cabecalhos,
    formato = "json",
  } = opcoes;

  if (erro instanceof ErroEventos) {
    if (erro.status < 500) {
      return responderFormato(
        formato,
        erro.message,
        erro.status,
        cabecalhos,
        erro.detalhes === undefined ? undefined : { detalhes: erro.detalhes },
      );
    }
    const codigo = gerarCodigoOcorrencia();
    const indisponivel = erro.status === 503;
    registrar(indisponivel ? "servico_indisponivel" : "falha_interna", {
      rota,
      status: erro.status,
      id: codigo,
      tipoErro: tipoDoErro(erro),
      ponto,
    });
    return responderFormato(
      formato,
      erro.message,
      erro.status,
      combinarCabecalhos(
        indisponivel
          ? { "cache-control": "private, no-store", "retry-after": "60" }
          : { "cache-control": "private, no-store" },
        cabecalhos,
      ),
      { codigo },
    );
  }

  if (erro instanceof ErroMapa) {
    if (erro.status < 500) {
      return responderFormato(formato, erro.message, erro.status, cabecalhos, {
        conflitos: erro.conflitos,
      });
    }
    const codigo = gerarCodigoOcorrencia();
    const indisponivel = erro.status === 503;
    registrar(indisponivel ? "servico_indisponivel" : "falha_interna", {
      rota,
      status: erro.status,
      id: codigo,
      tipoErro: tipoDoErro(erro),
      ponto,
    });
    return responderFormato(
      formato,
      indisponivel ? erro.message : (mensagemInterna ?? "Não foi possível concluir a operação."),
      erro.status,
      combinarCabecalhos(
        indisponivel
          ? { "cache-control": "private, no-store", "retry-after": "60" }
          : { "cache-control": "private, no-store" },
        cabecalhos,
      ),
      { codigo },
    );
  }

  if (erro instanceof ErroArquivoPrivado) {
    return responderFormato(formato, erro.message, 403, cabecalhos);
  }

  if (erro instanceof ErroEntrada) {
    return responderFormato(formato, erro.message, erro.status, cabecalhos);
  }

  if (erro instanceof ErroJsonInvalido) {
    return responderFormato(formato, erro.message, 400, cabecalhos);
  }

  const codigo = gerarCodigoOcorrencia();

  if (ehIndisponibilidadeServico(erro)) {
    const tipo =
      erro instanceof Error && erro.cause instanceof Error
        ? tipoDoErro(erro.cause)
        : tipoDoErro(erro);
    const origemPonto =
      ponto ??
      (erro instanceof BancoDesatualizado
        ? "migracoes"
        : erro instanceof Error && erro.name === "SessaoIndisponivel"
          ? "sessao"
          : erro instanceof ErroArmazenamento
            ? "armazenamento"
            : erro instanceof ErroServicoIndisponivel
              ? erro.origem
              : "banco");

    registrar("servico_indisponivel", {
      rota,
      status: 503,
      id: codigo,
      tipoErro: tipo,
      ponto: origemPonto,
    });

    let mensagem: string;
    if (erro instanceof BancoDesatualizado) {
      mensagem = "O portal está em preparação. Tente novamente em alguns minutos.";
    } else if (erro instanceof Error && erro.name === "SessaoIndisponivel") {
      mensagem =
        "Não foi possível conferir seu acesso agora. Você continua conectado. Tente novamente em alguns instantes.";
    } else if (erro instanceof ErroArmazenamento || erro instanceof ErroServicoIndisponivel) {
      mensagem = mensagemIndisponivel ?? erro.message;
    } else if (mensagemIndisponivel) {
      mensagem = mensagemIndisponivel;
    } else if (escrita) {
      mensagem =
        "Não foi possível confirmar se a alteração foi concluída. Recarregue a página e confira antes de tentar novamente.";
    } else {
      mensagem = "O serviço está temporariamente indisponível. Tente novamente em alguns instantes.";
    }

    return responderFormato(
      formato,
      mensagem,
      503,
      combinarCabecalhos(
        { "cache-control": "private, no-store", "retry-after": "60" },
        cabecalhos,
      ),
      { codigo },
    );
  }

  registrar("falha_interna", {
    rota,
    status: 500,
    id: codigo,
    tipoErro: tipoDoErro(erro),
    ponto,
  });

  const avisoInterno = mensagemInterna ?? "Não foi possível concluir a operação.";
  return responderFormato(
    formato,
    formato === "texto" ? `${avisoInterno} Código da ocorrência: ${codigo}.` : avisoInterno,
    500,
    combinarCabecalhos({ "cache-control": "private, no-store" }, cabecalhos),
    { codigo },
  );
}
