import { DatabaseSync } from "node:sqlite";

// reconhece as migrações que o inicializador local também executa
const migracoesDaPrevia = [
  "0000_smart_quasar.sql",
  "0001_damp_mockingbird.sql",
  "0002_sleepy_mandarin.sql",
  "0003_reclassificar_mapa_2026.sql",
  "0004_sistema_eventos.sql",
  "0005_long_blob.sql",
  "0006_redundant_sir_ram.sql",
  "0007_amusing_toad_men.sql",
  "0008_massive_shooting_star.sql",
  "0009_grey_spectrum.sql",
  "0010_aspiring_fantastic_four.sql",
  "0011_panoramic_arachne.sql",
  "0012_dear_captain_britain.sql",
  "0013_pretty_hammerhead.sql",
  "0014_simple_timeslip.sql",
  "0015_fixed_young_avengers.sql",
  "0016_high_nico_minoru.sql",
  "0017_first_randall.sql",
  "0018_outgoing_nitro.sql",
  "0019_dias_de_aula.sql",
  "0020_historico_publicacao.sql",
  "0021_arquivo_publicacoes.sql",
  "0022_troca_senha_geral.sql",
  "0023_encerrar_sessao.sql",
  "0024_indice_tipo_publicado.sql",
  "0025_consulta_anos_anteriores.sql",
  "0026_versao_dos_registros.sql",
  "0027_cadastros_sem_repeticao.sql",
  "0028_mensagens_por_situacao.sql",
  "0029_situacao_das_acoes.sql",
  "0030_chave_e_ano_protocolo.sql",
  "0031_regras_do_banco.sql",
];
const identificador = (valor) => `"${valor.replaceAll('"', '""')}"`;
const normalizarSql = (sql) =>
  sql
    .match(/'(?:''|[^'])*'|[^']+/g)
    .map((trecho) =>
      trecho.startsWith("'") ? trecho : trecho.replace(/["`\s]/g, "").toLowerCase(),
    )
    .join("");
const normalizarPadrao = (valor) =>
  valor === null
    ? null
    : normalizarSql(String(valor))
        .replace(/^true$/, "1")
        .replace(/^false$/, "0");

// lê apenas a expressão de cada restrição mesmo quando a tabela está em uma linha
function restricoesDaTabela(sql) {
  const expressoes = [];
  const busca = /\bCHECK\s*\(/gi;
  let encontrado;
  while ((encontrado = busca.exec(sql))) {
    let nivel = 1,
      aspas = "",
      fim = busca.lastIndex;
    for (; fim < sql.length && nivel; fim += 1) {
      const letra = sql[fim];
      if (aspas) {
        if (letra === aspas && sql[fim + 1] === aspas) fim += 1;
        else if (letra === aspas) aspas = "";
      } else if (["'", '"', "`"].includes(letra)) aspas = letra;
      else if (letra === "(") nivel += 1;
      else if (letra === ")") nivel -= 1;
    }
    expressoes.push(sql.slice(encontrado.index, fim));
    busca.lastIndex = fim;
  }
  return expressoes;
}

export function lerEstrutura(banco) {
  return banco
    .prepare(
      "SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT IN ('_cf_METADATA', 'd1_migrations') ORDER BY name",
    )
    .all()
    .map(({ name, sql }) => ({
      nome: name,
      colunas: banco
        .prepare(`PRAGMA table_info(${identificador(name)})`)
        .all()
        .map((coluna) => ({
          nome: coluna.name,
          tipo: coluna.type.toUpperCase(),
          obrigatoria: Boolean(
            coluna.notnull || (coluna.pk && coluna.type.toUpperCase() === "INTEGER"),
          ),
          padrao: normalizarPadrao(coluna.dflt_value),
          primaria: coluna.pk,
        })),
      estrangeiras: banco
        .prepare(`PRAGMA foreign_key_list(${identificador(name)})`)
        .all()
        .map(({ table, from, to, on_update, on_delete, match }) =>
          JSON.stringify([table, from, to, on_update, on_delete, match]),
        )
        .sort(),
      indices: banco
        .prepare(
          "SELECT name, sql FROM sqlite_master WHERE type = 'index' AND tbl_name = ? AND sql IS NOT NULL ORDER BY name",
        )
        .all(name)
        .map((indice) => ({ nome: indice.name, sql: normalizarSql(indice.sql) })),
      gatilhos: banco
        .prepare("SELECT name, sql FROM sqlite_master WHERE type = 'trigger' AND tbl_name = ? ORDER BY name")
        .all(name)
        .map((gatilho) => ({ nome: gatilho.name, sql: normalizarSql(gatilho.sql) })),
      // considera iguais as restrições com ou sem o nome da própria tabela
      verificacoes: restricoesDaTabela(sql)
        .map((trecho) => normalizarSql(trecho).replaceAll(`${name.toLowerCase()}.`, ""))
        .sort(),
    }));
}

function conferirTabelas(esperada, atual) {
  const erros = [];
  for (const tabela of esperada) {
    const existente = atual.find((item) => item.nome === tabela.nome);
    if (!existente) {
      erros.push(`Tabela ausente: ${tabela.nome}`);
      continue;
    }
    for (const coluna of tabela.colunas) {
      if (
        JSON.stringify(existente.colunas.find((item) => item.nome === coluna.nome)) !==
        JSON.stringify(coluna)
      ) {
        erros.push(`Coluna incompatível: ${tabela.nome}.${coluna.nome}`);
      }
    }
    for (const indice of tabela.indices) {
      if (!existente.indices.some((item) => item.nome === indice.nome && item.sql === indice.sql))
        erros.push(`Índice incompatível: ${indice.nome}`);
    }
    for (const campo of ["estrangeiras", "verificacoes"]) {
      if (JSON.stringify(existente[campo]) !== JSON.stringify(tabela[campo]))
        erros.push(`Restrições incompatíveis: ${tabela.nome} (${campo})`);
    }
  }
  return erros;
}

const gatilhosDe = (estrutura) => estrutura.flatMap((tabela) => tabela.gatilhos);

function conferirGatilhos(esperada, atual) {
  const atuais = new Map(gatilhosDe(atual).map(({ nome, sql }) => [nome, sql]));
  return gatilhosDe(esperada)
    .filter(({ nome, sql }) => atuais.get(nome) !== sql)
    .map(({ nome }) => `Gatilho ${atuais.has(nome) ? "diferente" : "ausente"}: ${nome}`);
}

export const conferirEstrutura = (esperada, atual) => [
  ...conferirTabelas(esperada, atual),
  ...conferirGatilhos(esperada, atual),
];

const semAlteracao = "O histórico não foi alterado.";
const abrirPortal = "Abra o portal local uma vez para completar e rode o comando de novo.";

// abrir o portal cria o gatilho que falta mas não troca o que tem outra definição
function orientarGatilhos(erros) {
  const diferente = erros.some((erro) => erro.startsWith("Gatilho diferente"));
  return [
    ...(diferente
      ? [
          "O portal não troca sozinho um gatilho diferente. Guarde uma cópia com npm run db:copiar, compare a definição no banco (sqlite_master) com drizzle/*.sql e, se a regra do projeto for a certa, retire o gatilho com DROP TRIGGER, abra o portal local uma vez e rode npm run db:migrate:local de novo (mais detalhes em docs-dev/recuperacao.md, se você tiver a pasta).",
        ]
      : []),
    ...(erros.some((erro) => /^Gatilho (ausente|antigo)/.test(erro))
      ? [diferente ? `Para os outros gatilhos: ${abrirPortal}` : abrirPortal]
      : []),
  ].join("\n");
}

// eventos do catálogo antigo que não estão na área de eventos
const eventoSemCopia = `FROM conteudos c WHERE c.tipo = 'eventos' AND json_valid(c.dados_json) = 1
      AND COALESCE(json_extract(c.dados_json, '$.exemplo'), 0) <> 1
      AND NOT EXISTS (SELECT 1 FROM eventos_internos e WHERE e.slug = 'evento-legado-' || c.id
        OR e.titulo = COALESCE(NULLIF(json_extract(c.dados_json, '$.titulo'), ''), c.titulo))`;

// procura o que cada migração deveria ter mudado nos dados
// a 0019 e a 0025 não deixam prova, porque a gestão pode ter mudado as mesmas marcas depois
const dadosPendentes = [
  // como na prévia, a turma editada no painel fica com a categoria que a gestão escolheu
  {
    migracao: "0003_reclassificar_mapa_2026.sql",
    consulta: `SELECT 1 FROM turmas_atividades t WHERE t.chave_importacao LIKE 'pdf2026:turma:%' AND t.nome <> 'Reforço'
      AND ((t.tipo = 'outro' AND t.atualizado_em = t.criado_em)
        OR EXISTS (SELECT 1 FROM ensalamentos e WHERE e.turma_atividade_id = t.id
          AND e.chave_importacao LIKE 'pdf2026:ensalamento:%' AND e.tipo = 'outro' AND e.atualizado_em = e.criado_em))`,
    aviso:
      "A reclassificação 0003 ainda não está refletida nos dados. Confira a categoria das turmas em “Outro” e salve essas turmas e os vínculos com as salas no painel do mapa. A categoria salva é mantida, mesmo que seja “Outro”.",
  },
  {
    migracao: "0004_sistema_eventos.sql",
    consulta: `SELECT 1 FROM conteudos WHERE tipo = 'eventos' AND publicado <> 0
      AND json_valid(dados_json) = 1 AND json_extract(dados_json, '$.exemplo') = 1`,
    aviso: "A ocultação de exemplos da migração 0004 ainda não está refletida nos dados.",
  },
  {
    migracao: "0004_sistema_eventos.sql",
    consulta: (foiPublicado) => `SELECT 1 ${eventoSemCopia} AND (${foiPublicado})`,
    aviso: `A migração 0004 ainda não copiou todo evento antigo para a área de eventos. ${abrirPortal}`,
  },
  // título e endereço mudam no painel, então só a pessoa sabe se o rascunho foi excluído
  {
    migracao: "0004_sistema_eventos.sql",
    rascunhos: true,
    consulta: (foiPublicado) => `SELECT 1 ${eventoSemCopia} AND NOT (${foiPublicado})`,
    aviso:
      "Há rascunho de evento antigo que não está na área de eventos, e o banco não mostra se ele foi excluído ou se a migração 0004 não terminou. Se a gestão excluiu o rascunho, rode npm run db:migrate:local -- --manter-exclusoes. Se ninguém excluiu, abra o portal local uma vez com npm run dev para copiar o rascunho, pare e rode npm run db:migrate:local de novo (mais detalhes em docs-dev/recuperacao.md, se você tiver a pasta).",
  },
  {
    migracao: "0007_amusing_toad_men.sql",
    consulta: `SELECT 1 FROM conteudos WHERE tipo = 'documentos' AND publicado = 0
      AND json_valid(dados_json) = 1 AND json_extract(dados_json, '$.link') LIKE '/documentacao/%'`,
    aviso: `A migração 0007 ainda não retirou do catálogo os documentos internos. ${abrirPortal}`,
  },
  // só os registros nunca editados mostram que o valor padrão da coluna ficou para trás
  {
    migracao: "0008_massive_shooting_star.sql",
    consulta: `SELECT 1 FROM turmas_atividades WHERE chave_importacao LIKE 'pdf2026:%'
      AND nivel_ensino = 'medio' AND atualizado_em = criado_em
      AND (CAST(serie AS INTEGER) BETWEEN 6 AND 9 OR tipo NOT IN ('aula_regular', 'curso_tecnico'))`,
    aviso:
      "A migração 0008 ainda não definiu o nível de ensino das turmas antigas. Confira o nível e salve essas turmas no painel do mapa.",
  },
  {
    migracao: "0017_first_randall.sql",
    consulta: `SELECT 1 FROM turmas_atividades WHERE ano = 2026 AND atualizado_em = criado_em
      AND substr(inicio_validade, 1, 4) NOT IN ('', '2026')
      UNION ALL SELECT 1 FROM representantes r JOIN turmas_atividades t ON t.id = r.turma_atividade_id
      WHERE r.ano = 2026 AND t.ano <> 2026 AND r.atualizado_em = r.criado_em`,
    aviso:
      "A migração 0017 ainda não definiu o ano das turmas ou dos representantes antigos. Confira o ano e salve esses registros no painel.",
  },
];

// repete só o que dá sempre o mesmo resultado e não apaga uma escolha da gestão
const anexosPublicados = [
  ["documentos_eventos", "eventos_internos", "evento_id"],
  ["documentos_campeonato", "campeonatos", "campeonato_id"],
  ["atualizacoes_campeonato", "campeonatos", "campeonato_id"],
  ["documentos_reuniao", "reunioes", "reuniao_id"],
  ["itens_reuniao", "reunioes", "reuniao_id"],
  ["votacoes_reuniao", "reunioes", "reuniao_id"],
  ["presencas_reuniao", "reunioes", "reuniao_id"],
];
const dadosRefeitos = [
  {
    migracao: "0017_first_randall.sql",
    tabela: "campeonatos",
    valor:
      "ano = CAST(COALESCE(NULLIF(substr(data_inicial, 1, 4), ''), substr(criado_em, 1, 4)) AS INTEGER)",
    condicao: "ano IS NULL",
  },
  ...[
    "conteudos",
    "calendarios_escolares",
    "eventos_internos",
    "campeonatos",
    "reunioes",
    "representantes",
    "turmas_atividades",
  ].map((tabela) => ({
    migracao: "0020_historico_publicacao.sql",
    tabela,
    valor: "ja_publicado = 1",
    condicao: "ja_publicado = 0 AND publicado = 1",
  })),
  ...anexosPublicados.map(([tabela, pai, chave]) => ({
    migracao: "0020_historico_publicacao.sql",
    tabela,
    valor: "ja_publicado = 1",
    condicao: `ja_publicado = 0 AND publicado = 1 AND ativo = 1${tabela === "votacoes_reuniao" ? " AND interno = 0" : ""}
      AND EXISTS (SELECT 1 FROM ${pai} p WHERE p.id = ${tabela}.${chave} AND p.publicado = 1 AND p.ativo = 1)`,
  })),
  {
    migracao: "0030_chave_e_ano_protocolo.sql",
    tabela: "mensagens",
    valor: "ano_protocolo = CAST(substr(criado_em, 1, 4) AS INTEGER)",
    condicao: "ano_protocolo IS NULL AND length(criado_em) >= 4",
  },
];

// encontra até onde a base já chegou, sem reconhecer uma migração que só falta criar gatilhos
function reconhecerVersao(etapas, atual) {
  const nomes = new Set(gatilhosDe(atual).map(({ nome }) => nome));
  let ultima = etapas.findLastIndex(({ estrutura }) => !conferirTabelas(estrutura, atual).length);
  while (ultima > 0) {
    const anterior = etapas[ultima - 1].estrutura;
    const antigos = new Set(gatilhosDe(anterior).map(({ nome }) => nome));
    const novos = gatilhosDe(etapas[ultima].estrutura).filter(({ nome }) => !antigos.has(nome));
    if (
      !novos.length ||
      novos.some(({ nome }) => nomes.has(nome)) ||
      conferirTabelas(etapas[ultima].estrutura, anterior).length
    )
      break;
    ultima -= 1;
  }
  if (ultima < 0) return ultima;
  const atuais = gatilhosDe(etapas[ultima].estrutura).map(({ nome }) => nome);
  const retirados = new Set(
    etapas
      .slice(0, ultima)
      .flatMap(({ estrutura }) => gatilhosDe(estrutura).map(({ nome }) => nome))
      .filter((nome) => !atuais.includes(nome) && nomes.has(nome)),
  );
  const erros = [
    ...conferirGatilhos(etapas[ultima].estrutura, atual),
    ...[...retirados].map((nome) => `Gatilho antigo: ${nome}`),
  ];
  if (erros.length)
    throw new Error(
      `As proteções do banco não estão completas. ${semAlteracao}\n${erros.join("\n")}\n${orientarGatilhos(erros)}`,
    );
  return ultima;
}

export function planejarCompatibilidade(banco, migracoes, { manterExclusoes = false } = {}) {
  const referencia = new DatabaseSync(":memory:");
  try {
    const possuiHistorico = banco
      .prepare("SELECT 1 FROM sqlite_master WHERE name = 'd1_migrations' AND type = 'table'")
      .get();
    const aplicadas = new Set(
      possuiHistorico
        ? banco
            .prepare("SELECT name FROM d1_migrations")
            .all()
            .map((item) => item.name)
        : [],
    );
    const atual = lerEstrutura(banco);
    const etapas = migracoesDaPrevia.map((nome) => {
      const migracao = migracoes.find((item) => item.nome === nome);
      if (!migracao) throw new Error(`Migração da prévia não encontrada: ${nome}`);
      referencia.exec(migracao.sql);
      return { nome, estrutura: lerEstrutura(referencia) };
    });
    let estruturaEsperada = etapas.at(-1).estrutura;
    const registrar = etapas
      .slice(0, reconhecerVersao(etapas, atual) + 1)
      .map(({ nome }) => nome)
      .filter((nome) => !aplicadas.has(nome));
    // a marca de que já esteve no ar só existe a partir da 0020
    const temMarca = atual
      .find(({ nome }) => nome === "conteudos")
      ?.colunas.some(({ nome }) => nome === "ja_publicado");
    const foiPublicado = `c.publicado <> 0${temMarca ? " OR c.ja_publicado <> 0" : ""}`;
    const avisos = dadosPendentes
      .filter(({ rascunhos }) => !(rascunhos && manterExclusoes))
      .filter(
        ({ migracao, consulta }) =>
          registrar.includes(migracao) &&
          banco.prepare(typeof consulta === "function" ? consulta(foiPublicado) : consulta).get(),
      )
      .map(({ aviso }) => aviso);
    if (avisos.length) throw new Error(`${avisos.join("\n")}\n${semAlteracao}`);
    const refazer = dadosRefeitos
      .filter(
        ({ migracao, tabela, condicao }) =>
          registrar.includes(migracao) &&
          banco.prepare(`SELECT 1 FROM ${tabela} WHERE ${condicao}`).get(),
      )
      .map(({ tabela, valor, condicao }) => `UPDATE ${tabela} SET ${valor} WHERE ${condicao}`);
    // ensaia as migrações restantes no backup antes de alterar o histórico real
    banco.exec("SAVEPOINT conferir_migracoes");
    try {
      for (const sql of refazer) banco.exec(sql);
      for (const migracao of migracoes) {
        if (!aplicadas.has(migracao.nome) && !registrar.includes(migracao.nome))
          banco.exec(migracao.sql);
      }
      for (const migracao of migracoes.filter((item) => !migracoesDaPrevia.includes(item.nome)))
        referencia.exec(migracao.sql);
      estruturaEsperada = lerEstrutura(referencia);
      const diferencas = conferirEstrutura(estruturaEsperada, lerEstrutura(banco));
      if (diferencas.length) throw new Error(diferencas.join("\n"));
    } catch (erro) {
      const diferencas = conferirEstrutura(estruturaEsperada, atual);
      throw new Error(
        `O banco não é compatível com as migrações: ${erro.message}${diferencas.length ? "\n" + diferencas.join("\n") : ""}\n${orientarGatilhos(diferencas)}`.trimEnd(),
        { cause: erro },
      );
    } finally {
      banco.exec("ROLLBACK TO conferir_migracoes; RELEASE conferir_migracoes");
    }
    return { registrar, refazer, estruturaEsperada };
  } finally {
    referencia.close();
  }
}
