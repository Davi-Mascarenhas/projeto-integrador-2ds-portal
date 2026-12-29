import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { pathToFileURL } from "node:url";
import { realpathSync } from "node:fs";
import {
  abrirLocal,
  abrirNaMemoria,
  abrirRemoto,
  conferirContagens,
  esconderDados,
  lerCopia,
  listarObjetos,
} from "./lib/ordenar-copia.mjs";

async function perguntarNoTerminal(texto) {
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  try {
    // sem resposta a restauração é cancelada
    return await Promise.race([
      terminal.question(texto),
      new Promise((resolver) => terminal.once("close", () => resolver(""))),
    ]);
  } finally {
    terminal.close();
  }
}

// o portal publicado só abre com as migrações registradas
async function conferirParaHospedagem(copia, avisar) {
  const nomes = (await listarObjetos(copia)).map(({ nome }) => nome);
  const [{ total }] = nomes.includes("d1_migrations")
    ? await copia.consultar("SELECT COUNT(*) AS total FROM d1_migrations")
    : [{ total: 0 }];
  if (!total)
    throw new Error(
      "Esta cópia não tem o registro das migrações. No computador de origem, execute npm run db:migrate:local e copie de novo. Nada foi alterado no banco.",
    );
  const antigas = nomes.includes("acessos_painel")
    ? await copia.consultar(
        "SELECT cargo FROM acessos_painel WHERE resumo LIKE 'pbkdf2-sha256$600000$%' ORDER BY cargo",
      )
    : [];
  if (antigas.length)
    avisar(
      `Contas com senha no formato antigo: ${antigas.map(({ cargo }) => cargo).join(", ")}. ` +
        "Elas não entram na hospedagem. Cada pessoa precisa entrar uma vez no portal local antes de uma nova cópia.",
    );
}

// diz o que sobrou no destino sem apagar nada
async function explicarFalha(destino, erro) {
  const motivo = esconderDados(erro.message);
  let sobra;
  try {
    sobra = (await listarObjetos(destino)).length;
  } catch {
    sobra = -1;
  }
  if (!sobra)
    return new Error(
      `A restauração falhou. Nada foi gravado e o banco continua vazio. Corrija a causa e tente de novo.\nMotivo: ${motivo}`,
    );
  return new Error(
    `A restauração falhou e ${destino.nome} ${sobra > 0 ? "FICOU INCOMPLETO" : "PODE TER FICADO INCOMPLETO"}.\n` +
      "Não use o portal com esse banco. Nada foi apagado, e o arquivo da cópia continua inteiro.\n" +
      (destino.remoto
        ? "Crie outro banco vazio na hospedagem, atualize wrangler.jsonc e tente restaurar de novo (mais detalhes em docs-dev/recuperacao.md, se você tiver a pasta)."
        : "Renomeie .wrangler/state/v3/d1 para guardar o estado atual e restaure de novo em um banco vazio (mais detalhes em docs-dev/recuperacao.md, se você tiver a pasta).") +
      `\nMotivo: ${motivo}`,
  );
}

export async function restaurarBanco(
  texto,
  destino,
  { perguntar = perguntarNoTerminal, avisar = console.warn, informar = () => {} } = {},
) {
  const sql = lerCopia(texto);
  const copia = abrirNaMemoria(sql);
  try {
    if (destino.remoto) {
      await conferirParaHospedagem(copia, avisar);
      const resposta = await perguntar(
        `A cópia será gravada na hospedagem. Digite ${destino.nome} para continuar: `,
      );
      if (resposta.trim() !== destino.nome)
        throw new Error("Restauração cancelada. Nada foi alterado no banco.");
    }
    if ((await listarObjetos(destino)).length)
      throw new Error(
        destino.remoto
          ? "O banco de destino já tem dados ou tabelas. A restauração só aceita um banco vazio. Nada foi alterado. Crie um banco vazio na hospedagem, atualize wrangler.jsonc e rode de novo (mais detalhes em docs-dev/recuperacao.md, se você tiver a pasta)."
          : "O banco de destino já tem dados ou tabelas. A restauração só aceita um banco vazio. Nada foi alterado. Pare o portal, renomeie .wrangler/state/v3/d1 para guardar o banco atual e rode de novo (mais detalhes em docs-dev/recuperacao.md, se você tiver a pasta).",
      );
    informar("Restaurando. Pode levar alguns minutos. Não feche esta janela.");
    try {
      await destino.importar(sql);
      return await conferirResultado(copia, destino);
    } catch (erro) {
      throw await explicarFalha(destino, erro);
    }
  } finally {
    copia.fechar();
  }
}

async function conferirResultado(copia, destino) {
  const contagens = await conferirContagens(copia, destino);
  const diferentes = contagens.filter((item) => item.origem !== item.destino);
  if (diferentes.length)
    throw new Error(`Quantidade diferente em: ${diferentes.map((item) => item.tabela).join(", ")}`);
  const comparar = async (ler) =>
    JSON.stringify(await ler(copia)) === JSON.stringify(await ler(destino));
  if (!(await comparar(listarObjetos))) throw new Error("Faltam índices ou gatilhos.");
  // sem os contadores um registro novo poderia repetir um número já usado
  const contador = await copia.consultar("SELECT name FROM sqlite_master WHERE name = 'sqlite_sequence'");
  if (
    contador.length &&
    !(await comparar((banco) => banco.consultar("SELECT name, seq FROM sqlite_sequence ORDER BY name, seq")))
  )
    throw new Error("Os contadores de registros não são iguais aos da cópia.");
  return contagens;
}

async function principal(argumentos) {
  const arquivos = argumentos.filter((item) => !item.startsWith("--"));
  const opcoes = argumentos.filter((item) => item.startsWith("--"));
  if (arquivos.length !== 1 || opcoes.length > 1 || (opcoes.length && opcoes[0] !== "--remoto"))
    throw new Error("Use npm run db:restaurar -- <arquivo> e acrescente --remoto só para a hospedagem.");
  let texto;
  try {
    texto = await readFile(arquivos[0], "utf8");
  } catch {
    throw new Error(`Não foi possível abrir o arquivo ${arquivos[0]}. Confira o caminho.`);
  }
  lerCopia(texto);
  if (opcoes.length) await mkdir(path.resolve("copias"), { recursive: true, mode: 0o700 });
  const destino = opcoes.length ? abrirRemoto() : await abrirLocal();
  try {
    const contagens = await restaurarBanco(texto, destino, { informar: console.log });
    const linhas = contagens.reduce((total, item) => total + item.destino, 0);
    console.log(`Restauração conferida em ${destino.nome}: ${contagens.length} tabelas e ${linhas} registros.`);
    console.log(
      destino.remoto
        ? "Confira também os arquivos enviados pelo painel e, se precisar devolvê-los, envie a cópia do R2 com rclone antes de publicar (mais detalhes em docs-dev/recuperacao.md, se você tiver a pasta)."
        : "Confira também os arquivos enviados pelo painel: se precisar restaurá-los, renomeie .wrangler/state/v3/r2 e coloque a cópia no lugar antes de abrir o portal (mais detalhes em docs-dev/recuperacao.md, se você tiver a pasta).",
    );
  } finally {
    await destino.fechar();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href)
  await principal(process.argv.slice(2)).catch((erro) => {
    console.error(erro.message);
    process.exitCode = 1;
  });
