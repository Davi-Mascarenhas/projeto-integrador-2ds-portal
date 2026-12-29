import { dadosIniciais, canaisIniciais, documentosIniciais } from "../app/conteudo/dados-iniciais";
import type { TipoConteudo } from "../app/conteudo/tipos";
import { getD1 } from ".";
import { obterAmbiente } from "../worker/ambiente";
import { anoDoPortal, dataDoPortal } from "../app/conteudo/periodos";
import {
  categoriasMapaIniciais,
  CHAVE_CARGA_MAPA_2026,
  ensalamentosMapa2026,
  locaisMapa2026,
  turmasMapa2026,
} from "./dados-mapa-2026";
import { comandosCadastrosUnicos, comandosEstruturaEventos } from "./estrutura-eventos";
import { comandosHistoricoSalas, comandosProtecaoSalas } from "./estrutura-salas";
import { comandosRegrasBanco } from "./estrutura-regras";
import { comandosEstruturaAcessos, garantirColunasLogin } from "./estrutura-acessos";
import { comandosEstruturaHistorico, prepararHistorico } from "./estrutura-historico";
// prepara os serviços e os calendários enviados para 2026
import { comandosEstruturaServicos } from "./estrutura-servicos";
import { calendarioInicial2026 } from "../app/servicos/calendarios-2026";
import {
  prepararAnosEscolares,
  prepararDetalhesEscolares,
  prepararConsultaAnual,
  arquivarCiclosEscolares,
} from "./ciclos-anuais";
import { prepararHistoricoPublicacao } from "./estrutura-publicacao";

// cada banco prepara as próprias tabelas uma vez
const inicializacoes = new WeakMap<BancoD1, { dia: string; pronta: Promise<void> }>();

export function garantirBanco() {
  const banco = getD1();
  const anterior = inicializacoes.get(banco);
  const agora = new Date();
  const dia = dataDoPortal(agora);
  if (anterior?.dia === dia) return anterior.pronta;

  // o primeiro acesso do dia confere os mandatos e a virada do ano no paraná
  const pronta = (anterior?.pronta ?? prepararBanco())
    .then(() => arquivarCiclosEscolares(anoDoPortal(agora), banco, dia))
    .catch((erro) => {
      // permite uma nova tentativa se o banco estiver indisponível
      inicializacoes.delete(banco);
      throw erro;
    });
  inicializacoes.set(banco, { dia, pronta });
  return pronta;
}

// informe aqui o arquivo de cada nova migração
export const ultimaMigracao: string = "0031_regras_do_banco.sql";
// mude o final quando só a carga inicial precisar rodar de novo
const versaoPreparada = `portal-${ultimaMigracao.slice(0, 4)}-v1`;

// avisa que o banco da hospedagem ainda espera uma migração
export class BancoDesatualizado extends Error {
  constructor() {
    super(`O banco ainda não recebeu a migração ${ultimaMigracao}.`);
    this.name = "BancoDesatualizado";
  }
}

// só guarda a resposta positiva para o portal abrir logo depois da migração
const migrados = new WeakSet<BancoD1>();

// na hospedagem as tabelas vêm só das migrações
export async function conferirMigracoes() {
  if (obterAmbiente().AMBIENTE !== "producao") return;
  const d1 = getD1();
  if (migrados.has(d1)) return;
  let aplicada = null;
  try {
    aplicada = await d1
      .prepare("SELECT name FROM d1_migrations WHERE name = ?")
      .bind(ultimaMigracao)
      .first();
  } catch (erro) {
    // um banco vazio ainda não tem o registro das migrações
    if (!(erro instanceof Error) || !/no such table: d1_migrations/i.test(erro.message)) throw erro;
  }
  if (!aplicada) throw new BancoDesatualizado();
  migrados.add(d1);
}

// evita refazer a carga a cada nova instância na hospedagem
async function prepararBanco() {
  const d1 = getD1();
  if (obterAmbiente().AMBIENTE !== "producao") {
    await prepararEstrutura(d1);
    await carregarConteudos(d1);
    return;
  }

  await conferirMigracoes();
  const pronta = await d1
    .prepare("SELECT chave FROM cargas_iniciais WHERE chave = ?")
    .bind(versaoPreparada)
    .first();
  if (pronta) return;
  // só marca a versão depois de concluir todos os passos
  await carregarConteudos(d1);
  await d1
    .prepare("INSERT OR IGNORE INTO cargas_iniciais (chave) VALUES (?)")
    .bind(versaoPreparada)
    .run();
}

