import {
  arquivarDocumentoEvento,
  arquivarEvento,
  excluirRascunhoComplemento,
  excluirRascunhoEvento,
  atualizarDocumentoEvento,
  atualizarEvento,
  criarDocumentoEvento,
  criarEvento,
  listarEventos,
  obterDocumentoParaSincronizacao,
  obterCentralEventos,
  obterEvento,
} from "../../eventos/banco";
import { dadosDoCorpo, ErroEventos } from "../../eventos/validacao";
import {
  areaDoPedido,
  edicaoDoCorpo,
  prepararEscrita,
  prepararLeitura,
  responderErroEventos,
  sincronizarArquivosDoEvento,
  sincronizarVisibilidadeArquivo,
} from "./apoio";

export async function GET(request: Request) {
  try {
    const { parametros, todos, bloqueio } = await prepararLeitura(request);
    if (bloqueio) return bloqueio;
    if (parametros.get("central") === "1" || parametros.get("visao") === "central") {
      if (todos) throw new ErroEventos("A central é uma projeção exclusivamente pública.");
      return Response.json(await obterCentralEventos(), {
        headers: { "cache-control": "public, max-age=30" },
      });
    }
    return Response.json(await listarEventos(parametros, todos), {
      headers: { "cache-control": todos ? "private, no-store" : "public, max-age=30" },
    });
  } catch (erro) {
    return responderErroEventos(erro, "GET /api/eventos");
  }
}

export async function POST(request: Request) {
  const { bloqueio, comando, liberar } = await prepararEscrita(request);
  if (bloqueio) return bloqueio;
  try {
    const { acao, entidade, paiId, corpo } = comando;
    if (acao === "duplicar") {
      throw new ErroEventos("Eventos internos não podem ser duplicados.");
    }
    if (entidade === "documentos") {
      const dados = dadosDoCorpo(corpo);
      const item = await criarDocumentoEvento(paiId, dados);
      await sincronizarVisibilidadeArquivo(item);
      return Response.json({ item }, { status: 201 });
    }
    const item = await criarEvento(dadosDoCorpo(corpo), await areaDoPedido(corpo));
    await sincronizarArquivosDoEvento(item);
    return Response.json({ item }, { status: 201 });
  } catch (erro) {
    return responderErroEventos(erro, "POST /api/eventos");
  } finally {
    await liberar();
  }
}

export async function PUT(request: Request) {
  const { bloqueio, comando, liberar } = await prepararEscrita(request);
  if (bloqueio) return bloqueio;
  try {
    const { acao, entidade, registroId, corpo } = comando;
    if (entidade === "documentos") {
      const dados = dadosDoCorpo(corpo);
      const anterior = await obterDocumentoParaSincronizacao("evento", registroId);
      const item = await atualizarDocumentoEvento(registroId, dados);
      await sincronizarVisibilidadeArquivo(anterior);
      await sincronizarVisibilidadeArquivo(item);
      return Response.json({ item });
    }
    if (acao === "duplicar") {
      throw new ErroEventos("Eventos internos não podem ser duplicados.");
    }
    const anterior = await obterEvento(registroId ?? 0, true);
    const item = await atualizarEvento(
      registroId,
      dadosDoCorpo(corpo),
      edicaoDoCorpo(corpo),
      await areaDoPedido(corpo),
    );
    await sincronizarArquivosDoEvento(anterior, item);
    return Response.json({ item });
  } catch (erro) {
    return responderErroEventos(erro, "PUT /api/eventos");
  } finally {
    await liberar();
  }
}

export async function DELETE(request: Request) {
  const { bloqueio, comando } = await prepararEscrita(request);
  if (bloqueio) return bloqueio;
  try {
    const { acao, entidade, registroId: id } = comando;
    if (entidade === "documentos") {
      const anterior = await obterDocumentoParaSincronizacao("evento", id);
      const resposta = await (acao === "excluir"
        ? excluirRascunhoComplemento("documentos_eventos", id)
        : arquivarDocumentoEvento(id));
      await sincronizarVisibilidadeArquivo(anterior);
      return Response.json(resposta);
    }
    const anterior = await obterEvento(id ?? 0, true);
    const resposta = await (acao === "excluir" ? excluirRascunhoEvento : arquivarEvento)(id);
    await sincronizarArquivosDoEvento(anterior);
    return Response.json(resposta);
  } catch (erro) {
    return responderErroEventos(erro, "DELETE /api/eventos");
  }
}
