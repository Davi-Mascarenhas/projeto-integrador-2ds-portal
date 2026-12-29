import { anoDoPortal } from "../../conteudo/periodos";
import { getD1 } from "../../../db";
import { marcarRetirados } from "../../arquivos/publicacao";
import { contemTexto } from "../../lib/busca";
import type {
  DocumentoAdministrativo,
  DocumentoPublico,
  EventoInternoAdministrativo,
  ListaPaginada,
  PartidaAdministrativa,
  ReuniaoAdministrativa,
} from "../tipos";
import {
  ErroEventos,
  booleano,
  idPositivo,
  limiteValido,
  paginaValida,
  textoFiltro,
  validarDocumento,
} from "../validacao";

export type Linha = Record<string, unknown>;
export type Filtros = { sql: string[]; valores: unknown[] };
// a página e o total ficam separados para a central aproveitar só a lista
export type ConsultaDaLista = Record<"lista" | "total", ReturnType<ReturnType<typeof getD1>["prepare"]>> & {
  pagina: number;
  limite: number;
};

// retirar do portal guarda o registro e publicar de novo reabre o mesmo cadastro
export function visibilidadeAoSalvar(
  existente: {
    ativo: boolean;
    publicado: boolean;
    jaPublicado?: boolean;
    arquivadoEm: string | null;
  },
  recebido: Record<string, unknown>,
) {
  const pediuArquivo = booleano(recebido.arquivado, false);
  const pedido = booleano(recebido.publicado, existente.publicado);
  const ativo = booleano(recebido.ativo, pedido || existente.ativo);
  const publicado = pedido && ativo && !pediuArquivo;
  const arquivar =
    pediuArquivo || (!publicado && Boolean(existente.jaPublicado || existente.arquivadoEm));
  return { publicado, ativo: ativo && !arquivar, arquivar };
}

export const dataDoArquivo = `arquivado_em = CASE WHEN ? THEN COALESCE(arquivado_em, CURRENT_TIMESTAMP)
  WHEN ? THEN NULL WHEN ja_publicado = 1 THEN COALESCE(arquivado_em, CURRENT_TIMESTAMP) ELSE arquivado_em END`;

// ---------------------------------------------------------------------------
// edições simultâneas

export type Edicao = { versao?: unknown; original?: unknown };

// uma versão diferente deixa a coluna nula e o banco desfaz o lote inteiro
export const versaoConferida = "versao = CASE WHEN versao = ? THEN versao + 1 END";

const versaoMudou = (erro: unknown) =>
  erro instanceof Error &&
  /NOT NULL constraint failed: (partidas|eventos_internos|reunioes)\.versao\b/i.test(erro.message);

export const conflitoDeVersao = (
  mensagem = "Este registro foi alterado em outra aba ou por outra pessoa. Nada foi salvo.",
) => new ErroEventos(mensagem, 409, { conflito: true });

// lê tudo de novo quando outra gravação termina no meio desta
export async function comVersaoAtual<T>(salvar: (inicio: Estados) => Promise<T>): Promise<T> {
  const inicio: Estados = new Map();
  for (let tentativa = 1; tentativa <= 4; tentativa += 1) {
    try {
      return await salvar(inicio);
    } catch (erro) {
      if (!versaoMudou(erro)) throw erro;
    }
  }
  throw conflitoDeVersao();
}

// guarda o que estava arquivado quando o pedido começou
export type Estados = Map<string, unknown>;

