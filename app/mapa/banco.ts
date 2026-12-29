import { anoDoPortal, dataSqlDoPortal } from "../conteudo/periodos";
import { getD1 } from "../../db";
import { marcarRetirados, marcarRetiradosDaLista } from "../arquivos/publicacao";
import {
  condicaoConflitoSala,
  periodoDaSala,
  temConflitoNaSala,
} from "../../db/estrutura-salas";
// compartilha a regra de publicação com o cadastro de representantes
import { condicaoTurmaAnterior, condicaoTurmaPublicada } from "./turmas-publicadas";
import { diasDaMascara, mascaraDiasDeAula, rotuloDiasDeAula, semanaInteira } from "./dias-de-aula";
import {
  normalizarNumeroSala,
  normalizarSlug,
  normalizarTextoBusca,
  normalizarTurno,
} from "./normalizacao";
import { numeroRecebido } from "../lib/entrada";
import type {
  CategoriaMapa,
  DadosMapa,
  EnsalamentoMapa,
  EntidadeMapa,
  ExportacaoMapa,
  HistoricoTurma,
  LocalMapa,
  TurmaAtividadeMapa,
} from "./tipos";
import {
  ErroMapa,
  idPositivo,
  objetoRecebido,
  validarCategoriaMapa,
  validarEnsalamentoMapa,
  validarLocalMapa,
  validarTurmaMapa,
  type EnsalamentoMapaValidado,
  type LocalMapaValidado,
  type TurmaMapaValidada,
} from "./validacao";

// define uma linha de categoria do banco
type LinhaCategoria = {
  id: number;
  grupo: "atividade" | "local";
  slug: string;
  nome: string;
  ativo: number;
  ordem: number;
  criado_em: string;
  atualizado_em: string;
};

// define uma linha de local do banco
type LinhaLocal = {
  id: number;
  nome: string;
  numero: string;
  nome_alternativo: string;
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
  imagem_url: string;
  ordem: number;
  ativo: number;
  publicado: number;
  criado_em: string;
  atualizado_em: string;
};

// define uma linha de turma do banco
type LinhaTurma = {
  visivel_no_historico: number;
  ja_publicado: number;
  ano: number;
  nivel_ensino: string;
  id: number;
  nome: string;
  nome_normalizado: string;
  aliases: string;
  turno: "manha" | "tarde" | "noite";
  horario_inicial: string;
  horario_final: string;
  dias_semana: number;
  tipo: string;
  curso: string;
  serie: string;
  turma: string;
  descricao: string;
  observacoes: string;
  inicio_validade: string;
  fim_validade: string;
  ordem: number;
  ativo: number;
  publicado: number;
  criado_em: string;
  atualizado_em: string;
};

// define uma linha de ensalamento do banco
type LinhaEnsalamento = {
  id: number;
  turma_atividade_id: number;
  local_id: number | null;
  turno: "manha" | "tarde" | "noite";
  tipo: string;
  observacoes: string;
  inicio_validade: string;
  fim_validade: string;
  ordem: number;
  ativo: number;
  publicado: number;
  criado_em: string;
  atualizado_em: string;
};

// define os filtros aceitos na listagem
type OpcoesListagem = {
  todos?: boolean;
  busca?: string;
  turno?: string;
  tipo?: string;
  // indica a única seção que a pessoa pode ler por inteiro
  secao?: SecaoMapa | null;
};
export type SecaoMapa = "locais" | "turmas";

// busca os dados completos do mapa
export async function obterDadosMapa(opcoes: OpcoesListagem = {}): Promise<DadosMapa> {
  // prepara o banco e os filtros de publicação
  const d1 = getD1();
  const todos = Boolean(opcoes.todos);
  // limita turmas e ensalamentos ao período atual
  const filtroVigente = `(inicio_validade = '' OR inicio_validade <= ${dataSqlDoPortal()})
    AND (fim_validade = '' OR fim_validade >= ${dataSqlDoPortal()})`;

  // escolhe entre consultas privadas e públicas
  const consultas = todos
    ? [
        d1.prepare("SELECT * FROM categorias_mapa ORDER BY grupo, ordem, nome COLLATE NOCASE, id"),
        d1.prepare("SELECT * FROM locais_colegio ORDER BY ordem, numero, nome COLLATE NOCASE, id"),
        d1.prepare("SELECT * FROM turmas_atividades ORDER BY ordem, nome COLLATE NOCASE, id"),
        d1.prepare("SELECT * FROM ensalamentos ORDER BY ordem, id"),
      ]
    : [
        // busca somente categorias locais e turmas publicados
        d1.prepare(
          "SELECT * FROM categorias_mapa WHERE ativo = 1 ORDER BY grupo, ordem, nome COLLATE NOCASE, id",
        ),
        d1.prepare(`SELECT l.* FROM locais_colegio l
        WHERE l.publicado = 1 AND l.ativo = 1
          AND EXISTS (
            SELECT 1 FROM categorias_mapa c
            WHERE c.grupo = 'local' AND c.slug = l.tipo AND c.ativo = 1
          )
        ORDER BY l.ordem, l.numero, l.nome COLLATE NOCASE, l.id`),
        d1.prepare(`SELECT t.* FROM turmas_atividades t
        WHERE ${condicaoTurmaPublicada()}
        ORDER BY t.ordem, t.nome COLLATE NOCASE, t.id`),
        d1.prepare(`SELECT e.* FROM ensalamentos e
        INNER JOIN turmas_atividades t ON t.id = e.turma_atividade_id
        LEFT JOIN locais_colegio l ON l.id = e.local_id
        WHERE e.publicado = 1 AND e.ativo = 1 AND ${filtroVigente.replaceAll("inicio_validade", "e.inicio_validade").replaceAll("fim_validade", "e.fim_validade")}
          AND t.publicado = 1 AND t.ativo = 1
          AND (t.inicio_validade = '' OR t.inicio_validade <= ${dataSqlDoPortal()})
          AND (t.fim_validade = '' OR t.fim_validade >= ${dataSqlDoPortal()})
          AND e.turno = t.turno AND e.tipo = t.tipo
          AND EXISTS (
            SELECT 1 FROM categorias_mapa ct
            WHERE ct.grupo = 'atividade' AND ct.slug = t.tipo AND ct.ativo = 1
          )
          AND (e.local_id IS NULL OR (
            l.publicado = 1 AND l.ativo = 1
            AND EXISTS (
              SELECT 1 FROM categorias_mapa cl
              WHERE cl.grupo = 'local' AND cl.slug = l.tipo AND cl.ativo = 1
            )
          ))
        ORDER BY e.ordem, e.id`),
      ];

  // executa todas as consultas em uma chamada
  const [categorias, locais, turmas, ensalamentos] = await d1.batch(consultas);
  // transforma as linhas do banco em dados do portal
  const dados: DadosMapa = {
    categorias: (categorias.results as LinhaCategoria[]).map(formatarCategoria),
    locais: (locais.results as LinhaLocal[]).map(formatarLocal),
    turmas: (turmas.results as LinhaTurma[]).map(formatarTurma),
    ensalamentos: (ensalamentos.results as LinhaEnsalamento[]).map(formatarEnsalamento),
  };

  // reduz a outra seção antes dos filtros para a busca não revelar rascunhos
  const permitidos =
    todos && opcoes.secao ? limitarSecao(dados, await obterDadosMapa(), opcoes.secao) : dados;
  // aplica os filtros de texto turno e tipo
  return filtrarDados(permitidos, opcoes);
}

// lê as turmas de um ano encerrado com as salas que ainda são públicas
export async function obterMapaAnterior(
  ano: number,
  filtros: Pick<OpcoesListagem, "busca" | "turno" | "tipo">,
): Promise<DadosMapa> {
  const d1 = getD1();
  const vinculos = `FROM ensalamentos e
    JOIN turmas_atividades t ON t.id = e.turma_atividade_id
    JOIN locais_colegio l ON l.id = e.local_id
    WHERE t.ano = ? AND ${condicaoTurmaAnterior()} AND e.visivel_no_historico = 1
      AND e.turno = t.turno AND e.tipo = t.tipo AND l.publicado = 1 AND l.ativo = 1
      AND EXISTS (SELECT 1 FROM categorias_mapa cl
        WHERE cl.grupo = 'local' AND cl.slug = l.tipo AND cl.ativo = 1)`;
  const [categorias, locais, turmas, ensalamentos] = await d1.batch([
    d1.prepare(
      "SELECT * FROM categorias_mapa WHERE ativo = 1 ORDER BY grupo, ordem, nome COLLATE NOCASE, id",
    ),
    d1
      .prepare(
        `SELECT DISTINCT l.* ${vinculos} ORDER BY l.ordem, l.numero, l.nome COLLATE NOCASE, l.id`,
      )
      .bind(ano),
    d1
      .prepare(
        `SELECT t.* FROM turmas_atividades t WHERE t.ano = ? AND ${condicaoTurmaAnterior()}
        ORDER BY t.ordem, t.nome COLLATE NOCASE, t.id`,
      )
      .bind(ano),
    d1.prepare(`SELECT e.* ${vinculos} ORDER BY e.ordem, e.id`).bind(ano),
  ]);
  return filtrarDados(
    {
      categorias: (categorias.results as LinhaCategoria[]).map(formatarCategoria),
      locais: (locais.results as LinhaLocal[]).map(formatarLocal),
      turmas: (turmas.results as LinhaTurma[]).map(formatarTurma),
      ensalamentos: (ensalamentos.results as LinhaEnsalamento[]).map(formatarEnsalamento),
    },
    filtros,
  );
}

