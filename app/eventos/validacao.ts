// usa o ano local do portal sem confundir com a série do estudante
import { anoDoPortal, dataDoPortal } from "../conteudo/periodos";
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
  type ContatoRepresentante,
  type FormatoCampeonato,
  type FuncaoRepresentante,
  type SituacaoEvento,
  type SituacaoPartida,
  type SituacaoPresenca,
  type SituacaoReuniao,
  type TipoFase,
  type TipoReuniao,
  type TurnoEvento,
} from "./tipos";
import {
  normalizarSituacaoEvento,
  normalizarSlugPublico,
  normalizarTextoBusca,
  normalizarTurma,
  normalizarTurno,
  prefixarSlugNumerico,
} from "./normalizacao";
import {
  maiorPlacarVence,
  placarObrigatorio,
  normalizarNomeTurma,
  padraoTurmaInterclasse,
  tipoDaVitoria,
} from "./interclasse-utilitarios";

export class ErroEventos extends Error {
  status: number;
  detalhes?: unknown;

  constructor(mensagem: string, status = 400, detalhes?: unknown) {
    super(mensagem);
    this.name = "ErroEventos";
    this.status = status;
    this.detalhes = detalhes;
  }
}

export function objetoRecebido(valor: unknown, mensagem = "Envie os dados do registro.") {
  if (!valor || typeof valor !== "object" || Array.isArray(valor)) throw new ErroEventos(mensagem);
  return valor as Record<string, unknown>;
}

// aceita tanto o corpo direto quanto o envelope { dados: {...} }
export function dadosDoCorpo(valor: unknown) {
  const corpo = objetoRecebido(valor);
  if (corpo.dados === undefined) return corpo;
  return { ...objetoRecebido(corpo.dados), id: corpo.id ?? objetoRecebido(corpo.dados).id };
}

export function idPositivo(valor: unknown, rotulo = "registro") {
  // uma lista ou um valor lógico não pode virar número sozinho
  const id = typeof valor === "number" || typeof valor === "string" ? Number(valor) : 0;
  if (!Number.isInteger(id) || id <= 0) throw new ErroEventos(`Escolha um ${rotulo} válido.`);
  return id;
}

// lê as presenças marcadas na tela, sempre de 1 a 500 e sem repetir
export function validarSelecaoPresencas(valor: unknown) {
  if (!Array.isArray(valor) || !valor.length || valor.length > 500)
    throw new ErroEventos("Selecione de 1 a 500 presenças por vez.");
  const ids = valor.map((id) => idPositivo(id, "registro de presença"));
  if (new Set(ids).size !== ids.length)
    throw new ErroEventos("A seleção tem presenças repetidas. Atualize a página e tente de novo.");
  return ids;
}

export function paginaValida(parametros: URLSearchParams) {
  return inteiroIntervalo(parametros.get("pagina"), 1, 1, 1_000_000, "página");
}

export function limiteValido(parametros: URLSearchParams, maximo = 100) {
  return inteiroIntervalo(parametros.get("limite"), 20, 1, maximo, "limite");
}

export function validarEventoInterno(valor: unknown, slugSalvo = "") {
  const dados = objetoRecebido(valor);
  const titulo = textoObrigatorio(dados.titulo, 180, "título");
  const dataInicial = data(dados.dataInicial, "data inicial");
  const dataFinal = data(dados.dataFinal, "data final");
  validarPeriodo(dataInicial, dataFinal, "A data final não pode ser anterior à data inicial.");
  const horarioInicial = horario(dados.horarioInicial ?? dados.horario, "horário inicial");
  const horarioFinal = horario(dados.horarioFinal, "horário final");
  const diaTodo = booleano(dados.diaTodo, false);
  // mantém os horários guardados e usa o dia inteiro quando a opção está marcada
  if (
    !diaTodo &&
    dataInicial &&
    horarioInicial &&
    horarioFinal &&
    `${dataFinal || dataInicial}T${horarioFinal}` < `${dataInicial}T${horarioInicial}`
  ) {
    throw new ErroEventos("O término do evento não pode ser anterior ao início.");
  }
  const situacao = enumValor(
    normalizarSituacaoEvento(dados.situacao ?? "proximo"),
    situacoesEvento,
    "situação",
  ) as SituacaoEvento;
  const turno = turnoOpcional(dados.turno);
  return {
    slug: enderecoDoRegistro(dados.slug || titulo, "evento", slugSalvo),
    titulo,
    subtitulo: texto(dados.subtitulo, 240),
    descricaoCurta: textoLongo(dados.descricaoCurta, 600),
    descricao: textoLongo(dados.descricao, 30_000),
    categoria: texto(dados.categoria, 100),
    imagemCapaUrl: link(dados.imagemCapaUrl ?? dados.imagem, "imagem de capa"),
    dataInicial,
    dataFinal,
    horarioInicial,
    horarioFinal,
    diaTodo,
    local: texto(dados.local, 240),
    turno,
    publicoDestinado: texto(dados.publicoDestinado ?? dados.publico, 240),
    organizacao: texto(dados.organizacao, 240),
    programacao: textoLongo(dados.programacao, 20_000),
    orientacoes: textoLongo(dados.orientacoes, 10_000),
    linkExterno: link(dados.linkExterno, "link externo"),
    observacoesPublicas: textoLongo(dados.observacoesPublicas ?? dados.observacoes, 10_000),
    observacoesInternas: textoLongo(dados.observacoesInternas, 10_000),
    situacao,
    publicado: booleano(dados.publicado, false),
    ativo: booleano(dados.ativo, true),
    documentos: listaLinks(dados.documentos, "documentos"),
    imagens: listaLinks(dados.imagens, "imagens"),
  };
}

