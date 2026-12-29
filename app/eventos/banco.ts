// reúne as áreas para quem usa mais de uma
export {
  visibilidadeAoSalvar,
  obterDocumentoParaSincronizacao,
  resolverRegistro,
  excluirRascunhoComplemento,
} from "./banco/comum";
export type { Edicao } from "./banco/comum";
export {
  listarEventos,
  listarProximosEventos,
  obterEvento,
  criarEvento,
  atualizarEvento,
  arquivarEvento,
  excluirRascunhoEvento,
  criarDocumentoEvento,
  atualizarDocumentoEvento,
  arquivarDocumentoEvento,
} from "./banco/eventos";
export type { EventoResumo } from "./banco/eventos";
export {
  listarRepresentantes,
  obterRepresentante,
  criarRepresentante,
  atualizarRepresentante,
  destituirRepresentante,
  arquivarRepresentante,
  alterarConsultaRepresentante,
  excluirRascunhoRepresentante,
  diagnosticoRepresentantes,
} from "./banco/representantes";
export {
  listarCampeonatos,
  obterCampeonato,
  criarCampeonato,
  atualizarCampeonato,
  arquivarCampeonato,
  excluirRascunhoCampeonato,
  criarFaseCampeonato,
  atualizarFaseCampeonato,
  arquivarFaseCampeonato,
  criarDocumentoCampeonato,
  atualizarDocumentoCampeonato,
  arquivarDocumentoCampeonato,
  criarAtualizacaoCampeonato,
  atualizarAtualizacaoCampeonato,
  arquivarAtualizacaoCampeonato,
} from "./banco/campeonatos";
export {
  adicionarTurmasCampeonato,
  trocarTurmasChave,
  criarParticipanteCampeonato,
  atualizarParticipanteCampeonato,
  arquivarParticipanteCampeonato,
} from "./banco/participantes";
export {
  listarPartidasCampeonato,
  obterPartida,
  criarPartidaCampeonato,
  arquivarPartidaCampeonato,
} from "./banco/partidas";
export {
  atualizarPartidaCampeonato,
  atualizarJogoPublicado,
  registrarResultadoPartida,
} from "./banco/resultados";
export { gerarChaveCampeonato, definirCampeaoCampeonato } from "./banco/chaves";
export {
  listarReunioes,
  obterReuniao,
  criarReuniao,
  atualizarReuniao,
  arquivarReuniao,
  excluirRascunhoReuniao,
  criarItemReuniao,
  atualizarItemReuniao,
  criarDocumentoReuniao,
  atualizarDocumentoReuniao,
  criarVotacaoReuniao,
  atualizarVotacaoReuniao,
  arquivarSubentidadeReuniao,
} from "./banco/reunioes";
export {
  criarPresencaReuniao,
  atualizarPresencaReuniao,
  gerarPresencasDeRepresentantes,
  publicarPresencasEmMassa,
  atualizarStatusPresencasEmMassa,
} from "./banco/presencas";
export { obterCentralEventos } from "./banco/central";
