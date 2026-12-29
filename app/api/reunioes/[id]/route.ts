import { lerArquivoPublicacao } from "../../../eventos/arquivo-publicacao";
import { obterReuniao } from "../../../eventos/banco/reunioes";
import { identificadorDaRota, prepararLeitura, responderErroEventos } from "../../eventos/apoio";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const { todos, bloqueio, parametros, registroId } = await prepararLeitura(request, id);
    if (bloqueio) return bloqueio;
    if (todos && parametros.get("arquivo") === "1")
      return await lerArquivoPublicacao("reunioes", String(registroId ?? id));
    return Response.json(await obterReuniao(registroId ?? identificadorDaRota(id), todos), {
      headers: { "cache-control": todos ? "private, no-store" : "public, max-age=30" },
    });
  } catch (erro) {
    return responderErroEventos(erro, "GET /api/reunioes/[id]");
  }
}