const campeonatoAberto = "(c.ativo = 1 AND c.arquivado_em IS NULL)";
const consultasDoEstado = {
  campeonato: `SELECT ${campeonatoAberto} AS estado FROM campeonatos c WHERE c.id = ?`,
  // junta as fases e os jogos em uso para notar quando algum entra ou sai
  chave: `SELECT ${campeonatoAberto} || ':' || COALESCE((SELECT group_concat(f.id) FROM fases_campeonato f
      WHERE f.campeonato_id = c.id AND f.ativo = 1), '') || ':' || COALESCE((SELECT group_concat(p.id)
      FROM partidas p WHERE p.campeonato_id = c.id AND p.ativo = 1), '') AS estado
    FROM campeonatos c WHERE c.id = ?`,
  fase: `SELECT f.ativo || ${campeonatoAberto} AS estado FROM fases_campeonato f
    INNER JOIN campeonatos c ON c.id = f.campeonato_id WHERE f.id = ?`,
  jogo: `SELECT p.ativo || f.ativo || ${campeonatoAberto} AS estado FROM partidas p
    INNER JOIN fases_campeonato f ON f.id = p.fase_id
    INNER JOIN campeonatos c ON c.id = p.campeonato_id WHERE p.id = ?`,
  turma: `SELECT t.ativo || ${campeonatoAberto} AS estado FROM participantes_campeonato t
    INNER JOIN campeonatos c ON c.id = t.campeonato_id WHERE t.id = ?`,
  evento:
    "SELECT (ativo = 1 AND arquivado_em IS NULL) AS estado FROM eventos_internos WHERE id = ?",
  reuniao: "SELECT (ativo = 1 AND arquivado_em IS NULL) AS estado FROM reunioes WHERE id = ?",
};

// devolve o comando que desfaz o lote se o registro sumir ou for arquivado antes dele
export async function fixarEstado(alvo: keyof typeof consultasDoEstado, id: number, inicio: Estados) {
  const d1 = getD1();
  const consulta = consultasDoEstado[alvo];
  const linha = await d1.prepare(consulta).bind(id).first<Linha>();
  const estado = linha?.estado ?? null;
  const chave = `${alvo}-${id}`;
  if (!inicio.has(chave)) inicio.set(chave, estado);
  else if (estado !== null && estado !== inicio.get(chave))
    throw conflitoDeVersao(
      alvo === "chave"
        ? "Outra pessoa mudou esta chave durante o envio: algo foi arquivado, reaberto ou criado. Nada foi salvo."
        : "Este registro foi arquivado ou reaberto por outra pessoa durante o envio. Nada foi salvo.",
    );
  // a versão nula não é aceita, então a linha só tenta entrar para interromper o lote
  return d1
    .prepare(
      `INSERT INTO partidas (campeonato_id, fase_id, versao)
    SELECT 0, 0, NULL WHERE (${consulta}) IS NOT ?`,
    )
    .bind(id, estado);
}

const camposDoResultado = ["situacao", "placarA", "placarB", "vencedorId", "formaVitoria"];
// o avanço de turma e a publicação da chave mudam estes campos sozinhos
const camposAutomaticos = ["participanteAId", "participanteBId", "publicado"];
const camposDeControle = new Set([
  "id",
  "versao",
  "jaPublicado",
  "arquivadoEm",
  "criadoEm",
  "atualizadoEm",
  "horario",
  "quantidadeParticipantes",
  "campeonatoId",
  "campeonatoSlug",
  "campeonatoNome",
  "faseNome",
  "participanteANome",
  "participanteBNome",
  "vencedorNome",
]);

// deixa nulos, números e listas no formato usado pelos formulários
function comparavel(valor: unknown): string {
  if (Array.isArray(valor)) return JSON.stringify(valor.map(comparavel));
  if (valor && typeof valor === "object") {
    const item = valor as Record<string, unknown>;
    return item.membroId === undefined
      ? string(item.arquivoUrl || item.linkExterno || item.url)
      : [item.membroId, item.cargoChave, item.vaga].map(string).join("|");
  }
  return string(valor).trim();
}

