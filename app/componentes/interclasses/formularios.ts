import { anoDoPortal, arquivadoNoPainel } from "../../conteudo/periodos";
import type {
  AtualizacaoPainel as AtualizacaoCampeonato,
  CampeonatoPainel as Campeonato,
  DocumentoCampeonatoPainel as DocumentoCampeonato,
  FasePainel as Fase,
  ParticipantePainel as Participante,
  PartidaPainel as Partida,
} from "../../eventos/respostas-painel";
import type { Identificador } from "../painel-eventos-comum";

export type FormularioAtualizacao = Omit<AtualizacaoCampeonato, "atualizadoEm" | "publicado"> & {
  publicacao: "manter" | "publicar" | "ocultar";
};
export type FormularioCampeonato = Omit<Campeonato, "id" | "atualizadoEm" | "campeaoNome">;
export type FormularioFase = Omit<Fase, "id"> & { id?: Identificador };
// o que a pessoa escolhe nas listas do formulário segue como texto
export type FormularioPartida = Pick<
  Partida,
  | "rodada"
  | "ordem"
  | "data"
  | "horario"
  | "local"
  | "observacoesPublicas"
  | "observacoesInternas"
  | "proximaPosicao"
  | "publicado"
> & {
  faseId: Identificador | string;
  participanteAId: string | null;
  participanteBId: string | null;
  proximaPartidaId: string | null;
};
export const formularioVazio: FormularioCampeonato = {
  slug: "",
  nome: "",
  edicao: "",
  ano: anoDoPortal(),
  modalidade: "",
  categoria: "",
  turno: "",
  descricao: "",
  premiacao: "",
  regulamento: "",
  organizacao: "",
  locais: "",
  observacoesPublicas: "",
  observacoesInternas: "",
  formato: "mata_mata",
  situacao: "proximo",
  faseAtual: "",
  dataInicial: "",
  dataFinal: "",
  imagemCapaUrl: "",
  chavePublicada: true,
  publicado: false,
  ativo: true,
  diferencaMaximaAnos: null,
};
export const participanteVazio: Participante = {
  nome: "",
  nomeExibicao: "",
  apelido: "",
  posicaoInicial: 1,
  ativo: true,
};
export const faseVazia: FormularioFase = {
  nome: "",
  ordem: 1,
  tipo: "eliminatoria",
  quantidadeJogos: 1,
  publicado: false,
  ativo: true,
};
export const documentoVazio: DocumentoCampeonato = {
  titulo: "",
  tipo: "regulamento",
  descricao: "",
  arquivoUrl: "",
  linkExterno: "",
  ordem: 0,
  publicado: false,
  ativo: true,
};
export const atualizacaoVazia: FormularioAtualizacao = {
  titulo: "",
  texto: "",
  data: "",
  ordem: 0,
  publicacao: "ocultar",
  ativo: true,
};
// mostra apenas os formatos que já podem ser usados no painel
export const formatos = [
  ["mata_mata", "Mata-mata simples"],
  ["personalizada", "Chave personalizada"],
] as const;
export const situacoes = [
  ["proximo", "Próximo"],
  ["em_andamento", "Em andamento"],
  ["encerrado", "Encerrado"],
  ["adiado", "Adiado"],
  ["cancelado", "Cancelado"],
] as const;
export const nomesEtapas = ["Campeonato", "Turmas", "Chaves e jogos", "Revisar e publicar"];

// só a edição de um ano que já passou vai para o arquivo
export const campeonatoArquivado = (item: Campeonato) => !item.ativo || arquivadoNoPainel(item.ano);