// conserva o endereço já salvo para o link publicado continuar abrindo
function enderecoDoRegistro(valor: unknown, prefixo: string, slugSalvo: string) {
  const slug = normalizarSlugPublico(valor);
  return slug === slugSalvo ? slug : prefixarSlugNumerico(slug, prefixo);
}

export function validarDocumento(valor: unknown) {
  const dados = objetoRecebido(valor);
  const arquivoUrl = link(dados.arquivoUrl ?? dados.url, "arquivo");
  const linkExterno = link(dados.linkExterno, "link externo");
  if (!arquivoUrl && !linkExterno)
    throw new ErroEventos("Informe o arquivo ou o link do documento.");
  return {
    titulo: textoObrigatorio(dados.titulo ?? dados.nome, 180, "título do documento"),
    tipo: identificador(dados.tipo, "anexo"),
    descricao: textoLongo(dados.descricao, 2000),
    arquivoChave: texto(dados.arquivoChave ?? dados.chave, 500),
    arquivoUrl,
    linkExterno,
    data: data(dados.data, "data do documento"),
    ordem: inteiro(dados.ordem),
    publicado: booleano(dados.publicado, false),
    ativo: booleano(dados.ativo, true),
  };
}

export const ANO_MINIMO = 2000;
export const ANO_MAXIMO = 2100;

type CampeonatoSalvo = { ano: number | null; dataInicial: string };

// usa a mesma faixa no ano informado e no tirado da data, sem mexer no que já estava salvo
function anoDoCampeonato(valor: unknown, dataInicial: string, salvo?: CampeonatoSalvo) {
  const informado = valor !== undefined && valor !== null && valor !== "";
  const ano = Number(informado ? valor : dataInicial.slice(0, 4) || anoDoPortal());
  if (Number.isInteger(ano) && ano >= ANO_MINIMO && ano <= ANO_MAXIMO) return ano;
  if (salvo && ano === salvo.ano) return ano;
  if (salvo?.ano === null && !informado && dataInicial === salvo.dataInicial) return null;
  throw new ErroEventos(`Informe um ano entre ${ANO_MINIMO} e ${ANO_MAXIMO}.`);
}

