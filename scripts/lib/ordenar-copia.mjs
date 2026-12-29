import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { getPlatformProxy, unstable_readConfig } from "wrangler";
import { conferirProducao } from "./validar-publicacao.mjs";

const nomeSql = (nome) => `"${nome.replaceAll('"', '""')}"`;
const marca = "-- copia do portal gecep v1 sha256:";
const resumir = (sql) => createHash("sha256").update(sql).digest("hex");

// a hospedagem aceita comandos de até 100 mil bytes e registros de até 2 milhões
const limiteComando = 100000;
const limiteRegistro = 2000000;
const passagem = "copia_passagem";

// mensagens do banco podem repetir um trecho do conteúdo
export const esconderDados = (mensagem) =>
  mensagem.replace(/(near |unrecognized token: ?|no such column: ?)[\s\S]*/gi, "$1[trecho oculto]");

// marca o tipo de cada valor para nenhum número ou texto mudar na leitura
const lerValor = (coluna) =>
  `CASE typeof(${coluna}) WHEN 'text' THEN 't' || ${coluna} WHEN 'blob' THEN ${coluna} ELSE 'n' || quote(${coluna}) END`;
const lerLinhas = (tabela, colunas) =>
  `SELECT ${colunas.map((coluna, indice) => `${lerValor(nomeSql(coluna))} AS c${indice}`).join(", ")} FROM ${nomeSql(tabela)}`;
const hexadecimal = (dados) => `X'${Buffer.from(dados).toString("hex")}'`;
function escreverValor(valor) {
  if (typeof valor !== "string") return hexadecimal(valor);
  const texto = valor.slice(1);
  if (valor[0] === "n") return texto;
  return /[\0\r]/.test(texto) ? `CAST(${hexadecimal(texto)} AS TEXT)` : `'${texto.replaceAll("'", "''")}'`;
}
const escreverLinha = (tabela, colunas, valores) =>
  `INSERT INTO ${nomeSql(tabela)} (${colunas.map(nomeSql).join(",")}) VALUES(${valores.map(escreverValor).join(",")})`;

// separa os comandos sem cortar textos, comentários ou gatilhos
export function separarComandos(sql) {
  const comandos = [];
  const busca = /['"`[;()]|--|\/\*|[a-z_]\w*/gi;
  let inicio = 0,
    conteudo = false,
    gatilho = false,
    palavras = [],
    nivel = 0,
    encontrado;
  const incompleto = () => new Error("O arquivo termina no meio de um comando e está incompleto.");
  while ((encontrado = busca.exec(sql))) {
    const item = encontrado[0];
    const fecha = { "'": "'", '"': '"', "`": "`", "[": "]", "--": "\n", "/*": "*/" }[item];
    if (fecha) {
      const fim = sql.indexOf(fecha, busca.lastIndex);
      if (fim < 0 && item !== "--") throw incompleto();
      busca.lastIndex = fim < 0 ? sql.length : fim + fecha.length;
      if (item !== "--" && item !== "/*") conteudo = true;
      if (fim < 0) break;
      continue;
    }
    if (item === ";") {
      if (nivel) continue;
      if (conteudo) comandos.push(sql.slice(inicio, encontrado.index).trim());
      inicio = busca.lastIndex;
      conteudo = gatilho = false;
      palavras = [];
      continue;
    }
    conteudo = true;
    if (item === "(") nivel += 1;
    else if (item === ")") nivel -= 1;
    else {
      const palavra = item.toUpperCase();
      if (palavras.length < 3) {
        palavras.push(palavra);
        gatilho ||= palavras[0] === "CREATE" && palavra === "TRIGGER";
      }
      // o corpo do gatilho tem os próprios pontos e vírgulas
      if (gatilho && (palavra === "BEGIN" || palavra === "CASE")) nivel += 1;
      if (gatilho && palavra === "END") nivel -= 1;
    }
  }
  if (conteudo) throw incompleto();
  return comandos;
}

const lerNome = (texto) => {
  const [, aspas, crase, simples] = texto.match(/^\s*(?:"((?:[^"]|"")+)"|`([^`]+)`|(\w+))/) ?? [];
  return aspas?.replaceAll('""', '"') ?? crase ?? simples;
};

// põe primeiro as tabelas que são citadas pelas outras
function ordenarTabelas(tabelas, banco) {
  const ordem = new Set();
  const visitadas = new Set();
  const visitar = (tabela) => {
    if (visitadas.has(tabela) || !tabelas.has(tabela)) return;
    visitadas.add(tabela);
    for (const vinculo of banco.prepare(`PRAGMA foreign_key_list(${nomeSql(tabela)})`).all())
      visitar(vinculo.table);
    ordem.add(tabela);
  };
  for (const tabela of tabelas.keys()) visitar(tabela);
  return [...ordem];
}

