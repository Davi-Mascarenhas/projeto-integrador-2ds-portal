// guarda apenas resumos protegidos das senhas de cada cargo
import { pbkdf2 } from "node:crypto";
import { getD1 } from "../../db";
import { garantirBanco } from "../../db/inicializar";
import { obterAmbiente } from "../../worker/ambiente";
import { obterCargo } from "./cargos";
import { loginValido, normalizarLogin, senhaPermitida } from "./regras-acesso";
import { gerarCodigoOcorrencia, registrar, tipoDoErro } from "./registro";

export type AcessoSalvo = {
  id: number;
  cargo: string;
  vaga: number;
  nome: string;
  login: string;
  login_ambiente: number;
  provisoria: number;
  resumo: string;
  sal: string;
  busca: string;
  versao: number;
};
const texto = new TextEncoder();
export class ConfiguracaoPainelInvalida extends Error {}

export function segredoSessao() {
  const ambiente = obterAmbiente();
  const segredo = ambiente.SESSION_SECRET ?? process.env.SESSION_SECRET ?? "";
  // a chave que assina os acessos precisa ser independente da senha
  if (
    segredo.length < 32 ||
    segredo === "troque-por-uma-frase-longa-e-unica" ||
    segredo === (ambiente.ADMIN_PASSWORD ?? process.env.ADMIN_PASSWORD)
  )
    throw new ConfiguracaoPainelInvalida(
      "Defina uma chave SESSION_SECRET exclusiva com pelo menos 32 caracteres.",
    );
  return segredo;
}
function hex(bytes: ArrayBuffer | Uint8Array) {
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
function comparar(a: string, b: string) {
  let diferenca = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++)
    diferenca |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diferenca === 0;
}

