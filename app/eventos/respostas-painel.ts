// lê as respostas usadas nos painéis e recusa o que chega em outro formato
import type { MembroPresenteGecep } from "../componentes/MembrosPresentesReuniao";
import type { RegistroAberto } from "../componentes/painel-eventos-comum";
import { anoDoPortal } from "../conteudo/periodos";
import type { MembroEquipePresenca } from "../lib/equipe";
import {
  inteiroPositivo,
  lerItem,
  lista,
  numero,
  registro,
  simOuNao,
  texto,
  umDe,
  vinculoOuNulo,
} from "../lib/formatos-api";
import type { RegistroArquivado } from "./arquivo-publicacao";
import type { MembroGecepPresente } from "./membros-gecep";
import {
  formatosCampeonato,
  funcoesRepresentante,
  situacoesEvento,
  situacoesPartida,
  situacoesPresenca,
  situacoesReuniao,
  tiposFase,
  tiposReuniao,
  turnosEventos,
  type AtualizacaoCampeonatoAdministrativa,
  type CampeonatoAdministrativo,
  type CampeaoCampeonato,
  type ContatoRepresentante,
  type DetalheCampeonato,
  type DetalheReuniao,
  type DocumentoAdministrativo,
  type EventoInternoAdministrativo,
  type FaseCampeonato,
  type ItemReuniaoAdministrativo,
  type OpcaoVotacaoPublica,
  type ParticipanteCampeonato,
  type PartidaAdministrativa,
  type PresencaAdministrativa,
  type RepresentanteAdministrativo,
  type ReuniaoAdministrativa,
  type VotacaoAdministrativa,
} from "./tipos";

// o cadastro que ainda não foi salvo não tem número
type Rascunho<T extends { id: number }> = Omit<T, "id"> & { id?: number };
type Datas = "arquivadoEm" | "criadoEm" | "atualizadoEm";

export type ParticipantePainel = Rascunho<
  Pick<ParticipanteCampeonato, "id" | "nome" | "nomeExibicao" | "apelido" | "posicaoInicial">
> & { ativo: boolean };

export type FasePainel = Required<
  Pick<FaseCampeonato, "id" | "nome" | "ordem" | "tipo" | "quantidadeJogos" | "publicado" | "ativo">
>;

export type PartidaPainel = Omit<
  PartidaAdministrativa,
  "campeonatoId" | "historicoDatas" | "atualizacoes" | "proximaPartida" | "ativo" | Datas
>;

export type CampeonatoPainel = Omit<
  CampeonatoAdministrativo,
  "quantidadeEquipes" | "turmas" | "campeao" | "proximaPartida" | "ultimoResultado" | Datas
> & { campeaoNome: string; atualizadoEm?: string };

export type DocumentoCampeonatoPainel = Rascunho<
  Omit<DocumentoAdministrativo, "arquivoChave" | "data" | Datas>
>;

export type AtualizacaoPainel = Rascunho<
  Pick<AtualizacaoCampeonatoAdministrativa, "id" | "titulo" | "texto" | "data" | "ordem">
> &
  Partial<
    Pick<
      AtualizacaoCampeonatoAdministrativa,
      "jaPublicado" | "publicado" | "ativo" | "atualizadoEm"
    >
  >;

export type DetalhesCampeonatoPainel = {
  item: CampeonatoPainel;
  participantes: ParticipantePainel[];
  fases: FasePainel[];
  partidas: PartidaPainel[];
  documentos: DocumentoCampeonatoPainel[];
  atualizacoes: AtualizacaoPainel[];
};

export type EventoPainel = Omit<
  EventoInternoAdministrativo,
  "horario" | "documentos" | "imagens" | "ativo" | "versao" | Datas
> &
  RegistroAberto & { documentos: string[]; imagens: string[]; atualizadoEm?: string };

export type DocumentoReuniaoPainel = Rascunho<
  Omit<DocumentoAdministrativo, "arquivoChave" | "data" | "ativo" | Datas>
> & { data: string };

export type VotacaoPainel = Rascunho<
  Omit<VotacaoAdministrativa, "opcoes" | "interno" | "ativo" | Datas>
> & {
  opcoes: Array<
    Pick<OpcaoVotacaoPublica, "texto" | "quantidadeVotos"> &
      Partial<Pick<OpcaoVotacaoPublica, "id" | "ordem">> & { ativo?: boolean }
  >;
};

export type PresencaPainel = Omit<
  PresencaAdministrativa,
  "reuniaoId" | "representanteId" | "ativo" | Datas
>;

