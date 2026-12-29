import { arquivadoNoPainel, situacaoDoPeriodo } from "../../conteudo/periodos";
import type {
  DocumentoReuniaoPainel as DocumentoReuniao,
  ItemReuniaoPainel as ItemReuniao,
  PresencaPainel as PresencaReuniao,
  ReuniaoPainel as Reuniao,
  VotacaoPainel as VotacaoReuniao,
} from "../../eventos/respostas-painel";
import type { EstadoEnvio, Identificador, RegistroAberto } from "../painel-eventos-comum";

export type PresencaManual = Omit<PresencaReuniao, "id">;

export type FormularioReuniao = Omit<
  Reuniao,
  "id" | "documentos" | "votacoes" | "presencas" | "itens" | "atualizadoEm" | keyof RegistroAberto
>;
export type AbaReuniao = "informacoes" | "itens" | "votacoes" | "documentos" | "presencas";
export type ComplementoRemovivel = {
  id?: Identificador;
  jaPublicado?: boolean;
  titulo?: string;
  nome?: string;
};
export type RemoverComplemento = (item: ComplementoRemovivel) => void;
// o que toda aba precisa para gravar um complemento da reunião aberta
export type EdicaoComplemento = Omit<EstadoEnvio, "salvando"> & {
  idEditando: Identificador | null;
  detalhes: Reuniao | null;
  recarregarDetalhes: (avisoDaFalha?: string) => Promise<Reuniao | undefined>;
};

export const formularioVazio: FormularioReuniao = {
  areaResponsavel: "geral",
  titulo: "",
  slug: "",
  tipo: "representantes",
  data: "",
  horarioInicial: "",
  horarioFinal: "",
  local: "",
  descricaoCurta: "",
  responsaveis: "",
  pauta: "",
  pautaInterna: "",
  discussoes: "",
  resumo: "",
  decisoes: "",
  propostas: "",
  encaminhamentos: "",
  ata: "",
  transcricao: "",
  observacoesPublicas: "",
  observacoesInternas: "",
  situacao: "agendada",
  turno: "",
  niveisEnsino: [],
  publicado: false,
  quantidadeParticipantesPublicada: false,
  arquivado: false,
  membrosGecepPresentes: [],
};

export const documentoVazio: DocumentoReuniao = {
  titulo: "",
  tipo: "ata",
  descricao: "",
  arquivoUrl: "",
  linkExterno: "",
  data: "",
  ordem: 0,
  publicado: false,
};
export const votacaoVazia: VotacaoReuniao = {
  titulo: "",
  pergunta: "",
  contexto: "",
  opcoes: [
    { texto: "", quantidadeVotos: 0, ordem: 1, ativo: true },
    { texto: "", quantidadeVotos: 0, ordem: 2, ativo: true },
  ],
  abstencoes: 0,
  resultado: "",
  decisaoFinal: "",
  observacaoPublica: "",
  observacaoInterna: "",
  ordem: 0,
  publicado: false,
};
export const itemVazio: ItemReuniao = {
  tipo: "tarefa",
  titulo: "",
  conteudo: "",
  responsaveis: "",
  prazo: "",
  ordem: 0,
  publicado: false,
  ativo: true,
};
export const presencaManualVazia: PresencaManual = {
  nome: "",
  nivelEnsino: "",
  serie: "",
  turma: "",
  turno: "",
  funcao: "membro",
  situacao: "nao_informada",
  observacaoPublica: "",
  observacaoInterna: "",
  publicado: false,
};
export const situacoesReuniao = [
  ["agendada", "Agendada"],
  ["em_andamento", "Em andamento"],
  ["encerrada", "Encerrada"],
  ["adiada", "Adiada"],
  ["cancelada", "Cancelada"],
] as const;
export const situacoesPresenca = [
  ["nao_informada", "Não informada"],
  ["presente", "Presente"],
  ["ausente", "Ausente"],
  ["justificada", "Ausência justificada"],
  ["nao_se_aplica", "Não se aplica"],
] as const;

// o ano que já passou vai para o arquivo e o que ainda vem continua publicado
export function publicacaoDaReuniao(item: Reuniao) {
  if (item.arquivado || arquivadoNoPainel(item.data))
    return { estado: "arquivado", rotulo: "Arquivada" };
  if (!item.publicado) return { estado: "rascunho", rotulo: "Rascunho" };
  const futuro = situacaoDoPeriodo(item.data) === "futuro";
  const rotulo = futuro ? `Agendada para ${item.data.slice(0, 4)}` : "Publicada";
  return { estado: "publicado", rotulo };
}