// guarda os valores grandes em pedaços e grava o registro de uma vez só para respeitar as regras da tabela
function dividirRegistro(comando, tabela, banco) {
  const informacoes = banco.prepare(`PRAGMA table_info(${nomeSql(tabela)})`).all();
  const colunas = informacoes.map((coluna) => coluna.name);
  const chave = colunas.indexOf(informacoes.find((coluna) => coluna.pk)?.name);
  banco.exec(comando);
  const linhas = banco.prepare(lerLinhas(tabela, colunas)).all().map((linha) => Object.values(linha));
  banco.exec(`DELETE FROM ${nomeSql(tabela)}`);
  return linhas.flatMap((valores) => {
    const tamanho = valores.reduce((total, valor) => total + Buffer.byteLength(valor), 0);
    const pedacos = [];
    const campos = valores.map((valor, coluna) => {
      if (Buffer.byteLength(valor) <= 400) return escreverValor(valor);
      const texto = typeof valor === "string";
      const dados = Buffer.from(texto ? valor.slice(1) : valor);
      for (let inicio = 0, ordem = 0; inicio < dados.length; ordem += 1) {
        let fim = Math.min(inicio + 45000, dados.length);
        // recua até o começo de um caractere
        while (texto && fim < dados.length && (dados[fim] & 0xc0) === 0x80) fim -= 1;
        const parte = hexadecimal(dados.subarray(inicio, fim));
        pedacos.push(`INSERT INTO ${passagem} VALUES(${coluna},${ordem},${texto ? `CAST(${parte} AS TEXT)` : parte})`);
        inicio = fim;
      }
      return `(SELECT CAST(group_concat(parte, '' ORDER BY ordem) AS ${texto ? "TEXT" : "BLOB"}) FROM ${passagem} WHERE coluna = ${coluna})`;
    });
    const gravar = `INSERT INTO ${nomeSql(tabela)} (${colunas.map(nomeSql).join(",")}) SELECT ${campos.join(",")}`;
    if (tamanho > limiteRegistro || Buffer.byteLength(gravar) > limiteComando) {
      // só um número identifica o registro sem mostrar dados
      const id = /^n\d+$/.test(valores[chave]) ? `id ${valores[chave].slice(1)}` : "registro sem número";
      throw new Error(
        `Há um registro grande demais para a hospedagem: tabela ${tabela}, ${id}. Reduza o conteúdo dele e copie de novo.`,
      );
    }
    return [...pedacos, gravar, `DELETE FROM ${passagem}`];
  });
}