// retira ou devolve uma turma antiga; a sala e os mandatos acompanham a turma
export async function alterarConsultaTurma(idRecebido: unknown, visivel: unknown) {
  const id = idPositivo(idRecebido, "turma");
  if (typeof visivel !== "boolean")
    throw new ErroMapa("Informe se o registro deve aparecer na consulta pública.");
  const turma = await buscarTurma(id);
  if (!turma) throw new ErroMapa("Turma ou atividade não encontrada.", 404);
  if (turma.ano >= anoDoPortal())
    throw new ErroMapa("Esta opção vale só para os anos encerrados.", 409);
  if (visivel && !turma.jaPublicado) throw new ErroMapa("Esta turma nunca foi publicada.", 409);
  await getD1()
    .prepare("UPDATE turmas_atividades SET visivel_no_historico = ? WHERE id = ?")
    .bind(numeroBooleano(visivel), id)
    .run();
  return buscarTurma(id);
}

// mantém da outra seção só o que já é público e o que identifica os vínculos
function limitarSecao(dados: DadosMapa, publicos: DadosMapa, secao: SecaoMapa): DadosMapa {
  const grupo = secao === "locais" ? "local" : "atividade";
  const categorias = dados.categorias.filter((item) => item.grupo === grupo || item.ativo);
  if (secao === "locais")
    return {
      categorias,
      locais: dados.locais,
      turmas: publicos.turmas.map((turma) => ({ ...turma, criadoEm: "" })),
      // mostra que a sala está ocupada sem os detalhes da turma
      ensalamentos: dados.ensalamentos
        .filter((item) => item.ativo)
        .map(
          ({ id, turmaAtividadeId, localId, ativo }) =>
            ({ id, turmaAtividadeId, localId, ativo }) as EnsalamentoMapa,
        ),
    };
  const publicas = new Set(publicos.locais.map((local) => local.id));
  const vinculadas = new Set(
    dados.ensalamentos.filter((item) => item.ativo).map((item) => item.localId),
  );
  return {
    ...dados,
    categorias,
    locais: dados.locais.flatMap((local) => {
      if (publicas.has(local.id)) return [{ ...local, criadoEm: "" }];
      if (!vinculadas.has(local.id)) return [];
      // a sala fora do público aparece só com nome e número na turma que a ocupa
      const { id, nome, numero, ativo, publicado } = local;
      return [{ id, nome, numero, ativo, publicado } as LocalMapa];
    }),
  };
}

// as fotos que o pedido conferiu e reservou antes de gravar
export type FotosReservadas = ReadonlySet<string>;

export function erroFotosMudaram() {
  return new ErroMapa("As fotos das salas mudaram agora. Tente salvar novamente.", 409);
}

// outro pedido pode trocar a foto da sala depois que este já fez a reserva
function exigirFotoReservada(foto: string, fotos?: FotosReservadas) {
  if (foto && !fotos?.has(foto)) throw erroFotosMudaram();
}

// separa as fotos que a operação liga a uma sala ou torna públicas
// e as que a sala só conserva
export async function fotosParaConferir(locais: unknown[], completar: boolean) {
  const { results } = await getD1().prepare("SELECT * FROM locais_colegio").all<LinhaLocal>();
  const salvos = new Map(results.map((linha) => [linha.id, formatarLocal(linha)]));
  const mantidas: string[] = [];
  const novas = locais.flatMap((item) => {
    const recebido = objetoRecebido(item);
    const salvo = recebido.id == null ? undefined : salvos.get(idPositivo(recebido.id));
    // a edição de uma sala que não existe é recusada na gravação
    if (completar && !salvo) return [];
    // usa o resultado final porque a edição pode enviar só alguns campos
    const final = validarLocalMapa(completar ? { ...salvo, ...recebido } : recebido, salvo);
    const continuaIgual =
      salvo?.imagemUrl === final.imagemUrl &&
      ((salvo.ativo && salvo.publicado) || !final.ativo || !final.publicado);
    if (final.imagemUrl && continuaIgual) mantidas.push(final.imagemUrl);
    return final.imagemUrl && !continuaIgual ? [final.imagemUrl] : [];
  });
  return { novas, mantidas };
}

// cria uma cópia completa dos dados do mapa
export async function exportarDadosMapa(): Promise<ExportacaoMapa> {
  return {
    versao: 1,
    exportadoEm: new Date().toISOString(),
    ...(await obterDadosMapa({ todos: true })),
  };
}

// cria um registro na entidade escolhida
export async function criarRegistroMapa(
  entidade: EntidadeMapa,
  valor: unknown,
  fotos?: FotosReservadas,
) {
  const d1 = getD1();
  // valida e cria uma categoria
  if (entidade === "categorias") {
    const dados = validarCategoriaMapa(valor);
    try {
      // devolve a categoria criada pelo banco
      const linha = await d1
        .prepare(
          `INSERT INTO categorias_mapa (grupo, slug, nome, ativo, ordem)
        VALUES (?, ?, ?, ?, ?) RETURNING *`,
        )
        .bind(dados.grupo, dados.slug, dados.nome, numeroBooleano(dados.ativo), dados.ordem)
        .first<LinhaCategoria>();
      return linha ? formatarCategoria(linha) : null;
    } catch (erro) {
      converterErroUnico(erro, "Já existe uma categoria com esse identificador.");
    }
  }

  // valida e cria um local
  if (entidade === "locais") {
    return salvarLocalComTurma(null, valor, fotos);
  }

  // valida e cria uma turma ou atividade
  if (entidade === "turmas") {
    return salvarTurmaComSala(null, valor);
  }

  // valida e cria um ensalamento
  const dados = validarEnsalamentoMapa(valor);
  await validarReferenciasEnsalamento(dados);
  const linha = await d1
    .prepare(`${sqlInserirEnsalamento} RETURNING *`)
    .bind(...valoresEnsalamento(dados))
    .first<LinhaEnsalamento>();
  return linha ? formatarEnsalamento(linha) : null;
}

// atualiza um registro na entidade escolhida
export async function atualizarRegistroMapa(
  entidade: EntidadeMapa,
  idRecebido: unknown,
  valor: unknown,
  fotos?: FotosReservadas,
) {
  // valida o identificador e abre o banco
  const id = idPositivo(idRecebido);
  const d1 = getD1();

  // atualiza uma categoria
  if (entidade === "categorias") {
    const existente = await buscarCategoria(id);
    if (!existente) throw new ErroMapa("Categoria não encontrada.", 404);
    const dados = validarCategoriaMapa(valor, existente);
    // impede trocar o grupo de uma categoria usada
    if (
      existente.grupo !== dados.grupo &&
      (await contarReferenciasCategoria(existente.grupo, existente.slug))
    ) {
      throw new ErroMapa("A categoria está em uso e não pode mudar de grupo.", 409);
    }
    try {
      // prepara a atualização da categoria
      const comandos = [
        d1
          .prepare(
            `UPDATE categorias_mapa
        SET grupo = ?, slug = ?, nome = ?, ativo = ?, ordem = ?, atualizado_em = CURRENT_TIMESTAMP
        WHERE id = ?`,
          )
          .bind(dados.grupo, dados.slug, dados.nome, numeroBooleano(dados.ativo), dados.ordem, id),
      ];
      // atualiza os registros quando o identificador muda
      if (existente.slug !== dados.slug) {
        if (existente.grupo === "local") {
          comandos.push(
            d1
              .prepare(
                "UPDATE locais_colegio SET tipo = ?, atualizado_em = CURRENT_TIMESTAMP WHERE tipo = ?",
              )
              .bind(dados.slug, existente.slug),
          );
        } else {
          comandos.push(
            d1
              .prepare(
                "UPDATE turmas_atividades SET tipo = ?, atualizado_em = CURRENT_TIMESTAMP WHERE tipo = ?",
              )
              .bind(dados.slug, existente.slug),
            d1
              .prepare(
                "UPDATE ensalamentos SET tipo = ?, atualizado_em = CURRENT_TIMESTAMP WHERE tipo = ?",
              )
              .bind(dados.slug, existente.slug),
          );
        }
      }
      // salva a categoria e seus registros relacionados juntos
      await d1.batch(comandos);
    } catch (erro) {
      converterErroUnico(erro, "Já existe uma categoria com esse identificador.");
    }
    return buscarCategoria(id);
  }

  // atualiza um local
  if (entidade === "locais") {
    return salvarLocalComTurma(id, valor, fotos);
  }

  // atualiza uma turma e seus ensalamentos
  if (entidade === "turmas") {
    return salvarTurmaComSala(id, valor);
  }

  // atualiza um ensalamento
  const existente = await buscarEnsalamento(id);
  if (!existente) throw new ErroMapa("Ensalamento não encontrado.", 404);
  const dados = validarEnsalamentoMapa(valor, existente);
  await validarReferenciasEnsalamento(dados);
  await d1
    .prepare(`${sqlAtualizarEnsalamento} WHERE id = ?`)
    .bind(...valoresEnsalamento(dados), id)
    .run();
  return buscarEnsalamento(id);
}

