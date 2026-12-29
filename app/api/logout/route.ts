import { NextResponse } from "next/server";
import { NOME_COOKIE_SESSAO, obterUsuarioPainel, SessaoIndisponivel } from "../../lib/sessao";
import { origemValida } from "../../lib/autorizacao";
import { getD1 } from "../../../db";
import { botaoSair, paginaDeAviso } from "../../../worker/seguranca";

// abrir o endereço não encerra a sessão, e um painel antigo ainda oferece o botão
export function GET(request: Request) {
  return paginaDeAviso(
    request,
    "Sair do painel",
    `<p>Confirme para encerrar sua sessão neste navegador.</p>
      ${botaoSair}
      <p><a href="/painel">Voltar ao painel</a></p>`,
    { status: 405, headers: { allow: "POST" } },
  );
}
export const HEAD = GET;

// encerra a sessão e volta para a tela inicial
export async function POST(request: Request) {
  if (!origemValida(request)) return new Response("Origem inválida.", { status: 403 });

  // encerra só esta entrada no servidor e mantém o histórico da gestão
  const usuario = await obterUsuarioPainel({ aceitarProvisoria: true });
  if (usuario) {
    try {
      await getD1()
        .prepare(
          "UPDATE entradas_painel SET encerrada_em = CURRENT_TIMESTAMP WHERE id = ? AND acesso_id = ? AND encerrada_em IS NULL",
        )
        .bind(usuario.entradaId, usuario.acessoId)
        .run();
    } catch (erro) {
      // o cookie fica até o servidor conseguir encerrar a entrada
      throw new SessaoIndisponivel(erro);
    }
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
