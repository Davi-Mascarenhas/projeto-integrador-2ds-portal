// usa apenas as rotas do banco descartável para preparar as três contas do teste
import assert from "node:assert/strict";

export async function entrarNoTeste(chamar, login, senha, geral = false) {
  const jar = new Map();
  const resposta = await chamar("/api/login", {
    jar,
    method: "POST",
    formulario: { login, senha, geral: geral ? "1" : "0", returnTo: "/painel" },
    esperado: 303,
  });
  assert.match(resposta.headers.get("location"), /\/painel$/);
  return jar;
}

export async function cadastrarTitulares(chamar, admin, senhaAdmin, ativar = true) {
  const titulares = [];
  for (const cargo of ["presidente", "vice-presidente", "primeiro-secretario"]) {
    const login = cargo.replace("-", "");
    const resposta = await chamar("/api/acessos", {
      jar: admin,
      method: "POST",
      esperado: 201,
      corpo: { confirmado: true, cargo, login, nome: cargo, senhaAtual: senhaAdmin },
    });
    const { senha: provisoria, id } = await resposta.json();
    const titular = {
      sessaoProvisoria: await entrarNoTeste(chamar, login, provisoria),
      cargo,
      id,
      login,
      provisoria,
      senha: "teste.titular." + login,
    };
    if (ativar) await ativarTitular(chamar, titular);
    titulares.push(titular);
  }
  return titulares;
}

export async function ativarTitular(chamar, titular) {
  const { sessaoProvisoria, login, senha, provisoria } = titular;
  await chamar("/api/senha-geral", {
    jar: sessaoProvisoria,
    method: "POST",
    corpo: {
      acao: "ativar",
      confirmado: true,
      senhaAtual: provisoria,
      novaSenha: senha,
      repetirSenha: senha,
    },
  });
  titular.jar = await entrarNoTeste(chamar, login, senha);
}

export async function votar(chamar, titular, pedidoId, acao = "aprovar", esperado = 200) {
  return chamar("/api/senha-geral", {
    jar: titular.jar,
    method: "POST",
    esperado,
    corpo: { acao, senhaAtual: titular.senha, pedidoId, confirmado: true },
  });
}

// cada autorização vale para uma única operação e para quem a pediu
export async function autorizar(chamar, titulares, jar, method, corpo) {
  const solicitacao = await chamar("/api/acessos", {
    jar,
    method,
    esperado: 201,
    corpo: { ...corpo, solicitar: true },
  });
  const { pedidoId } = await solicitacao.json();
  for (const titular of titulares) await votar(chamar, titular, pedidoId);
  return pedidoId;
}