// confere o mesmo conflito nos cadastros de salas e de turmas
async function conferirOcupacoes(
  salas: number[],
  dados: Pick<
    TurmaMapaValidada,
    | "ativo"
    | "publicado"
    | "turno"
    | "inicioValidade"
    | "fimValidade"
    | "horarioInicial"
    | "horarioFinal"
    | "diasSemana"
  >,
  turmaId: number | null,
  confirmacao: unknown,
) {
  const d1 = getD1();
  const ocupacoes = new Map<number, { id: number; nome: string }>();
  if (dados.ativo && dados.publicado)
    for (const local of salas) {
      const encontrados = await d1
        .prepare(
          `WITH nova(inicio_validade, fim_validade, horario_inicial, horario_final, dias_semana) AS (VALUES (?, ?, ?, ?, ?))
      SELECT e.id, t.nome, t.horario_inicial, t.horario_final, t.dias_semana FROM ensalamentos e
      JOIN turmas_atividades t ON t.id = e.turma_atividade_id
      CROSS JOIN nova
      WHERE e.local_id = ? AND e.turno = ? AND e.turma_atividade_id <> ?
        AND e.ativo = 1 AND e.publicado = 1
        AND ${condicaoConflitoSala("e", "nova", "t", "nova")}`,
        )
        .bind(
          dados.inicioValidade,
          dados.fimValidade,
          dados.horarioInicial,
          dados.horarioFinal,
          mascaraDiasDeAula(dados.diasSemana) || semanaInteira,
          local,
          dados.turno,
          turmaId ?? -1,
        )
        .all<{
          id: number;
          nome: string;
          horario_inicial: string;
          horario_final: string;
          dias_semana: number;
        }>();
      for (const item of encontrados.results) {
        const horario = item.horario_inicial
          ? `${rotuloDiasDeAula(diasDaMascara(item.dias_semana), true)} · ${item.horario_inicial}–${item.horario_final}`
          : "turno inteiro";
        ocupacoes.set(item.id, { id: item.id, nome: `${item.nome} (${horario})` });
      }
    }
  const confirmados = Array.isArray(confirmacao) ? confirmacao : [];
  if ([...ocupacoes.values()].some((item) => !confirmados.includes(item.id))) {
    const erro = new ErroMapa(
      "Esta sala já está ocupada no mesmo dia e horário. Deseja substituir a ocupação?",
      409,
    );
    erro.conflitos = [...ocupacoes.values()];
    throw erro;
  }
  return [...ocupacoes.values()];
}

// a foto só continua no portal enquanto a sala aparece
const fotoVisivel = (dados: ReturnType<typeof validarLocalMapa>) =>
  dados.ativo && dados.publicado ? dados.imagemUrl : "";

// salva a sala e o vínculo opcional com uma turma existente na mesma transação
async function salvarLocalComTurma(id: number | null, valor: unknown, fotos?: FotosReservadas) {
  const recebido = objetoRecebido(valor);
  const existente = id ? await buscarLocal(id) : null;
  if (id && !existente) throw new ErroMapa("Sala ou local não encontrado.", 404);
  const dados = validarLocalMapa({ ...existente, ...recebido }, existente);
  exigirFotoReservada(dados.imagemUrl, fotos);
  await exigirCategoria("local", dados.tipo);
  const d1 = getD1();
  const turmaId =
    recebido.turmaId !== undefined ? idPositivo(recebido.turmaId, "turma publicada") : null;
  let turma: TurmaAtividadeMapa | null = null;
  const comandos: D1PreparedStatement[] = [];
  if (turmaId) {
    if (!dados.ativo || !dados.publicado)
      throw new ErroMapa("Ative e publique a sala para vincular uma turma.");
    if (
      !(await d1
        .prepare("SELECT id FROM categorias_mapa WHERE grupo = 'local' AND slug = ? AND ativo = 1")
        .bind(dados.tipo)
        .first())
    )
      throw new ErroMapa("A categoria da sala precisa estar ativa.");
    const linha = await d1
      .prepare(`SELECT t.* FROM turmas_atividades t WHERE t.id = ? AND ${condicaoTurmaPublicada()}`)
      .bind(turmaId)
      .first<LinhaTurma>();
    if (!linha) throw new ErroMapa("Escolha uma turma já publicada, ativa e dentro da validade.");
    turma = formatarTurma(linha);
    const ocupacoes = await conferirOcupacoes(
      id ? [id] : [],
      turma,
      turmaId,
      recebido.substituirOcupacoes,
    );
    for (const ocupacao of ocupacoes)
      comandos.push(
        d1
          .prepare(
            "UPDATE ensalamentos SET ativo = 0, publicado = 0, atualizado_em = CURRENT_TIMESTAMP WHERE id = ?",
          )
          .bind(ocupacao.id),
      );
    // guarda a ocupação anterior da turma antes de transferi-la
    comandos.push(
      d1
        .prepare(
          "UPDATE ensalamentos SET ativo = 0, publicado = 0, atualizado_em = CURRENT_TIMESTAMP WHERE turma_atividade_id = ? AND ativo = 1",
        )
        .bind(turmaId),
    );
  }
  const chave = `cadastro:${crypto.randomUUID()}`;
  if (id) comandos.push(marcarRetirados("locais_colegio", id, fotoVisivel(dados)));
  comandos.push(
    id
      ? d1.prepare(`${sqlAtualizarLocal} WHERE id = ?`).bind(...valoresLocal(dados), id)
      : d1
          .prepare(
            `INSERT INTO locais_colegio (chave_importacao, ${colunasLocal}) VALUES (?, ${placeholdersLocal})`,
          )
          .bind(chave, ...valoresLocal(dados)),
  );
  if (turma)
    comandos.push(
      d1
        .prepare(
          `INSERT INTO ensalamentos (${colunasEnsalamento})
    SELECT ?, id, ?, ?, '', ?, ?, 0, 1, 1 FROM locais_colegio WHERE ${id ? "id = ?" : "chave_importacao = ?"}`,
        )
        .bind(
          turma.id,
          turma.turno,
          turma.tipo,
          turma.inicioValidade,
          turma.fimValidade,
          id ?? chave,
        ),
    );
  await d1.batch(comandos);
  const linha = await d1
    .prepare(`SELECT * FROM locais_colegio WHERE ${id ? "id = ?" : "chave_importacao = ?"}`)
    .bind(id ?? chave)
    .first<LinhaLocal>();
  return linha ? formatarLocal(linha) : null;
}

