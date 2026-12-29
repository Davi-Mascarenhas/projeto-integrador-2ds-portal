import { iniciarPedido, terminarPedido } from "./envios";

// traduz as falhas de consulta e envio em avisos que a pessoa entende
type CodigoErro = "rede" | "resposta" | "sessao" | "servidor";

export const eventoSessao = "gecep-sessao-encerrada";
export const avisoGeral = "Não foi possível concluir a operação. Tente novamente.";
const avisoIncerto =
  "Não foi possível confirmar se a alteração foi salva. Confira antes de tentar novamente.";
let ordem = 0;

export class ErroRequisicao extends Error {
  status: number;
  codigo: CodigoErro;
  // corpo do erro, com os conflitos ou o limite informado pelo servidor
  dados: unknown;

  constructor(mensagem: string, status: number, codigo: CodigoErro, dados: unknown = null) {
    super(mensagem);
    this.name = "ErroRequisicao";
    this.status = status;
    this.codigo = codigo;
    this.dados = dados;
  }
}

export type OpcoesRequisicao<T = unknown> = RequestInit & {
  // consultas automáticas não interrompem quem está digitando
  silenciosa?: boolean;
  // campo da resposta que a tela usa depois de enviar
  precisa?: string;
  // confere a resposta antes de entregar os dados à tela
  ler?: (dados: unknown) => T;
};

// separa os pedidos feitos antes e depois de fechar o aviso de sessão
export function ultimoPedido() {
  return ordem;
}

export function foiCancelada(falha: unknown) {
  return (falha as { name?: string } | null)?.name === "AbortError";
}

// usa somente os textos do portal, nunca os do navegador
export function textoDoErro(falha: unknown, padrao: string) {
  return falha instanceof ErroRequisicao ? falha.message : padrao;
}

async function buscar(url: string, opcoes: RequestInit) {
  try {
    const resposta = await fetch(url, opcoes);
    return { resposta, texto: await resposta.text() };
  } catch (falha) {
    if (foiCancelada(falha)) throw falha;
    throw new ErroRequisicao("Sem conexão. Tente novamente.", 0, "rede");
  }
}

export async function requisitar<T>(url: string, opcoes: OpcoesRequisicao<T> = {}): Promise<T> {
  const { silenciosa, precisa, ler, ...pedido } = opcoes;
  const envio = !["GET", "HEAD"].includes((pedido.method ?? "GET").toUpperCase());
  const numero = ++ordem;
  iniciarPedido(envio);
  try {
    const { resposta, texto } = await buscar(url, pedido);
    let dados: unknown;
    let legivel = true;
    try {
      dados = (texto ? JSON.parse(texto) : null) ?? {};
    } catch {
      legivel = false;
    }
    const corpo = (dados ?? {}) as Record<string, unknown> & { erro?: string; mensagem?: string };
    if (resposta.status === 401) {
      if (!silenciosa) window.dispatchEvent(new CustomEvent(eventoSessao, { detail: numero }));
      throw new ErroRequisicao(
        corpo.erro || "Sua sessão terminou. Entre novamente.",
        401,
        "sessao",
        dados,
      );
    }
    // o servidor pode ter gravado mesmo quando a resposta não dá para ler
    if (!legivel)
      throw new ErroRequisicao(
        envio && resposta.ok ? avisoIncerto : avisoGeral,
        resposta.status,
        "resposta",
      );
    if (!resposta.ok)
      throw new ErroRequisicao(
        corpo.erro || corpo.mensagem || avisoGeral,
        resposta.status,
        "servidor",
        dados,
      );
    // uma consulta sem conteúdo não pode virar lista vazia
    if (!envio && (typeof dados !== "object" || !Object.keys(corpo).length))
      throw new ErroRequisicao(avisoGeral, resposta.status, "resposta");
    if (precisa && corpo[precisa] == null)
      throw new ErroRequisicao(avisoIncerto, resposta.status, "resposta");
    if (!ler) return dados as T;
    try {
      return ler(dados);
    } catch (falha) {
      if (!envio) throw falha;
      throw new ErroRequisicao(avisoIncerto, resposta.status, "resposta");
    }
  } finally {
    terminarPedido(envio);
  }
}