// recusa uma edição antiga só quando ela disputa os mesmos dados
export function conferirEdicao(
  existente: PartidaAdministrativa | EventoInternoAdministrativo | ReuniaoAdministrativa,
  recebido: Record<string, unknown>,
  edicao?: Edicao,
) {
  if (!edicao) return recebido;
  if (edicao.versao === undefined || edicao.versao === null)
    throw conflitoDeVersao(
      "Esta página foi aberta antes de uma atualização do portal. Copie o que digitou, recarregue a página e tente de novo.",
    );
  if (Number(edicao.versao) === existente.versao) return recebido;
  if (!edicao.original || typeof edicao.original !== "object") throw conflitoDeVersao();
  const atual = existente as unknown as Record<string, unknown>;
  const original = edicao.original as Record<string, unknown>;
  const mudou = (campo: string) => comparavel(atual[campo]) !== comparavel(original[campo]);
  const editou = (campo: string) =>
    Object.hasOwn(recebido, campo) && comparavel(recebido[campo]) !== comparavel(original[campo]);
  const partida = Object.hasOwn(atual, "participanteAId");
  const aceito = { ...recebido };
  for (const campo of Object.keys(recebido)) {
    if (
      !Object.hasOwn(atual, campo) ||
      (camposDeControle.has(campo) && !(partida && campo === "horario")) ||
      !mudou(campo) ||
      comparavel(atual[campo]) === comparavel(recebido[campo])
    )
      continue;
    if (!partida || !camposAutomaticos.includes(campo) || editou(campo)) throw conflitoDeVersao();
    delete aceito[campo];
  }
  // um resultado digitado para outro confronto não vale para as turmas atuais
  if (
    partida &&
    (mudou("participanteAId") || mudou("participanteBId")) &&
    camposDoResultado.some(editou)
  )
    throw conflitoDeVersao();
  return aceito;
}

// a rota decide a área pelo cargo de quem salva
export type EscolherArea = (anterior?: string) => string;
export const manterArea: EscolherArea = (anterior = "geral") => anterior;

export async function obterDocumentoParaSincronizacao(
  origem: "evento" | "campeonato" | "reuniao",
  idRecebido: unknown,
) {
  const id = idPositivo(idRecebido, "documento");
  const tabela = {
    evento: "documentos_eventos",
    campeonato: "documentos_campeonato",
    reuniao: "documentos_reuniao",
  }[origem];
  const linha = await getD1()
    .prepare(`SELECT * FROM ${tabela} WHERE id = ?`)
    .bind(id)
    .first<Linha>();
  if (!linha) throw new ErroEventos("Documento não encontrado.", 404);
  return formatarDocumento(linha, true) as DocumentoAdministrativo;
}

export function formatarDocumento(
  linha: Linha,
  todos: boolean,
): DocumentoPublico | DocumentoAdministrativo {
  const publico: DocumentoPublico = {
    id: numero(linha.id),
    titulo: string(linha.titulo),
    tipo: string(linha.tipo),
    descricao: string(linha.descricao),
    arquivoUrl: string(linha.arquivo_url),
    linkExterno: string(linha.link_externo),
    data: string(linha.data),
    ordem: numero(linha.ordem),
    atualizadoEm: string(linha.atualizado_em),
  };
  if (!todos) return publico;
  return {
    ...publico,
    arquivoChave: string(linha.arquivo_chave),
    jaPublicado: bool(linha.ja_publicado),
    publicado: bool(linha.publicado),
    ativo: bool(linha.ativo),
    criadoEm: string(linha.criado_em),
  };
}

// a coluna vazia marca o lugar do nome e o empate fica com o id
export function ordenarPeloNomeMostrado(
  linhas: Linha[],
  colunas: string[],
  nomeMostrado: (linha: Linha) => string,
  decrescente = false,
) {
  return [...linhas].sort((a, b) => {
    for (const coluna of colunas) {
      const [antes, depois] = coluna ? [a[coluna], b[coluna]] : [nomeMostrado(a), nomeMostrado(b)];
      const diferenca =
        typeof antes === "number"
          ? antes - numero(depois)
          : string(antes).localeCompare(string(depois), "pt-BR");
      if (diferenca) return decrescente ? -diferenca : diferenca;
    }
    return numero(a.id) - numero(b.id);
  });
}

type DocumentoValidado = ReturnType<typeof validarDocumento>;