// usa uma chave do servidor para procurar a senha sem testar todos os resumos
export async function buscaSenha(senha: string) {
  const segredo = segredoSessao();
  const chave = await crypto.subtle.importKey(
    "raw",
    texto.encode(segredo),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return hex(await crypto.subtle.sign("HMAC", chave, texto.encode(`senha-painel:${senha}`)));
}
// a hospedagem aceita no máximo 100 mil iterações em cada chamada
const iteracoes = 100000;
const rodadas = 6;
const prefixo = "pbkdf2-sha256-6x100000$";
const prefixoAnterior = "pbkdf2-sha256$600000$";
function calcular(senha: string | Uint8Array, sal: string, total = iteracoes) {
  return new Promise<Uint8Array>((resolver, recusar) => {
    pbkdf2(senha, sal, total, 32, "sha256", (erro, bytes) => {
      if (erro) recusar(erro);
      else resolver(bytes);
    });
  });
}
// o resultado de cada rodada vira a senha da seguinte
async function encadear(senha: string | Uint8Array, sal: string, primeira = 1) {
  let valor = senha;
  for (let rodada = primeira; rodada <= rodadas; rodada++)
    valor = await calcular(valor, `${sal}:${rodada}`);
  return valor as Uint8Array;
}
export async function resumoSenha(senha: string, sal: string) {
  return prefixo + hex(await encadear(senha, sal));
}
export async function prepararSenha(senha: string) {
  const sal = hex(crypto.getRandomValues(new Uint8Array(24)));
  return { sal, resumo: await resumoSenha(senha, sal), busca: await buscaSenha(senha) };
}
export async function conferirSenha(senha: string, acesso: AcessoSalvo | null) {
  const salvo = acesso?.resumo ?? "";
  // os formatos anteriores só servem para conferir senhas que já existiam
  if (acesso && /^[a-f0-9]{64}$/.test(salvo)) {
    const calculado = await calcular(senha, acesso.sal);
    if (comparar(hex(calculado), salvo)) return true;
    // completa as rodadas para o erro ter sempre o mesmo custo
    await encadear(calculado, acesso.sal, 2);
    return false;
  }
  if (acesso && salvo.startsWith(prefixoAnterior) && obterAmbiente().AMBIENTE !== "producao")
    return comparar(prefixoAnterior + hex(await calcular(senha, acesso.sal, 600000)), salvo);
  // sem conta também calcula, para a demora não revelar quais logins existem
  const calculado = await resumoSenha(senha, acesso?.sal ?? "sem-conta");
  return Boolean(acesso) && comparar(calculado, salvo);
}
export function gerarSenhaPainel() {
  return hex(crypto.getRandomValues(new Uint8Array(15)));
}

// lê somente o login principal do arquivo de configuração
export function loginGeralAmbiente() {
  const login = normalizarLogin(obterAmbiente().ADMIN_LOGIN ?? process.env.ADMIN_LOGIN ?? "admin");
  if (!loginValido(login))
    throw new ConfiguracaoPainelInvalida(
      "ADMIN_LOGIN deve conter somente letras minúsculas, sem espaços ou números.",
    );
  return login;
}

// lembra só a configuração inicial do banco sem guardar senhas ou permissões
const loginsPreparados = new WeakMap<D1Database, string>();

export async function garantirAcessos() {
  await garantirBanco();
  const banco = getD1();
  const login = loginGeralAmbiente();
  if (loginsPreparados.get(banco) === login) return;
  if (
    !(await banco
      .prepare("SELECT chave FROM cargas_iniciais WHERE chave = 'acessos-painel-v1'")
      .first())
  ) {
    const senha = obterAmbiente().ADMIN_PASSWORD ?? process.env.ADMIN_PASSWORD ?? "";
    // só um banco novo precisa da senha inicial
    if (!senhaPermitida(senha) || senha === "troque-esta-senha")
      throw new ConfiguracaoPainelInvalida(
        "Defina ADMIN_PASSWORD sem espaços ou underline para criar o primeiro acesso geral.",
      );
    if (obterAmbiente().AMBIENTE === "producao" && senha.length < 12)
      throw new ConfiguracaoPainelInvalida(
        "A primeira senha de produção precisa ter pelo menos 12 caracteres.",
      );
    const protegido = await prepararSenha(senha);
    await banco.batch([
      banco
        .prepare(
          `INSERT INTO acessos_painel (cargo, vaga, nome, login, login_ambiente, resumo, sal, busca)
        SELECT 'geral', 1, 'Administração principal', ?, 1, ?, ?, ? WHERE NOT EXISTS
        (SELECT 1 FROM cargas_iniciais WHERE chave = 'acessos-painel-v1')
        ON CONFLICT(cargo, vaga) DO NOTHING`,
        )
        .bind(login, protegido.resumo, protegido.sal, protegido.busca),
      banco.prepare("INSERT OR IGNORE INTO cargas_iniciais (chave) VALUES ('acessos-painel-v1')"),
    ]);
  }
  await prepararLoginsExistentes(login);
  loginsPreparados.set(banco, login);
}

// acrescenta logins aos acessos antigos sem trocar suas senhas
async function prepararLoginsExistentes(loginPrincipal: string) {
  const banco = getD1();
  type Identificacao = Pick<AcessoSalvo, "id" | "cargo" | "vaga" | "login" | "login_ambiente">;
  const primeiraConfiguracao = !(await banco
    .prepare("SELECT chave FROM cargas_iniciais WHERE chave = 'logins-painel-v1'")
    .first());
  const itens = (
    await banco
      .prepare("SELECT id, cargo, vaga, login, login_ambiente FROM acessos_painel ORDER BY id")
      .all<Identificacao>()
  ).results;
  const principal =
    itens.find((item) => item.login_ambiente) ||
    (primeiraConfiguracao ? itens.find((item) => item.cargo === "geral") : undefined);
  const usados = new Set(
    itens
      .filter((item) => item.id !== principal?.id)
      .map((item) => item.login)
      .filter(Boolean),
  );
  if (principal && usados.has(loginPrincipal))
    throw new Error(
      "ADMIN_LOGIN já é usado por outro acesso. Escolha outro login na configuração.",
    );
  usados.add(loginPrincipal);
  const comandos: D1PreparedStatement[] = [];
  for (const item of itens) {
    if (item.id === principal?.id) {
      if (item.login !== loginPrincipal || !item.login_ambiente)
        comandos.push(
          banco
            .prepare(
              "UPDATE acessos_painel SET login = ?, login_ambiente = 1, versao = versao + 1, atualizado_em = CURRENT_TIMESTAMP WHERE id = ?",
            )
            .bind(loginPrincipal, item.id),
        );
    } else if (!item.login) {
      let login = item.cargo.replace(/[^a-z]/g, "").slice(0, 40) + letras(item.vaga);
      while (usados.has(login)) login += letras(item.id);
      usados.add(login);
      comandos.push(
        banco
          .prepare(
            "UPDATE acessos_painel SET login = ?, versao = versao + 1, atualizado_em = CURRENT_TIMESTAMP WHERE id = ? AND login = ''",
          )
          .bind(login, item.id),
      );
    }
  }
  if (primeiraConfiguracao)
    comandos.push(
      banco.prepare("INSERT OR IGNORE INTO cargas_iniciais (chave) VALUES ('logins-painel-v1')"),
    );
  if (comandos.length) await banco.batch(comandos);
}

// transforma identificadores antigos em um sufixo que contém apenas letras
function letras(numero: number) {
  let resultado = "";
  do {
    numero -= 1;
    resultado = String.fromCharCode(97 + (numero % 26)) + resultado;
    numero = Math.floor(numero / 26);
  } while (numero > 0);
  return resultado;
}

// exige o login a senha e o modo correto de entrada
export async function autenticarSenha(loginRecebido: string, senha: string, geral: boolean) {
  const login = normalizarLogin(loginRecebido);
  if (!loginValido(login) || !senhaPermitida(senha)) return null;
  await garantirAcessos();
  const acesso = await getD1()
    .prepare("SELECT * FROM acessos_painel WHERE login = ?")
    .bind(login)
    .first<AcessoSalvo>();
  const permitido =
    acesso && obterCargo(acesso.cargo) && (acesso.cargo === "geral") === geral ? acesso : null;
  if (!(await conferirSenha(senha, permitido)) || !permitido) return null;
  // reforça os registros antigos depois de conferir a senha correta
  const busca = await buscaSenha(senha);
  if (busca !== permitido.busca || !permitido.resumo.startsWith(prefixo)) {
    try {
      const atual = permitido.resumo.startsWith(prefixo) ? permitido : await prepararSenha(senha);
      const salvo = await getD1()
        .prepare(
          `UPDATE acessos_painel SET resumo = ?, sal = ?, busca = ?
           WHERE id = ? AND versao = ? RETURNING id`,
        )
        .bind(atual.resumo, atual.sal, busca, permitido.id, permitido.versao)
        .first();
      if (!salvo) return null;
    } catch (erro) {
      // a senha já foi conferida e a regravação fica para a próxima entrada
      registrar("servico_indisponivel", {
        rota: "/api/login",
        status: 503,
        id: gerarCodigoOcorrencia(),
        tipoErro: tipoDoErro(erro),
        ponto: "senhas_atualizar_formato",
      });
    }
  }
  return permitido;
}

// confirma a senha do próprio acesso que está conectado
export async function confirmarSenhaDoAcesso(senha: string, id: number, versao: number) {
  if (!senhaPermitida(senha)) return false;
  const acesso = await getD1()
    .prepare("SELECT * FROM acessos_painel WHERE id = ? AND versao = ?")
    .bind(id, versao)
    .first<AcessoSalvo>();
  return Boolean(acesso && (await conferirSenha(senha, acesso)));
}

// aceita somente uma das senhas do cargo de administração geral
export async function confirmarSenhaGeral(senha: string) {
  if (!senhaPermitida(senha)) return false;
  await garantirAcessos();
  const acessos = await getD1()
    .prepare("SELECT * FROM acessos_painel WHERE cargo = 'geral'")
    .all<AcessoSalvo>();
  for (const acesso of acessos.results) {
    if (await conferirSenha(senha, acesso)) return true;
  }
  return false;
}
