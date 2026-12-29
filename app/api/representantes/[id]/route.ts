import { obterRepresentante } from "../../../eventos/banco/representantes";
import { identificadorDaRota, prepararLeitura, responderErroEventos } from "../../eventos/apoio";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { todos, bloqueio } = await prepararLeitura(request);
    if (bloqueio) return bloqueio;
    const { id } = await params;
    return Response.json(
      { item: await obterRepresentante(identificadorDaRota(id), todos) },
      {
        headers: { "cache-control": todos ? "private, no-store" : "no-store" },
      },
    );
  } catch (erro) {
    return responderErroEventos(erro, "GET /api/representantes/[id]");
  }
}