export function validarCampeonato(valor: unknown, salvo?: CampeonatoSalvo) {
  const dados = objetoRecebido(valor);
  const nome = textoObrigatorio(dados.nome ?? dados.titulo, 180, "nome do campeonato");
  const dataInicial = data(dados.dataInicial, "data inicial");
  const dataFinal = data(dados.dataFinal, "data final");
  validarPeriodo(
    dataInicial,
    dataFinal,
    "A data final do campeonato não pode ser anterior à inicial.",
  );
  const ano = anoDoCampeonato(dados.ano, dataInicial, salvo);
  const formato = enumValor(
    dados.formato ?? "mata_mata",
    formatosCampeonato,
    "formato",
  ) as FormatoCampeonato;
  const situacao = enumValor(
    normalizarSituacaoEvento(dados.situacao ?? "proximo"),
    situacoesEvento,
    "situação",
  ) as SituacaoEvento;
  return {
    slug: normalizarSlugPublico(dados.slug || nome),
    nome,
    edicao: texto(dados.edicao, 100),
    ano,
    modalidade: textoObrigatorio(dados.modalidade, 100, "modalidade"),
    categoria: texto(dados.categoria, 100),
    turno: turnoOpcional(dados.turno),
    descricao: textoLongo(dados.descricao, 30_000),
    premiacao: textoLongo(dados.premiacao, 5000),
    diferencaMaximaAnos: inteiroOpcional(
      dados.diferencaMaximaAnos,
      1,
      3,
      "diferença máxima entre séries",
    ),
    regulamento: textoLongo(dados.regulamento, 30_000),
    organizacao: texto(dados.organizacao, 240),
    locais: textoLongo(dados.locais ?? dados.local, 2000),
    observacoesPublicas: textoLongo(dados.observacoesPublicas ?? dados.observacoes, 10_000),
    observacoesInternas: textoLongo(dados.observacoesInternas, 10_000),
    formato,
    situacao,
    faseAtual: texto(dados.faseAtual, 120),
    dataInicial,
    dataFinal,
    imagemCapaUrl: link(dados.imagemCapaUrl ?? dados.imagem, "imagem de capa"),
    chavePublicada: booleano(dados.chavePublicada, false),
    publicado: booleano(dados.publicado, false),
    ativo: booleano(dados.ativo, true),
  };
}

export function validarAtualizacaoCampeonato(valor: unknown) {
  const dados = objetoRecebido(valor);
  return {
    titulo: textoObrigatorio(dados.titulo, 180, "título da atualização"),
    texto: textoLongo(dados.texto, 20_000),
    data: data(dados.data, "data da atualização"),
    ordem: inteiro(dados.ordem),
    publicado: booleano(dados.publicado, false),
    ativo: booleano(dados.ativo, true),
  };
}

export function validarParticipante(valor: unknown, nomeLegado?: string) {
  const dados = objetoRecebido(valor);
  const recebido = textoObrigatorio(dados.nome, 160, "nome do participante");
  const nome = recebido === nomeLegado ? recebido : normalizarNomeTurma(recebido);
  if (recebido !== nomeLegado && !padraoTurmaInterclasse.test(nome))
    throw new ErroEventos(
      "Use a série (6 a 9 ou 1 a 3) seguida de 1 a 3 letras, como 6A, 1J ou 2DS.",
    );
  return {
    turmaAtividadeId: idOpcional(dados.turmaAtividadeId, "turma"),
    nome,
    nomeNormalizado: normalizarTextoBusca(nome),
    nomeExibicao: texto(dados.nomeExibicao, 160),
    apelido: texto(dados.apelido, 100),
    posicaoInicial: inteiroIntervalo(dados.posicaoInicial, 0, 0, 10_000, "posição inicial"),
    ativo: booleano(dados.ativo, true),
  };
}

export function validarFase(valor: unknown) {
  const dados = objetoRecebido(valor);
  return {
    nome: textoObrigatorio(dados.nome, 120, "nome da fase"),
    ordem: inteiroIntervalo(dados.ordem, 0, 0, 10_000, "ordem da fase"),
    tipo: enumValor(dados.tipo ?? "eliminatoria", tiposFase, "tipo de fase") as TipoFase,
    quantidadeJogos: inteiroIntervalo(dados.quantidadeJogos, 0, 0, 10_000, "quantidade de jogos"),
    publicado: booleano(dados.publicado, false),
    ativo: booleano(dados.ativo, true),
  };
}

type ResultadoRecebido = {
  situacao: SituacaoPartida;
  formaVitoria: string;
  participanteAId: number | null;
  participanteBId: number | null;
  vencedorId: number | null;
  placarA: number | null;
  placarB: number | null;
  modalidade?: string;
};