export type ItemReuniaoPainel = Rascunho<Omit<ItemReuniaoAdministrativo, "reuniaoId" | Datas>>;

export type ReuniaoPainel = Omit<
  ReuniaoAdministrativa,
  "horario" | "quantidadeParticipantes" | "membrosGecepPresentes" | "ativo" | "versao" | Datas
> &
  RegistroAberto & {
    membrosGecepPresentes: MembroPresenteGecep[];
    documentos: DocumentoReuniaoPainel[];
    votacoes: VotacaoPainel[];
    presencas: PresencaPainel[];
    itens: ItemReuniaoPainel[];
    atualizadoEm?: string;
  };

export type RepresentantePainel = Omit<
  RepresentanteAdministrativo,
  "mapaUrl" | "visivelNoHistorico" | "destituidoEm" | Datas
> & {
  visivelNoHistorico?: boolean;
  destituidoEm: string;
  arquivadoEm?: string;
  criadoEm?: string;
  atualizadoEm?: string;
};

export function lerCampeonato(valor: unknown): CampeonatoPainel {
  const item = registro<CampeonatoAdministrativo>(valor);
  return {
    id: inteiroPositivo(item.id),
    slug: texto(item.slug),
    nome: texto(item.nome),
    edicao: texto(item.edicao),
    ano: item.ano == null ? null : numero(item.ano),
    modalidade: texto(item.modalidade),
    categoria: texto(item.categoria),
    turno: texto(item.turno),
    descricao: texto(item.descricao),
    premiacao: texto(item.premiacao),
    regulamento: texto(item.regulamento),
    organizacao: texto(item.organizacao),
    locais: texto(item.locais),
    observacoesPublicas: texto(item.observacoesPublicas),
    observacoesInternas: texto(item.observacoesInternas),
    formato: umDe(item.formato, formatosCampeonato, "mata_mata"),
    situacao: umDe(item.situacao, situacoesEvento),
    faseAtual: texto(item.faseAtual),
    dataInicial: texto(item.dataInicial),
    dataFinal: texto(item.dataFinal),
    imagemCapaUrl: texto(item.imagemCapaUrl),
    chavePublicada: simOuNao(item.chavePublicada),
    publicado: simOuNao(item.publicado),
    jaPublicado: simOuNao(item.jaPublicado),
    ativo: simOuNao(item.ativo, true),
    diferencaMaximaAnos:
      item.diferencaMaximaAnos == null ? null : numero(item.diferencaMaximaAnos),
    campeaoNome:
      item.campeao == null ? "" : texto(registro<CampeaoCampeonato>(item.campeao).nome),
    atualizadoEm: texto(item.atualizadoEm) || undefined,
  };
}

export function lerDetalheCampeonato(resposta: unknown): DetalhesCampeonatoPainel {
  const detalhe = registro<DetalheCampeonato>(resposta);
  return {
    item: lerCampeonato(detalhe.item),
    participantes: lista(detalhe.participantes, lerParticipante),
    fases: lista(detalhe.fases, lerFase),
    partidas: lista(detalhe.partidas, lerPartida),
    documentos: lista(detalhe.documentos, lerDocumentoCampeonato),
    atualizacoes: lista(detalhe.atualizacoes, lerAtualizacaoCampeonato),
  };
}

function lerParticipante(valor: unknown): ParticipantePainel {
  const item = registro<ParticipanteCampeonato>(valor);
  inteiroPositivo(item.campeonatoId);
  return {
    id: inteiroPositivo(item.id),
    nome: texto(item.nome),
    nomeExibicao: texto(item.nomeExibicao),
    apelido: texto(item.apelido),
    posicaoInicial: numero(item.posicaoInicial, 0),
    ativo: simOuNao(item.ativo, true),
  };
}

function lerFase(valor: unknown): FasePainel {
  const item = registro<FaseCampeonato>(valor);
  inteiroPositivo(item.campeonatoId);
  return {
    id: inteiroPositivo(item.id),
    nome: texto(item.nome),
    ordem: numero(item.ordem, 0),
    tipo: umDe(item.tipo, tiposFase),
    quantidadeJogos: numero(item.quantidadeJogos, 0),
    publicado: simOuNao(item.publicado),
    ativo: simOuNao(item.ativo, true),
  };
}

