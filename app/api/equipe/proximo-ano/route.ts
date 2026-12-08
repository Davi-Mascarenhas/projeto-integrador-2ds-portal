import { anoDoPortal } from "../../../conteudo/periodos";
import { confirmarProximaGestao } from "../../../conteudo/gestao-anual";
import { exigirAdministradorApi, origemValida } from "../../../lib/autorizacao";
import { lerObjetoJson, ErroJsonInvalido } from "../../../lib/corpo-json";
import { guardarNavegador, identificarNavegador } from "../../../lib/limites";

// libera a escolha na tela e a publicação volta a conferir a senha no servidor
export async function POST(request: Request) {
  if (!origemValida(request)) return Response.json({ erro: "Origem inválida." }, { status: 403 });
  const { resposta } = await exigirAdministradorApi("membros");
  if (resposta) return resposta;
  try {
    const corpo = await lerObjetoJson(request);
    const bloqueio = await confirmarProximaGestao(request, corpo.senha);
    if (bloqueio) return bloqueio;
    return guardarNavegador(
      Response.json({ ano: anoDoPortal() + 1 }),
      request,
      identificarNavegador(request),
    );
  } catch (erro) {
    if (erro instanceof ErroJsonInvalido)
      return Response.json({ erro: erro.message }, { status: 400 });
    console.error("Erro ao confirmar a próxima gestão", erro);
    return Response.json({ erro: "Não foi possível confirmar a próxima gestão." }, { status: 500 });
  }
}
