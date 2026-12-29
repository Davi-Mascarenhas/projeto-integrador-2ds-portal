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
import {
  camposAtualizacao,
  camposCampeonato,
  camposDocumento,
  camposEvento,
  camposFase,
  camposItem,
  camposParticipante,
  camposPartida,
  camposPresenca,
  camposRepresentante,
  camposReuniao,
  camposVotacao,
  limiteOpcao,
} from "./campos-texto";
import {
  enderecoRecebido,
  idRecebido,
  leitorDeTextos,
  numeroRecebido,
  textoEditado,
  textoRecebido,
} from "../lib/entrada";

// o registro como estava antes da edição
type Salvo = object | null;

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
  return idRecebido(valor, `Escolha um ${rotulo} válido.`);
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

export function validarEventoInterno(valor: unknown, slugSalvo = "", salvo?: Salvo) {
  const dados = objetoRecebido(valor);
  const texto = leitorDeTextos(camposEvento, dados, salvo);
  const titulo = obrigatorio(texto("titulo"), "título");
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
    subtitulo: texto("subtitulo"),
    descricaoCurta: texto("descricaoCurta"),
    descricao: texto("descricao"),
    categoria: texto("categoria"),
    imagemCapaUrl: link(
      dados.imagemCapaUrl ?? dados.imagem,
      camposEvento.imagemCapaUrl,
      salvo,
      "imagemCapaUrl",
    ),
    dataInicial,
    dataFinal,
    horarioInicial,
    horarioFinal,
    diaTodo,
    local: texto("local"),
    turno,
    publicoDestinado: texto("publicoDestinado", dados.publicoDestinado ?? dados.publico),
    organizacao: texto("organizacao"),
    programacao: texto("programacao"),
    orientacoes: texto("orientacoes"),
    linkExterno: link(dados.linkExterno, camposEvento.linkExterno, salvo, "linkExterno"),
    observacoesPublicas: texto(
      "observacoesPublicas",
      dados.observacoesPublicas ?? dados.observacoes,
    ),
    observacoesInternas: texto("observacoesInternas"),
    situacao,
    publicado: booleano(dados.publicado, false),
    ativo: booleano(dados.ativo, true),
    documentos: listaLinks(dados.documentos, "documentos", salvo),
    imagens: listaLinks(dados.imagens, "imagens", salvo),
  };
}

// conserva o endereço já salvo para o link publicado continuar abrindo
function enderecoDoRegistro(valor: unknown, prefixo: string, slugSalvo: string) {
  const slug = normalizarSlugPublico(valor);
  return slug === slugSalvo ? slug : prefixarSlugNumerico(slug, prefixo);
}

export function validarDocumento(valor: unknown, salvo?: Salvo) {
  const dados = objetoRecebido(valor);
  const texto = leitorDeTextos(camposDocumento, dados, salvo);
  const arquivoUrl = link(
    dados.arquivoUrl ?? dados.url,
    camposDocumento.arquivoUrl,
    salvo,
    "arquivoUrl",
  );
  const linkExterno = link(dados.linkExterno, camposDocumento.linkExterno, salvo, "linkExterno");
  if (!arquivoUrl && !linkExterno)
    throw new ErroEventos("Informe o arquivo ou o link do documento.");
  return {
    titulo: obrigatorio(texto("titulo", dados.titulo ?? dados.nome), "título do documento"),
    tipo: identificador(dados.tipo, "anexo"),
    descricao: texto("descricao"),
    arquivoChave: texto("arquivoChave", dados.arquivoChave ?? dados.chave),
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
  const ano = numeroRecebido(informado ? valor : dataInicial.slice(0, 4) || anoDoPortal());
  if (Number.isInteger(ano) && ano >= ANO_MINIMO && ano <= ANO_MAXIMO) return ano;
  if (salvo && ano === salvo.ano) return ano;
  if (salvo?.ano === null && !informado && dataInicial === salvo.dataInicial) return null;
  throw new ErroEventos(`Informe um ano entre ${ANO_MINIMO} e ${ANO_MAXIMO}.`);
}

export function validarCampeonato(valor: unknown, salvo?: CampeonatoSalvo) {
  const dados = objetoRecebido(valor);
  const texto = leitorDeTextos(camposCampeonato, dados, salvo);
  const nome = obrigatorio(texto("nome", dados.nome ?? dados.titulo), "nome do campeonato");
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
    edicao: texto("edicao"),
    ano,
    modalidade: obrigatorio(texto("modalidade"), "modalidade"),
    categoria: texto("categoria"),
    turno: turnoOpcional(dados.turno),
    descricao: texto("descricao"),
    premiacao: texto("premiacao"),
    diferencaMaximaAnos: inteiroOpcional(
      dados.diferencaMaximaAnos,
      1,
      3,
      "diferença máxima entre séries",
    ),
    regulamento: texto("regulamento"),
    organizacao: texto("organizacao"),
    locais: texto("locais", dados.locais ?? dados.local),
    observacoesPublicas: texto(
      "observacoesPublicas",
      dados.observacoesPublicas ?? dados.observacoes,
    ),
    observacoesInternas: texto("observacoesInternas"),
    formato,
    situacao,
    faseAtual: texto("faseAtual"),
    dataInicial,
    dataFinal,
    imagemCapaUrl: link(
      dados.imagemCapaUrl ?? dados.imagem,
      camposCampeonato.imagemCapaUrl,
      salvo,
      "imagemCapaUrl",
    ),
    chavePublicada: booleano(dados.chavePublicada, false),
    publicado: booleano(dados.publicado, false),
    ativo: booleano(dados.ativo, true),
  };
}