// aplica a mesma regra de resultado em todos os caminhos que encerram um jogo
export function conferirResultado(dados: ResultadoRecebido): { vencedorId: number | null } {
  const { situacao, vencedorId, participanteAId, participanteBId, placarA, placarB } = dados;
  const encerrada = situacao === "encerrada" || situacao === "wo";
  if (!encerrada) {
    if (vencedorId)
      throw new ErroEventos("Encerre a partida para informar o vencedor, ou deixe-o em branco.");
    return { vencedorId: null };
  }
  if (!vencedorId)
    throw new ErroEventos(
      situacao === "wo"
        ? "Escolha o vencedor da partida por W.O."
        : "Escolha o vencedor para encerrar a partida.",
    );
  if (vencedorId !== participanteAId && vencedorId !== participanteBId)
    throw new ErroEventos("O vencedor precisa participar da partida.");
  const tipo = tipoDaVitoria(dados.formaVitoria);
  const duasTurmas = Boolean(participanteAId && participanteBId);
  if (situacao === "wo" && tipo === "folga")
    throw new ErroEventos(
      "A situação Vitória por W.O. não combina com a forma Folga. Se a outra turma não compareceu, escreva W.O. na forma da vitória. Se o jogo tem uma turma só, escolha a situação Encerrada.",
    );
  if (situacao === "encerrada" && tipo === "wo")
    throw new ErroEventos(
      "Para registrar o W.O., escolha a situação Vitória por W.O. Se houve jogo, corrija a forma da vitória.",
    );
  if (situacao === "encerrada" && tipo === "folga") {
    if (duasTurmas)
      throw new ErroEventos(
        "A folga vale para um jogo com uma turma só. Se a outra turma não compareceu, escolha W.O.",
      );
    if (placarA !== null || placarB !== null)
      throw new ErroEventos("A folga não tem placar. Deixe o placar em branco.");
    return { vencedorId };
  }
  if (!duasTurmas)
    throw new ErroEventos("Aguarde a definição das duas turmas antes de encerrar o jogo.");
  if (situacao === "wo") return { vencedorId };
  const modalidade = dados.modalidade ?? "";
  const faltaMotivo = "Escreva o motivo depois de “Decisão da organização:”.";
  if (placarA === null || placarB === null) {
    // uma decisão ou um sorteio pode encerrar o jogo antes de haver placar
    const semJogo =
      placarA === null && placarB === null && (tipo === "decisao" || tipo === "criterio");
    if (!placarObrigatorio(modalidade) || semJogo) return { vencedorId };
    if (tipo === "incompleta" && placarA === placarB) throw new ErroEventos(faltaMotivo);
    throw new ErroEventos("Informe os dois placares ou escolha vitória por W.O.");
  }
  const outroCaso = "Para um caso fora da lista, escreva “Decisão da organização: …”.";
  if (placarA === placarB) {
    if (tipo === "incompleta") throw new ErroEventos(faltaMotivo);
    if (tipo === "placar")
      throw new ErroEventos(
        `O placar terminou em empate. Escreva na forma da vitória como ele foi decidido, por exemplo Pênaltis, Prorrogação ou Sorteio. ${outroCaso}`,
      );
    return { vencedorId };
  }
  const maior = placarA > placarB ? participanteAId : participanteBId;
  if (maiorPlacarVence(modalidade) && vencedorId !== maior && tipo !== "decisao") {
    if (tipo === "incompleta") throw new ErroEventos(faltaMotivo);
    throw new ErroEventos(
      `O placar dá a vitória à outra turma. Corrija o placar ou o vencedor. Se quem fez menos avançou, escreva o motivo na forma da vitória, por exemplo Desclassificação, Desistência ou Regulamento. ${outroCaso}`,
    );
  }
  return { vencedorId };
}

