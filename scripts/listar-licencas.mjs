import { realpathSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const MARCADOR_INICIO = "<!-- inicio-lista-licencas -->";
const MARCADOR_FIM = "<!-- fim-lista-licencas -->";

const compararTexto = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// extrai todos os pacotes únicos do package-lock.json sem depender do sistema operacional
export function coletarPacotes(lock) {
  const porChave = new Map();
  for (const [caminho, info] of Object.entries(lock.packages ?? {})) {
    if (!caminho) continue;
    const partes = caminho.split("node_modules/");
    const nome = info.name || partes[partes.length - 1];
    const versao = info.version || "desconhecida";
    const chave = `${nome}@${versao}`;
    const licenca = info.license || "Não informada";
    const producao = !info.dev;
    const opcional = Boolean(info.optional);
    const existente = porChave.get(chave);
    if (!existente) {
      porChave.set(chave, { nome, versao, licenca, producao, opcional });
    } else {
      if (producao) existente.producao = true;
      if (!opcional) existente.opcional = false;
    }
  }
  return [...porChave.values()].sort(
    (a, b) => compararTexto(a.nome, b.nome) || compararTexto(a.versao, b.versao),
  );
}

function rotuloUso(pacote) {
  const base = pacote.producao ? "produção" : "desenvolvimento";
  return pacote.opcional ? `${base} (opcional)` : base;
}

// gera a tabela determinística de licenças a partir do lockfile
export function gerarSecaoLicencas(lock) {
  const pacotes = coletarPacotes(lock);
  const contagem = new Map();
  for (const pacote of pacotes) {
    contagem.set(pacote.licenca, (contagem.get(pacote.licenca) ?? 0) + 1);
  }
  const resumo = [...contagem.entries()].sort(
    (a, b) => b[1] - a[1] || compararTexto(a[0], b[0]),
  );

  const linhas = [
    `Total de pacotes únicos no \`package-lock.json\`: **${pacotes.length}**.`,
    "",
    "### Resumo por licença",
    "",
    "| Licença | Pacotes |",
    "|---|---:|",
    ...resumo.map(([licenca, total]) => `| ${licenca} | ${total} |`),
    "",
    "### Lista completa de pacotes",
    "",
    "| Pacote | Versão | Licença | Uso |",
    "|---|---|---|---|",
    ...pacotes.map(
      (pacote) => `| \`${pacote.nome}\` | ${pacote.versao} | ${pacote.licenca} | ${rotuloUso(pacote)} |`,
    ),
  ];

  return linhas.join("\n");
}

// substitui apenas o trecho gerado mantendo o restante do documento intacto
export function atualizarDocumentoLicencas(documento, secao) {
  const inicio = documento.indexOf(MARCADOR_INICIO);
  const fim = documento.indexOf(MARCADOR_FIM);
  if (inicio < 0 || fim < 0 || fim < inicio)
    throw new Error("Marcadores de lista de licenças não encontrados em docs/licencas.md.");
  const antes = documento.slice(0, inicio + MARCADOR_INICIO.length);
  const depois = documento.slice(fim);
  return `${antes}\n\n${secao}\n\n${depois}`;
}

async function executar() {
  const lock = JSON.parse(await readFile("package-lock.json", "utf8"));
  const secao = gerarSecaoLicencas(lock);
  if (process.argv.includes("--stdout")) {
    process.stdout.write(`${secao}\n`);
    return;
  }

  const caminho = "docs/licencas.md";
  const atual = (await readFile(caminho, "utf8")).replace(/\r\n/g, "\n");
  const atualizado = atualizarDocumentoLicencas(atual, secao);
  if (process.argv.includes("--conferir")) {
    if (atual !== atualizado) {
      console.error("docs/licencas.md está desatualizado. Execute: node scripts/listar-licencas.mjs");
      process.exit(1);
    }
    console.log("Lista de licenças conferida: OK");
    return;
  }

  await writeFile(caminho, atualizado, "utf8");
  console.log("Lista de licenças atualizada em docs/licencas.md.");
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await executar();
}
