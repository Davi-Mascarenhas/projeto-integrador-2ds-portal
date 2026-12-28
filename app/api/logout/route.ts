import { NextResponse } from "next/server";
import { NOME_COOKIE_SESSAO, obterUsuarioPainel } from "../../lib/sessao";
import { origemValida } from "../../lib/autorizacao";
import { getD1 } from "../../../db";

// encerra a sessão e volta para a tela inicial
export async function GET(request: Request) {
  if (!origemValida(request)) return new Response("Origem inválida.", { status: 403 });

  // encerra só esta entrada no servidor e mantém o histórico da gestão
  const usuario = await obterUsuarioPainel();
  if (usuario) {
    await getD1()
      .prepare(
        "UPDATE entradas_painel SET encerrada_em = CURRENT_TIMESTAMP WHERE id = ? AND acesso_id = ? AND encerrada_em IS NULL",
      )
      .bind(usuario.entradaId, usuario.acessoId)
      .run();
  }

  // cria o redirecionamento para a página inicial
  const resposta = NextResponse.redirect(new URL("/", request.url), 303);
  // apaga o cookie da sessão
  resposta.cookies.set(NOME_COOKIE_SESSAO, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: new URL(request.url).protocol === "https:",
    path: "/",
    maxAge: 0,
  });
  return resposta;
}