// o resultado antigo só passa pela regra atual quando for gravado de novo
export function validarPartida(valor: unknown, conferirVencedor = true) {
  const dados = objetoRecebido(valor);
  const participanteAId = idOpcional(dados.participanteAId, "participante A");
  const participanteBId = idOpcional(dados.participanteBId, "participante B");
  if (participanteAId && participanteBId && participanteAId === participanteBId) {
    throw new ErroEventos("Uma equipe não pode jogar contra ela mesma.");
  }
  const vencedorId = idOpcional(dados.vencedorId, "vencedor");
  if (
    conferirVencedor &&
    vencedorId &&
    vencedorId !== participanteAId &&
    vencedorId !== participanteBId
  ) {
    throw new ErroEventos("O vencedor precisa participar da partida.");
  }
  const situacao = enumValor(
    dados.situacao ?? "data_a_definir",
    situacoesPartida,
    "situação da partida",
  ) as SituacaoPartida;
  const formaVitoria = texto(dados.formaVitoria, 160);
  if (conferirVencedor && situacao === "wo" && !vencedorId)
    throw new ErroEventos("Escolha o vencedor da partida por W.O.");
  if (conferirVencedor && situacao === "encerrada" && !vencedorId) {
    throw new ErroEventos("Escolha o vencedor para encerrar a partida.");
  }
  const proximaPosicao = texto(dados.proximaPosicao, 1).toLowerCase();
  if (proximaPosicao && proximaPosicao !== "a" && proximaPosicao !== "b") {
    throw new ErroEventos("Escolha a posição A ou B na próxima partida.");
  }
  return {
    faseId: idPositivo(dados.faseId, "fase"),
    rodada: texto(dados.rodada, 100),
    ordem: inteiroIntervalo(dados.ordem, 0, 0, 10_000, "ordem da partida"),
    participanteAId,
    participanteBId,
    placarA: placar(dados.placarA, "placar A"),
    placarB: placar(dados.placarB, "placar B"),
    vencedorId,
    formaVitoria,
    data: data(dados.data, "data da partida"),
    horario: horario(dados.horario, "horário da partida"),
    local: texto(dados.local, 240),
    situacao,
    placarPublicado: booleano(dados.placarPublicado, false),
    resumo: textoLongo(dados.resumo, 20_000),
    destaques: textoLongo(dados.destaques, 10_000),
    observacoesPublicas: textoLongo(dados.observacoesPublicas ?? dados.observacoes, 10_000),
    observacoesInternas: textoLongo(dados.observacoesInternas, 10_000),
    proximaPartidaId: idOpcional(dados.proximaPartidaId, "próxima partida"),
    proximaPosicao: proximaPosicao as "" | "a" | "b",
    publicado: booleano(dados.publicado, false),
    ativo: booleano(dados.ativo, true),
  };
}

export function validarRepresentante(valor: unknown) {
  const dados = objetoRecebido(valor);
  const nome = textoObrigatorio(dados.nome, 180, "nome do representante");
  const nomeExibicao = texto(dados.nomeExibicao, 180);
  const turma = textoObrigatorio(dados.turma, 100, "turma");
  const turno = normalizarTurno(dados.turno);
  if (!turno || !turnosEventos.includes(turno as TurnoEvento))
    throw new ErroEventos("Escolha um turno válido.");
  const funcao = enumValor(dados.funcao, funcoesRepresentante, "função") as FuncaoRepresentante;
  const datas = validarDatasMandato(dados);
  const contatos = validarContatosRepresentante(dados.contatos);
  const ativo = booleano(dados.ativo, true);
  return {
    ano: Number(dados.ano || anoDoPortal()),
    turmaAtividadeId: idOpcional(dados.turmaAtividadeId, "turma cadastrada"),
    nome,
    nomeExibicao,
    // o mesmo índice atende buscas pelo nome completo e pelo nome escolhido para exibição
    nomeNormalizado: [normalizarTextoBusca(nome), normalizarTextoBusca(nomeExibicao)]
      .filter(Boolean)
      .join(" "),
    nivelEnsino: textoObrigatorio(dados.nivelEnsino ?? dados.nivel, 120, "nível de ensino"),
    serie: textoObrigatorio(dados.serie ?? dados.anoSerie, 80, "ano ou série"),
    turma,
    turmaNormalizada: normalizarTurma(turma),
    turno: turno as TurnoEvento,
    funcao,
    ...datas,
    contatos,
    contatosPublicos: contatos.length > 0 && booleano(dados.contatosPublicos, false),
    ordem: inteiro(dados.ordem),
    observacaoPublica: textoLongo(dados.observacaoPublica ?? dados.observacoes, 4000),
    observacaoInterna: textoLongo(dados.observacaoInterna, 4000),
    ativo,
    publicado: ativo,
  };
}

// exige as duas datas para encerrar um mandato que já aconteceu
export function validarDatasMandato(dados: Record<string, unknown>, encerrado = false) {
  const inicioMandato = data(dados.inicioMandato, "início do mandato");
  const fimMandato = data(dados.fimMandato, "fim do mandato");
  validarPeriodo(inicioMandato, fimMandato, "O fim do mandato não pode ser anterior ao início.");
  if (encerrado && (!inicioMandato || !fimMandato || fimMandato > dataDoPortal())) {
    throw new ErroEventos(
      "Informe o início e o fim do mandato. O fim deve ser hoje ou uma data anterior.",
    );
  }
  return { inicioMandato, fimMandato };
}