// o arquivo trocado em um anexo já publicado continua guardado
export const marcarAnexo = (
  tabela: "documentos_eventos" | "documentos_campeonato" | "documentos_reuniao",
  id: number,
  { arquivoChave, arquivoUrl, linkExterno }: DocumentoValidado,
) =>
  marcarRetirados(tabela, id, [
    arquivoChave && `/api/arquivos/${arquivoChave}`,
    arquivoUrl,
    linkExterno,
  ]);

export async function salvarDocumento(
  tabela: "documentos_eventos" | "documentos_reuniao",
  id: number,
  dados: DocumentoValidado,
) {
  const d1 = getD1();
  await d1.batch([
    marcarAnexo(tabela, id, dados),
    d1
      .prepare(
        `UPDATE ${tabela} SET titulo = ?, tipo = ?, descricao = ?, arquivo_chave = ?, arquivo_url = ?,
    link_externo = ?, data = ?, ordem = ?, publicado = ?, ativo = ?, atualizado_em = CURRENT_TIMESTAMP WHERE id = ?`,
      )
      .bind(...valoresDocumento(dados), id),
  ]);
}

export function valoresDocumento(dados: ReturnType<typeof validarDocumento>) {
  return [
    dados.titulo,
    dados.tipo,
    dados.descricao,
    dados.arquivoChave,
    dados.arquivoUrl,
    dados.linkExterno,
    dados.data,
    dados.ordem,
    binario(dados.publicado),
    binario(dados.ativo),
  ];
}

// ---------------------------------------------------------------------------
// sql e utilidades compartilhadas

export function paginacao(parametros: URLSearchParams, maximo = 100) {
  const pagina = paginaValida(parametros);
  const limite = limiteValido(parametros, maximo);
  return { pagina, limite, offset: (pagina - 1) * limite };
}

export function listaPaginada<T>(
  itens: T[],
  pagina: number,
  limite: number,
  total: number,
): ListaPaginada<T> {
  return {
    itens,
    paginacao: { pagina, limite, total, totalPaginas: total ? Math.ceil(total / limite) : 0 },
  };
}

// lê a página e o total juntos e completa os itens depois
export async function lerLista<T>(
  { pagina, limite, lista, total }: ConsultaDaLista,
  montar: (linhas: Linha[]) => T[] | Promise<T[]>,
) {
  const [linhas, contagem] = await getD1().batch<Linha>([lista, total]);
  return listaPaginada(
    await montar(linhas.results),
    pagina,
    limite,
    totalDaContagem(contagem.results),
  );
}

// a lista de números vai em um só parâmetro, sem limite de quantidade
// o sinal de mais nos outros filtros mantém a procura pelo índice do item
export const daPagina = (coluna: string) => `${coluna} IN (SELECT value FROM json_each(?))`;
export const idsDaPagina = (linhas: Linha[]) => JSON.stringify(linhas.map((linha) => numero(linha.id)));

export function agruparPor(linhas: Linha[], coluna: string) {
  const grupos = new Map<number, Linha[]>();
  for (const linha of linhas) {
    const chave = numero(linha[coluna]);
    const grupo = grupos.get(chave);
    if (grupo) grupo.push(linha);
    else grupos.set(chave, [linha]);
  }
  return grupos;
}

export function totalDaContagem(resultados: Linha[]) {
  return numero(resultados[0]?.total);
}

export function adicionarIgual(filtros: Filtros, coluna: string, valor: unknown) {
  filtros.sql.push(`${coluna} = ?`);
  filtros.valores.push(valor);
}

export function adicionarIgualSePresente(
  filtros: Filtros,
  coluna: string,
  valor: string | null,
  limite: number,
) {
  const recebido = textoFiltro(valor, limite);
  if (recebido) adicionarIgual(filtros, coluna, recebido);
}

