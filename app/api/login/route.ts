import { NextResponse } from "next/server";
import { criarTokenSessao, caminhoSeguro, NOME_COOKIE_SESSAO } from "../../lib/sessao";
import { registrarEntradaPainel } from "../../lib/historico-painel";
import { autenticarSenha, ConfiguracaoPainelInvalida } from "../../lib/senhas-painel";
import { origemValida } from "../../lib/autorizacao";
import { obterAmbiente } from "../../../worker/ambiente";
import { normalizarLogin, loginValido } from "../../lib/regras-acesso";
import {
  consumirTentativa,
  guardarNavegador,
  identificarNavegador,
  identificarRede,
  limparTentativasLogin,
} from "../../lib/limites";

// valida o login e cria a sessão
export async function POST(request: Request) {
  // bloqueia chamadas de outra origem
  if (!origemValida(request)) return new Response("Origem inválida.", { status: 403 });

  // lê o login a senha e o destino recebidos
  let formulario: FormData;
  try {
    formulario = await request.formData();
  } catch {
    return Response.json({ erro: "Formulário de entrada inválido." }, { status: 400 });
  }
  const login = normalizarLogin(String(formulario.get("login") ?? ""));
  const senha = String(formulario.get("senha") ?? "");
  const retorno = caminhoSeguro(String(formulario.get("returnTo") ?? "/painel"));

  // reserva a tentativa antes de conferir a senha
  const navegador = identificarNavegador(request);
  const agora = Math.floor(Date.now() / 1000);
  const rede = await identificarRede(request, agora);
  const tentativa = await consumirTentativa("login", navegador, agora, rede);
  if (!tentativa.permitido) return voltarAoLogin("limite");

  try {
    // protege a mesma conta em vários navegadores sem deixar outra rede bloquear o titular
    const limite = obterAmbiente().LIMITE_LOGIN;
    const conta = rede ? `${login}:${rede}` : login;
    if (limite && loginValido(login) && !(await limite.limit({ key: conta })).success) {
      await tentativa.devolverRede();
      return voltarAoLogin("aguarde");
    }

    // devolve ao login quando a senha está errada
    const geral = formulario.get("geral") === "1";
    const acesso = await autenticarSenha(login, senha, geral);
    if (!acesso) return voltarAoLogin(tentativa.limite.bloqueado ? "limite" : "1");

    // redireciona e grava o cookie da sessão
    await limparTentativasLogin(navegador);
    const entradaId = await registrarEntradaPainel(acesso);
    const resposta = NextResponse.redirect(new URL(retorno, request.url), 303);
    resposta.cookies.set(NOME_COOKIE_SESSAO, await criarTokenSessao(acesso, entradaId), {
      httpOnly: true,
      sameSite: "lax",
      secure: new URL(request.url).protocol === "https:",
      path: "/",
      maxAge: 60 * 60 * 8,
    });
    // quem acertou não ocupa a vaga da rede
    await tentativa.devolverRede();
    return guardarNavegador(resposta, request, navegador);
  } catch (erro) {
    // uma falha do servidor não é um erro de senha
    await tentativa.devolver();
    if (!(erro instanceof ConfiguracaoPainelInvalida)) throw erro;
    // só quem cuida do servidor recebe o detalhe da configuração
    console.error(erro.message);
    return voltarAoLogin("configuracao");
  }

  // volta para o formulário mantendo o destino, o navegador e o login em cookie curto
  function voltarAoLogin(erro: string) {
    const destino = new URL("/login", request.url);
    destino.searchParams.set("erro", erro);
    if (formulario.get("geral") === "1") destino.searchParams.set("geral", "1");
    destino.searchParams.set("returnTo", retorno);
    const resposta = NextResponse.redirect(destino, 303);
    const seguro = new URL(request.url).protocol === "https:";
    resposta.cookies.set("gecep_login_tentativa", loginValido(login) ? encodeURIComponent(login) : "", {
      httpOnly: true,
      sameSite: "lax",
      secure: seguro,
      path: "/login",
      maxAge: loginValido(login) ? 60 : 0,
    });
    if (erro === "aguarde") resposta.headers.set("retry-after", "60");
    if (tentativa.limite.bloqueado && erro !== "configuracao")
      resposta.headers.set("retry-after", String(tentativa.limite.tentarEm));
    return guardarNavegador(resposta, request, navegador);
  }
}