function lerPartida(valor: unknown): PartidaPainel {
  const item = registro<PartidaAdministrativa>(valor);
  inteiroPositivo(item.campeonatoId);
  return {
    versao: inteiroPositivo(item.versao),
    id: inteiroPositivo(item.id),
    faseId: inteiroPositivo(item.faseId),
    rodada: texto(item.rodada),
    ordem: numero(item.ordem, 0),
    participanteAId: vinculoOuNulo(item.participanteAId),
    participanteBId: vinculoOuNulo(item.participanteBId),
    participanteANome: texto(item.participanteANome),
    participanteBNome: texto(item.participanteBNome),
    placarA: item.placarA == null ? null : numero(item.placarA),
    placarB: item.placarB == null ? null : numero(item.placarB),
    vencedorId: vinculoOuNulo(item.vencedorId),
    vencedorNome: texto(item.vencedorNome),
    formaVitoria: texto(item.formaVitoria),
    data: texto(item.data),
    horario: texto(item.horario),
    local: texto(item.local),
    situacao: umDe(item.situacao, situacoesPartida),
    placarPublicado: simOuNao(item.placarPublicado),
    resumo: texto(item.resumo),
    destaques: texto(item.destaques),
    observacoesPublicas: texto(item.observacoesPublicas),
    observacoesInternas: texto(item.observacoesInternas),
    proximaPartidaId: vinculoOuNulo(item.proximaPartidaId),
    proximaPosicao: umDe(item.proximaPosicao, ["", "a", "b"], ""),
    publicado: simOuNao(item.publicado),
  };
}

function lerDocumentoCampeonato(valor: unknown): DocumentoCampeonatoPainel {
  const item = registro<DocumentoAdministrativo>(valor);
  return {
    jaPublicado: simOuNao(item.jaPublicado),
    id: inteiroPositivo(item.id),
    titulo: texto(item.titulo),
    tipo: texto(item.tipo) || "anexo",
    descricao: texto(item.descricao),
    arquivoUrl: texto(item.arquivoUrl),
    linkExterno: texto(item.linkExterno),
    ordem: numero(item.ordem, 0),
    publicado: simOuNao(item.publicado),
    ativo: simOuNao(item.ativo, true),
  };
}

function lerAtualizacaoCampeonato(valor: unknown): AtualizacaoPainel {
  const item = registro<AtualizacaoCampeonatoAdministrativa>(valor);
  inteiroPositivo(item.campeonatoId);
  return {
    jaPublicado: simOuNao(item.jaPublicado),
    id: inteiroPositivo(item.id),
    titulo: texto(item.titulo),
    texto: texto(item.texto),
    data: texto(item.data),
    ordem: numero(item.ordem, 0),
    publicado: item.publicado == null ? undefined : simOuNao(item.publicado),
    ativo: item.ativo == null ? undefined : simOuNao(item.ativo),
    atualizadoEm: texto(item.atualizadoEm) || undefined,
  };
}

export function lerEvento(valor: unknown): EventoPainel {
  const item = registro<EventoInternoAdministrativo>(valor);
  return {
    versao: inteiroPositivo(item.versao),
    salvo: item,
    areaResponsavel: texto(item.areaResponsavel) || "geral",
    id: inteiroPositivo(item.id),
    titulo: texto(item.titulo),
    subtitulo: texto(item.subtitulo),
    slug: texto(item.slug),
    descricaoCurta: texto(item.descricaoCurta),
    descricao: texto(item.descricao),
    categoria: texto(item.categoria),
    imagemCapaUrl: texto(item.imagemCapaUrl),
    dataInicial: texto(item.dataInicial),
    dataFinal: texto(item.dataFinal),
    horarioInicial: texto(item.horarioInicial) || texto(item.horario),
    horarioFinal: texto(item.horarioFinal),
    diaTodo: simOuNao(item.diaTodo),
    local: texto(item.local),
    turno: texto(item.turno),
    publicoDestinado: texto(item.publicoDestinado),
    organizacao: texto(item.organizacao),
    programacao: texto(item.programacao),
    orientacoes: texto(item.orientacoes),
    linkExterno: texto(item.linkExterno),
    documentos: lista(item.documentos, lerEnderecoAnexo).filter(Boolean),
    imagens: lista(item.imagens, lerEnderecoAnexo).filter(Boolean),
    observacoesPublicas: texto(item.observacoesPublicas),
    observacoesInternas: texto(item.observacoesInternas),
    situacao: umDe(item.situacao, situacoesEvento),
    publicado: simOuNao(item.publicado),
    jaPublicado: simOuNao(item.jaPublicado),
    arquivado: simOuNao(item.arquivado),
    atualizadoEm: texto(item.atualizadoEm) || undefined,
  };
}

function lerEnderecoAnexo(valor: unknown) {
  const anexo = registro<DocumentoAdministrativo>(valor);
  return texto(anexo.arquivoUrl) || texto(anexo.linkExterno);
}