// aceita até duas formas de contato e confere cada endereço antes de salvar
function validarContatosRepresentante(valor: unknown): ContatoRepresentante[] {
  if (valor === undefined) return [];
  if (!Array.isArray(valor) || valor.length > 2)
    throw new ErroEventos("Cadastre no máximo dois contatos para o representante.");
  return valor.map((contato) => {
    const dados = objetoRecebido(contato, "Informe uma forma de contato válida.");
    const tipo = enumValor(
      dados.tipo,
      ["whatsapp", "email", "telefone"] as const,
      "forma de contato",
    ) as ContatoRepresentante["tipo"];
    const endereco = textoObrigatorio(dados.valor, 254, "contato");
    if (tipo === "email" && !/^[^\s@<>]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(endereco))
      throw new ErroEventos("Informe um e-mail válido.");
    if (tipo !== "email") {
      const digitos = endereco.replace(/\D/g, "");
      const minimo = tipo === "whatsapp" ? 10 : 8;
      if (!/^\+?[\d ().-]+$/.test(endereco) || digitos.length < minimo || digitos.length > 15) {
        throw new ErroEventos(
          tipo === "whatsapp"
            ? "Informe um número de WhatsApp válido, com DDD."
            : "Informe um telefone válido.",
        );
      }
    }
    return { tipo, valor: endereco };
  });
}

export function validarReuniao(valor: unknown, slugSalvo = "") {
  const dados = objetoRecebido(valor);
  const titulo = textoObrigatorio(dados.titulo, 180, "título da reunião");
  const horarioInicial = horario(dados.horarioInicial ?? dados.horario, "horário inicial");
  const horarioFinal = horario(dados.horarioFinal, "horário final");
  const turno = turnoOpcional(dados.turno);
  const niveis = listaTextos(dados.niveisEnsino ?? dados.nivelEnsino, 120, 20);
  return {
    slug: enderecoDoRegistro(dados.slug || titulo, "reuniao", slugSalvo),
    titulo,
    tipo: enumValor(dados.tipo, tiposReuniao, "tipo de reunião") as TipoReuniao,
    data: data(dados.data, "data da reunião"),
    horarioInicial,
    horarioFinal,
    local: texto(dados.local, 240),
    turno,
    niveisEnsino: niveis,
    descricaoCurta: textoLongo(dados.descricaoCurta, 600),
    responsaveis: textoLongo(dados.responsaveis, 2000),
    pauta: textoLongo(dados.pauta, 30_000),
    pautaInterna: textoLongo(dados.pautaInterna, 30_000),
    discussoes: textoLongo(dados.discussoes ?? dados.assuntosDiscutidos, 30_000),
    resumo: textoLongo(dados.resumo, 30_000),
    decisoes: textoLongo(dados.decisoes, 30_000),
    propostas: textoLongo(dados.propostas, 30_000),
    encaminhamentos: textoLongo(dados.encaminhamentos, 30_000),
    ata: textoLongo(dados.ata, 60_000),
    transcricao: textoLongo(dados.transcricao, 60_000),
    observacoesPublicas: textoLongo(dados.observacoesPublicas ?? dados.observacoes, 10_000),
    observacoesInternas: textoLongo(dados.observacoesInternas, 10_000),
    quantidadeParticipantesPublicada: booleano(dados.quantidadeParticipantesPublicada, false),
    situacao: enumValor(
      dados.situacao ?? "agendada",
      situacoesReuniao,
      "situação",
    ) as SituacaoReuniao,
    publicado: booleano(dados.publicado, false),
    ativo: booleano(dados.ativo, true),
  };
}

export function validarItemReuniao(valor: unknown) {
  const dados = objetoRecebido(valor);
  const tipo = identificador(dados.tipo, "item");
  const titulo = texto(dados.titulo, 180);
  const conteudo = textoLongo(dados.conteudo ?? dados.descricao, 20_000);
  if (!titulo && !conteudo) throw new ErroEventos("Informe o título ou o conteúdo do item.");
  return {
    tipo,
    titulo,
    conteudo,
    responsaveis: textoLongo(dados.responsaveis, 2000),
    prazo: data(dados.prazo, "prazo"),
    ordem: inteiro(dados.ordem),
    publicado: booleano(dados.publicado, false),
    ativo: booleano(dados.ativo, true),
  };
}