// salva a turma e a sala juntas para evitar alterações pela metade
async function salvarTurmaComSala(id: number | null, valor: unknown) {
  const recebido = objetoRecebido(valor);
  const existente = id ? await buscarTurma(id) : null;
  if (id && !existente) throw new ErroMapa("Turma ou atividade não encontrada.", 404);
  const diasSemana =
    "diasSemana" in recebido
      ? recebido.diasSemana
      : existente?.turnoParcial
        ? existente.diasSemana
        : undefined;
  // conserva a validade já registrada ao editar os dias dentro do mesmo ano
  const mesmoAno = existente !== null && Number(recebido.ano ?? existente.ano) === existente.ano;
  const dados = validarTurmaMapa(
    {
      ...existente,
      ...recebido,
      diasSemana,
      ...(recebido.ano === undefined && ("inicioValidade" in recebido || "fimValidade" in recebido)
        ? { ano: undefined }
        : {}),
    },
    mesmoAno,
    existente,
  );
  if (!dados.ativo) dados.publicado = false;
  await exigirCategoria("atividade", dados.tipo);
  const d1 = getD1();
  const atribuir = recebido.salaId !== undefined;
  const salaId = atribuir ? idPositivo(recebido.salaId, "sala publicada") : null;
  const comandos: D1PreparedStatement[] = [];
  const desvincular = recebido.desvincularSala === true;
  if (desvincular && salaId)
    throw new ErroMapa("Escolha vincular ou remover a sala, não as duas opções.");
  if (salaId) {
    const sala = await buscarLocal(salaId);
    if (!sala?.ativo || !sala.publicado) throw new ErroMapa("Escolha uma sala ativa e publicada.");
    const categoria = await d1
      .prepare("SELECT id FROM categorias_mapa WHERE grupo = 'local' AND slug = ? AND ativo = 1")
      .bind(sala.tipo)
      .first();
    if (!categoria) throw new ErroMapa("A categoria da sala precisa estar ativa.");
  }
  // confere também os vínculos mantidos ao publicar ou trocar turno e validade
  const vinculos =
    id && !salaId && !desvincular
      ? await d1
          .prepare(
            "SELECT local_id FROM ensalamentos WHERE turma_atividade_id = ? AND ativo = 1 AND local_id IS NOT NULL",
          )
          .bind(id)
          .all<{ local_id: number }>()
      : { results: [] };
  const salas = salaId ? [salaId] : [...new Set(vinculos.results.map((item) => item.local_id))];
  const ocupacoes = await conferirOcupacoes(salas, dados, id, recebido.substituirOcupacoes);
  for (const ocupacao of ocupacoes)
    comandos.push(
      d1
        .prepare(
          "UPDATE ensalamentos SET ativo = 0, publicado = 0, atualizado_em = CURRENT_TIMESTAMP WHERE id = ?",
        )
        .bind(ocupacao.id),
    );
  // libera a sala ao arquivar e conserva os vínculos anteriores como histórico
  if (id && (salaId || desvincular || !dados.ativo))
    comandos.push(
      d1
        .prepare(
          "UPDATE ensalamentos SET ativo = 0, publicado = 0, atualizado_em = CURRENT_TIMESTAMP WHERE turma_atividade_id = ? AND (ativo = 1 OR publicado = 1)",
        )
        .bind(id),
    );
  const chave = `cadastro:${crypto.randomUUID()}`;
  comandos.push(
    id
      ? d1.prepare(`${sqlAtualizarTurma} WHERE id = ?`).bind(...valoresTurma(dados), id)
      : d1
          .prepare(
            `INSERT INTO turmas_atividades (chave_importacao, ${colunasTurma}) VALUES (?, ${placeholdersTurma})`,
          )
          .bind(chave, ...valoresTurma(dados)),
  );
  // reabrir ou mudar o ano recomeça a história da turma, das salas e dos mandatos
  if (existente && ((dados.ativo && !existente.ativo) || dados.ano !== existente.ano))
    comandos.push(
      d1.prepare("UPDATE turmas_atividades SET visivel_no_historico = 0 WHERE id = ?").bind(id),
      ...["ensalamentos", "representantes"].map((tabela) =>
        d1
          .prepare(`UPDATE ${tabela} SET visivel_no_historico = 0 WHERE turma_atividade_id = ?`)
          .bind(id),
      ),
    );
  // mantém o nome e o turno dos representantes ligados ao cadastro atual da turma
  if (id)
    comandos.push(
      d1
        .prepare(
          `UPDATE representantes SET turma = ?, turma_normalizada = ?, turno = ?,
    nivel_ensino = ?, serie = ?, atualizado_em = CURRENT_TIMESTAMP WHERE turma_atividade_id = ? AND ano = ? AND ativo = 1`,
        )
        .bind(
          dados.nome,
          dados.nomeNormalizado,
          dados.turno,
          dados.nivelEnsino,
          dados.serie || "Não informado",
          id,
          dados.ano,
        ),
    );
  if (id && !dados.ativo)
    comandos.push(
      d1
        .prepare(
          "UPDATE representantes SET ativo = 0, publicado = 0, arquivado_em = COALESCE(arquivado_em, CURRENT_TIMESTAMP), atualizado_em = CURRENT_TIMESTAMP WHERE turma_atividade_id = ? AND (ativo = 1 OR publicado = 1)",
        )
        .bind(id),
    );
  if (salaId) {
    comandos.push(
      d1
        .prepare(
          `INSERT INTO ensalamentos (${colunasEnsalamento})
      SELECT id, ?, ?, ?, '', ?, ?, 0, ?, ? FROM turmas_atividades WHERE ${id ? "id = ?" : "chave_importacao = ?"}`,
        )
        .bind(
          salaId,
          dados.turno,
          dados.tipo,
          dados.inicioValidade,
          dados.fimValidade,
          numeroBooleano(dados.ativo),
          numeroBooleano(dados.publicado),
          id ?? chave,
        ),
    );
  } else if (id && !desvincular && dados.ativo) {
    comandos.push(
      d1
        .prepare(
          `UPDATE ensalamentos SET turno = ?, tipo = ?, inicio_validade = ?, fim_validade = ?, publicado = ?, atualizado_em = CURRENT_TIMESTAMP
      WHERE turma_atividade_id = ? AND ativo = 1`,
        )
        .bind(
          dados.turno,
          dados.tipo,
          dados.inicioValidade,
          dados.fimValidade,
          numeroBooleano(dados.publicado),
          id,
        ),
    );
  }
  await d1.batch(comandos);
  const linha = await d1
    .prepare(`SELECT * FROM turmas_atividades WHERE ${id ? "id = ?" : "chave_importacao = ?"}`)
    .bind(id ?? chave)
    .first<LinhaTurma>();
  return linha ? formatarTurma(linha) : null;
}

// reúne salas anteriores e mandatos pelo identificador da turma
export async function obterHistoricoTurma(idRecebido: unknown): Promise<HistoricoTurma> {
  const id = idPositivo(idRecebido, "turma");
  const turma = await buscarTurma(id);
  if (!turma) throw new ErroMapa("Turma ou atividade não encontrada.", 404);
  const d1 = getD1();
  const [salas, representantes] = await d1.batch([
    d1
      .prepare(
        `SELECT COALESCE(NULLIF(l.nome, ''), l.numero) AS sala, e.turno, e.criado_em AS vinculadoEm,
        CASE WHEN e.ativo = 0 THEN e.atualizado_em ELSE NULL END AS encerradoEm
      FROM ensalamentos e JOIN locais_colegio l ON l.id = e.local_id WHERE e.turma_atividade_id = ?
      UNION ALL SELECT sala, turno, vinculado_em, encerrado_em FROM historico_salas_turma WHERE turma_atividade_id = ?
      ORDER BY vinculadoEm DESC`,
      )
      .bind(id, id),
    d1
      .prepare(
        `SELECT id, nome, funcao, inicio_mandato AS inicioMandato, fim_mandato AS fimMandato,
      arquivado_em AS arquivadoEm, destituido_em AS destituidoEm, ano, ativo
      FROM representantes WHERE turma_atividade_id = ? ORDER BY inicio_mandato, criado_em, id`,
      )
      .bind(id),
  ]);
  const mandatos = representantes.results as (Omit<
    HistoricoTurma["representantes"][number],
    "ativo"
  > & { ativo: number })[];
  return {
    turma,
    salas: salas.results as HistoricoTurma["salas"],
    representantes: mandatos.map((item) => ({ ...item, ativo: Boolean(item.ativo) })),
  };
}

