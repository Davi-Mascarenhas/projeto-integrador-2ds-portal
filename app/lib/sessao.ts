import { AsyncLocalStorage } from "node:async_hooks";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  ConfiguracaoPainelInvalida,
  segredoSessao,
  garantirAcessos,
  confirmarSenhaDoAcesso,
  type AcessoSalvo,
} from "./senhas-painel";
import { titularDaSenha } from "./regras-acesso";
import { obterCargo } from "./cargos";
import { getD1 } from "../../db";
import { obterPermissoesCargo } from "./permissoes-cargos";
import type { PermissoesCargo } from "./cargos";

// define o nome e a duração do cookie de sessão
export const NOME_COOKIE_SESSAO = "gecep_sessao";
const DURACAO_SESSAO = 60 * 60 * 8;
// transforma textos em bytes
const codificador = new TextEncoder();

// define o usuário guardado pela sessão
export type UsuarioPainel = {
  nome: string;
  cargo: string;
  acessoId: number;
  versao: number;
  entradaId: number;
  permissoes: PermissoesCargo;
  titular: boolean;
  provisoria: boolean;
};

// vale por um único pedido e guarda o resultado da conferência da sessão
export const conferenciaDaSessao = new AsyncLocalStorage<{
  falha?: SessaoIndisponivel;
  usuario?: UsuarioPainel | null;
  provisoria?: boolean;
}>();

// separa a queda do banco de uma sessão que já não vale
export class SessaoIndisponivel extends Error {
  constructor(causa: unknown) {
    super("O banco não respondeu durante a conferência da sessão.", { cause: causa });
    this.name = "SessaoIndisponivel";
    const conferencia = conferenciaDaSessao.getStore();
    if (conferencia) conferencia.falha = this;
  }
}

// quem não aceita a senha provisória de propósito trata essa sessão como a de um visitante
type OpcoesSessao = { aceitarProvisoria?: boolean };

// verifica se existe uma sessão válida
export async function obterUsuarioPainel({
  aceitarProvisoria = false,
}: OpcoesSessao = {}): Promise<UsuarioPainel | null> {
  // lê o token guardado no cookie
  const armazenamento = await cookies();
  const token = armazenamento.get(NOME_COOKIE_SESSAO)?.value;
  if (!token) return null;
  const usuario = await obterUsuarioPeloToken(token);
  if (!usuario?.provisoria || aceitarProvisoria) return usuario;
  const conferencia = conferenciaDaSessao.getStore();
  if (conferencia) conferencia.provisoria = true;
  return null;
}

// confere antes de abrir o painel, porque a página começa a ser enviada antes da leitura
export async function conferirSessaoDoPedido(request: Request) {
  const cookie = request.headers
    .get("cookie")
    ?.split(";")
    .map((parte) => parte.trim())
    .find((parte) => parte.startsWith(`${NOME_COOKIE_SESSAO}=`));
  if (!cookie) return null;
  let token: string;
  try {
    token = decodeURIComponent(cookie.slice(NOME_COOKIE_SESSAO.length + 1));
  } catch {
    // a própria página recusa um cookie quebrado
    return null;
  }
  return obterUsuarioPeloToken(token);
}

// permite conferir a mesma sessão no servidor e nas páginas
export async function obterUsuarioPeloToken(token: string): Promise<UsuarioPainel | null> {
  let conteudo: string | false;
  try {
    conteudo = await tokenValido(token);
  } catch {
    // cookies incompletos ou adulterados são tratados como sessão ausente
    return null;
  }
  if (!conteudo) return null;
  const [tipo, validade, id, versao, entrada] = conteudo.split(":");
  if (
    tipo !== "cargo" ||
    !validade ||
    !/^\d+$/.test(id || "") ||
    !/^\d+$/.test(versao || "") ||
    !/^\d+$/.test(entrada || "")
  )
    return null;
  try {
    await garantirAcessos();
    // confere a conta e a entrada em uma consulta sem carregar a senha
    const acesso = await getD1()
      .prepare(
        `SELECT a.id, a.nome, a.cargo, a.vaga, a.versao, a.provisoria
         FROM acessos_painel a JOIN entradas_painel e ON e.acesso_id = a.id
         WHERE a.id = ? AND a.versao = ? AND e.id = ? AND e.encerrada_em IS NULL`,
      )
      .bind(Number(id), Number(versao), Number(entrada))
      .first<Pick<AcessoSalvo, "id" | "nome" | "cargo" | "vaga" | "versao" | "provisoria">>();
    if (!acesso || !obterCargo(acesso.cargo)) return null;
    return {
      nome: acesso.nome,
      titular: titularDaSenha(acesso.cargo, acesso.vaga),
      provisoria: Boolean(acesso.provisoria),
      cargo: acesso.cargo,
      acessoId: acesso.id,
      versao: acesso.versao,
      entradaId: Number(entrada),
      permissoes: await obterPermissoesCargo(acesso.cargo),
    };
  } catch (erro) {
    if (erro instanceof ConfiguracaoPainelInvalida) return null;
    // sem o banco não dá para aceitar nem encerrar a sessão
    throw new SessaoIndisponivel(erro);
  }
}