// cria e atualiza as tabelas do banco local
async function prepararEstrutura(d1: BancoD1) {
  await d1.batch(comandosEstruturaServicos.map((comando) => d1.prepare(comando)));

  // cria todas as tabelas e índices que ainda não existem
  await d1.batch([
    d1.prepare(`CREATE TABLE IF NOT EXISTS documentos_oficiais (
      chave TEXT PRIMARY KEY NOT NULL, titulo TEXT NOT NULL, arquivo_url TEXT NOT NULL,
      versao TEXT NOT NULL DEFAULT '', atualizado_em TEXT NOT NULL DEFAULT ''
    )`),
    d1.prepare(`CREATE TABLE IF NOT EXISTS versoes_documentos_oficiais (
      id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
      chave TEXT NOT NULL REFERENCES documentos_oficiais(chave),
      versao TEXT NOT NULL, arquivo_url TEXT NOT NULL,
      arquivado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare(`CREATE TABLE IF NOT EXISTS limites_navegador (
      navegador TEXT NOT NULL,
      acao TEXT NOT NULL,
      tentativas INTEGER NOT NULL DEFAULT 0,
      expira_em INTEGER NOT NULL,
      bloqueado_ate INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (navegador, acao)
    )`),
    d1.prepare(`CREATE TABLE IF NOT EXISTS conteudos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tipo TEXT NOT NULL,
      titulo TEXT NOT NULL,
      dados_json TEXT NOT NULL,
      publicado INTEGER NOT NULL DEFAULT 1,
      ordem INTEGER NOT NULL DEFAULT 0,
      criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      atualizado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare("CREATE INDEX IF NOT EXISTS conteudos_tipo_idx ON conteudos (tipo)"),
    d1.prepare("CREATE INDEX IF NOT EXISTS conteudos_publicado_idx ON conteudos (publicado)"),
    d1.prepare(
      "CREATE INDEX IF NOT EXISTS conteudos_tipo_publicado_idx ON conteudos (tipo, publicado)",
    ),
    d1.prepare(`CREATE TABLE IF NOT EXISTS mensagens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nome TEXT NOT NULL,
      turma TEXT NOT NULL,
      assunto TEXT NOT NULL,
      titulo TEXT NOT NULL,
      mensagem TEXT NOT NULL,
      tipo_contato TEXT,
      contato TEXT,
      anonimo INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'nova',
      chave_envio TEXT,
      ano_protocolo INTEGER,
      criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare("CREATE INDEX IF NOT EXISTS mensagens_status_idx ON mensagens (status)"),
    d1.prepare(
      "CREATE INDEX IF NOT EXISTS mensagens_status_criado_em_idx ON mensagens (status, criado_em)",
    ),
    d1.prepare(`CREATE TABLE IF NOT EXISTS categorias_mapa (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      grupo TEXT NOT NULL,
      slug TEXT NOT NULL,
      nome TEXT NOT NULL,
      ativo INTEGER NOT NULL DEFAULT 1,
      ordem INTEGER NOT NULL DEFAULT 0,
      criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      atualizado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare(
      "CREATE UNIQUE INDEX IF NOT EXISTS categorias_mapa_grupo_slug_uq ON categorias_mapa (grupo, slug)",
    ),
    d1.prepare(
      "CREATE INDEX IF NOT EXISTS categorias_mapa_grupo_ativo_idx ON categorias_mapa (grupo, ativo)",
    ),
    d1.prepare(`CREATE TABLE IF NOT EXISTS locais_colegio (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chave_importacao TEXT,
      nome TEXT NOT NULL DEFAULT '',
      nome_normalizado TEXT NOT NULL DEFAULT '',
      numero TEXT NOT NULL DEFAULT '',
      numero_normalizado TEXT NOT NULL DEFAULT '',
      nome_alternativo TEXT NOT NULL DEFAULT '',
      nome_alternativo_normalizado TEXT NOT NULL DEFAULT '',
      tipo TEXT NOT NULL DEFAULT 'outro',
      ala TEXT NOT NULL DEFAULT '',
      andar TEXT NOT NULL DEFAULT '',
      bloco TEXT NOT NULL DEFAULT '',
      setor TEXT NOT NULL DEFAULT '',
      corredor TEXT NOT NULL DEFAULT '',
      referencia TEXT NOT NULL DEFAULT '',
      descricao TEXT NOT NULL DEFAULT '',
      instrucoes TEXT NOT NULL DEFAULT '',
      observacoes TEXT NOT NULL DEFAULT '',
      acessibilidade TEXT NOT NULL DEFAULT '',
      horario TEXT NOT NULL DEFAULT '',
      imagem_url TEXT NOT NULL DEFAULT '',
      ordem INTEGER NOT NULL DEFAULT 0,
      ativo INTEGER NOT NULL DEFAULT 1,
      publicado INTEGER NOT NULL DEFAULT 1,
      criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      atualizado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare(
      "CREATE UNIQUE INDEX IF NOT EXISTS locais_colegio_chave_importacao_uq ON locais_colegio (chave_importacao)",
    ),
    d1.prepare(
      "CREATE INDEX IF NOT EXISTS locais_colegio_nome_idx ON locais_colegio (nome_normalizado)",
    ),
    d1.prepare(
      "CREATE INDEX IF NOT EXISTS locais_colegio_numero_idx ON locais_colegio (numero_normalizado)",
    ),
    d1.prepare(
      "CREATE INDEX IF NOT EXISTS locais_colegio_publicacao_idx ON locais_colegio (publicado, ativo)",
    ),
    d1.prepare(`CREATE TABLE IF NOT EXISTS turmas_atividades (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chave_importacao TEXT,
      nome TEXT NOT NULL,
      nome_normalizado TEXT NOT NULL,
      aliases TEXT NOT NULL DEFAULT '',
      aliases_normalizados TEXT NOT NULL DEFAULT '',
      turno TEXT NOT NULL,
      tipo TEXT NOT NULL,
      curso TEXT NOT NULL DEFAULT '',
      serie TEXT NOT NULL DEFAULT '',
      turma TEXT NOT NULL DEFAULT '',
      descricao TEXT NOT NULL DEFAULT '',
      observacoes TEXT NOT NULL DEFAULT '',
      inicio_validade TEXT NOT NULL DEFAULT '',
      fim_validade TEXT NOT NULL DEFAULT '',
      ordem INTEGER NOT NULL DEFAULT 0,
      ativo INTEGER NOT NULL DEFAULT 1,
      publicado INTEGER NOT NULL DEFAULT 1,
      criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      atualizado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare(
      "CREATE UNIQUE INDEX IF NOT EXISTS turmas_atividades_chave_importacao_uq ON turmas_atividades (chave_importacao)",
    ),
    d1.prepare(
      "CREATE INDEX IF NOT EXISTS turmas_atividades_nome_idx ON turmas_atividades (nome_normalizado)",
    ),
    d1.prepare(
      "CREATE INDEX IF NOT EXISTS turmas_atividades_filtros_idx ON turmas_atividades (turno, tipo)",
    ),
    d1.prepare(
      "CREATE INDEX IF NOT EXISTS turmas_atividades_publicacao_idx ON turmas_atividades (publicado, ativo)",
    ),
    d1.prepare(`CREATE TABLE IF NOT EXISTS ensalamentos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chave_importacao TEXT,
      turma_atividade_id INTEGER NOT NULL,
      local_id INTEGER,
      turno TEXT NOT NULL,
      tipo TEXT NOT NULL,
      observacoes TEXT NOT NULL DEFAULT '',
      inicio_validade TEXT NOT NULL DEFAULT '',
      fim_validade TEXT NOT NULL DEFAULT '',
      ordem INTEGER NOT NULL DEFAULT 0,
      ativo INTEGER NOT NULL DEFAULT 1,
      publicado INTEGER NOT NULL DEFAULT 1,
      criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      atualizado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (turma_atividade_id) REFERENCES turmas_atividades(id) ON UPDATE CASCADE ON DELETE RESTRICT,
      FOREIGN KEY (local_id) REFERENCES locais_colegio(id) ON UPDATE CASCADE ON DELETE RESTRICT
    )`),
    d1.prepare(
      "CREATE UNIQUE INDEX IF NOT EXISTS ensalamentos_chave_importacao_uq ON ensalamentos (chave_importacao)",
    ),
    d1.prepare(
      "CREATE INDEX IF NOT EXISTS ensalamentos_turma_idx ON ensalamentos (turma_atividade_id)",
    ),
    d1.prepare("CREATE INDEX IF NOT EXISTS ensalamentos_local_idx ON ensalamentos (local_id)"),
    // evita que a conferência de cada sala percorra todas as ocupações
    d1.prepare(
      "CREATE INDEX IF NOT EXISTS ensalamentos_ocupacao_idx ON ensalamentos (local_id, turno, ativo, publicado)",
    ),
    d1.prepare("CREATE INDEX IF NOT EXISTS ensalamentos_filtros_idx ON ensalamentos (turno, tipo)"),
    d1.prepare(
      "CREATE INDEX IF NOT EXISTS ensalamentos_publicacao_idx ON ensalamentos (publicado, ativo)",
    ),
    d1.prepare(`CREATE TABLE IF NOT EXISTS cargas_iniciais (
      chave TEXT PRIMARY KEY NOT NULL,
      aplicado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
  ]);

  await d1.batch(comandosEstruturaAcessos.map((comando) => d1.prepare(comando)));
  await garantirColunasLogin(d1);
  await d1.batch(comandosEstruturaHistorico.map((comando) => d1.prepare(comando)));
  await prepararHistorico(d1);
  // mantém a prévia local em paridade com a migração 0004 sem inserir dados fictícios
  await executarEmLotes(
    d1,
    comandosEstruturaEventos.map((comando) => d1.prepare(comando)),
  );

  // consulta as colunas de uma vez para economizar chamadas ao banco
  const [colunasEventos, colunasReunioes, colunasCampeonato, colunasTurmas, colunasPartidas] =
    await d1.batch<{ name: string }>([
      d1.prepare("PRAGMA table_info(eventos_internos)"),
      d1.prepare("PRAGMA table_info(reunioes)"),
      d1.prepare("PRAGMA table_info(campeonatos)"),
      d1.prepare("PRAGMA table_info(turmas_atividades)"),
      d1.prepare("PRAGMA table_info(partidas)"),
    ]);

  // separa as publicações de cada diretoria sem alterar os registros antigos
  for (const [tabela, colunas] of [
    ["eventos_internos", colunasEventos],
    ["reunioes", colunasReunioes],
  ] as const) {
    if (!colunas.results.some((coluna) => coluna.name === "area_responsavel")) {
      try {
        await d1
          .prepare(
            `ALTER TABLE ${tabela} ADD COLUMN area_responsavel TEXT NOT NULL DEFAULT 'geral'`,
          )
          .run();
      } catch (erro) {
        if (!(erro instanceof Error) || !/duplicate column name/i.test(erro.message)) throw erro;
      }
    }
  }

  // numera as gravações para uma edição antiga não apagar outra
  for (const [tabela, colunas] of [
    ["eventos_internos", colunasEventos],
    ["partidas", colunasPartidas],
    ["reunioes", colunasReunioes],
  ] as const) {
    if (colunas.results.some((coluna) => coluna.name === "versao")) continue;
    try {
      await d1.prepare(`ALTER TABLE ${tabela} ADD COLUMN versao INTEGER NOT NULL DEFAULT 1`).run();
    } catch (erro) {
      if (!(erro instanceof Error) || !/duplicate column name/i.test(erro.message)) throw erro;
    }
  }

  // só confere as repetidas enquanto o banco não tem os índices que as impedem
  const cadastrosUnicos = await d1
    .prepare("SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = 'partidas_origem_uq'")
    .first();
  if (!cadastrosUnicos)
    await d1.batch(comandosCadastrosUnicos.map((comando) => d1.prepare(comando)));

  // guarda os membros presentes sem alterar os campos antigos das reuniões
  if (!colunasReunioes.results.some((coluna) => coluna.name === "membros_gecep_json")) {
    try {
      await d1
        .prepare("ALTER TABLE reunioes ADD COLUMN membros_gecep_json TEXT NOT NULL DEFAULT '[]'")
        .run();
    } catch (erro) {
      if (!(erro instanceof Error) || !/duplicate column name/i.test(erro.message)) throw erro;
    }
  }

  // acrescenta a opção de dia inteiro sem modificar os horários já cadastrados
  if (!colunasEventos.results.some((coluna) => coluna.name === "dia_todo")) {
    try {
      await d1
        .prepare("ALTER TABLE eventos_internos ADD COLUMN dia_todo INTEGER NOT NULL DEFAULT 0")
        .run();
    } catch (erro) {
      if (!(erro instanceof Error) || !/duplicate column name/i.test(erro.message)) throw erro;
    }
  }

  if (!colunasCampeonato.results.some((coluna) => coluna.name === "premiacao")) {
    try {
      await d1
        .prepare("ALTER TABLE campeonatos ADD COLUMN premiacao TEXT NOT NULL DEFAULT ''")
        .run();
    } catch (erro) {
      if (!(erro instanceof Error) || !/duplicate column name/i.test(erro.message)) throw erro;
    }
  }
  if (!colunasCampeonato.results.some((coluna) => coluna.name === "diferenca_maxima_anos")) {
    try {
      await d1.prepare("ALTER TABLE campeonatos ADD COLUMN diferenca_maxima_anos INTEGER").run();
    } catch (erro) {
      if (!(erro instanceof Error) || !/duplicate column name/i.test(erro.message)) throw erro;
    }
  }
  await adicionarColunasContato(d1);

  // acrescenta o nível de ensino sem apagar turmas de bancos antigos
  if (!colunasTurmas.results.some((coluna) => coluna.name === "nivel_ensino")) {
    try {
      await d1
        .prepare(
          "ALTER TABLE turmas_atividades ADD COLUMN nivel_ensino TEXT NOT NULL DEFAULT 'medio'",
        )
        .run();
    } catch (erro) {
      if (!(erro instanceof Error) || !/duplicate column name/i.test(erro.message)) throw erro;
    }
    await d1
      .prepare(
        `UPDATE turmas_atividades SET nivel_ensino = CASE
      WHEN CAST(serie AS INTEGER) BETWEEN 6 AND 9 THEN 'fundamental'
      WHEN tipo NOT IN ('aula_regular', 'curso_tecnico') THEN 'outro' ELSE 'medio' END`,
      )
      .run();
  }
  await prepararAnosEscolares(d1);
  await prepararDetalhesEscolares(d1);
  await prepararHistoricoPublicacao(d1);
  await prepararConsultaAnual(d1);
  // atualiza a regra de ocupação das salas
  await d1.batch(
    [
      "DROP TRIGGER IF EXISTS salas_sem_conflito_insert",
      "DROP TRIGGER IF EXISTS salas_sem_conflito_update",
      "DROP TRIGGER IF EXISTS salas_por_horario_insert",
      "DROP TRIGGER IF EXISTS salas_por_horario_update",
      ...comandosProtecaoSalas,
      ...comandosHistoricoSalas,
      ...comandosRegrasBanco,
    ].map((comando) => d1.prepare(comando)),
  );
}

// insere os dados iniciais sem substituir o que a gestão já alterou
async function carregarConteudos(d1: BancoD1) {
  await d1.batch(
    (["anual", "semestral"] as const).map((modalidade) =>
      d1
        .prepare(
          "INSERT OR IGNORE INTO calendarios_escolares (ano, modalidade, dados_json, publicado) VALUES (2026, ?, ?, 1)",
        )
        .bind(modalidade, JSON.stringify(calendarioInicial2026(modalidade))),
    ),
  );
  await carregarMapa2026(d1);

  // retira do catálogo antigo a documentação interna que não é publicada no portal
  await d1
    .prepare(
      `DELETE FROM conteudos WHERE tipo = 'documentos'
    AND ja_publicado = 0 AND publicado = 0
    AND json_valid(dados_json) = 1 AND json_extract(dados_json, '$.link') LIKE '/documentacao/%'`,
    )
    .run();

  // guarda os dois documentos atuais sem trocar uma versão já enviada pela gestão
  await d1.batch(
    documentosIniciais.map((documento, indice) =>
      d1
        .prepare(
          `INSERT OR IGNORE INTO documentos_oficiais
    (chave, titulo, arquivo_url, versao) VALUES (?, ?, ?, ?)`,
        )
        .bind(
          indice === 0 ? "estatuto" : "regimento",
          indice === 0 ? "Estatuto do GECEP" : "Regimento Escolar do CEP",
          documento.link,
          indice === 0 ? "2023" : "2022",
        ),
    ),
  );
  // identifica os documentos antigos para que todos os links acompanhem a troca do pdf
  await d1.batch(
    documentosIniciais.map((documento, indice) =>
      d1
        .prepare(
          `UPDATE conteudos SET dados_json = json_set(dados_json,
    '$.documentoOficial', ?, '$.link', ?) WHERE tipo = 'documentos' AND json_valid(dados_json) = 1 AND json_extract(dados_json, '$.link') = ?`,
        )
        .bind(
          indice === 0 ? "estatuto" : "regimento",
          `/api/documentos-oficiais/${indice === 0 ? "estatuto" : "regimento"}`,
          documento.link,
        ),
    ),
  );

  // registra as notícias que já estavam públicas antes deste recurso
  await d1
    .prepare(
      "UPDATE conteudos SET dados_json = json_set(dados_json, '$.jaPublicada', json('true')) WHERE tipo = 'noticias' AND publicado = 1 AND json_valid(dados_json) = 1 AND COALESCE(json_extract(dados_json, '$.jaPublicada'), 0) = 0",
    )
    .run();

  // evita repetir os conteúdos iniciais
  const quantidade = await d1
    .prepare("SELECT COUNT(*) AS total FROM conteudos")
    .first<{ total: number }>();
  if ((quantidade?.total ?? 0) > 0) {
    // adiciona os canais uma única vez sem sobrescrever os endereços da gestão
    const carga = await d1
      .prepare("SELECT chave FROM cargas_iniciais WHERE chave = 'canais-contato-v1'")
      .first();
    if (!carga)
      await d1.batch([
        ...canaisIniciais.map(({ publicado, ...dados }) =>
          d1
            .prepare(
              `INSERT INTO conteudos (tipo, titulo, dados_json, publicado)
        SELECT 'canais', ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM conteudos WHERE tipo = 'canais' AND titulo = ?)`,
            )
            .bind(dados.titulo, JSON.stringify(dados), publicado ? 1 : 0, dados.titulo),
        ),
        d1.prepare("INSERT OR IGNORE INTO cargas_iniciais (chave) VALUES ('canais-contato-v1')"),
      ]);
    return;
  }

  // prepara um comando para cada conteúdo inicial
  const comandos: ReturnType<typeof d1.prepare>[] = [];
  for (const [tipo, itens] of Object.entries(dadosIniciais) as [
    TipoConteudo,
    Array<Record<string, unknown>>,
  ][]) {
    // os exemplos de finanças e integrantes ficam fora da instalação pública
    if (tipo === "movimentos" && obterAmbiente().AMBIENTE !== "local") continue;
    if (tipo === "membros" && obterAmbiente().AMBIENTE === "producao") continue;
    itens.forEach((item) => {
      // separa o estado de publicação dos outros dados
      const { publicado = true, ...dados } = item;
      if (tipo === "noticias" && publicado) dados.jaPublicada = true;
      if (tipo === "documentos") {
        const indice = documentosIniciais.findIndex((documento) => documento.link === dados.link);
        if (indice >= 0) {
          dados.documentoOficial = indice === 0 ? "estatuto" : "regimento";
          dados.link = `/api/documentos-oficiais/${dados.documentoOficial}`;
        }
      }
      const titulo = obterTitulo(tipo, dados);
      comandos.push(
        d1
          .prepare(
            `INSERT INTO conteudos (tipo, titulo, dados_json, publicado)
             SELECT ?, ?, ?, ? WHERE NOT EXISTS (
               SELECT 1 FROM cargas_iniciais WHERE chave = 'conteudos-iniciais-v1'
             )`,
          )
          .bind(tipo, titulo, JSON.stringify(dados), publicado ? 1 : 0),
      );
    });
  }

  // duas instâncias podem abrir o banco vazio juntas e só a primeira insere os conteúdos
  await d1.batch([
    ...comandos,
    d1.prepare("INSERT OR IGNORE INTO cargas_iniciais (chave) VALUES ('conteudos-iniciais-v1')"),
    d1.prepare("INSERT OR IGNORE INTO cargas_iniciais (chave) VALUES ('canais-contato-v1')"),
  ]);
}

// carrega os locais turmas e ensalamentos de 2026
export async function carregarMapa2026(d1 = getD1()) {
  // os conteúdos entram depois do mapa e ainda faltam em uma instalação interrompida
  const situacao = await d1
    .prepare(
      `SELECT EXISTS (SELECT 1 FROM cargas_iniciais WHERE chave = ?) AS concluida,
      NOT EXISTS (SELECT 1 FROM conteudos) OR NOT (
        EXISTS (SELECT 1 FROM locais_colegio)
        OR EXISTS (SELECT 1 FROM turmas_atividades)
        OR EXISTS (SELECT 1 FROM ensalamentos)
      ) AS primeira`,
    )
    .bind(CHAVE_CARGA_MAPA_2026)
    .first<{ concluida: number; primeira: number }>();
  if (situacao?.concluida) return;

  // um banco em uso que perdeu o marcador fica como a gestão deixou
  if (!situacao?.primeira) {
    await d1.batch([
      ...comandosTiposMapa(d1),
      d1
        .prepare("INSERT OR IGNORE INTO cargas_iniciais (chave) VALUES (?)")
        .bind(CHAVE_CARGA_MAPA_2026),
    ]);
    return;
  }

  // envia tudo junto para uma falha não deixar o mapa pela metade
  const comandos = [
    // insere as categorias que ainda não existem
    ...categoriasMapaIniciais.map((categoria) =>
      d1
        .prepare(
          `INSERT INTO categorias_mapa (grupo, slug, nome, ordem)
      SELECT ?, ?, ?, ? WHERE ${cargaMapaPendente}
      ON CONFLICT (grupo, slug) DO NOTHING`,
        )
        .bind(categoria.grupo, categoria.slug, categoria.nome, categoria.ordem),
    ),
    // insere os locais que ainda não existem
    ...locaisMapa2026.map((local) =>
      d1
        .prepare(
          `INSERT INTO locais_colegio (
        chave_importacao, nome, nome_normalizado, numero, numero_normalizado,
        nome_alternativo, nome_alternativo_normalizado, tipo, ala, andar, ordem
      ) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${cargaMapaPendente}
      ON CONFLICT (chave_importacao) DO NOTHING`,
        )
        .bind(
          local.chaveImportacao,
          local.nome,
          local.nomeNormalizado,
          local.numero,
          local.numeroNormalizado,
          local.nomeAlternativo,
          local.nomeAlternativoNormalizado,
          local.tipo,
          local.ala,
          local.andar,
          local.ordem,
        ),
    ),
    // insere as turmas que ainda não existem
    ...turmasMapa2026.map((turma) =>
      d1
        .prepare(
          `INSERT INTO turmas_atividades (
        chave_importacao, nivel_ensino, nome, nome_normalizado, aliases, aliases_normalizados,
        turno, tipo, curso, serie, turma, ordem
      ) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${cargaMapaPendente}
      ON CONFLICT (chave_importacao) DO NOTHING`,
        )
        .bind(
          turma.chaveImportacao,
          Number(turma.serie) >= 6
            ? "fundamental"
            : ["aula_regular", "curso_tecnico"].includes(turma.tipo)
              ? "medio"
              : "outro",
          turma.nome,
          turma.nomeNormalizado,
          turma.aliases,
          turma.aliasesNormalizados,
          turma.turno,
          turma.tipo,
          turma.curso,
          turma.serie,
          turma.turma,
          turma.ordem,
        ),
    ),
    // confere a chave antes de inserir porque a regra de ocupação roda antes do conflito
    ...ensalamentosMapa2026.map((ensalamento) =>
      d1
        .prepare(
          `INSERT INTO ensalamentos (
        chave_importacao, turma_atividade_id, local_id, turno, tipo, ordem
      ) SELECT
        ?,
        (SELECT id FROM turmas_atividades WHERE chave_importacao = ?),
        (SELECT id FROM locais_colegio WHERE chave_importacao = ?),
        ?, ?, ?
      WHERE ${cargaMapaPendente}
        AND NOT EXISTS (SELECT 1 FROM ensalamentos WHERE chave_importacao = ?)`,
        )
        .bind(
          ensalamento.chaveImportacao,
          ensalamento.chaveTurma,
          ensalamento.chaveLocal,
          ensalamento.turno,
          ensalamento.tipo,
          ensalamento.ordem,
          ensalamento.chaveImportacao,
        ),
    ),
    ...comandosTiposMapa(d1),
    // a chave vazia é recusada pelo banco e desfaz o lote quando alguma quantidade está errada
    d1
      .prepare(
        `INSERT INTO cargas_iniciais (chave)
      SELECT CASE WHEN
        (SELECT COUNT(*) FROM locais_colegio WHERE chave_importacao LIKE 'pdf2026:local:%') = ?
        AND (SELECT COUNT(*) FROM turmas_atividades WHERE chave_importacao LIKE 'pdf2026:turma:%') = ?
        AND (SELECT COUNT(*) FROM ensalamentos WHERE chave_importacao LIKE 'pdf2026:ensalamento:%') = ?
      THEN ? END WHERE ${cargaMapaPendente}`,
      )
      .bind(
        locaisMapa2026.length,
        turmasMapa2026.length,
        ensalamentosMapa2026.length,
        CHAVE_CARGA_MAPA_2026,
      ),
  ];
  try {
    await d1.batch(comandos);
  } catch (erro) {
    if (erro instanceof Error && /NOT NULL constraint failed: cargas_iniciais/i.test(erro.message))
      throw new Error("Não foi possível concluir a carga verificada do mapa de 2026.");
    throw erro;
  }
}

// uma visita atrasada não insere nada depois que outra conclui a carga
const cargaMapaPendente = `NOT EXISTS (
  SELECT 1 FROM cargas_iniciais WHERE chave = '${CHAVE_CARGA_MAPA_2026}'
)`;

// corrige registros importados como outro que o painel ainda não editou
function comandosTiposMapa(d1: BancoD1) {
  return [
    d1.prepare(`UPDATE turmas_atividades
      SET tipo = 'aula_regular', atualizado_em = CURRENT_TIMESTAMP
      WHERE chave_importacao LIKE 'pdf2026:turma:%'
        AND tipo = 'outro'
        AND nome <> 'Reforço'
        AND atualizado_em = criado_em
        AND ${cargaMapaPendente}`),
    d1.prepare(`UPDATE ensalamentos
      SET tipo = 'aula_regular', atualizado_em = CURRENT_TIMESTAMP
      WHERE chave_importacao LIKE 'pdf2026:ensalamento:%'
        AND tipo = 'outro'
        AND atualizado_em = criado_em
        AND turma_atividade_id IN (
          SELECT id FROM turmas_atividades
          WHERE chave_importacao LIKE 'pdf2026:turma:%'
            AND nome <> 'Reforço'
        )
        AND ${cargaMapaPendente}`),
  ];
}

// define os tipos usados para os comandos em lote
type BancoD1 = ReturnType<typeof getD1>;
type InstrucaoD1 = ReturnType<BancoD1["prepare"]>;

// executa comandos em grupos menores
async function executarEmLotes(d1: BancoD1, comandos: InstrucaoD1[]) {
  const tamanhoLote = 120;
  // envia um grupo de comandos por vez
  for (let inicio = 0; inicio < comandos.length; inicio += tamanhoLote) {
    await d1.batch(comandos.slice(inicio, inicio + tamanhoLote));
  }
}

// adiciona campos de contato, chave de envio e ano do protocolo em bancos antigos
async function adicionarColunasContato(d1: ReturnType<typeof getD1>) {
  // lê os nomes das colunas atuais
  const resultado = await d1.prepare("PRAGMA table_info(mensagens)").all<{ name: string }>();
  const colunas = new Set(resultado.results.map((coluna: { name: string }) => coluna.name));

  if (!colunas.has("tipo_contato")) await adicionarColuna(d1, "tipo_contato", "TEXT");
  if (!colunas.has("contato")) await adicionarColuna(d1, "contato", "TEXT");
  if (!colunas.has("chave_envio")) await adicionarColuna(d1, "chave_envio", "TEXT");
  if (!colunas.has("ano_protocolo")) {
    await adicionarColuna(d1, "ano_protocolo", "INTEGER");
    // preserva exatamente o protocolo já emitido para linhas antigas
    await d1
      .prepare(
        "UPDATE mensagens SET ano_protocolo = CAST(substr(criado_em, 1, 4) AS INTEGER) WHERE ano_protocolo IS NULL AND length(criado_em) >= 4",
      )
      .run();
  }
  await d1
    .prepare(
      "CREATE UNIQUE INDEX IF NOT EXISTS mensagens_chave_envio_uq ON mensagens (chave_envio) WHERE chave_envio IS NOT NULL AND chave_envio <> ''",
    )
    .run();
}

// adiciona uma coluna ausente em mensagens
async function adicionarColuna(
  d1: ReturnType<typeof getD1>,
  coluna: "tipo_contato" | "contato" | "chave_envio" | "ano_protocolo",
  tipo: "TEXT" | "INTEGER",
) {
  try {
    // altera somente uma das colunas permitidas pelo tipo
    await d1.prepare(`ALTER TABLE mensagens ADD COLUMN ${coluna} ${tipo}`).run();
  } catch (erro) {
    // ignora apenas o erro de coluna já criada
    if (!(erro instanceof Error) || !/duplicate column name/i.test(erro.message)) throw erro;
  }
}

// escolhe o título principal de um conteúdo inicial
function obterTitulo(tipo: TipoConteudo, dados: Record<string, unknown>) {
  if (tipo === "membros") return String(dados.nome ?? "Integrante");
  if (tipo === "movimentos") return String(dados.descricao ?? "Movimentação");
  return String(dados.titulo ?? "Conteúdo");
}
