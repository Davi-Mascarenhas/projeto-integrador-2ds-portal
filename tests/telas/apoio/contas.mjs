// entra uma vez com cada conta fictícia para não repetir o login em cada teste
import { join } from "node:path";
import { request } from "@playwright/test";

const { GECEP_TELAS_ENDERECO: baseURL, GECEP_TELAS_CONTAS: pasta } = process.env;
const senhaGeral = process.env.GECEP_TELAS_SENHA;

export const contaGeral = join(pasta, "geral.json");
export const contaConsulta = join(pasta, "consulta.json");

const secoes = [
  "noticias",
  "projetos",
  "membros",
  "movimentos",
  "documentos",
  "arquivos",
  "eventos",
  "interclasses",
  "reunioes",
  "representantes",
  "turmas",
  "mapa",
  "mensagens",
  "calendario",
  "cantina",
  "paginas",
];

export async function entrar(login, senha, geral = false) {
  const conta = await request.newContext({ baseURL });
  const resposta = await conta.post("/api/login", {
    form: { login, senha, geral: geral ? "1" : "0", returnTo: "/painel" },
    maxRedirects: 0,
  });
  const destino = resposta.headers().location ?? "";
  if (resposta.status() !== 303 || !destino.endsWith("/painel"))
    throw new Error(`A conta de teste ${login} não entrou no painel.`);
  return conta;
}

export const entrarGeral = () => entrar(process.env.GECEP_TELAS_LOGIN, senhaGeral, true);

export default async function prepararContas() {
  const geral = await entrarGeral();
  await geral.storageState({ path: contaGeral });
  const pedir = async (method, caminho, data) => {
    const resposta = await geral.fetch(caminho, {
      method,
      data: { ...data, senhaAtual: senhaGeral, confirmado: true },
    });
    if (!resposta.ok()) throw new Error(`${caminho}: ${await resposta.text()}`);
    return resposta.json();
  };
  await pedir("PUT", "/api/cargos", { cargo: "apoio", editar: [], consultar: secoes });
  const acesso = await pedir("POST", "/api/acessos", {
    cargo: "apoio",
    login: "consultateste",
    nome: "Pessoa fictícia da consulta",
  });
  const consulta = await entrar(acesso.login, acesso.senha);
  await consulta.storageState({ path: contaConsulta });
  await Promise.all([geral.dispose(), consulta.dispose()]);
}
