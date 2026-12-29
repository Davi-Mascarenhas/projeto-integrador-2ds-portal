// registra sinais de segurança e falhas sem dados pessoais nem avalanche de log
import { AsyncLocalStorage } from "node:async_hooks";

export type EventoRegistro =
  | "login_recusado"
  | "limite_atingido"
  | "servico_indisponivel"
  | "falha_interna";

export type DadosRegistro = {
  rota: string;
  status: number;
  id: string;
  tipoErro?: string;
  ponto?: string;
};

type ContextoPedido = { registrado: boolean; codigo: string };
type JanelaLimite = { inicio: number; suprimidos: number };

const contextoRegistro = new AsyncLocalStorage<ContextoPedido>();
const JANELA_LIMITE_MS = 60_000;
const MAX_CHAVES_JANELA = 64;
const janelasLimite = new Map<string, JanelaLimite>();

const rotasDinamicas: Array<[RegExp, string]> = [
  [/^\/api\/arquivos\/[^/]+$/, "/api/arquivos/[chave]"],
  [/^\/api\/documentos-oficiais\/[^/]+$/, "/api/documentos-oficiais/[chave]"],
  [/^\/api\/eventos\/[^/]+$/, "/api/eventos/[id]"],
  [/^\/api\/reunioes\/[^/]+$/, "/api/reunioes/[id]"],
  [/^\/api\/representantes\/[^/]+$/, "/api/representantes/[id]"],
  [/^\/api\/interclasses\/[^/]+\/jogos\/[^/]+$/, "/api/interclasses/[id]/jogos/[jogo]"],
  [/^\/api\/interclasses\/[^/]+\/partidas\/[^/]+$/, "/api/interclasses/[id]/partidas/[jogo]"],
  [/^\/api\/interclasses\/[^/]+\/partidas$/, "/api/interclasses/[id]/partidas"],
  [/^\/api\/interclasses\/[^/]+$/, "/api/interclasses/[id]"],
  [/^\/noticias\/[^/]+$/, "/noticias/[id]"],
  [/^\/eventos\/internos\/[^/]+$/, "/eventos/internos/[slug]"],
  [/^\/eventos\/reunioes\/[^/]+$/, "/eventos/reunioes/[slug]"],
  [/^\/eventos\/interclasses\/[^/]+\/jogos\/[^/]+$/, "/eventos/interclasses/[slug]/jogos/[jogo]"],
  [/^\/eventos\/interclasses\/[^/]+$/, "/eventos/interclasses/[slug]"],
];

function novoCodigo(): string {
  try {
    return crypto.randomUUID().replace(/-/g, "").slice(0, 12);
  } catch {
    return Date.now().toString(36);
  }
}

// usa o mesmo código em todo o pedido para a resposta sempre bater com a linha gravada
export function gerarCodigoOcorrencia(): string {
  const contexto = contextoRegistro.getStore();
  if (contexto) return contexto.codigo;
  return novoCodigo();
}

// remove parâmetros, ids e slugs para o log nunca carregar dados de pesquisa ou arquivos
export function normalizarRota(rota: string): string {
  let caminho = String(rota || "").trim();
  caminho = caminho.replace(/^(?:GET|POST|PUT|DELETE|HEAD|PATCH|OPTIONS)\s+/i, "").trim();
  if (/^https?:\/\//i.test(caminho)) {
    try {
      caminho = new URL(caminho).pathname;
    } catch {
      return "/desconhecida";
    }
  }
  caminho = caminho.split(/[?#]/, 1)[0].replace(/\/{2,}/g, "/");
  if (caminho.length > 1 && caminho.endsWith("/")) caminho = caminho.slice(0, -1);
  if (!caminho.startsWith("/")) caminho = `/${caminho}`;

  for (const [padrao, destino] of rotasDinamicas) {
    if (padrao.test(caminho)) return destino;
  }

  caminho = caminho
    .replace(/\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?=\/|$)/gi, "/[id]")
    .replace(/\/\d+(?=\/|$)/g, "/[id]");

  if (!/^\/[a-z0-9/_[\].-]*$/i.test(caminho) || caminho.length > 100) return "/desconhecida";
  return caminho;
}

// extrai somente o nome da classe de erro, nunca a mensagem nem o rastreamento
export function tipoDoErro(erro: unknown): string {
  if (!(erro instanceof Error)) return "Desconhecido";
  const nome = erro.name || "Error";
  return /^[A-Za-z][A-Za-z0-9_]{0,40}$/.test(nome) ? nome : "Error";
}

// garante no máximo uma linha e um único código de ocorrência por pedido
export function comContextoRegistro<T>(tarefa: () => T): T {
  return contextoRegistro.run({ registrado: false, codigo: novoCodigo() }, tarefa);
}

function consumirJanelaLimite(chave: string): { emitir: boolean; suprimidos: number } {
  const agora = Date.now();
  const anterior = janelasLimite.get(chave);
  if (anterior && agora - anterior.inicio < JANELA_LIMITE_MS) {
    anterior.suprimidos += 1;
    return { emitir: false, suprimidos: 0 };
  }
  const suprimidos = anterior?.suprimidos ?? 0;
  if (!anterior && janelasLimite.size >= MAX_CHAVES_JANELA) {
    const primeira = janelasLimite.keys().next().value;
    if (primeira !== undefined) janelasLimite.delete(primeira);
  }
  janelasLimite.set(chave, { inicio: agora, suprimidos: 0 });
  return { emitir: true, suprimidos };
}

export function registrar(evento: EventoRegistro, dados: DadosRegistro): void {
  try {
    const contexto = contextoRegistro.getStore();
    if (contexto?.registrado) return;
    if (contexto) contexto.registrado = true;

    const rota = normalizarRota(dados.rota);
    let suprimidos = 0;
    if (evento === "limite_atingido") {
      const janela = consumirJanelaLimite(rota);
      if (!janela.emitir) return;
      suprimidos = janela.suprimidos;
    }

    const id = /^[A-Za-z0-9_-]{4,40}$/.test(dados.id) ? dados.id : gerarCodigoOcorrencia();
    const status = Number.isInteger(dados.status) ? dados.status : 0;
    const linha: Record<string, string | number> = { evento, rota, status, id };
    if (dados.tipoErro && /^[A-Za-z][A-Za-z0-9_]{0,40}$/.test(dados.tipoErro)) {
      linha.tipoErro = dados.tipoErro;
    }
    if (dados.ponto && /^[a-z0-9_.-]{1,50}$/.test(dados.ponto)) {
      linha.ponto = dados.ponto;
    }
    if (suprimidos > 0) {
      linha.suprimidos = suprimidos;
    }

    const texto = JSON.stringify(linha);
    if (evento === "servico_indisponivel" || evento === "falha_interna") {
      console.error(texto);
    } else {
      console.warn(texto);
    }
  } catch {
    // falha ao registrar nunca interrompe o pedido
  }
}