export function validarVotacao(valor: unknown) {
  const dados = objetoRecebido(valor);
  // sem a lista, as opções salvas ficam como estão
  const opcoes = dados.opcoes === undefined ? null : validarOpcoesVotacao(dados.opcoes);
  return {
    titulo: textoObrigatorio(dados.titulo, 180, "título da votação"),
    pergunta: textoLongo(dados.pergunta ?? dados.proposta, 4000),
    contexto: textoLongo(dados.contexto, 10_000),
    abstencoes: inteiroIntervalo(dados.abstencoes, 0, 0, 100_000, "abstenções"),
    resultado: textoLongo(dados.resultado, 4000),
    decisaoFinal: textoLongo(dados.decisaoFinal, 4000),
    observacaoPublica: textoLongo(dados.observacaoPublica ?? dados.observacoes, 4000),
    observacaoInterna: textoLongo(dados.observacaoInterna, 4000),
    ordem: inteiro(dados.ordem),
    publicado: booleano(dados.publicado, false),
    interno: booleano(dados.interno, true),
    ativo: booleano(dados.ativo, true),
    opcoes,
  };
}

// a lista enviada substitui a anterior e por isso nunca pode chegar vazia
function validarOpcoesVotacao(valor: unknown) {
  if (!Array.isArray(valor) || !valor.length)
    throw new ErroEventos("Informe as opções da votação em uma lista.");
  const opcoes = valor.map(validarOpcaoVotacao);
  const ids = opcoes.flatMap((opcao) => opcao.id ?? []);
  if (new Set(ids).size !== ids.length) throw new ErroEventos("A votação tem opções repetidas.");
  return opcoes;
}

export function validarOpcaoVotacao(valor: unknown) {
  const dados = objetoRecebido(valor, "Envie uma opção de votação válida.");
  return {
    id: dados.id === undefined ? null : idPositivo(dados.id, "opção"),
    texto: textoObrigatorio(dados.texto ?? dados.titulo, 300, "texto da opção"),
    quantidadeVotos: inteiroIntervalo(
      dados.quantidadeVotos ?? dados.votos,
      0,
      0,
      100_000,
      "quantidade de votos",
    ),
    ordem: inteiro(dados.ordem),
    ativo: booleano(dados.ativo, true),
  };
}

export function validarPresenca(valor: unknown) {
  const dados = objetoRecebido(valor);
  const representanteId = idOpcional(dados.representanteId, "representante");
  const nomeSnapshot = textoObrigatorio(dados.nomeSnapshot ?? dados.nome, 180, "nome na presença");
  const turmaSnapshot = texto(dados.turmaSnapshot ?? dados.turma, 100);
  const turnoRecebido = dados.turnoSnapshot ?? dados.turno;
  const turnoSnapshot = turnoRecebido ? turnoOpcional(turnoRecebido) : "";
  return {
    representanteId,
    nomeSnapshot,
    nivelEnsinoSnapshot: texto(dados.nivelEnsinoSnapshot ?? dados.nivelEnsino, 120),
    serieSnapshot: texto(dados.serieSnapshot ?? dados.serie, 80),
    turmaSnapshot,
    turmaNormalizadaSnapshot: normalizarTurma(turmaSnapshot),
    turnoSnapshot,
    funcaoSnapshot: texto(dados.funcaoSnapshot ?? dados.funcao, 80),
    situacao: enumValor(
      dados.situacao ?? "nao_informada",
      situacoesPresenca,
      "situação da presença",
    ) as SituacaoPresenca,
    observacaoPublica: textoLongo(dados.observacaoPublica ?? dados.observacoes, 2000),
    observacaoInterna: textoLongo(dados.observacaoInterna, 2000),
    publicado: booleano(dados.publicado, false),
    ativo: booleano(dados.ativo, true),
  };
}

export function textoFiltro(valor: string | null, limite = 120) {
  return texto(valor, limite);
}

export function booleano(valor: unknown, padrao: boolean) {
  if (valor === undefined || valor === null || valor === "") return padrao;
  if (typeof valor === "boolean") return valor;
  if (valor === 0 || valor === 1) return Boolean(valor);
  if (valor === "0" || valor === "false") return false;
  if (valor === "1" || valor === "true") return true;
  throw new ErroEventos("Há um campo de seleção com formato inválido.");
}

export function texto(valor: unknown, limite: number) {
  if (valor === undefined || valor === null) return "";
  if (typeof valor !== "string" && typeof valor !== "number")
    throw new ErroEventos("Há um campo de texto com formato inválido.");
  return String(valor).trim().slice(0, limite);
}

function textoObrigatorio(valor: unknown, limite: number, rotulo: string) {
  const resultado = texto(valor, limite);
  if (!resultado) throw new ErroEventos(`Informe ${rotulo}.`);
  return resultado;
}

