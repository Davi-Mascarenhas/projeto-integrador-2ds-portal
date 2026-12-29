import { existsSync } from "node:fs";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";

const formatoUuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
const uuidNulo = /^00000000-0000-[04]000-[08]000-000000000000$/;
const segredosObrigatorios = ["ADMIN_LOGIN", "ADMIN_PASSWORD", "SESSION_SECRET"];
const exemplosDesenvolvimento = [
  "Nome a inserir",
  "Turma a inserir",
  "Apoio a uma atividade estudantil",
  "Doação destinada a projeto",
  "Materiais para evento",
  "Materiais gráficos",
  "Arrecadação de campanha estudantil",
];

function conferirRotasHttps(config, nomeAmbiente) {
  const rotas = Array.isArray(config.routes) ? config.routes : config.route ? [config.route] : [];
  for (const rota of rotas) {
    const padrao = typeof rota === "string" ? rota : rota?.pattern;
    if (typeof padrao === "string" && /^http:\/\//i.test(padrao.trim()))
      throw new Error(`O ambiente de ${nomeAmbiente} exige HTTPS em todas as rotas.`);
  }
}

function conferirLimiteLogin(config, nomeAmbiente) {
  const limite = config.ratelimits?.find((item) => item.name === "LIMITE_LOGIN");
  if (!limite)
    throw new Error(`Configure o limite de tentativas de login em ${nomeAmbiente}.`);
  if (
    limite.simple !== undefined &&
    (!(limite.simple?.limit > 0) || !(limite.simple?.period > 0))
  ) {
    throw new Error(`Configure um limite de tentativas de login válido em ${nomeAmbiente}.`);
  }
  return limite;
}

function conferirSegredos(config) {
  // as credenciais ficam no provedor e nunca no arquivo de publicação
  for (const nome of segredosObrigatorios) {
    if (!config.secrets?.required?.includes(nome) || (config.vars && nome in config.vars))
      throw new Error(`Configure ${nome} como segredo do servidor.`);
  }
}

function conferirUuid(id, simulacao, nomeAmbiente) {
  if ((!simulacao || id) && (!formatoUuid.test(id ?? "") || uuidNulo.test(id ?? "")))
    throw new Error(`Informe o database_id do D1 de ${nomeAmbiente} no wrangler.jsonc antes de publicar.`);
}

// exige um banco separado, https, limite de login e arquivos antes de publicar
export function conferirProducao(config, simulacao = false) {
  const banco = config.d1_databases?.find((item) => item.binding === "DB");
  if (
    config.vars?.AMBIENTE !== "producao" ||
    !banco ||
    !banco.database_name ||
    banco.database_name === "portal-gecep-local"
  ) {
    throw new Error(
      "Confira o ambiente de produção (AMBIENTE=producao para impor HTTPS) e o banco D1 no wrangler.jsonc.",
    );
  }

  conferirRotasHttps(config, "produção");
  if (config.preview_urls === true)
    throw new Error("Desative preview_urls no ambiente de produção.");

  conferirUuid(banco.database_id, simulacao, "produção");

  if (!config.r2_buckets?.some((item) => item.binding === "BUCKET" && item.bucket_name))
    throw new Error("Configure o armazenamento privado de arquivos no ambiente de produção.");
  conferirLimiteLogin(config, "produção");
  conferirSegredos(config);
}

// impede que homologação aponte para o banco, os arquivos ou os limites de produção
export function conferirHomologacao(homologacao, producao, simulacao = false) {
  if (!homologacao || !homologacao.name || (producao?.name && homologacao.name === producao.name))
    throw new Error("Configure um nome próprio para o ambiente de homologação no wrangler.jsonc.");

  if (homologacao.vars?.AMBIENTE !== "producao") {
    throw new Error(
      "Homologação precisa usar AMBIENTE=producao para manter HTTPS, cookies seguros e regras de produção.",
    );
  }
  conferirRotasHttps(homologacao, "homologação");

  const banco = homologacao.d1_databases?.find((item) => item.binding === "DB");
  const bancoProducao = producao?.d1_databases?.find((item) => item.binding === "DB");
  if (!banco || !banco.database_name || banco.database_name === "portal-gecep-local")
    throw new Error("Configure um banco D1 próprio para o ambiente de homologação.");
  if (bancoProducao?.database_name && banco.database_name === bancoProducao.database_name)
    throw new Error("Homologação não pode usar o mesmo banco D1 de produção.");
  conferirUuid(banco.database_id, simulacao, "homologação");
  if (
    banco.database_id &&
    bancoProducao?.database_id &&
    banco.database_id === bancoProducao.database_id
  ) {
    throw new Error("Homologação não pode usar o mesmo database_id de produção.");
  }

  const bucket = homologacao.r2_buckets?.find((item) => item.binding === "BUCKET" && item.bucket_name);
  const bucketProducao = producao?.r2_buckets?.find((item) => item.binding === "BUCKET");
  if (!bucket)
    throw new Error("Configure o armazenamento privado de arquivos no ambiente de homologação.");
  if (bucketProducao?.bucket_name && bucket.bucket_name === bucketProducao.bucket_name)
    throw new Error("Homologação não pode usar o mesmo espaço de arquivos de produção.");

  const limite = conferirLimiteLogin(homologacao, "homologação");
  const limiteProducao = producao?.ratelimits?.find((item) => item.name === "LIMITE_LOGIN");
  if (
    limite.namespace_id &&
    limiteProducao?.namespace_id &&
    String(limite.namespace_id) === String(limiteProducao.namespace_id)
  ) {
    throw new Error("Homologação precisa usar um namespace próprio no limite de login.");
  }

  conferirSegredos(homologacao);
}

// confere a pasta que será enviada sem mostrar dados privados na saída
export async function conferirPacote(pasta, simulacao) {
  const arquivos = await readdir(pasta, { recursive: true });
  const privado = /(^|[/\\])(\.dev\.vars|\.env|\.git|\.wrangler|\.aws|\.npmrc)([./\\]|$)|\.(sqlite\w*|sql|db|key|pem|p12|pfx)([-.]|$)/i;
  if (arquivos.some((arquivo) => privado.test(arquivo)))
    throw new Error("A compilação contém dados privados. Revise os arquivos antes de publicar.");

  const caminho = join(pasta, "server", "wrangler.json");
  const config = JSON.parse(await readFile(caminho, "utf8"));
  conferirProducao(config, simulacao);

  // garante que nenhum exemplo de desenvolvimento entrou no pacote de produção
  for (const arquivo of arquivos) {
    if (!/\.(m?js|cjs)$/i.test(arquivo)) continue;
    const texto = await readFile(join(pasta, arquivo), "utf8");
    const encontrado = exemplosDesenvolvimento.find((trecho) => texto.includes(trecho));
    if (encontrado) {
      throw new Error(
        `A compilação de produção contém dado fictício de desenvolvimento (${encontrado}) em ${arquivo}.`,
      );
    }
  }

  const caminhoWrangler = join(pasta, "..", "wrangler.jsonc");
  if (existsSync(caminhoWrangler)) {
    const { unstable_readConfig } = await import("wrangler");
    const producao = unstable_readConfig({ config: caminhoWrangler, env: "producao" });
    const homologacao = unstable_readConfig({ config: caminhoWrangler, env: "homologacao" });
    conferirHomologacao(homologacao, producao, true);
  }

  if (simulacao)
    console.log("Simulação local. O banco, os arquivos e os segredos da conta ainda precisam ser conferidos.");
}