// a lista não traz os complementos, que só chegam ao abrir a reunião
export function lerReuniao(valor: unknown): ReuniaoPainel {
  const item = registro<ReuniaoAdministrativa>(valor);
  return {
    versao: inteiroPositivo(item.versao),
    salvo: item,
    areaResponsavel: texto(item.areaResponsavel) || "geral",
    id: inteiroPositivo(item.id),
    titulo: texto(item.titulo),
    slug: texto(item.slug),
    tipo: umDe(item.tipo, tiposReuniao, "representantes"),
    data: texto(item.data),
    horarioInicial: texto(item.horarioInicial) || texto(item.horario),
    horarioFinal: texto(item.horarioFinal),
    local: texto(item.local),
    descricaoCurta: texto(item.descricaoCurta),
    responsaveis: texto(item.responsaveis),
    pauta: texto(item.pauta),
    pautaInterna: texto(item.pautaInterna),
    discussoes: texto(item.discussoes),
    resumo: texto(item.resumo),
    decisoes: texto(item.decisoes),
    propostas: texto(item.propostas),
    encaminhamentos: texto(item.encaminhamentos),
    ata: texto(item.ata),
    transcricao: texto(item.transcricao),
    observacoesPublicas: texto(item.observacoesPublicas),
    observacoesInternas: texto(item.observacoesInternas),
    situacao: umDe(item.situacao, situacoesReuniao),
    turno: texto(item.turno),
    niveisEnsino: lista(item.niveisEnsino, texto),
    publicado: simOuNao(item.publicado),
    jaPublicado: simOuNao(item.jaPublicado),
    quantidadeParticipantesPublicada: simOuNao(item.quantidadeParticipantesPublicada),
    arquivado: simOuNao(item.arquivado) || !simOuNao(item.ativo, true),
    membrosGecepPresentes: lista(item.membrosGecepPresentes, lerMembroPresente),
    documentos: [],
    votacoes: [],
    presencas: [],
    itens: [],
    atualizadoEm: texto(item.atualizadoEm) || undefined,
  };
}

export function lerDetalheReuniao(resposta: unknown): ReuniaoPainel {
  const detalhe = registro<DetalheReuniao>(resposta);
  return {
    ...lerReuniao(detalhe.item),
    documentos: lista(detalhe.documentos, lerDocumentoReuniao),
    votacoes: lista(detalhe.votacoes, lerVotacao),
    presencas: lista(detalhe.presencas, lerPresenca),
    itens: lista(detalhe.itens, lerItemReuniao),
  };
}

function lerMembroPresente(valor: unknown): MembroPresenteGecep {
  const item = registro<MembroGecepPresente>(valor);
  return {
    membroId: inteiroPositivo(item.membroId),
    cargoChave: texto(item.cargoChave),
    vaga: texto(item.vaga),
    nome: texto(item.nome),
    cargo: texto(item.cargo),
    vagaNome: texto(item.vagaNome),
    turno: texto(item.turno),
  };
}

function lerDocumentoReuniao(valor: unknown): DocumentoReuniaoPainel {
  const item = registro<DocumentoAdministrativo>(valor);
  return {
    jaPublicado: simOuNao(item.jaPublicado),
    id: inteiroPositivo(item.id),
    titulo: texto(item.titulo),
    tipo: texto(item.tipo),
    descricao: texto(item.descricao),
    arquivoUrl: texto(item.arquivoUrl),
    linkExterno: texto(item.linkExterno),
    data: texto(item.data),
    ordem: numero(item.ordem, 0),
    publicado: simOuNao(item.publicado),
  };
}

function lerVotacao(valor: unknown): VotacaoPainel {
  const item = registro<VotacaoAdministrativa>(valor);
  return {
    jaPublicado: simOuNao(item.jaPublicado),
    id: inteiroPositivo(item.id),
    titulo: texto(item.titulo),
    pergunta: texto(item.pergunta),
    contexto: texto(item.contexto),
    opcoes: lista(item.opcoes, (recebida) => {
      const opcao = registro<OpcaoVotacaoPublica>(recebida);
      return {
        id: inteiroPositivo(opcao.id),
        texto: texto(opcao.texto),
        quantidadeVotos: numero(opcao.quantidadeVotos, 0),
        ordem: numero(opcao.ordem, 0),
      };
    }).map((opcao, indice) => ({ ...opcao, ordem: opcao.ordem || indice + 1, ativo: true })),
    abstencoes: numero(item.abstencoes, 0),
    resultado: texto(item.resultado),
    decisaoFinal: texto(item.decisaoFinal),
    observacaoPublica: texto(item.observacaoPublica),
    observacaoInterna: texto(item.observacaoInterna),
    ordem: numero(item.ordem, 0),
    publicado: simOuNao(item.publicado, true),
  };
}