// um caractere nulo solto encerraria o comando antes da hora
const protegerNulos = (comando) =>
  comando.replace(/'[^']*(?:''[^']*)*'/g, (texto) =>
    texto.includes("\0") ? `CAST(${hexadecimal(texto.slice(1, -1).replaceAll("''", "'"))} AS TEXT)` : texto,
  );

// a exportação original grava dados antes de criar todas as tabelas
export function ordenarCopia(sql) {
  const tabelas = new Map();
  const dados = new Map();
  const contadores = [];
  const [indices, visoes, gatilhos] = [[], [], []];
  for (const item of separarComandos(sql)) {
    const comando = item.includes("\0") ? protegerNulos(item) : item;
    const [, tabela] = comando.match(/^CREATE TABLE(?: IF NOT EXISTS)?([\s\S]+)/i) ?? [];
    const [, insercao] = comando.match(/^INSERT INTO([\s\S]+)/i) ?? [];
    if (tabela) tabelas.set(lerNome(tabela), comando);
    else if (insercao) {
      const nome = lerNome(insercao);
      // as estatísticas são refeitas pelo próprio banco
      if (/^sqlite_stat/i.test(nome)) continue;
      if (nome === "sqlite_sequence") contadores.push(comando);
      else if (dados.has(nome)) dados.get(nome).push(comando);
      else dados.set(nome, [comando]);
    } else if (/^DELETE FROM "?sqlite_sequence"?$/i.test(comando)) contadores.push(comando);
    else if (/^CREATE (UNIQUE )?INDEX\b/i.test(comando)) indices.push(comando);
    else if (/^CREATE VIEW\b/i.test(comando)) visoes.push(comando);
    else if (/^CREATE TRIGGER\b/i.test(comando)) gatilhos.push(comando);
    else if (!/^(PRAGMA|ANALYZE|BEGIN|COMMIT)\b/i.test(comando))
      throw new Error("Há um comando não reconhecido no banco exportado.");
  }
  for (const nome of dados.keys())
    if (!tabelas.has(nome)) throw new Error(`A cópia tem dados de uma tabela ausente: ${nome}`);
  const banco = new DatabaseSync(":memory:");
  try {
    banco.exec("PRAGMA foreign_keys = OFF");
    for (const comando of tabelas.values()) banco.exec(comando);
    const ordem = ordenarTabelas(tabelas, banco);
    const linhas = [];
    let dividiu = false;
    for (const nome of ordem)
      for (const comando of dados.get(nome) ?? []) {
        if (Buffer.byteLength(comando) <= limiteComando) linhas.push(comando);
        else {
          dividiu = true;
          for (const parte of dividirRegistro(comando, nome, banco)) linhas.push(parte);
        }
      }
    if (dividiu) {
      if (tabelas.has(passagem)) throw new Error(`O banco já tem uma tabela chamada ${passagem}.`);
      linhas.unshift(`CREATE TABLE ${passagem} (coluna INTEGER, ordem INTEGER, parte BLOB)`);
      linhas.push(`DROP TABLE ${passagem}`);
    }
    const comandos = [
      "PRAGMA defer_foreign_keys=TRUE",
      ...ordem.map((nome) => tabelas.get(nome)),
      ...[linhas, contadores, indices, visoes, gatilhos].flat(),
    ];
    if (comandos.some((comando) => Buffer.byteLength(comando) > limiteComando))
      throw new Error("A estrutura do banco tem um comando grande demais para a hospedagem.");
    return [...comandos, ""].join(";\n");
  } catch (erro) {
    throw new Error(esconderDados(erro.message));
  } finally {
    banco.close();
  }
}

// a primeira linha permite descobrir se o arquivo foi cortado ou alterado
export const selarCopia = (sql) => `${marca}${resumir(sql)}\n${sql}`;
export function lerCopia(texto) {
  if (!texto.startsWith(marca))
    throw new Error("Este arquivo não é uma cópia feita por este portal. Nada foi alterado no banco.");
  const fim = texto.indexOf("\n");
  const sql = texto.slice(fim + 1);
  if (fim < 0 || texto.slice(marca.length, fim).trim() !== resumir(sql))
    throw new Error("O arquivo foi cortado ou foi alterado. Use outra cópia. Nada foi alterado no banco.");
  return sql;
}

// monta a cópia na memória para achar problemas antes de mexer no destino
export function abrirNaMemoria(sql) {
  const banco = new DatabaseSync(":memory:");
  try {
    banco.exec("PRAGMA foreign_keys = OFF");
    banco.exec(sql);
    const integro = banco.prepare("PRAGMA integrity_check").all();
    if (integro.some((item) => item.integrity_check !== "ok"))
      throw new Error("A cópia tem dados danificados.");
    const soltos = banco.prepare("PRAGMA foreign_key_check").all();
    if (soltos.length)
      throw new Error(`A cópia tem registros com vínculos perdidos na tabela ${soltos[0].table}.`);
  } catch (erro) {
    banco.close();
    throw new Error(esconderDados(erro.message));
  }
  return {
    consultar: async (consulta) => banco.prepare(consulta).all(),
    fechar: () => banco.close(),
  };
}

export const listarObjetos = (banco) =>
  banco.consultar(`SELECT type AS tipo, name AS nome FROM sqlite_master
    WHERE name NOT LIKE 'sqlite\\_%' ESCAPE '\\' AND name NOT LIKE '\\_cf\\_%' ESCAPE '\\' ORDER BY type, name`);

async function contarTabelas(banco) {
  const nomes = (await listarObjetos(banco)).filter(({ tipo }) => tipo === "table").map(({ nome }) => nome);
  const totais = new Map();
  // uma consulta aceita no máximo cem colunas
  for (let inicio = 0; inicio < nomes.length; inicio += 90) {
    const parte = nomes.slice(inicio, inicio + 90);
    const [linha] = await banco.consultar(
      `SELECT ${parte.map((nome, indice) => `(SELECT COUNT(*) FROM ${nomeSql(nome)}) AS t${indice}`).join(", ")}`,
    );
    parte.forEach((nome, indice) => totais.set(nome, linha[`t${indice}`]));
  }
  return totais;
}

// uma tabela que falta em um dos lados aparece com -1
export async function conferirContagens(origem, destino) {
  const [antes, depois] = [await contarTabelas(origem), await contarTabelas(destino)];
  return [...new Set([...antes.keys(), ...depois.keys()])].sort().map((tabela) => ({
    tabela,
    origem: antes.get(tabela) ?? -1,
    destino: depois.get(tabela) ?? -1,
  }));
}

export async function abrirLocal(pasta = process.cwd()) {
  const { env, dispose } = await getPlatformProxy({
    configPath: path.join(pasta, "wrangler.jsonc"),
    persist: { path: path.join(pasta, ".wrangler/state/v3") },
    remoteBindings: false,
  });
  return {
    nome: "banco local",
    remoto: false,
    consultar: async (sql) => (await env.DB.prepare(sql).all()).results,
    // tudo entra junto ou nada entra
    importar: async (sql) => {
      await env.DB.batch(separarComandos(sql).map((comando) => env.DB.prepare(comando)));
    },
    exportar: () => exportarLocal(env.DB),
    fechar: dispose,
  };
}

// a exportação oficial arredonda números grandes e troca alguns textos com barra ou caractere nulo
export async function exportarLocal(d1) {
  const consultar = async (sql) => (await d1.prepare(sql).all()).results;
  const objetos = await consultar(`SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL
    AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' AND name NOT LIKE '\\_cf\\_%' ESCAPE '\\' ORDER BY rowid`);
  const tabelas = [];
  for (const { name } of objetos.filter(({ type }) => type === "table")) {
    const colunas = await consultar(`PRAGMA table_info(${nomeSql(name)})`);
    tabelas.push({ nome: name, colunas: colunas.map((coluna) => coluna.name) });
  }
  const contador = await consultar("SELECT name FROM sqlite_master WHERE name = 'sqlite_sequence'");
  if (contador.length) tabelas.push({ nome: "sqlite_sequence", colunas: ["name", "seq"] });
  // lê todas as tabelas no mesmo instante
  const respostas = tabelas.length
    ? await d1.batch(tabelas.map(({ nome, colunas }) => d1.prepare(lerLinhas(nome, colunas))))
    : [];
  const comandos = objetos.filter(({ type }) => type === "table").map(({ sql }) => sql);
  respostas.forEach(({ results }, indice) => {
    const { nome, colunas } = tabelas[indice];
    if (nome === "sqlite_sequence") comandos.push("DELETE FROM sqlite_sequence");
    for (const linha of results) comandos.push(escreverLinha(nome, colunas, Object.values(linha)));
  });
  comandos.push(...objetos.filter(({ type }) => type !== "table").map(({ sql }) => sql));
  return comandos.map((comando) => `${comando};\n`).join("");
}

// chama o programa oficial sem mostrar o endereço temporário da cópia na tela
function executarOficial(argumentos, pasta) {
  return new Promise((resolver, recusar) => {
    const processo = spawn(
      process.execPath,
      [path.join(pasta, "node_modules/wrangler/bin/wrangler.js"), ...argumentos],
      {
        cwd: pasta,
        stdio: ["ignore", "pipe", "pipe"],
        env: { ...process.env, WRANGLER_WRITE_LOGS: "false", WRANGLER_HIDE_BANNER: "true" },
      },
    );
    const partes = [];
    let erros = "";
    processo.stdout.on("data", (parte) => partes.push(parte));
    processo.stderr.on("data", (parte) => (erros += parte));
    processo.on("error", recusar);
    processo.on("close", (codigo) => {
      const saida = Buffer.concat(partes).toString("utf8");
      if (codigo === 0) return resolver(saida);
      recusar(new Error(esconderDados(`${erros}\n${saida}`).replace(/https?:\/\/\S+/g, "[endereço]").trim().slice(-2000)));
    });
  });
}

export function abrirRemoto({ pasta = process.cwd(), executar = (itens) => executarOficial(itens, pasta) } = {}) {
  const arquivo = path.join(pasta, "wrangler.jsonc");
  const configuracao = unstable_readConfig({ config: arquivo, env: "producao" });
  conferirProducao(configuracao);
  const destino = ["DB", "--config", arquivo, "--env", "producao", "--remote"];
  // o arquivo de passagem fica em uma pasta só do dono e sai no fim
  const comArquivo = async (tarefa) => {
    const reserva = await mkdtemp(path.join(pasta, "copias", ".passagem-"));
    try {
      return await tarefa(path.join(reserva, "banco.sql"));
    } finally {
      await rm(reserva, { recursive: true, force: true });
    }
  };
  return {
    nome: configuracao.d1_databases.find((item) => item.binding === "DB").database_name,
    remoto: true,
    consultar: async (sql) => {
      const saida = await executar(["d1", "execute", ...destino, "--json", "--command", sql.replace(/\s+/g, " ")]);
      return JSON.parse(saida.slice(saida.indexOf("[")))[0].results;
    },
    importar: (sql) =>
      comArquivo(async (caminho) => {
        await writeFile(caminho, sql, { flag: "wx", mode: 0o600 });
        await executar(["d1", "execute", ...destino, "--yes", "--file", caminho]);
      }),
    exportar: () =>
      comArquivo(async (caminho) => {
        await writeFile(caminho, "", { flag: "wx", mode: 0o600 });
        await executar(["d1", "export", ...destino, "--skip-confirmation", "--output", caminho]);
        return readFile(caminho, "utf8");
      }),
    fechar: async () => {},
  };
}