export function validarAtualizacaoCampeonato(valor: unknown, salvo?: Salvo) {
  const dados = objetoRecebido(valor);
  const texto = leitorDeTextos(camposAtualizacao, dados, salvo);
  return {
    titulo: obrigatorio(texto("titulo"), "título da atualização"),
    texto: texto("texto"),
    data: data(dados.data, "data da atualização"),
    ordem: inteiro(dados.ordem),
    publicado: booleano(dados.publicado, false),
    ativo: booleano(dados.ativo, true),
  };
}

export function validarParticipante(valor: unknown, nomeLegado?: string, salvo?: Salvo) {
  const dados = objetoRecebido(valor);
  const texto = leitorDeTextos(camposParticipante, dados, salvo);
  const recebido = obrigatorio(texto("nome"), "nome do participante");
  const nome = recebido === nomeLegado ? recebido : normalizarNomeTurma(recebido);
  if (recebido !== nomeLegado && !padraoTurmaInterclasse.test(nome))
    throw new ErroEventos(
      "Use a série (6 a 9 ou 1 a 3) seguida de 1 a 3 letras, como 6A, 1J ou 2DS.",
    );
  return {
    turmaAtividadeId: idOpcional(dados.turmaAtividadeId, "turma"),
    nome,
    nomeNormalizado: normalizarTextoBusca(nome),
    nomeExibicao: texto("nomeExibicao"),
    apelido: texto("apelido"),
    posicaoInicial: inteiroIntervalo(dados.posicaoInicial, 0, 0, 10_000, "posição inicial"),
    ativo: booleano(dados.ativo, true),
  };
}

