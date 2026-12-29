// usa o ano local do portal no cadastro escolar
import { anoDoPortal } from "../conteudo/periodos";
import {
  aliasesNormalizados,
  normalizarNumeroSala,
  normalizarSlug,
  normalizarTextoBusca,
  normalizarTurno,
} from "./normalizacao";
import { alasMapa, type AlaMapa, type GrupoCategoriaMapa, type TurnoMapa } from "./tipos";
import { diasDeAula, type DiaDeAula } from "./dias-de-aula";
import { camposCategoria, camposEnsalamento, camposLocal, camposTurma } from "./campos-texto";
import {
  enderecoRecebido,
  idRecebido,
  leitorDeTextos,
  numeroRecebido,
  textoRecebido,
} from "../lib/entrada";

// define um erro esperado nas operações do mapa
export class ErroMapa extends Error {
  // informa quais ocupações precisam de confirmação no painel
  conflitos?: Array<{ id: number; nome: string }>;
  // guarda a mensagem e o estado da resposta
  constructor(
    mensagem: string,
    public status = 400,
  ) {
    super(mensagem);
    this.name = "ErroMapa";
  }
}

// define uma categoria depois da validação
export type CategoriaMapaValidada = {
  grupo: GrupoCategoriaMapa;
  slug: string;
  nome: string;
  ativo: boolean;
  ordem: number;
};

// define um local depois da validação
export type LocalMapaValidado = {
  nome: string;
  nomeNormalizado: string;
  numero: string;
  numeroNormalizado: string;
  nomeAlternativo: string;
  nomeAlternativoNormalizado: string;
  tipo: string;
  ala: string;
  andar: string;
  bloco: string;
  setor: string;
  corredor: string;
  referencia: string;
  descricao: string;
  instrucoes: string;
  observacoes: string;
  acessibilidade: string;
  horario: string;
  imagemUrl: string;
  ordem: number;
  ativo: boolean;
  publicado: boolean;
};

// define uma turma depois da validação
export type TurmaMapaValidada = {
  ano: number;
  nivelEnsino: string;
  nome: string;
  nomeNormalizado: string;
  aliases: string;
  aliasesNormalizados: string;
  turno: TurnoMapa;
  horarioInicial: string;
  horarioFinal: string;
  diasSemana: DiaDeAula[];
  tipo: string;
  curso: string;
  serie: string;
  turma: string;
  descricao: string;
  observacoes: string;
  inicioValidade: string;
  fimValidade: string;
  ordem: number;
  ativo: boolean;
  publicado: boolean;
};

// define um ensalamento depois da validação
export type EnsalamentoMapaValidado = {
  turmaAtividadeId: number;
  localId: number | null;
  turno: TurnoMapa;
  tipo: string;
  observacoes: string;
  inicioValidade: string;
  fimValidade: string;
  ordem: number;
  ativo: boolean;
  publicado: boolean;
};

// confirma se o valor recebido é um objeto
export function objetoRecebido(valor: unknown, mensagem = "Envie os dados do registro.") {
  if (!valor || typeof valor !== "object" || Array.isArray(valor)) throw new ErroMapa(mensagem);
  return valor as Record<string, unknown>;
}

// valida e limpa uma categoria do mapa
export function validarCategoriaMapa(valor: unknown, salvo?: object | null): CategoriaMapaValidada {
  // lê os campos básicos da categoria
  const dados = objetoRecebido(valor);
  const texto = leitorDeTextos(camposCategoria, dados, salvo);
  const grupo = palavra(dados.grupo, "Grupo").toLowerCase();
  // aceita somente os dois grupos conhecidos
  if (grupo !== "atividade" && grupo !== "local") {
    throw new ErroMapa("Escolha um grupo de categoria válido.");
  }
  // cria o identificador pelo nome quando necessário
  const nome = texto("nome");
  const slug = normalizarSlug(dados.slug || nome);
  if (!nome) throw new ErroMapa("Informe o nome da categoria.");
  if (!slug) throw new ErroMapa("Informe um identificador válido para a categoria.");
  // devolve somente os campos válidos
  return { grupo, slug, nome, ativo: booleano(dados.ativo, true), ordem: inteiro(dados.ordem) };
}

