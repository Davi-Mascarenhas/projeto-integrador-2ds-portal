import { garantirBanco } from "../../db/inicializar";
import { lerSemInterromper } from "../conteudo/consulta-publica";
import { obterDadosMapa } from "./banco";
import type { DadosMapa, DadosMapaPublico } from "./tipos";

// entrega à página o mesmo mapa que a consulta pública devolve
export function lerMapaInicial() {
  return lerSemInterromper(async () => {
    await garantirBanco();
    return dadosPublicos(await obterDadosMapa());
  });
}

// remove campos internos dos dados públicos
export function dadosPublicos(dados: DadosMapa): DadosMapaPublico {
  return {
    // seleciona somente os campos públicos de cada entidade
    categorias: dados.categorias.map(({ id, grupo, slug, nome, ordem }) => ({
      id,
      grupo,
      slug,
      nome,
      ordem,
    })),
    locais: dados.locais.map((local) => ({
      id: local.id,
      nome: local.nome,
      numero: local.numero,
      nomeAlternativo: local.nomeAlternativo,
      tipo: local.tipo,
      ala: local.ala,
      andar: local.andar,
      bloco: local.bloco,
      setor: local.setor,
      corredor: local.corredor,
      referencia: local.referencia,
      descricao: local.descricao,
      instrucoes: local.instrucoes,
      observacoes: local.observacoes,
      acessibilidade: local.acessibilidade,
      horario: local.horario,
      imagemUrl: local.imagemUrl,
      ordem: local.ordem,
      atualizadoEm: local.atualizadoEm,
    })),
    turmas: dados.turmas.map((turma) => ({
      ano: turma.ano,
      id: turma.id,
      nome: turma.nome,
      nivelEnsino: turma.nivelEnsino,
      nomeNormalizado: turma.nomeNormalizado,
      aliases: turma.aliases,
      turno: turma.turno,
      turnoParcial: turma.turnoParcial,
      horarioInicial: turma.horarioInicial,
      horarioFinal: turma.horarioFinal,
      diasSemana: turma.diasSemana,
      tipo: turma.tipo,
      curso: turma.curso,
      serie: turma.serie,
      turma: turma.turma,
      descricao: turma.descricao,
      observacoes: turma.observacoes,
      inicioValidade: turma.inicioValidade,
      fimValidade: turma.fimValidade,
      ordem: turma.ordem,
      atualizadoEm: turma.atualizadoEm,
    })),
    ensalamentos: dados.ensalamentos.map((ensalamento) => ({
      id: ensalamento.id,
      turmaAtividadeId: ensalamento.turmaAtividadeId,
      localId: ensalamento.localId,
      turno: ensalamento.turno,
      tipo: ensalamento.tipo,
      observacoes: ensalamento.observacoes,
      inicioValidade: ensalamento.inicioValidade,
      fimValidade: ensalamento.fimValidade,
      ordem: ensalamento.ordem,
      atualizadoEm: ensalamento.atualizadoEm,
    })),
  };
}