// exclui um registro da entidade escolhida
export async function excluirRegistroMapa(entidade: EntidadeMapa, idRecebido: unknown) {
  // valida o identificador e abre o banco
  const id = idPositivo(idRecebido);
  const d1 = getD1();
  // exclui uma categoria sem referências
  if (entidade === "categorias") {
    const existente = await buscarCategoria(id);
    if (!existente) throw new ErroMapa("Categoria não encontrada.", 404);
    if (await contarReferenciasCategoria(existente.grupo, existente.slug)) {
      throw new ErroMapa(
        "A categoria está em uso. Troque a categoria dos registros antes de excluí-la.",
        409,
      );
    }
    await d1.prepare("DELETE FROM categorias_mapa WHERE id = ?").bind(id).run();
    // exclui um local sem ensalamentos
  } else if (entidade === "locais") {
    if (!(await buscarLocal(id))) throw new ErroMapa("Sala ou local não encontrado.", 404);
    if (await contar("ensalamentos", "local_id", id)) {
      throw new ErroMapa(
        "O local possui ensalamentos. Troque ou exclua esses vínculos antes.",
        409,
      );
    }
    // a sala pública pode ser excluída, mas a foto que ela mostrou fica guardada
    await d1.batch([
      marcarRetirados("locais_colegio", id, null),
      d1.prepare("DELETE FROM locais_colegio WHERE id = ?").bind(id),
    ]);
    // só exclui turmas que nunca foram publicadas e conserva os registros relacionados
  } else if (entidade === "turmas") {
    const turma = await buscarTurma(id);
    if (!turma) throw new ErroMapa("Turma ou atividade não encontrada.", 404);
    if (turma.jaPublicado || turma.publicado)
      throw new ErroMapa(
        "Esta turma já foi publicada. Use a opção Arquivar para preservar o histórico.",
        409,
      );
    if (!turma.ativo) throw new ErroMapa("Turmas arquivadas ficam guardadas no painel.", 409);
    const rascunho =
      "EXISTS (SELECT 1 FROM turmas_atividades WHERE id = ? AND ativo = 1 AND ja_publicado = 0 AND publicado = 0)";
    const resultado = await d1.batch([
      d1
        .prepare(
          `UPDATE representantes SET turma_atividade_id = NULL, ativo = 0, publicado = 0,
        arquivado_em = COALESCE(arquivado_em, CURRENT_TIMESTAMP), atualizado_em = CURRENT_TIMESTAMP
        WHERE turma_atividade_id = ? AND ${rascunho}`,
        )
        .bind(id, id),
      d1
        .prepare(
          `UPDATE participantes_campeonato SET turma_atividade_id = NULL WHERE turma_atividade_id = ? AND ${rascunho}`,
        )
        .bind(id, id),
      d1
        .prepare(`DELETE FROM ensalamentos WHERE turma_atividade_id = ? AND ${rascunho}`)
        .bind(id, id),
      d1
        .prepare(
          "DELETE FROM turmas_atividades WHERE id = ? AND ativo = 1 AND ja_publicado = 0 AND publicado = 0 RETURNING id",
        )
        .bind(id),
    ]);
    if (!resultado[3].results.length)
      throw new ErroMapa(
        "A turma mudou durante a exclusão. Recarregue a lista e tente novamente.",
        409,
      );
    // exclui um ensalamento
  } else {
    if (!(await buscarEnsalamento(id))) throw new ErroMapa("Ensalamento não encontrado.", 404);
    await d1.prepare("DELETE FROM ensalamentos WHERE id = ?").bind(id).run();
  }
  return { removido: true };
}

export async function importarDadosMapa(valor: unknown, fotos?: FotosReservadas) {
  // valida o arquivo e sua versão
  const raiz = objetoRecebido(valor, "Escolha um arquivo de dados válido.");
  if (raiz.versao !== undefined && numeroRecebido(raiz.versao) !== 1) {
    throw new ErroMapa("A versão da cópia de dados não é compatível.");
  }
  // limita o tamanho de cada lista recebida
  const categoriasRecebidas = listaImportacao(raiz.categorias, "categorias", 200);
  const locaisRecebidos = listaImportacao(raiz.locais, "locais", 2000);
  const turmasRecebidas = listaImportacao(raiz.turmas, "turmas", 5000);
  const ensalamentosRecebidos = listaImportacao(raiz.ensalamentos, "ensalamentos", 10000);
  if (
    !categoriasRecebidas.length &&
    !locaisRecebidos.length &&
    !turmasRecebidas.length &&
    !ensalamentosRecebidos.length
  ) {
    throw new ErroMapa("A cópia não contém registros do mapa.");
  }

  // valida todos os registros e aceita os textos que já estão guardados no portal
  const atuais = await obterDadosMapa({ todos: true });
  const salvoDe = (lista: { id: number }[]) => {
    const porId = new Map(lista.map((item) => [item.id, item]));
    return (item: Record<string, unknown>) => porId.get(Number(item.id));
  };
  const localSalvo = salvoDe(atuais.locais);
  const turmaSalva = salvoDe(atuais.turmas);
  const ensalamentoSalvo = salvoDe(atuais.ensalamentos);
  const categoriaSalva = salvoDe(atuais.categorias);
  const categorias = categoriasRecebidas.map((item) =>
    validarCategoriaMapa(item, categoriaSalva(item)),
  );
  const locais = locaisRecebidos.map((item) => ({
    id: idImportacao(item),
    dados: validarLocalMapa(item, localSalvo(item)),
  }));
  locais.forEach(({ dados }) => exigirFotoReservada(dados.imagemUrl, fotos));
  const turmas = turmasRecebidas.map((item) => ({
    id: idImportacao(item),
    dados: validarTurmaMapa(item, false, turmaSalva(item)),
  }));
  const ensalamentos = ensalamentosRecebidos.map((item) => ({
    id: idImportacao(item),
    dados: validarEnsalamentoMapa(item, ensalamentoSalvo(item)),
  }));
  // impede identificadores repetidos nas listas
  validarIdsUnicos(locais, "locais");
  validarIdsUnicos(turmas, "turmas");
  validarIdsUnicos(ensalamentos, "ensalamentos");

  // reúne as categorias atuais e as importadas
  const categoriasDisponiveis = new Set(
    atuais.categorias.map((categoria) => `${categoria.grupo}:${categoria.slug}`),
  );
  categorias.forEach((categoria) =>
    categoriasDisponiveis.add(`${categoria.grupo}:${categoria.slug}`),
  );
  // confirma as categorias usadas pelos locais
  for (const local of locais) {
    if (!categoriasDisponiveis.has(`local:${local.dados.tipo}`)) {
      throw new ErroMapa(`A categoria de local “${local.dados.tipo}” não está cadastrada.`);
    }
  }
  // confirma as categorias usadas pelas turmas
  for (const turma of turmas) {
    if (!categoriasDisponiveis.has(`atividade:${turma.dados.tipo}`)) {
      throw new ErroMapa(`A categoria de atividade “${turma.dados.tipo}” não está cadastrada.`);
    }
  }

  // confirma todos os vínculos e a ocupação das salas antes de gravar
  validarReferenciasImportacao(atuais, locais, turmas, ensalamentos);
  const d1 = getD1();
  // uma situação antiga fora de zero e um não ocupa a sala
  const semUso = await d1
    .prepare(
      "SELECT id, ativo FROM ensalamentos WHERE ativo NOT IN (0, 1) OR publicado NOT IN (0, 1)",
    )
    .all<{ id: number; ativo: number }>();
  conferirSalasImportadas(
    atuais,
    turmas,
    ensalamentos,
    new Set(semUso.results.map((item) => item.id)),
  );

  const comandos: D1PreparedStatement[] = [];
  // cada comando recebe uma parte da lista e todos seguem no mesmo lote
  const gravar = (linhas: unknown[][], ...criar: ((parte: string) => D1PreparedStatement)[]) => {
    const partes = partesEmJson(linhas);
    for (const comando of criar) comandos.push(...partes.map(comando));
  };
  const executar = (sql: string) => (parte: string) => d1.prepare(sql).bind(parte);

  gravar(
    categorias.map((dados) => [
      dados.grupo,
      dados.slug,
      dados.nome,
      numeroBooleano(dados.ativo),
      dados.ordem,
    ]),
    executar(`INSERT INTO categorias_mapa (grupo, slug, nome, ativo, ordem)
    SELECT ${colunasDoJson(5)} FROM json_each(?) WHERE true
    ON CONFLICT (grupo, slug) DO UPDATE SET
      nome = excluded.nome, ativo = excluded.ativo, ordem = excluded.ordem,
      atualizado_em = CURRENT_TIMESTAMP`),
  );
  // a foto retirada é lida antes de a sala mudar
  gravar(
    locais.map(({ id, dados }) => [id, fotoVisivel(dados)]),
    (parte) => marcarRetiradosDaLista("locais_colegio", parte),
  );
  gravar(
    locais.map(({ id, dados }) => [id, ...valoresLocal(dados)]),
    executar(sqlImportarLocal),
  );
  // libera as salas do arquivo para a ordem dos registros não criar um conflito passageiro
  // a marca fica abaixo de toda situação guardada para não se confundir com uma antiga
  const liberada =
    semUso.results.reduce((menor, item) => Math.min(menor, Number(item.ativo) || 0), -1) - 1;
  gravar(
    ensalamentos.map(({ id }) => [id]),
    executar(`UPDATE ensalamentos SET ativo = ${liberada}
      WHERE ativo = 1 AND id IN (SELECT json_extract(value, '$[0]') FROM json_each(?))`),
  );
  gravar(
    turmas.map(({ id, dados }) => [id, dados.ano, numeroBooleano(dados.ativo)]),
    executar(`UPDATE ensalamentos SET ativo = ${liberada} WHERE ativo = 1 AND ${daTurmaImportada}`),
    // compara com a turma ainda salva para saber se a cópia muda o ano ou reabre
    ...["ensalamentos", "representantes"].map((tabela) =>
      executar(`UPDATE ${tabela} SET visivel_no_historico = 0 WHERE turma_atividade_id IN (
        SELECT t.id FROM json_each(?) j JOIN turmas_atividades t ON t.id = json_extract(j.value, '$[0]')
        WHERE t.ano <> json_extract(j.value, '$[1]') OR (t.ativo = 0 AND json_extract(j.value, '$[2]') = 1))`),
    ),
  );
  gravar(
    turmas.map(({ id, dados }) => [id, ...valoresTurma(dados)]),
    executar(sqlImportarTurma),
  );
  // o vínculo em uso acompanha a turma mesmo quando não veio no arquivo
  gravar(
    turmas.map(({ id }) => [id]),
    executar(`UPDATE ensalamentos SET (turno, tipo) =
        (SELECT t.turno, t.tipo FROM turmas_atividades t WHERE t.id = turma_atividade_id),
        atualizado_em = CURRENT_TIMESTAMP
      WHERE ativo = ${liberada} AND ${daTurmaImportada}`),
  );
  gravar(
    ensalamentos.map(({ id, dados }) => [id, ...valoresEnsalamento(dados)]),
    executar(sqlImportarEnsalamento),
  );
  // o turno vazio é recusado pelo banco e desfaz o lote quando a turma mudou depois da leitura
  gravar(
    ensalamentos.map(({ id }) => [id]),
    executar(`UPDATE ensalamentos SET turno = NULL
      WHERE id IN (SELECT json_extract(value, '$[0]') FROM json_each(?)) AND EXISTS (
        SELECT 1 FROM turmas_atividades t WHERE t.id = ensalamentos.turma_atividade_id
          AND (t.turno <> ensalamentos.turno OR t.tipo <> ensalamentos.tipo))`),
  );
  // devolve as outras salas e o banco confere a ocupação de cada uma
  if (turmas.length)
    comandos.push(d1.prepare(`UPDATE ensalamentos SET ativo = 1 WHERE ativo = ${liberada}`));
  try {
    await d1.batch(comandos);
  } catch (erro) {
    if (erro instanceof Error && /NOT NULL constraint failed: ensalamentos\.turno/i.test(erro.message))
      throw new Error("sala_ocupada", { cause: erro });
    throw erro;
  }
  // informa as quantidades importadas
  return {
    importados: {
      categorias: categorias.length,
      locais: locais.length,
      turmas: turmas.length,
      ensalamentos: ensalamentos.length,
    },
  };
}

