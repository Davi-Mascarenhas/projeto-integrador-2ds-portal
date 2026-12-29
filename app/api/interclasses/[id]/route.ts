import { lerArquivoPublicacao } from "../../../eventos/arquivo-publicacao";
import { obterCampeonato } from "../../../eventos/banco/campeonatos";
import { identificadorDaRota, prepararLeitura, responderErroEventos } from "../../eventos/apoio";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { todos, bloqueio, parametros } = await prepararLeitura(request);
    if (bloqueio) return bloqueio;
    const { id } = await params;
    if (todos && parametros.get("arquivo") === "1")
      return await lerArquivoPublicacao("interclasses", id);
    return Response.json(await obterCampeonato(identificadorDaRota(id), todos), {
      headers: { "cache-control": todos ? "private, no-store" : "public, max-age=30" },
    });
  } catch (erro) {
    return responderErroEventos(erro, "GET /api/interclasses/[id]");
  }
}
