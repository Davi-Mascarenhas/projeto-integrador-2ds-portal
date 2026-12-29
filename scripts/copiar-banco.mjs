import { mkdir, open, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { realpathSync } from "node:fs";
import {
  abrirLocal,
  abrirNaMemoria,
  abrirRemoto,
  conferirContagens,
  ordenarCopia,
  selarCopia,
} from "./lib/ordenar-copia.mjs";

// devolve o texto da cópia só depois de abrir e conferir o conteúdo
export async function copiarBanco(origem, avisar = console.warn) {
  const sql = ordenarCopia(await origem.exportar());
  const copia = abrirNaMemoria(sql);
  try {
    const contagens = await conferirContagens(origem, copia);
    if (!contagens.length) throw new Error("O banco está vazio. Não há o que copiar.");
    if (contagens.some((item) => item.origem < 0 || item.destino < 0))
      throw new Error("A cópia não trouxe todas as tabelas. Tente de novo.");
    const diferentes = contagens.filter((item) => item.origem !== item.destino);
    if (diferentes.length)
      avisar(
        `O banco recebeu alterações durante a cópia em: ${diferentes.map((item) => item.tabela).join(", ")}. ` +
          "Se precisar delas, copie de novo com o portal parado.",
      );
  } finally {
    copia.fechar();
  }
  return selarCopia(sql);
}

const existe = (arquivo) =>
  stat(arquivo).then(
    () => true,
    (erro) => {
      if (erro.code === "ENOENT") return false;
      throw erro;
    },
  );

// só quem cria o arquivo incompleto pode usar o nome final correspondente
async function reservarNome(arquivo) {
  const { dir, name, ext } = path.parse(arquivo);
  for (let numero = 1; ; numero += 1) {
    const final = numero === 1 ? arquivo : path.join(dir, `${name}-${numero}${ext}`);
    const parcial = `${final}.incompleto`;
    let saida;
    try {
      saida = await open(parcial, "wx", 0o600);
    } catch (erro) {
      if (erro.code === "EEXIST") continue;
      throw erro;
    }
    // confere depois da reserva para outro comando não ocupar o nome no intervalo
    try {
      if (!(await existe(final))) return { final, parcial, saida };
    } catch (erro) {
      await saida.close();
      await rm(parcial, { force: true });
      throw erro;
    }
    await saida.close();
    await rm(parcial, { force: true });
  }
}

// devolve o nome gravado, que só aparece quando o arquivo está completo no disco
export async function salvarCopia(arquivo, texto) {
  let reserva;
  try {
    reserva = await reservarNome(arquivo);
    try {
      await reserva.saida.writeFile(texto);
      await reserva.saida.sync();
    } finally {
      await reserva.saida.close();
    }
    await rename(reserva.parcial, reserva.final);
    return reserva.final;
  } catch (erro) {
    const sobrou = reserva
      ? await rm(reserva.parcial, { force: true }).then(() => "", () => ` Apague ${reserva.parcial}.`)
      : "";
    throw new Error(
      erro.code === "ENOSPC"
        ? `Faltou espaço no disco. Não há cópia nova. Libere espaço e tente de novo.${sobrou}`
        : `Não foi possível gravar o arquivo (${erro.code}). Não há cópia nova.${sobrou}`,
    );
  }
}

async function principal(argumentos) {
  if (argumentos.length > 1 || (argumentos.length && argumentos[0] !== "--remoto"))
    throw new Error("Use npm run db:copiar ou npm run db:copiar -- --remoto.");
  // a cópia tem contas e mensagens e só o dono pode abrir
  const pasta = path.resolve("copias");
  await mkdir(pasta, { recursive: true, mode: 0o700 });
  const origem = argumentos.length ? abrirRemoto() : await abrirLocal();
  try {
    console.log(`Copiando ${origem.nome}. Aguarde até a mensagem final.`);
    const texto = await copiarBanco(origem);
    const horario = new Date().toLocaleString("sv-SE", { timeZone: "America/Sao_Paulo" }).replace(/\D/g, "-");
    const nome = path.join(pasta, `portal-${origem.remoto ? "producao" : "local"}-${horario}.sql`);
    const arquivo = await salvarCopia(nome, texto);
    console.log(`Cópia conferida e salva em: ${arquivo}`);
    console.log("Ela contém contas e mensagens. Guarde em local protegido e não envie ao GitHub.");
    console.log(
      origem.remoto
        ? "Os arquivos enviados pelo painel não fazem parte desta cópia. Copie também o espaço R2 com rclone para o mesmo local protegido (mais detalhes em docs-dev/recuperacao.md, se você tiver a pasta)."
        : "Os arquivos enviados pelo painel não fazem parte desta cópia. Com o portal parado, copie também a pasta .wrangler/state/v3/r2 para o mesmo local protegido (mais detalhes em docs-dev/recuperacao.md, se você tiver a pasta).",
    );
  } finally {
    await origem.fechar();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href)
  await principal(process.argv.slice(2)).catch((erro) => {
    console.error(`${erro.message}\nA cópia não foi feita.`);
    process.exitCode = 1;
  });