// filtra os dados já carregados do mapa
function filtrarDados(dados: DadosMapa, opcoes: OpcoesListagem) {
  // normaliza os filtros recebidos
  const busca = normalizarTextoBusca(opcoes.busca).slice(0, 100);
  const buscaSala = normalizarNumeroSala(opcoes.busca).slice(0, 100);
  const turno = normalizarTurno(opcoes.turno);
  const tipo = normalizarSlug(opcoes.tipo);
  if (!busca && !turno && !tipo) return dados;

  // encontra as turmas que combinam diretamente
  const turmasDiretas = new Set(
    dados.turmas
      .filter(
        (turma) =>
          (!turno || turma.turno === turno) &&
          (!tipo || turma.tipo === tipo) &&
          (!busca ||
            normalizarTextoBusca(
              [
                turma.nome,
                turma.aliases,
                turma.curso,
                turma.serie,
                turma.turma,
                turma.descricao,
              ].join(" "),
            ).includes(busca)),
      )
      .map((turma) => turma.id),
  );
  // encontra os locais que combinam diretamente
  const locaisDiretos = new Set(
    dados.locais
      .filter(
        (local) =>
          !busca ||
          normalizarTextoBusca(
            [
              local.nome,
              local.nomeAlternativo,
              local.tipo,
              local.ala,
              local.andar,
              local.bloco,
              local.setor,
              local.corredor,
              local.referencia,
              local.descricao,
            ].join(" "),
          ).includes(busca) ||
          (buscaSala && normalizarNumeroSala(local.numero).includes(buscaSala)),
      )
      .map((local) => local.id),
  );

  // mantém os ensalamentos ligados aos resultados
  const ensalamentos = dados.ensalamentos.filter(
    (item) =>
      (!turno || item.turno === turno) &&
      (!tipo || item.tipo === tipo) &&
      (!busca ||
        turmasDiretas.has(item.turmaAtividadeId) ||
        (item.localId !== null && locaisDiretos.has(item.localId))),
  );
  // reúne os identificadores ligados aos ensalamentos
  const idsTurmas = new Set(turmasDiretas);
  const idsLocais = new Set<number>(turno || tipo ? [] : locaisDiretos);
  ensalamentos.forEach((item) => {
    idsTurmas.add(item.turmaAtividadeId);
    if (item.localId !== null) idsLocais.add(item.localId);
  });
  // devolve somente os registros relacionados
  return {
    categorias: dados.categorias,
    turmas: dados.turmas.filter((item) => idsTurmas.has(item.id)),
    locais: dados.locais.filter((item) => idsLocais.has(item.id)),
    ensalamentos,
  };
}

// confirma a turma o turno o tipo e o local do ensalamento
async function validarReferenciasEnsalamento(dados: EnsalamentoMapaValidado) {
  // exige uma turma existente
  const turma = await buscarTurma(dados.turmaAtividadeId);
  if (!turma) throw new ErroMapa("A turma ou atividade selecionada não existe.", 404);
  // mantém turno e tipo iguais aos da turma
  if (turma.turno !== dados.turno || turma.tipo !== dados.tipo) {
    throw new ErroMapa(
      "O turno e o tipo do ensalamento devem ser iguais aos da turma ou atividade.",
    );
  }
  // exige um local existente quando ele foi informado
  if (dados.localId !== null && !(await buscarLocal(dados.localId))) {
    throw new ErroMapa("A sala ou local selecionado não existe.", 404);
  }
}

// exige uma categoria cadastrada
async function exigirCategoria(grupo: "atividade" | "local", slug: string) {
  const categoria = await getD1()
    .prepare("SELECT id FROM categorias_mapa WHERE grupo = ? AND slug = ?")
    .bind(grupo, slug)
    .first<{ id: number }>();
  if (!categoria) throw new ErroMapa("A categoria selecionada não está cadastrada.");
}

// busca uma categoria pelo identificador
async function buscarCategoria(id: number) {
  const linha = await getD1()
    .prepare("SELECT * FROM categorias_mapa WHERE id = ?")
    .bind(id)
    .first<LinhaCategoria>();
  return linha ? formatarCategoria(linha) : null;
}

// busca um local pelo identificador
async function buscarLocal(id: number) {
  const linha = await getD1()
    .prepare("SELECT * FROM locais_colegio WHERE id = ?")
    .bind(id)
    .first<LinhaLocal>();
  return linha ? formatarLocal(linha) : null;
}

// busca uma turma pelo identificador
async function buscarTurma(id: number) {
  const linha = await getD1()
    .prepare("SELECT * FROM turmas_atividades WHERE id = ?")
    .bind(id)
    .first<LinhaTurma>();
  return linha ? formatarTurma(linha) : null;
}

// busca um ensalamento pelo identificador
async function buscarEnsalamento(id: number) {
  const linha = await getD1()
    .prepare("SELECT * FROM ensalamentos WHERE id = ?")
    .bind(id)
    .first<LinhaEnsalamento>();
  return linha ? formatarEnsalamento(linha) : null;
}

// conta os vínculos de um local ou turma
async function contar(
  tabela: "ensalamentos",
  coluna: "local_id" | "turma_atividade_id",
  id: number,
) {
  // usa somente tabela e colunas permitidas pelo tipo
  const linha = await getD1()
    .prepare(`SELECT COUNT(*) AS total FROM ${tabela} WHERE ${coluna} = ?`)
    .bind(id)
    .first<{ total: number }>();
  return Number(linha?.total ?? 0);
}

// conta os registros que usam uma categoria
async function contarReferenciasCategoria(grupo: "atividade" | "local", slug: string) {
  // escolhe a tabela pelo grupo da categoria
  const tabela = grupo === "local" ? "locais_colegio" : "turmas_atividades";
  const linha = await getD1()
    .prepare(`SELECT COUNT(*) AS total FROM ${tabela} WHERE tipo = ?`)
    .bind(slug)
    .first<{ total: number }>();
  return Number(linha?.total ?? 0);
}

// transforma uma linha do banco em categoria
function formatarCategoria(linha: LinhaCategoria): CategoriaMapa {
  return {
    id: linha.id,
    grupo: linha.grupo,
    slug: linha.slug,
    nome: linha.nome,
    ativo: Boolean(linha.ativo),
    ordem: linha.ordem,
    criadoEm: linha.criado_em,
    atualizadoEm: linha.atualizado_em,
  };
}

// transforma uma linha do banco em local
function formatarLocal(linha: LinhaLocal): LocalMapa {
  return {
    id: linha.id,
    nome: linha.nome,
    numero: linha.numero,
    nomeAlternativo: linha.nome_alternativo,
    tipo: linha.tipo,
    ala: linha.ala,
    andar: linha.andar,
    bloco: linha.bloco,
    setor: linha.setor,
    corredor: linha.corredor,
    referencia: linha.referencia,
    descricao: linha.descricao,
    instrucoes: linha.instrucoes,
    observacoes: linha.observacoes,
    acessibilidade: linha.acessibilidade,
    horario: linha.horario,
    imagemUrl: linha.imagem_url,
    ordem: linha.ordem,
    ativo: Boolean(linha.ativo),
    publicado: Boolean(linha.publicado),
    criadoEm: linha.criado_em,
    atualizadoEm: linha.atualizado_em,
  };
}