// resolve juntos o ano e o arquivo para um filtro não anular o outro
export function filtrarPeriodo(
  filtros: Filtros,
  parametros: URLSearchParams,
  todos: boolean,
  { arquivado, inicio, fim = inicio }: { arquivado: string; inicio: string; fim?: string },
) {
  const atual = anoDoPortal();
  const arquivo = textoFiltro(parametros.get("situacao"), 40) === "arquivado";
  if (arquivo) {
    const passou = `${fim} < '${atual}'`;
    filtros.sql.push(todos ? `(${arquivado} IS NOT NULL OR ${passou})` : passou);
  }
  const pedido = parametros.get("ano");
  if (pedido === null) {
    // a consulta pública começa no ano atual e segue pelos próximos
    if (!todos && !arquivo) filtros.sql.push(`${fim} >= '${atual}'`);
    return;
  }
  if (pedido === "seguintes") {
    filtros.sql.push(`${inicio} > '${atual}'`);
    return;
  }
  const ano = pedido === "todos" ? "" : textoFiltro(pedido, 4);
  if (!ano) return;
  filtros.sql.push(`? BETWEEN ${inicio} AND ${fim}`);
  filtros.valores.push(ano);
}

export function adicionarBusca(filtros: Filtros, colunas: string[], valor: string) {
  const { sql, valores } = contemTexto(colunas, valor);
  filtros.sql.push(sql);
  filtros.valores.push(...valores);
}

export function clausulaWhere(filtros: Filtros) {
  return filtros.sql.length ? `WHERE ${filtros.sql.join(" AND ")}` : "";
}

export function normalizarMes(valor: string | null) {
  if (!valor) return "";
  const numero = Number(valor);
  return Number.isInteger(numero) && numero >= 1 && numero <= 12
    ? String(numero).padStart(2, "0")
    : valor;
}

export async function buscarPorIdOuSlug(
  tabela: "eventos_internos" | "campeonatos" | "reunioes",
  identificador: string | number,
  filtro: string,
) {
  const recebido = String(identificador);
  const id = /^\d+$/.test(recebido) ? Number(recebido) : 0;
  const buscar = (coluna: "id" | "slug", valor: string | number) =>
    getD1()
      .prepare(`SELECT * FROM ${tabela} WHERE ${coluna} = ? AND ${filtro}`)
      .bind(valor)
      .first<Linha>();
  if (typeof identificador === "number") return buscar("id", identificador);
  const linha = id ? await buscar("id", id) : null;
  if (linha || (id && tabela === "campeonatos")) return linha;
  // abre também os endereços antigos formados só por números
  return buscar("slug", recebido);
}

// descobre o número real do registro aberto por número ou endereço
export async function resolverRegistro(recurso: "eventos" | "reunioes", identificador: string) {
  const tabela = recurso === "eventos" ? "eventos_internos" : "reunioes";
  const linha = await buscarPorIdOuSlug(tabela, identificador, "1 = 1");
  return linha ? Number(linha.id) : null;
}

export async function exigirExistente(tabela: string, id: number, mensagem: string) {
  const tabelas = new Set([
    "eventos_internos",
    "documentos_eventos",
    "campeonatos",
    "participantes_campeonato",
    "fases_campeonato",
    "partidas",
    "documentos_campeonato",
    "atualizacoes_campeonato",
    "representantes",
    "reunioes",
    "itens_reuniao",
    "votacoes_reuniao",
    "documentos_reuniao",
    "presencas_reuniao",
  ]);
  if (!tabelas.has(tabela)) throw new Error("Tabela fora da lista permitida.");
  const linha = await getD1().prepare(`SELECT id FROM ${tabela} WHERE id = ?`).bind(id).first();
  if (!linha) throw new ErroEventos(mensagem, 404);
}

export async function arquivarRegistro(
  tabela: "eventos_internos" | "campeonatos" | "reunioes",
  id: number,
) {
  const versao = tabela === "campeonatos" ? "" : "versao = versao + 1,";
  await getD1()
    .prepare(
      `UPDATE ${tabela} SET ${versao} ativo = 0, publicado = 0, arquivado_em = CURRENT_TIMESTAMP, atualizado_em = CURRENT_TIMESTAMP WHERE id = ?`,
    )
    .bind(id)
    .run();
}

