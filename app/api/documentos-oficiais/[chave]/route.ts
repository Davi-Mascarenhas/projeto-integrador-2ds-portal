// consulta o arquivo atual sem guardar uma versão antiga em cache
import { listarDocumentosOficiais } from "../../../arquivos/documentos-oficiais";
import { responderErro } from "../../../lib/erros-api";

export async function GET(request: Request, { params }: { params: Promise<{ chave: string }> }) {
  try {
    const { chave } = await params;
    const documento = (await listarDocumentosOficiais()).find((item) => item.chave === chave);
    if (!documento) return new Response("Documento não encontrado.", { status: 404 });
    return new Response(null, {
      status: 302,
      headers: {
        location: new URL(documento.arquivoUrl, request.url).href,
        "cache-control": "no-store",
      },
    });
  } catch (erro) {
    return responderErro(erro, "/api/documentos-oficiais/[chave]", { formato: "texto" });
  }
}