// transforma uma linha do banco em turma
function formatarTurma(linha: LinhaTurma): TurmaAtividadeMapa {
  return {
    id: linha.id,
    ano: linha.ano,
    jaPublicado: Boolean(linha.ja_publicado),
    visivelNoHistorico: Boolean(linha.visivel_no_historico),
    nivelEnsino: linha.nivel_ensino || "medio",
    nome: linha.nome,
    nomeNormalizado: linha.nome_normalizado,
    aliases: linha.aliases,
    turno: linha.turno,
    turnoParcial: Boolean(linha.horario_inicial && linha.horario_final),
    horarioInicial: linha.horario_inicial,
    horarioFinal: linha.horario_final,
    diasSemana: linha.horario_inicial ? diasDaMascara(linha.dias_semana) : [],
    tipo: linha.tipo,
    curso: linha.curso,
    serie: linha.serie,
    turma: linha.turma,
    descricao: linha.descricao,
    observacoes: linha.observacoes,
    inicioValidade: linha.inicio_validade,
    fimValidade: linha.fim_validade,
    ordem: linha.ordem,
    ativo: Boolean(linha.ativo),
    publicado: Boolean(linha.publicado),
    criadoEm: linha.criado_em,
    atualizadoEm: linha.atualizado_em,
  };
}

// transforma uma linha do banco em ensalamento
function formatarEnsalamento(linha: LinhaEnsalamento): EnsalamentoMapa {
  return {
    id: linha.id,
    turmaAtividadeId: linha.turma_atividade_id,
    localId: linha.local_id,
    turno: linha.turno,
    tipo: linha.tipo,
    observacoes: linha.observacoes,
    inicioValidade: linha.inicio_validade,
    fimValidade: linha.fim_validade,
    ordem: linha.ordem,
    ativo: Boolean(linha.ativo),
    publicado: Boolean(linha.publicado),
    criadoEm: linha.criado_em,
    atualizadoEm: linha.atualizado_em,
  };
}

// coloca os valores do local na ordem da consulta
function valoresLocal(dados: LocalMapaValidado) {
  return [
    dados.nome,
    dados.nomeNormalizado,
    dados.numero,
    dados.numeroNormalizado,
    dados.nomeAlternativo,
    dados.nomeAlternativoNormalizado,
    dados.tipo,
    dados.ala,
    dados.andar,
    dados.bloco,
    dados.setor,
    dados.corredor,
    dados.referencia,
    dados.descricao,
    dados.instrucoes,
    dados.observacoes,
    dados.acessibilidade,
    dados.horario,
    dados.imagemUrl,
    dados.ordem,
    numeroBooleano(dados.ativo),
    numeroBooleano(dados.publicado),
  ];
}

// coloca os valores da turma na ordem da consulta
function valoresTurma(dados: TurmaMapaValidada) {
  return [
    dados.ano,
    dados.nivelEnsino,
    dados.nome,
    dados.nomeNormalizado,
    dados.aliases,
    dados.aliasesNormalizados,
    dados.turno,
    dados.horarioInicial,
    dados.horarioFinal,
    mascaraDiasDeAula(dados.diasSemana) || semanaInteira,
    dados.tipo,
    dados.curso,
    dados.serie,
    dados.turma,
    dados.descricao,
    dados.observacoes,
    dados.inicioValidade,
    dados.fimValidade,
    dados.ordem,
    numeroBooleano(dados.ativo),
    numeroBooleano(dados.publicado),
  ];
}

// coloca os valores do ensalamento na ordem da consulta
function valoresEnsalamento(dados: EnsalamentoMapaValidado) {
  return [
    dados.turmaAtividadeId,
    dados.localId,
    dados.turno,
    dados.tipo,
    dados.observacoes,
    dados.inicioValidade,
    dados.fimValidade,
    dados.ordem,
    numeroBooleano(dados.ativo),
    numeroBooleano(dados.publicado),
  ];
}

// define as colunas e consultas usadas pelos locais
const colunasLocal = `nome, nome_normalizado, numero, numero_normalizado,
  nome_alternativo, nome_alternativo_normalizado, tipo, ala, andar, bloco, setor,
  corredor, referencia, descricao, instrucoes, observacoes, acessibilidade, horario,
  imagem_url, ordem, ativo, publicado`;
// cria um marcador para cada valor do local
const placeholdersLocal = Array.from({ length: 22 }, () => "?").join(", ");
// atualiza todos os campos editáveis do local
const sqlAtualizarLocal = `UPDATE locais_colegio SET
  nome = ?, nome_normalizado = ?, numero = ?, numero_normalizado = ?,
  nome_alternativo = ?, nome_alternativo_normalizado = ?, tipo = ?, ala = ?, andar = ?,
  bloco = ?, setor = ?, corredor = ?, referencia = ?, descricao = ?, instrucoes = ?,
  observacoes = ?, acessibilidade = ?, horario = ?, imagem_url = ?, ordem = ?, ativo = ?,
  publicado = ?, atualizado_em = CURRENT_TIMESTAMP`;

// define as colunas e consultas usadas pelas turmas
const colunasTurma = `ano, nivel_ensino, nome, nome_normalizado, aliases, aliases_normalizados, turno, horario_inicial, horario_final, dias_semana, tipo,
  curso, serie, turma, descricao, observacoes, inicio_validade, fim_validade, ordem, ativo, publicado`;
// cria um marcador para cada valor da turma
const placeholdersTurma = Array.from({ length: 21 }, () => "?").join(", ");
// atualiza todos os campos editáveis da turma
const sqlAtualizarTurma = `UPDATE turmas_atividades SET
  ano = ?, nivel_ensino = ?, nome = ?, nome_normalizado = ?, aliases = ?, aliases_normalizados = ?, turno = ?, horario_inicial = ?, horario_final = ?, dias_semana = ?, tipo = ?,
  curso = ?, serie = ?, turma = ?, descricao = ?, observacoes = ?, inicio_validade = ?,
  fim_validade = ?, ordem = ?, ativo = ?, publicado = ?, atualizado_em = CURRENT_TIMESTAMP`;

// define as colunas e consultas usadas pelos ensalamentos
const colunasEnsalamento = `turma_atividade_id, local_id, turno, tipo, observacoes,
  inicio_validade, fim_validade, ordem, ativo, publicado`;
// cria um marcador para cada valor do ensalamento
const placeholdersEnsalamento = Array.from({ length: 10 }, () => "?").join(", ");
const sqlInserirEnsalamento = `INSERT INTO ensalamentos (${colunasEnsalamento}) VALUES (${placeholdersEnsalamento})`;
// atualiza todos os campos editáveis do ensalamento
const sqlAtualizarEnsalamento = `UPDATE ensalamentos SET
  turma_atividade_id = ?, local_id = ?, turno = ?, tipo = ?, observacoes = ?,
  inicio_validade = ?, fim_validade = ?, ordem = ?, ativo = ?, publicado = ?,
  visivel_no_historico = 0, atualizado_em = CURRENT_TIMESTAMP`;

// lê cada campo da linha recebida em json na mesma ordem das colunas
function colunasDoJson(total: number) {
  return Array.from({ length: total }, (_, indice) => `json_extract(value, '$[${indice}]')`).join(", ");
}
const daTurmaImportada =
  "turma_atividade_id IN (SELECT json_extract(value, '$[0]') FROM json_each(?))";

// insere ou atualiza um local
const sqlImportarLocal = `INSERT INTO locais_colegio (id, ${colunasLocal})
    SELECT ${colunasDoJson(23)} FROM json_each(?) WHERE true
    ON CONFLICT (id) DO UPDATE SET
      nome = excluded.nome, nome_normalizado = excluded.nome_normalizado,
      numero = excluded.numero, numero_normalizado = excluded.numero_normalizado,
      nome_alternativo = excluded.nome_alternativo,
      nome_alternativo_normalizado = excluded.nome_alternativo_normalizado,
      tipo = excluded.tipo, ala = excluded.ala, andar = excluded.andar, bloco = excluded.bloco,
      setor = excluded.setor, corredor = excluded.corredor, referencia = excluded.referencia,
      descricao = excluded.descricao, instrucoes = excluded.instrucoes,
      observacoes = excluded.observacoes, acessibilidade = excluded.acessibilidade,
      horario = excluded.horario, imagem_url = excluded.imagem_url, ordem = excluded.ordem,
      ativo = excluded.ativo, publicado = excluded.publicado, atualizado_em = CURRENT_TIMESTAMP`;