export function validarFase(valor: unknown, salvo?: Salvo) {
  const dados = objetoRecebido(valor);
  const texto = leitorDeTextos(camposFase, dados, salvo);
  return {
    nome: obrigatorio(texto("nome"), "nome da fase"),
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
export function validarPartida(valor: unknown, conferirVencedor = true, salvo?: Salvo) {
  const dados = objetoRecebido(valor);
  const texto = leitorDeTextos(camposPartida, dados, salvo);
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
  const formaVitoria = texto("formaVitoria");
  if (conferirVencedor && situacao === "wo" && !vencedorId)
    throw new ErroEventos("Escolha o vencedor da partida por W.O.");
  if (conferirVencedor && situacao === "encerrada" && !vencedorId) {
    throw new ErroEventos("Escolha o vencedor para encerrar a partida.");
  }
  const proximaPosicao = palavra(dados.proximaPosicao, "Posição na próxima partida").toLowerCase();
  if (proximaPosicao && proximaPosicao !== "a" && proximaPosicao !== "b") {
    throw new ErroEventos("Escolha a posição A ou B na próxima partida.");
  }
  return {
    faseId: idPositivo(dados.faseId, "fase"),
    rodada: texto("rodada"),
    ordem: inteiroIntervalo(dados.ordem, 0, 0, 10_000, "ordem da partida"),
    participanteAId,
    participanteBId,
    placarA: placar(dados.placarA, "placar A"),
    placarB: placar(dados.placarB, "placar B"),
    vencedorId,
    formaVitoria,
    data: data(dados.data, "data da partida"),
    horario: horario(dados.horario, "horário da partida"),
    local: texto("local"),
    situacao,
    placarPublicado: booleano(dados.placarPublicado, false),
    resumo: texto("resumo"),
    destaques: texto("destaques"),
    observacoesPublicas: texto(
      "observacoesPublicas",
      dados.observacoesPublicas ?? dados.observacoes,
    ),
    observacoesInternas: texto("observacoesInternas"),
    proximaPartidaId: idOpcional(dados.proximaPartidaId, "próxima partida"),
    proximaPosicao: proximaPosicao as "" | "a" | "b",
    publicado: booleano(dados.publicado, false),
    ativo: booleano(dados.ativo, true),
  };
}

export function validarRepresentante(valor: unknown, salvo?: Salvo) {
  const dados = objetoRecebido(valor);
  const texto = leitorDeTextos(camposRepresentante, dados, salvo);
  const nome = obrigatorio(texto("nome"), "nome do representante");
  const nomeExibicao = texto("nomeExibicao");
  const turma = obrigatorio(texto("turma"), "turma");
  const turno = normalizarTurno(dados.turno);
  if (!turno || !turnosEventos.includes(turno as TurnoEvento))
    throw new ErroEventos("Escolha um turno válido.");
  const funcao = enumValor(dados.funcao, funcoesRepresentante, "função") as FuncaoRepresentante;
  const datas = validarDatasMandato(dados);
  const contatos = validarContatosRepresentante(dados.contatos, salvo);
  const ativo = booleano(dados.ativo, true);
  return {
    ano: numeroRecebido(dados.ano || anoDoPortal()),
    turmaAtividadeId: idOpcional(dados.turmaAtividadeId, "turma cadastrada"),
    nome,
    nomeExibicao,
    // o mesmo índice atende buscas pelo nome completo e pelo nome escolhido para exibição
    nomeNormalizado: [normalizarTextoBusca(nome), normalizarTextoBusca(nomeExibicao)]
      .filter(Boolean)
      .join(" "),
    nivelEnsino: obrigatorio(
      texto("nivelEnsino", dados.nivelEnsino ?? dados.nivel),
      "nível de ensino",
    ),
    serie: obrigatorio(texto("serie", dados.serie ?? dados.anoSerie), "ano ou série"),
    turma,
    turmaNormalizada: normalizarTurma(turma),
    turno: turno as TurnoEvento,
    funcao,
    ...datas,
    contatos,
    contatosPublicos: contatos.length > 0 && booleano(dados.contatosPublicos, false),
    ordem: inteiro(dados.ordem),
    observacaoPublica: texto("observacaoPublica", dados.observacaoPublica ?? dados.observacoes),
    observacaoInterna: texto("observacaoInterna"),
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
function validarContatosRepresentante(valor: unknown, salvo?: Salvo): ContatoRepresentante[] {
  if (valor === undefined) return [];
  if (!Array.isArray(valor) || valor.length > 2)
    throw new ErroEventos("Cadastre no máximo dois contatos para o representante.");
  const anteriores = (salvo as { contatos?: ContatoRepresentante[] } | undefined)?.contatos;
  return valor.map((contato) => {
    const dados = objetoRecebido(contato, "Informe uma forma de contato válida.");
    const tipo = enumValor(
      dados.tipo,
      ["whatsapp", "email", "telefone"] as const,
      "forma de contato",
    ) as ContatoRepresentante["tipo"];
    const endereco = obrigatorio(
      textoEditado(
        dados.valor,
        "Contato",
        254,
        anteriores?.find((item) => item.tipo === tipo && item.valor === dados.valor)?.valor,
      ),
      "contato",
    );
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

export function validarReuniao(valor: unknown, slugSalvo = "", salvo?: Salvo) {
  const dados = objetoRecebido(valor);
  const texto = leitorDeTextos(camposReuniao, dados, salvo);
  const titulo = obrigatorio(texto("titulo"), "título da reunião");
  const horarioInicial = horario(dados.horarioInicial ?? dados.horario, "horário inicial");
  const horarioFinal = horario(dados.horarioFinal, "horário final");
  const turno = turnoOpcional(dados.turno);
  const niveis = listaTextos(dados.niveisEnsino ?? dados.nivelEnsino, 120, 20, salvo);
  return {
    slug: enderecoDoRegistro(dados.slug || titulo, "reuniao", slugSalvo),
    titulo,
    tipo: enumValor(dados.tipo, tiposReuniao, "tipo de reunião") as TipoReuniao,
    data: data(dados.data, "data da reunião"),
    horarioInicial,
    horarioFinal,
    local: texto("local"),
    turno,
    niveisEnsino: niveis,
    descricaoCurta: texto("descricaoCurta"),
    responsaveis: texto("responsaveis"),
    pauta: texto("pauta"),
    pautaInterna: texto("pautaInterna"),
    discussoes: texto("discussoes", dados.discussoes ?? dados.assuntosDiscutidos),
    resumo: texto("resumo"),
    decisoes: texto("decisoes"),
    propostas: texto("propostas"),
    encaminhamentos: texto("encaminhamentos"),
    ata: texto("ata"),
    transcricao: texto("transcricao"),
    observacoesPublicas: texto(
      "observacoesPublicas",
      dados.observacoesPublicas ?? dados.observacoes,
    ),
    observacoesInternas: texto("observacoesInternas"),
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

export function validarItemReuniao(valor: unknown, salvo?: Salvo) {
  const dados = objetoRecebido(valor);
  const texto = leitorDeTextos(camposItem, dados, salvo);
  const tipo = identificador(dados.tipo, "item");
  const titulo = texto("titulo");
  const conteudo = texto("conteudo", dados.conteudo ?? dados.descricao);
  if (!titulo && !conteudo) throw new ErroEventos("Informe o título ou o conteúdo do item.");
  return {
    tipo,
    titulo,
    conteudo,
    responsaveis: texto("responsaveis"),
    prazo: data(dados.prazo, "prazo"),
    ordem: inteiro(dados.ordem),
    publicado: booleano(dados.publicado, false),
    ativo: booleano(dados.ativo, true),
  };
}

export function validarVotacao(valor: unknown, salvo?: Salvo) {
  const dados = objetoRecebido(valor);
  const texto = leitorDeTextos(camposVotacao, dados, salvo);
  // sem a lista, as opções salvas ficam como estão
  const opcoes = dados.opcoes === undefined ? null : validarOpcoesVotacao(dados.opcoes, salvo);
  return {
    titulo: obrigatorio(texto("titulo"), "título da votação"),
    pergunta: texto("pergunta", dados.pergunta ?? dados.proposta),
    contexto: texto("contexto"),
    abstencoes: inteiroIntervalo(dados.abstencoes, 0, 0, 100_000, "abstenções"),
    resultado: texto("resultado"),
    decisaoFinal: texto("decisaoFinal"),
    observacaoPublica: texto("observacaoPublica", dados.observacaoPublica ?? dados.observacoes),
    observacaoInterna: texto("observacaoInterna"),
    ordem: inteiro(dados.ordem),
    publicado: booleano(dados.publicado, false),
    interno: booleano(dados.interno, true),
    ativo: booleano(dados.ativo, true),
    opcoes,
  };
}

// a lista enviada substitui a anterior e por isso nunca pode chegar vazia
function validarOpcoesVotacao(valor: unknown, salvo?: Salvo) {
  if (!Array.isArray(valor) || !valor.length)
    throw new ErroEventos("Informe as opções da votação em uma lista.");
  const anteriores = (salvo as { opcoes?: { id: number; texto: string }[] } | undefined)?.opcoes;
  const opcoes = valor.map((opcao, indice) =>
    validarOpcaoVotacao(
      opcao,
      indice + 1,
      anteriores?.find((item) => item.id === Number(opcao?.id))?.texto,
    ),
  );
  const ids = opcoes.flatMap((opcao) => opcao.id ?? []);
  if (new Set(ids).size !== ids.length) throw new ErroEventos("A votação tem opções repetidas.");
  return opcoes;
}

export function validarOpcaoVotacao(valor: unknown, numero = 1, salvo?: string) {
  const dados = objetoRecebido(valor, "Envie uma opção de votação válida.");
  return {
    id: dados.id === undefined ? null : idPositivo(dados.id, "opção"),
    texto: obrigatorio(
      textoEditado(dados.texto ?? dados.titulo, `Opção ${numero}`, limiteOpcao, salvo),
      "texto da opção",
    ),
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

export function validarPresenca(valor: unknown, salvo?: Salvo) {
  const dados = objetoRecebido(valor);
  const texto = leitorDeTextos(camposPresenca, dados, salvo);
  const representanteId = idOpcional(dados.representanteId, "representante");
  const nomeSnapshot = obrigatorio(
    texto("nome", dados.nomeSnapshot ?? dados.nome),
    "nome na presença",
  );
  const turmaSnapshot = texto("turma", dados.turmaSnapshot ?? dados.turma);
  const turnoRecebido = dados.turnoSnapshot ?? dados.turno;
  const turnoSnapshot = turnoRecebido ? turnoOpcional(turnoRecebido) : "";
  return {
    representanteId,
    nomeSnapshot,
    nivelEnsinoSnapshot: texto("nivelEnsino", dados.nivelEnsinoSnapshot ?? dados.nivelEnsino),
    serieSnapshot: texto("serie", dados.serieSnapshot ?? dados.serie),
    turmaSnapshot,
    turmaNormalizadaSnapshot: normalizarTurma(turmaSnapshot),
    turnoSnapshot,
    funcaoSnapshot: texto("funcao", dados.funcaoSnapshot ?? dados.funcao),
    situacao: enumValor(
      dados.situacao ?? "nao_informada",
      situacoesPresenca,
      "situação da presença",
    ) as SituacaoPresenca,
    observacaoPublica: texto("observacaoPublica", dados.observacaoPublica ?? dados.observacoes),
    observacaoInterna: texto("observacaoInterna"),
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

// corta apenas os filtros de busca, que não são gravados
export function texto(valor: unknown, limite: number) {
  if (valor === undefined || valor === null) return "";
  if (typeof valor !== "string" && typeof valor !== "number")
    throw new ErroEventos("Há um campo de texto com formato inválido.");
  return String(valor).trim().slice(0, limite);
}

// lê inteiro um valor curto que tem o próprio formato conferido depois
function palavra(valor: unknown, campo: string) {
  return textoRecebido(typeof valor === "number" ? String(valor) : valor, campo, 1000);
}

function obrigatorio(valor: string, rotulo: string) {
  if (!valor) throw new ErroEventos(`Informe ${rotulo}.`);
  return valor;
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
  const numero = numeroRecebido(valor);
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
  const resultado = palavra(valor, rotulo);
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
  const resultado = palavra(valor, rotulo);
  if (!resultado) return "";
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(resultado))
    throw new ErroEventos(`Informe um horário válido para ${rotulo}.`);
  return resultado;
}

function validarPeriodo(inicio: string, fim: string, mensagem: string) {
  if (inicio && fim && fim < inicio) throw new ErroEventos(mensagem);
}

function link(
  valor: unknown,
  [rotulo, limite]: readonly [string, number],
  salvo: Salvo | undefined,
  campo: string,
) {
  const antes = (salvo as Record<string, unknown> | undefined)?.[campo];
  return enderecoRecebido(valor, rotulo, limite, antes);
}

const enderecoDoItem = (item: unknown) => {
  if (typeof item === "string") return item;
  const dados = objetoRecebido(item);
  return dados.arquivoUrl ?? dados.url ?? dados.linkExterno;
};

function listaLinks(valor: unknown, campo: "documentos" | "imagens", salvo?: Salvo) {
  if (valor === undefined || valor === null || valor === "") return [] as string[];
  if (!Array.isArray(valor) || valor.length > 100)
    throw new ErroEventos(`Envie uma lista válida de ${campo}.`);
  const lista = (salvo as Record<string, unknown> | undefined)?.[campo];
  const anteriores = Array.isArray(lista) ? lista.map(enderecoDoItem) : [];
  const nome = campo === "imagens" ? "Imagem" : "Documento";
  return valor.map((item, indice) => {
    const endereco = enderecoDoItem(item);
    const antes = anteriores.includes(endereco) ? endereco : undefined;
    return enderecoRecebido(endereco, `${nome} ${indice + 1}`, 1200, antes);
  });
}

function listaTextos(valor: unknown, limiteItem: number, maximoItens: number, salvo?: Salvo) {
  if (valor === undefined || valor === null || valor === "") return [] as string[];
  const campo = "Níveis de ensino";
  const itens = Array.isArray(valor) ? valor : palavra(valor, campo).split(/[,;\n]+/);
  if (itens.length > maximoItens) throw new ErroEventos("A lista contém itens demais.");
  const anteriores = (salvo as { niveisEnsino?: unknown[] } | undefined)?.niveisEnsino;
  const ler = (item: unknown) =>
    textoEditado(item, campo, limiteItem, anteriores?.includes(item) ? item : undefined);
  return [...new Set(itens.map(ler).filter(Boolean))];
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