function textoLongo(valor: unknown, limite: number) {
  return texto(valor, limite).replace(/\r\n?/g, "\n");
}

function identificador(valor: unknown, padrao: string) {
  const resultado = normalizarSlugPublico(valor).replaceAll("-", "_");
  return resultado || padrao;
}

function inteiro(valor: unknown) {
  return inteiroIntervalo(valor, 0, -1_000_000, 1_000_000, "ordem");
}

function inteiroIntervalo(
  valor: unknown,
  padrao: number,
  minimo: number,
  maximo: number,
  rotulo: string,
) {
  if (valor === undefined || valor === null || valor === "") return padrao;
  const numero = Number(valor);
  if (!Number.isInteger(numero) || numero < minimo || numero > maximo)
    throw new ErroEventos(`Informe ${rotulo} válido.`);
  return numero;
}

function inteiroOpcional(valor: unknown, minimo: number, maximo: number, rotulo: string) {
  if (valor === undefined || valor === null || valor === "") return null;
  return inteiroIntervalo(valor, minimo, minimo, maximo, rotulo);
}

function idOpcional(valor: unknown, rotulo: string) {
  if (valor === undefined || valor === null || valor === "") return null;
  return idPositivo(valor, rotulo);
}

function placar(valor: unknown, rotulo: string) {
  if (valor === undefined || valor === null || valor === "") return null;
  return inteiroIntervalo(valor, 0, 0, 10_000, rotulo);
}

function data(valor: unknown, rotulo: string) {
  const resultado = texto(valor, 10);
  if (!resultado) return "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(resultado))
    throw new ErroEventos(`Informe uma data válida para ${rotulo}.`);
  const instante = new Date(`${resultado}T00:00:00Z`);
  if (Number.isNaN(instante.getTime()) || instante.toISOString().slice(0, 10) !== resultado) {
    throw new ErroEventos(`Informe uma data válida para ${rotulo}.`);
  }
  return resultado;
}

function horario(valor: unknown, rotulo: string) {
  const resultado = texto(valor, 5);
  if (!resultado) return "";
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(resultado))
    throw new ErroEventos(`Informe um horário válido para ${rotulo}.`);
  return resultado;
}

function validarPeriodo(inicio: string, fim: string, mensagem: string) {
  if (inicio && fim && fim < inicio) throw new ErroEventos(mensagem);
}

function link(valor: unknown, rotulo: string) {
  const resultado = texto(valor, 1200);
  if (!resultado) return "";
  if (resultado.startsWith("/") && !resultado.startsWith("//")) return resultado;
  try {
    const url = new URL(resultado);
    if (url.protocol === "http:" || url.protocol === "https:") return url.toString();
  } catch {
    // a mensagem abaixo cobre também endereços incompletos
  }
  throw new ErroEventos(`Informe um endereço válido para ${rotulo}.`);
}

function listaLinks(valor: unknown, rotulo: string) {
  if (valor === undefined || valor === null || valor === "") return [] as string[];
  if (!Array.isArray(valor) || valor.length > 100)
    throw new ErroEventos(`Envie uma lista válida de ${rotulo}.`);
  return valor.map((item) => {
    if (typeof item === "string") return link(item, rotulo);
    const dados = objetoRecebido(item);
    return link(dados.arquivoUrl ?? dados.url ?? dados.linkExterno, rotulo);
  });
}

function listaTextos(valor: unknown, limiteItem: number, maximoItens: number) {
  if (valor === undefined || valor === null || valor === "") return [] as string[];
  const itens = Array.isArray(valor) ? valor : String(valor).split(/[,;\n]+/);
  if (itens.length > maximoItens) throw new ErroEventos("A lista contém itens demais.");
  return [...new Set(itens.map((item) => texto(item, limiteItem)).filter(Boolean))];
}

function turnoOpcional(valor: unknown) {
  if (valor === undefined || valor === null || valor === "") return "";
  const turno = normalizarTurno(valor);
  if (!turno || !turnosEventos.includes(turno as TurnoEvento))
    throw new ErroEventos("Escolha um turno válido.");
  return turno as TurnoEvento;
}

function enumValor<T extends readonly string[]>(
  valor: unknown,
  aceitos: T,
  rotulo: string,
): T[number] {
  const recebido = String(valor ?? "")
    .trim()
    .toLowerCase();
  if (!aceitos.includes(recebido)) throw new ErroEventos(`Escolha ${rotulo} válido.`);
  return recebido as T[number];
}