// valida e limpa um local do mapa
export function validarLocalMapa(valor: unknown, salvo?: object | null): LocalMapaValidado {
  // exige um nome ou número
  const dados = objetoRecebido(valor);
  const texto = leitorDeTextos(camposLocal, dados, salvo);
  const nome = texto("nome");
  const numero = texto("numero");
  if (!nome && !numero) throw new ErroMapa("Informe o nome ou o número do local.");

  // normaliza os campos usados nos filtros
  const nomeAlternativo = texto("nomeAlternativo");
  const tipo = normalizarSlug(dados.tipo) || "outro";
  const ala = normalizarAlaMapa(dados.ala);
  const publicado = booleano(dados.publicado, false);
  // exige uma ala antes da publicação
  if (publicado && !ala) {
    throw new ErroMapa("Escolha a ala antes de publicar o local.");
  }
  // limita e organiza todos os campos do local
  return {
    nome,
    nomeNormalizado: normalizarTextoBusca(nome),
    numero,
    numeroNormalizado: normalizarNumeroSala(numero),
    nomeAlternativo,
    nomeAlternativoNormalizado: normalizarTextoBusca(nomeAlternativo),
    tipo,
    ala,
    andar: texto("andar"),
    bloco: texto("bloco"),
    setor: texto("setor"),
    corredor: texto("corredor"),
    referencia: texto("referencia"),
    descricao: texto("descricao"),
    instrucoes: texto("instrucoes"),
    observacoes: texto("observacoes"),
    acessibilidade: texto("acessibilidade"),
    horario: texto("horario"),
    imagemUrl: enderecoRecebido(
      dados.imagemUrl,
      ...camposLocal.imagemUrl,
      (salvo as { imagemUrl?: unknown } | null | undefined)?.imagemUrl,
    ),
    ordem: inteiro(dados.ordem),
    ativo: booleano(dados.ativo, true),
    publicado,
  };
}

// encontra uma ala aceita pelo mapa
export function normalizarAlaMapa(valor: unknown): AlaMapa | "" {
  const ala = palavra(valor, "Ala");
  if (!ala) return "";
  // compara a ala sem diferenças de acentos
  const chave = normalizarTextoBusca(ala);
  const encontrada = alasMapa.find((opcao) => normalizarTextoBusca(opcao) === chave);
  if (!encontrada) {
    throw new ErroMapa("Escolha uma ala válida: Par, Ímpar ou Fora do prédio.");
  }
  return encontrada;
}

// valida e limpa uma turma ou atividade
export function validarTurmaMapa(
  valor: unknown,
  manterValidade = false,
  salvo?: object | null,
): TurmaMapaValidada {
  // normaliza os campos principais
  const dados = objetoRecebido(valor);
  const texto = leitorDeTextos(camposTurma, dados, salvo);
  const nome = texto("nome");
  const nomeNormalizado = normalizarTextoBusca(texto("nomeNormalizado") || nome);
  const turno = normalizarTurno(dados.turno);
  const tipo = normalizarSlug(dados.tipo);
  // confirma os campos obrigatórios
  if (!nome) throw new ErroMapa("Informe o nome da turma ou atividade.");
  if (!turno) throw new ErroMapa("Escolha um turno válido.");
  if (!tipo) throw new ErroMapa("Escolha o tipo da turma ou atividade.");
  // valida as datas de vigência
  const aliases = texto("aliases");
  const inicioAntigo = data(dados.inicioValidade, "início da validade");
  const fimAntigo = data(dados.fimValidade, "fim da validade");
  validarPeriodo(inicioAntigo, fimAntigo);
  const ano = numeroRecebido(
    dados.ano ?? (inicioAntigo ? inicioAntigo.slice(0, 4) : anoDoPortal()),
  );
  if (!Number.isInteger(ano) || ano < 1900 || ano > 2199)
    throw new ErroMapa("Informe um ano escolar válido.");
  const usarDatasInformadas = dados.ano === undefined || manterValidade;
  const inicioValidade = usarDatasInformadas ? inicioAntigo : `${ano}-01-01`;
  const fimValidade = usarDatasInformadas ? fimAntigo : `${ano}-12-31`;
  // turmas de turno inteiro têm os dois horários vazios
  const parcial = booleano(dados.turnoParcial, Boolean(dados.horarioInicial || dados.horarioFinal));
  const horarioInicial = parcial ? palavra(dados.horarioInicial, "Das") : "";
  const horarioFinal = parcial ? palavra(dados.horarioFinal, "Até") : "";
  const horaValida = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
  if (
    parcial &&
    (!horaValida.test(horarioInicial) ||
      !horaValida.test(horarioFinal) ||
      horarioInicial >= horarioFinal)
  ) {
    throw new ErroMapa("Informe os horários do turno parcial. O fim deve ser depois do início.");
  }
  // limita e organiza todos os campos da turma
  return {
    ano,
    nivelEnsino: ["medio", "fundamental", "outro"].includes(String(dados.nivelEnsino))
      ? String(dados.nivelEnsino)
      : "medio",
    nome,
    nomeNormalizado,
    aliases,
    aliasesNormalizados: aliasesNormalizados(aliases),
    turno,
    horarioInicial,
    horarioFinal,
    diasSemana: parcial ? validarDiasDeAula(dados.diasSemana) : [],
    tipo,
    curso: texto("curso"),
    serie: texto("serie"),
    turma: texto("turma"),
    descricao: texto("descricao"),
    observacoes: texto("observacoes"),
    inicioValidade,
    fimValidade,
    ordem: inteiro(dados.ordem),
    ativo: ano === anoDoPortal() && booleano(dados.ativo, true),
    publicado: ano === anoDoPortal() && booleano(dados.publicado, false),
  };
}

