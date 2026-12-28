import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";

// exige um banco separado antes de enviar o portal ou aplicar as migrações
export function conferirProducao(config, simulacao = false) {
  const banco = config.d1_databases?.find((item) => item.binding === "DB");
  if (config.vars?.AMBIENTE !== "producao" || !banco || banco.database_name === "portal-gecep-local")
    throw new Error("Confira o ambiente de produção e o banco D1 no wrangler.jsonc.");

  const id = banco.database_id;
  const formato = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
  if ((!simulacao || id) && (!formato.test(id) || /^00000000-0000-[04]000-[08]000-000000000000$/.test(id)))
    throw new Error("Informe o database_id do D1 de produção no wrangler.jsonc antes de publicar.");

  if (!config.r2_buckets?.some((item) => item.binding === "BUCKET" && item.bucket_name))
    throw new Error("Configure o armazenamento privado de arquivos no ambiente de produção.");
  if (!config.ratelimits?.some((item) => item.name === "LIMITE_LOGIN"))
    throw new Error("Configure o limite de tentativas de login em produção.");

  // as credenciais ficam no provedor e nunca no arquivo de publicação
  for (const nome of ["ADMIN_LOGIN", "ADMIN_PASSWORD", "SESSION_SECRET"]) {
    if (!config.secrets?.required?.includes(nome) || nome in config.vars)
      throw new Error(`Configure ${nome} como segredo do servidor.`);
  }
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
  if (simulacao)
    console.log("Simulação local. O banco, os arquivos e os segredos da conta ainda precisam ser conferidos.");
}
