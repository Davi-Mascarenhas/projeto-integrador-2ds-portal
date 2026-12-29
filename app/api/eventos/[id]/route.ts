import { lerArquivoPublicacao } from "../../../eventos/arquivo-publicacao";
import { obterEvento } from "../../../eventos/banco/eventos";
import { identificadorDaRota, prepararLeitura, responderErroEventos } from "../apoio";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const { todos, bloqueio, parametros, registroId } = await prepararLeitura(request, id);
    if (bloqueio) return bloqueio;
    if (todos && parametros.get("arquivo") === "1")
      return await lerArquivoPublicacao("eventos", String(registroId ?? id));
    return Response.json(
      { item: await obterEvento(registroId ?? identificadorDaRota(id), todos) },
      {
        headers: { "cache-control": todos ? "private, no-store" : "public, max-age=30" },
      },
    );
  } catch (erro) {
    return responderErroEventos(erro, "GET /api/eventos/[id]");
  }
}
