import {
  arquivarReuniao,
  excluirRascunhoReuniao,
  arquivarSubentidadeReuniao,
  atualizarDocumentoReuniao,
  atualizarItemReuniao,
  atualizarReuniao,
  atualizarVotacaoReuniao,
  criarDocumentoReuniao,
  criarItemReuniao,
  criarReuniao,
  criarVotacaoReuniao,
  listarReunioes,
  obterReuniao,
} from "../../eventos/banco/reunioes";
import {
  atualizarPresencaReuniao,
  atualizarStatusPresencasEmMassa,
  publicarPresencasEmMassa,
  criarPresencaReuniao,
  gerarPresencasDeRepresentantes,
} from "../../eventos/banco/presencas";
import { obterDocumentoParaSincronizacao } from "../../eventos/banco/comum";
import { dadosDoCorpo, ErroEventos, objetoRecebido } from "../../eventos/validacao";
import {
  areaDoPedido,
  conferirAnexos,
  edicaoDoCorpo,
  prepararEscrita,
  prepararLeitura,
  responderErroEventos,
  sincronizarArquivosDoEvento,
  sincronizarVisibilidadeArquivo,
} from "../eventos/apoio";

export async function GET(request: Request) {
  try {
    const { parametros, todos, bloqueio } = await prepararLeitura(request);
    if (bloqueio) return bloqueio;
    return Response.json(await listarReunioes(parametros, todos), {
      headers: { "cache-control": todos ? "private, no-store" : "public, max-age=30" },
    });
  } catch (erro) {
    return responderErroEventos(erro, "GET /api/reunioes");
  }
}

export async function POST(request: Request) {
  const { bloqueio, comando, liberar } = await prepararEscrita(request);
  if (bloqueio) return bloqueio;
  try {
    const { acao, entidade, paiId, corpo } = comando;
    if (acao === "duplicar") {
      throw new ErroEventos("Reuniões não podem ser duplicadas.", 400);
    }
    if (entidade === "itens")
      return Response.json({ item: await criarItemReuniao(paiId, corpo.dados) }, { status: 201 });
    if (entidade === "documentos") {
      const dados = objetoRecebido(corpo.dados);
      const item = await criarDocumentoReuniao(paiId, dados);
      await sincronizarVisibilidadeArquivo(item);
      return Response.json({ item }, { status: 201 });
    }
    if (entidade === "votacoes")
      return Response.json(
        { item: await criarVotacaoReuniao(paiId, corpo.dados) },
        { status: 201 },
      );
    if (entidade === "presencas")
      return Response.json(
        { item: await criarPresencaReuniao(paiId, corpo.dados) },
        { status: 201 },
      );
    const dados = dadosDoCorpo(corpo);
    conferirAnexos(dados.documentosNovos);
    const item = await criarReuniao(dados, await areaDoPedido(corpo));
    const detalhe = await obterReuniao(item.id, true);
    await sincronizarArquivosDoEvento({ documentos: detalhe.documentos });
    return Response.json({ item }, { status: 201 });
  } catch (erro) {
    return responderErroEventos(erro, "POST /api/reunioes");
  } finally {
    await liberar();
  }
}

export async function PUT(request: Request) {
  const { bloqueio, comando, liberar } = await prepararEscrita(request);
  if (bloqueio) return bloqueio;
  try {
    const { acao, entidade, registroId, corpo } = comando;
    if (acao === "gerar_presencas") {
      return Response.json(await gerarPresencasDeRepresentantes(registroId, corpo.filtros));
    }
    if (acao === "publicacao_presencas")
      return Response.json(await publicarPresencasEmMassa(registroId, corpo.ids, corpo.publicado));
    if (acao === "status_presencas") {
      return Response.json(await atualizarStatusPresencasEmMassa(registroId, corpo));
    }
    if (entidade === "itens")
      return Response.json({ item: await atualizarItemReuniao(registroId, corpo.dados) });
    if (entidade === "documentos") {
      const dados = objetoRecebido(corpo.dados);
      const anterior = await obterDocumentoParaSincronizacao("reuniao", registroId);
      const item = await atualizarDocumentoReuniao(registroId, dados);
      await sincronizarVisibilidadeArquivo(anterior);
      await sincronizarVisibilidadeArquivo(item);
      return Response.json({ item });
    }
    if (entidade === "votacoes")
      return Response.json({ item: await atualizarVotacaoReuniao(registroId, corpo.dados) });
    if (entidade === "presencas")
      return Response.json({
        item: await atualizarPresencaReuniao(registroId, corpo.dados, corpo.original),
      });
    const anterior = await obterReuniao(registroId ?? 0, true);
    const dados = dadosDoCorpo(corpo);
    conferirAnexos(dados.documentosNovos);
    const item = await atualizarReuniao(
      registroId,
      dados,
      edicaoDoCorpo(corpo),
      await areaDoPedido(corpo),
    );
    const atual = await obterReuniao(registroId ?? 0, true);
    await sincronizarArquivosDoEvento(
      { documentos: anterior.documentos },
      { documentos: atual.documentos },
    );
    return Response.json({ item });
  } catch (erro) {
    return responderErroEventos(erro, "PUT /api/reunioes");
  } finally {
    await liberar();
  }
}

export async function DELETE(request: Request) {
  const { bloqueio, comando } = await prepararEscrita(request);
  if (bloqueio) return bloqueio;
  try {
    const { acao, entidade, registroId: id } = comando;
    if (
      entidade === "itens" ||
      entidade === "documentos" ||
      entidade === "votacoes" ||
      entidade === "presencas"
    ) {
      const anterior =
        entidade === "documentos" ? await obterDocumentoParaSincronizacao("reuniao", id) : null;
      const resposta = await arquivarSubentidadeReuniao(entidade, id, acao === "excluir");
      if (anterior) await sincronizarVisibilidadeArquivo(anterior);
      return Response.json(resposta);
    }
    const anterior = await obterReuniao(id ?? 0, true);
    const resposta = await (acao === "excluir" ? excluirRascunhoReuniao : arquivarReuniao)(id);
    await sincronizarArquivosDoEvento({ documentos: anterior.documentos });
    return Response.json(resposta);
  } catch (erro) {
    return responderErroEventos(erro, "DELETE /api/reunioes");
  }
}