// apaga um anexo privado e mantém os anexos que já foram públicos
export async function excluirRascunhoComplemento(tabela: TabelaComplemento, idRecebido: unknown) {
  const id = idPositivo(idRecebido, "rascunho");
  const d1 = getD1();
  const item = await d1
    .prepare(`SELECT ativo, ja_publicado FROM ${tabela} WHERE id = ?`)
    .bind(id)
    .first<Linha>();
  if (!item) throw new ErroEventos("Registro não encontrado.", 404);
  if (!bool(item.ativo) || bool(item.ja_publicado))
    throw new ErroEventos("Este registro faz parte do histórico e não pode ser excluído.", 409);
  const rascunho = "id = ? AND ativo = 1 AND ja_publicado = 0";
  const comandos =
    tabela === "votacoes_reuniao"
      ? [
          d1
            .prepare(
              `DELETE FROM opcoes_votacao_reuniao WHERE votacao_id IN (SELECT id FROM votacoes_reuniao WHERE ${rascunho})`,
            )
            .bind(id),
        ]
      : tabela === "documentos_eventos"
        ? [
            d1
              .prepare(
                `UPDATE eventos_internos SET versao = versao + 1
            WHERE id = (SELECT evento_id FROM documentos_eventos WHERE ${rascunho})`,
              )
              .bind(id),
          ]
        : [];
  const resultados = await d1.batch([
    ...comandos,
    d1.prepare(`DELETE FROM ${tabela} WHERE ${rascunho} RETURNING id`).bind(id),
  ]);
  if (!resultados.at(-1)?.results.length)
    throw new ErroEventos("O registro mudou. Consulte a lista novamente.", 409);
  return { excluido: true, id };
}

type TabelaComplemento =
  | "documentos_eventos"
  | "documentos_campeonato"
  | "atualizacoes_campeonato"
  | "documentos_reuniao"
  | "itens_reuniao"
  | "votacoes_reuniao"
  | "presencas_reuniao";

export async function exigirRascunhoExcluivel(
  tabela: "eventos_internos" | "campeonatos" | "representantes" | "reunioes",
  idRecebido: unknown,
  mensagemNaoEncontrado: string,
) {
  const id = idPositivo(idRecebido, "rascunho");
  const linha = await getD1()
    .prepare(`SELECT id, publicado, ja_publicado, arquivado_em FROM ${tabela} WHERE id = ?`)
    .bind(id)
    .first<Linha>();
  if (!linha) throw new ErroEventos(mensagemNaoEncontrado, 404);
  if (linha.arquivado_em || bool(linha.publicado) || bool(linha.ja_publicado))
    throw new ErroEventos(
      "Somente registros que nunca foram publicados podem ser excluídos. Arquive publicações para ocultá-las do portal.",
      409,
    );
  return id;
}

export const posicaoOcupada = "Outra partida já envia seu vencedor para essa posição.";

export function converterErroUnico(erro: unknown, mensagem: string): never {
  if (versaoMudou(erro)) throw erro;
  if (erro instanceof Error && /unique constraint/i.test(erro.message))
    throw new ErroEventos(
      erro.message.includes("partidas.proxima_posicao") ? posicaoOcupada : mensagem,
      409,
    );
  throw erro;
}

export function string(valor: unknown) {
  return valor === null || valor === undefined ? "" : String(valor);
}
export function numero(valor: unknown) {
  const resultado = Number(valor);
  return Number.isFinite(resultado) ? resultado : 0;
}
export function bool(valor: unknown) {
  return valor === true || Number(valor) === 1;
}
export function binario(valor: boolean) {
  return valor ? 1 : 0;
}
export function nuloNumero(valor: unknown) {
  return valor === null || valor === undefined ? null : numero(valor);
}
export function nuloString(valor: unknown) {
  return valor === null || valor === undefined || valor === "" ? null : String(valor);
}