// conserva a ocupação anterior quando um cadastro antigo não informa os dias
function validarDiasDeAula(valor: unknown): DiaDeAula[] {
  if (valor === undefined) return diasDeAula.map((dia) => dia.chave);
  if (
    !Array.isArray(valor) ||
    !valor.length ||
    valor.length > diasDeAula.length ||
    valor.some((chave) => !diasDeAula.some((dia) => dia.chave === chave))
  ) {
    throw new ErroMapa("Selecione pelo menos um dia válido da semana para o turno parcial.");
  }
  return diasDeAula.filter((dia) => valor.includes(dia.chave)).map((dia) => dia.chave);
}

// valida e limpa um ensalamento
export function validarEnsalamentoMapa(
  valor: unknown,
  salvo?: object | null,
): EnsalamentoMapaValidado {
  // exige uma turma e aceita um local vazio
  const dados = objetoRecebido(valor);
  const texto = leitorDeTextos(camposEnsalamento, dados, salvo);
  const turmaAtividadeId = idPositivo(dados.turmaAtividadeId, "turma ou atividade");
  // transforma o local vazio em valor nulo
  const localId =
    dados.localId === null || dados.localId === "" || dados.localId === undefined
      ? null
      : idPositivo(dados.localId, "sala ou local");
  // valida turno tipo e período
  const turno = normalizarTurno(dados.turno);
  const tipo = normalizarSlug(dados.tipo);
  if (!turno) throw new ErroMapa("Escolha um turno válido.");
  if (!tipo) throw new ErroMapa("Escolha um tipo válido.");
  const inicioValidade = data(dados.inicioValidade, "início da validade");
  const fimValidade = data(dados.fimValidade, "fim da validade");
  validarPeriodo(inicioValidade, fimValidade);
  // devolve somente os campos válidos
  return {
    turmaAtividadeId,
    localId,
    turno,
    tipo,
    observacoes: texto("observacoes"),
    inicioValidade,
    fimValidade,
    ordem: inteiro(dados.ordem),
    ativo: booleano(dados.ativo, true),
    publicado: booleano(dados.publicado, false),
  };
}

// valida um identificador positivo
export function idPositivo(valor: unknown, nome = "registro") {
  return idRecebido(valor, `Escolha um ${nome} válido.`);
}

// lê inteiro um valor curto que tem o próprio formato conferido depois
function palavra(valor: unknown, campo: string) {
  return textoRecebido(typeof valor === "number" ? String(valor) : valor, campo, 1000);
}

// transforma a ordem recebida em número inteiro
function inteiro(valor: unknown) {
  if (valor === undefined || valor === null || valor === "") return 0;
  const numero = numeroRecebido(valor);
  if (!Number.isInteger(numero) || Math.abs(numero) > 1_000_000) {
    throw new ErroMapa("Informe uma ordem de exibição válida.");
  }
  return numero;
}

// transforma valores aceitos em verdadeiro ou falso
function booleano(valor: unknown, padrao: boolean) {
  if (valor === undefined || valor === null) return padrao;
  if (typeof valor === "boolean") return valor;
  if (valor === 1 || valor === 0) return Boolean(valor);
  throw new ErroMapa("Há um campo de seleção com formato inválido.");
}

// valida uma data no formato de ano mês e dia
function data(valor: unknown, rotulo: string) {
  const textoData = palavra(valor, rotulo);
  if (!textoData) return "";
  // confirma o formato básico da data
  if (!/^\d{4}-\d{2}-\d{2}$/.test(textoData)) {
    throw new ErroMapa(`Informe uma data válida para ${rotulo}.`);
  }
  // confirma se a data existe no calendário
  const instante = new Date(`${textoData}T00:00:00Z`);
  if (Number.isNaN(instante.getTime()) || instante.toISOString().slice(0, 10) !== textoData) {
    throw new ErroMapa(`Informe uma data válida para ${rotulo}.`);
  }
  return textoData;
}

// confirma se a data final não vem antes da inicial
function validarPeriodo(inicio: string, fim: string) {
  if (inicio && fim && fim < inicio) {
    throw new ErroMapa("A data final da validade deve ser igual ou posterior à data inicial.");
  }
}