// insere ou atualiza uma turma
const sqlImportarTurma = `INSERT INTO turmas_atividades (id, ${colunasTurma})
    SELECT ${colunasDoJson(22)} FROM json_each(?) WHERE true
    ON CONFLICT (id) DO UPDATE SET
      ano = excluded.ano, nome = excluded.nome, nome_normalizado = excluded.nome_normalizado,
      aliases = excluded.aliases, aliases_normalizados = excluded.aliases_normalizados,
      turno = excluded.turno, horario_inicial = excluded.horario_inicial, horario_final = excluded.horario_final, dias_semana = excluded.dias_semana, tipo = excluded.tipo, curso = excluded.curso,
      serie = excluded.serie, turma = excluded.turma, descricao = excluded.descricao,
      observacoes = excluded.observacoes, inicio_validade = excluded.inicio_validade,
      fim_validade = excluded.fim_validade, ordem = excluded.ordem, ativo = excluded.ativo,
      visivel_no_historico = CASE WHEN excluded.ativo = 1 OR excluded.ano <> turmas_atividades.ano
        THEN 0 ELSE turmas_atividades.visivel_no_historico END,
      publicado = excluded.publicado, atualizado_em = CURRENT_TIMESTAMP`;

// insere ou atualiza um ensalamento
const sqlImportarEnsalamento = `INSERT INTO ensalamentos (id, ${colunasEnsalamento})
    SELECT ${colunasDoJson(11)} FROM json_each(?) WHERE true
    ON CONFLICT (id) DO UPDATE SET
      turma_atividade_id = excluded.turma_atividade_id, local_id = excluded.local_id,
      turno = excluded.turno, tipo = excluded.tipo, observacoes = excluded.observacoes,
      inicio_validade = excluded.inicio_validade, fim_validade = excluded.fim_validade,
      ordem = excluded.ordem, ativo = excluded.ativo, publicado = excluded.publicado,
      visivel_no_historico = CASE
        WHEN excluded.ativo = 1 OR excluded.turma_atividade_id <> ensalamentos.turma_atividade_id
          OR excluded.local_id IS NOT ensalamentos.local_id
          OR excluded.turno <> ensalamentos.turno OR excluded.tipo <> ensalamentos.tipo
        THEN 0 ELSE ensalamentos.visivel_no_historico END,
      atualizado_em = CURRENT_TIMESTAMP`;

// transforma verdadeiro ou falso em número do banco
function numeroBooleano(valor: boolean) {
  return valor ? 1 : 0;
}

// transforma conflito de chave única em erro simples
function converterErroUnico(erro: unknown, mensagem: string): never {
  if (erro instanceof Error && /unique constraint/i.test(erro.message))
    throw new ErroMapa(mensagem, 409);
  throw erro;
}

// valida uma lista recebida na importação
function listaImportacao(valor: unknown, nome: string, limite: number) {
  if (valor === undefined) return [];
  if (!Array.isArray(valor)) throw new ErroMapa(`A lista de ${nome} é inválida.`);
  if (valor.length > limite) throw new ErroMapa(`A lista de ${nome} excede o limite permitido.`);
  return valor.map((item) => objetoRecebido(item, `Há um registro inválido na lista de ${nome}.`));
}

// lê e valida o identificador de uma cópia
function idImportacao(item: Record<string, unknown>) {
  return idPositivo(item.id, "identificador da cópia");
}

// impede identificadores repetidos na mesma lista
function validarIdsUnicos(itens: Array<{ id: number }>, nome: string) {
  const ids = new Set<number>();
  // registra cada identificador apenas uma vez
  for (const item of itens) {
    if (ids.has(item.id))
      throw new ErroMapa(`A cópia contém ${nome} com identificadores repetidos.`);
    ids.add(item.id);
  }
}

// valida os vínculos recebidos na importação
function validarReferenciasImportacao(
  atuais: DadosMapa,
  locais: Array<{ id: number }>,
  turmas: Array<{ id: number; dados: TurmaMapaValidada }>,
  ensalamentos: Array<{ id: number; dados: EnsalamentoMapaValidado }>,
) {
  // junta os registros salvos com os da própria cópia
  const idsLocais = new Set([...atuais.locais, ...locais].map((item) => item.id));
  const turmasFinais = new Map<number, { turno: string; tipo: string }>([
    ...atuais.turmas.map((item) => [item.id, item] as const),
    ...turmas.map((item) => [item.id, item.dados] as const),
  ]);
  for (const { dados } of ensalamentos) {
    const turma = turmasFinais.get(dados.turmaAtividadeId);
    // confirma turma turno e tipo
    if (!turma) throw new ErroMapa("A cópia contém ensalamento sem turma correspondente.");
    if (turma.turno !== dados.turno || turma.tipo !== dados.tipo) {
      throw new ErroMapa("A cópia contém ensalamento com turno ou tipo diferente da turma.");
    }
    if (dados.localId !== null && !idsLocais.has(dados.localId))
      throw new ErroMapa("A cópia contém ensalamento sem local correspondente.");
  }
}

// o banco compara cada ocupação com as outras da mesma sala e turno e o lote tem 30 segundos
// é uma folga de tempo, por isso duas importações juntas podem passar um pouco dele
const LIMITE_OCUPACOES_SALA = 500;

// confere a ocupação como ela ficaria depois da importação
function conferirSalasImportadas(
  atuais: DadosMapa,
  turmas: Array<{ id: number; dados: TurmaMapaValidada }>,
  ensalamentos: Array<{ id: number; dados: EnsalamentoMapaValidado }>,
  semUso: Set<number>,
) {
  const importadas = new Map(turmas.map((item) => [item.id, item.dados]));
  const horarios = new Map(
    [...atuais.turmas.map((item) => [item.id, item] as const), ...importadas].map(([id, turma]) => [
      id,
      {
        horarioInicial: turma.horarioInicial,
        horarioFinal: turma.horarioFinal,
        dias: mascaraDiasDeAula(turma.diasSemana) || semanaInteira,
      },
    ]),
  );
  const recebidos = new Set(ensalamentos.map((item) => item.id));
  const salas = new Map<string, Parameters<typeof temConflitoNaSala>[0]>();
  const ocupar = (dados: EnsalamentoMapaValidado, turno: string, mudou: boolean) => {
    const horario = horarios.get(dados.turmaAtividadeId);
    if (!dados.ativo || !dados.publicado || dados.localId === null || !horario) return;
    const { inicioValidade, fimValidade } = dados;
    const chave = `${dados.localId}:${turno}`;
    const ocupacoes = salas.get(chave) ?? [];
    ocupacoes.push(periodoDaSala({ inicioValidade, fimValidade, ...horario, mudou }));
    salas.set(chave, ocupacoes);
  };
  const antes = new Map<string, number>();
  for (const item of atuais.ensalamentos) {
    if (semUso.has(item.id)) continue;
    if (item.ativo && item.publicado) {
      const chave = `${item.localId}:${item.turno}`;
      antes.set(chave, (antes.get(chave) ?? 0) + 1);
    }
    if (recebidos.has(item.id)) continue;
    const turma = importadas.get(item.turmaAtividadeId);
    ocupar(item, turma?.turno ?? item.turno, Boolean(turma));
  }
  for (const { dados } of ensalamentos) ocupar(dados, dados.turno, true);
  for (const ocupacoes of salas.values())
    if (temConflitoNaSala(ocupacoes)) throw new Error("sala_ocupada");
  // a sala que já passou do limite continua editável enquanto o total não aumenta
  for (const [chave, ocupacoes] of salas)
    if (ocupacoes.length > Math.max(LIMITE_OCUPACOES_SALA, antes.get(chave) ?? 0))
      throw new ErroMapa(
        `A cópia deixaria mais de ${LIMITE_OCUPACOES_SALA} ocupações na mesma sala e no mesmo turno. Nada foi alterado. Retire do arquivo as que não estão mais em uso e tente de novo.`,
      );
}

// separa a lista em textos abaixo do limite de dois milhões de bytes por valor do banco
function partesEmJson(linhas: unknown[][]) {
  const limite = 1_000_000;
  const partes: string[] = [];
  const codificador = new TextEncoder();
  let atual: string[] = [];
  let tamanho = 0;
  for (const linha of linhas) {
    // uma metade solta de emoji viraria um texto inválido no banco
    const texto = JSON.stringify(linha, (_, valor) =>
      typeof valor === "string" ? valor.replace(/\p{Surrogate}/gu, "\ufffd") : valor,
    );
    const bytes = codificador.encode(texto).length + 1;
    if (atual.length && tamanho + bytes > limite) {
      partes.push(`[${atual.join(",")}]`);
      atual = [];
      tamanho = 0;
    }
    atual.push(texto);
    tamanho += bytes;
  }
  if (atual.length) partes.push(`[${atual.join(",")}]`);
  return partes;
}
