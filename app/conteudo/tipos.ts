import type { CompromissoCalendario, ItemCardapio } from "../servicos/tipos";
import type { ContatoEquipe } from "./contatos-equipe";
import type { EnquadramentoFoto } from "./foto-equipe";

// lista os tipos de conteúdo do portal
export type TipoConteudo =
  | "membros"
  | "chapas"
  | "eventos"
  | "noticias"
  | "projetos"
  | "documentos"
  | "canais"
  | "agenda"
  | "cardapios"
  | "movimentos";

// permite retirar cadastros operacionais que podem ser substituídos
export const tiposConteudoRemoviveis: readonly TipoConteudo[] = ["cardapios", "canais"];

// define os campos comuns dos registros
export type RegistroBase = {
  ano?: number;
  arquivadoAno?: boolean;
  agendado?: boolean;
  id?: number;
  publicado?: boolean;
  criadoEm?: string;
};

// apresenta a chapa eleita e os materiais publicados com a gestão daquele ano
export type FotoChapa = { url: string; descricao: string };
export type LinkChapa = { titulo: string; url: string };
export type ChapaGecep = RegistroBase & {
  nome: string;
  tituloBanner: string;
  numeroChapa: string;
  resumo: string;
  descricao: string;
  logoUrl: string;
  planoAcaoUrl: string;
  dataEleicao: string;
  votos: number | "";
  votosValidos: number | "";
  fotos: FotoChapa[];
  links: LinkChapa[];
};

// define os dados de um membro
export type MembroGecep = RegistroBase & {
  nome: string;
  nomeExibicao?: string;
  cargo: string;
  cargoChave?: string;
  cargoExibicao?: string;
  vaga?: string;
  turno?: string;
  diretoria: string;
  turma: string;
  biografia: string;
  fotoUrl: string;
  enquadramentoFoto?: EnquadramentoFoto;
  contato?: string;
  contatos?: ContatoEquipe[];
};

// define os dados de um evento
export type EventoGecep = RegistroBase & {
  data: string;
  titulo: string;
  horario: string;
  local: string;
  categoria: string;
  descricao: string;
  linkInscricao: string;
  exemplo?: boolean;
};

// define os dados de uma notícia
export type NoticiaGecep = RegistroBase & {
  data: string;
  categoria: string;
  titulo: string;
  resumo: string;
  conteudo: string;
  link: string;
  cor: string;
  destaque: boolean;
  destaqueAte?: string;
  jaPublicada?: boolean;
  arquivada?: boolean;
  imagemUrl?: string;
  imagemAlt?: string;
  creditoImagem?: string;
  botaoInternoAtivo?: boolean;
  botaoInternoTexto?: string;
  botaoInternoUrl?: string;
  botaoExternoAtivo?: boolean;
  botaoExternoTexto?: string;
  botaoExternoUrl?: string;
};

// define os canais que a gestão pode atualizar
export type CanalContato = RegistroBase & {
  titulo: string;
  descricao: string;
  link: string;
  icone: string;
};

// define os dados de um projeto
export type ProjetoGecep = RegistroBase & {
  titulo: string;
  categoria: string;
  texto: string;
  estado: string;
  link: string;
};

// define os dados de um documento
export type DocumentoGecep = RegistroBase & {
  documentoOficial?: string;
  tipo: string;
  categoria: string;
  titulo: string;
  texto: string;
  link: string;
  dataDocumento: string;
  real: boolean;
};

// define os dados de uma movimentação
export type MovimentoGecep = RegistroBase & {
  data: string;
  tipo: "entrada" | "saida";
  descricao: string;
  categoria: string;
  valor: number;
  comprovanteUrl: string;
};

// relaciona cada tipo com seus dados
export type DadosPorTipo = {
  agenda: CompromissoCalendario;
  cardapios: ItemCardapio;
  membros: MembroGecep;
  chapas: ChapaGecep;
  eventos: EventoGecep;
  noticias: NoticiaGecep;
  projetos: ProjetoGecep;
  documentos: DocumentoGecep;
  movimentos: MovimentoGecep;
  canais: CanalContato;
};

// define um conteúdo salvo no banco
export type RegistroConteudo<T extends TipoConteudo = TipoConteudo> = {
  id: number;
  tipo: T;
  titulo: string;
  ano?: number;
  arquivadoAno?: boolean;
  agendado?: boolean;
  dados: DadosPorTipo[T];
  publicado: boolean;
  jaPublicado?: boolean;
  criadoEm?: string;
  atualizadoEm?: string;
};

// define uma mensagem de participação
export type MensagemParticipacao = {
  id: number;
  nome: string;
  turma: string;
  assunto: string;
  titulo: string;
  mensagem: string;
  protocolo: string;
  tipoContato: string;
  contato: string;
  anonimo: boolean;
  status: "nova" | "em_analise" | "respondida" | "arquivada";
  criadoEm: string;
};