// exige uma sessão válida antes de abrir o painel
export async function exigirUsuarioPainel(retorno: string) {
  // a página já começou a ser enviada e por isso usa a leitura feita no início do pedido
  const usuario =
    conferenciaDaSessao.getStore()?.usuario ??
    (await obterUsuarioPainel({ aceitarProvisoria: true }));
  // a senha pessoal é criada na página inicial e as outras não abrem antes dela
  if (usuario?.provisoria && retorno !== "/painel") redirect("/painel");
  if (usuario) return usuario;
  redirect(`/login?returnTo=${encodeURIComponent(caminhoSeguro(retorno))}`);
}

// cria o código guardado no navegador depois do login
export async function criarTokenSessao(
  acesso: Pick<AcessoSalvo, "id" | "versao">,
  entradaId: number,
) {
  // exige um segredo configurado no ambiente
  const segredo = obterSegredo();
  if (!segredo) throw new Error("Defina SESSION_SECRET antes de usar o painel.");

  // cria o conteúdo e sua assinatura
  const validade = Math.floor(Date.now() / 1000) + DURACAO_SESSAO;
  const conteudo = `cargo:${validade}:${acesso.id}:${acesso.versao}:${entradaId}`;
  const assinatura = await assinar(conteudo, segredo);
  return `${conteudo}.${assinatura}`;
}

// compara a senha recebida sem revelar diferenças de tempo
export async function validarSenhaAdministrativa(senhaRecebida: string) {
  const usuario = await obterUsuarioPainel();
  return Boolean(
    usuario && (await confirmarSenhaDoAcesso(senhaRecebida, usuario.acessoId, usuario.versao)),
  );
}

// impede redirecionamentos para endereços externos
export function caminhoSeguro(valor: string) {
  if (!valor.startsWith("/") || valor.startsWith("//")) return "/painel";
  try {
    const url = new URL(valor, "https://portal.local");
    if (url.origin !== "https://portal.local" || url.pathname.startsWith("//")) return "/painel";
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return "/painel";
  }
}

// verifica a validade e a assinatura do token
async function tokenValido(token: string) {
  const ultimoPonto = token.lastIndexOf(".");
  if (ultimoPonto < 0) return false;

  // separa o conteúdo da assinatura
  const conteudo = token.slice(0, ultimoPonto);
  const assinaturaRecebida = token.slice(ultimoPonto + 1);
  const validade = Number(conteudo.split(":")[1]);
  const segredo = obterSegredo();
  if (!segredo || !Number.isFinite(validade) || validade < Date.now() / 1000) return false;

  // confirma a assinatura com a chave secreta
  const chave = await criarChave(segredo, ["verify"]);
  const confere = await crypto.subtle.verify(
    "HMAC",
    chave,
    base64UrlParaBytes(assinaturaRecebida),
    codificador.encode(conteudo),
  );
  return confere ? conteudo : false;
}

// assina o conteúdo da sessão
async function assinar(conteudo: string, segredo: string) {
  const chave = await criarChave(segredo, ["sign"]);
  const assinatura = await crypto.subtle.sign("HMAC", chave, codificador.encode(conteudo));
  return bytesParaBase64Url(new Uint8Array(assinatura));
}

// cria uma chave segura para assinar ou verificar
function criarChave(segredo: string, usos: KeyUsage[]) {
  return crypto.subtle.importKey(
    "raw",
    codificador.encode(segredo),
    { name: "HMAC", hash: "SHA-256" },
    false,
    usos,
  );
}

// lê o segredo da sessão
function obterSegredo() {
  return segredoSessao();
}

// transforma bytes em texto seguro para endereço
function bytesParaBase64Url(bytes: Uint8Array) {
  let texto = "";
  bytes.forEach((byte) => {
    texto += String.fromCharCode(byte);
  });
  return btoa(texto).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

// transforma o texto da assinatura em bytes
function base64UrlParaBytes(texto: string) {
  // restaura os caracteres e o preenchimento do base64
  const base64 = texto
    .replace(/-/g, "+")
    .replace(/_/g, "/")
    .padEnd(Math.ceil(texto.length / 4) * 4, "=");
  const binario = atob(base64);
  return Uint8Array.from(binario, (caractere) => caractere.charCodeAt(0));
}