function lerPresenca(valor: unknown): PresencaPainel {
  const item = registro<PresencaAdministrativa>(valor);
  inteiroPositivo(item.reuniaoId);
  return {
    jaPublicado: simOuNao(item.jaPublicado),
    id: inteiroPositivo(item.id),
    nome: texto(item.nome),
    turma: texto(item.turma),
    turno: texto(item.turno),
    nivelEnsino: texto(item.nivelEnsino),
    serie: texto(item.serie),
    funcao: texto(item.funcao),
    situacao: umDe(item.situacao, situacoesPresenca),
    observacaoPublica: texto(item.observacaoPublica),
    observacaoInterna: texto(item.observacaoInterna),
    publicado: simOuNao(item.publicado),
  };
}

function lerItemReuniao(valor: unknown): ItemReuniaoPainel {
  const item = registro<ItemReuniaoAdministrativo>(valor);
  inteiroPositivo(item.reuniaoId);
  return {
    jaPublicado: simOuNao(item.jaPublicado),
    id: inteiroPositivo(item.id),
    tipo: texto(item.tipo) || "item",
    titulo: texto(item.titulo),
    conteudo: texto(item.conteudo),
    responsaveis: texto(item.responsaveis),
    prazo: texto(item.prazo),
    ordem: numero(item.ordem, 0),
    publicado: simOuNao(item.publicado),
    ativo: simOuNao(item.ativo, true),
  };
}

export function lerRepresentante(valor: unknown): RepresentantePainel {
  const item = registro<RepresentanteAdministrativo>(valor);
  const ano = numero(item.ano, 0) || anoDoPortal();
  return {
    ano,
    turmaAtividadeId: vinculoOuNulo(item.turmaAtividadeId),
    id: inteiroPositivo(item.id),
    nome: texto(item.nome),
    nomeExibicao: texto(item.nomeExibicao),
    nivelEnsino: texto(item.nivelEnsino) || "outro",
    serie: texto(item.serie) || String(ano),
    turma: texto(item.turma),
    turno: umDe(item.turno, turnosEventos),
    funcao: umDe(item.funcao, funcoesRepresentante, "titular"),
    inicioMandato: texto(item.inicioMandato),
    fimMandato: texto(item.fimMandato),
    ativo: simOuNao(item.ativo, true),
    publicado: simOuNao(item.publicado),
    jaPublicado: simOuNao(item.jaPublicado),
    visivelNoHistorico: simOuNao(item.visivelNoHistorico),
    ordem: numero(item.ordem, 0),
    observacaoPublica: texto(item.observacaoPublica),
    contatos: item.contatos == null ? [] : lista(item.contatos, lerContato),
    contatosPublicos: simOuNao(item.contatosPublicos),
    destituidoEm: texto(item.destituidoEm),
    arquivadoEm: texto(item.arquivadoEm),
    criadoEm: texto(item.criadoEm) || undefined,
    observacaoInterna: texto(item.observacaoInterna),
    atualizadoEm: texto(item.atualizadoEm) || undefined,
  };
}

function lerContato(valor: unknown): ContatoRepresentante {
  const item = registro<ContatoRepresentante>(valor);
  return {
    tipo: umDe(item.tipo, ["whatsapp", "email", "telefone"]),
    valor: texto(item.valor),
  };
}

export function lerRegistroArquivado(valor: unknown): RegistroArquivado {
  const item = registro<RegistroArquivado>(valor);
  return {
    tipo: texto(item.tipo),
    titulo: texto(item.titulo),
    resumo: texto(item.resumo),
    link: texto(item.link),
    data: texto(item.data),
  };
}

export function lerMembroEquipe(valor: unknown): MembroEquipePresenca {
  const item = registro<MembroEquipePresenca>(valor);
  return {
    id: inteiroPositivo(item.id),
    nome: texto(item.nome),
    cargoChave: texto(item.cargoChave),
    cargo: texto(item.cargo),
    vaga: texto(item.vaga),
    vagaNome: texto(item.vagaNome),
    turno: texto(item.turno),
  };
}

export const lerCampeonatoSalvo = lerItem(lerCampeonato);
export const lerEventoSalvo = lerItem(lerEvento);
export const lerReuniaoSalva = lerItem(lerReuniao);
export const lerRepresentanteSalvo = lerItem(lerRepresentante);
