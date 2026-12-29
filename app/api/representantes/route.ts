import { anosComRegistros } from "../../conteudo/consulta-publica";
import {
  alterarConsultaRepresentante,
  arquivarRepresentante,
  excluirRascunhoRepresentante,
  atualizarRepresentante,
  criarRepresentante,
  destituirRepresentante,
  diagnosticoRepresentantes,
  listarRepresentantes,
} from "../../eventos/banco/representantes";
import { exigirAdministradorApi } from "../../lib/autorizacao";
import { dadosDoCorpo, ErroEventos } from "../../eventos/validacao";
import { prepararEscrita, prepararLeitura, responderErroEventos } from "../eventos/apoio";

export async function GET(request: Request) {
  try {
    const { parametros, todos, bloqueio } = await prepararLeitura(request);
    if (bloqueio) return bloqueio;
    if (!todos && parametros.get("anos") === "1")
      return Response.json(
        { anos: await anosComRegistros("representantes") },
        { headers: { "cache-control": "no-store" } },
      );
    if (parametros.get("diagnostico") === "1") {
      if (!todos) throw new ErroEventos("O diagnóstico exige a visão administrativa.", 401);
      return Response.json(await diagnosticoRepresentantes(), {
        headers: { "cache-control": "private, no-store" },
      });
    }
    return Response.json(await listarRepresentantes(parametros, todos), {
      headers: { "cache-control": todos ? "private, no-store" : "no-store" },
    });
  } catch (erro) {
    return responderErroEventos(erro, "GET /api/representantes");
  }
}

export async function POST(request: Request) {
  const { bloqueio, comando } = await prepararEscrita(request);
  if (bloqueio) return bloqueio;
  try {
    const { corpo } = comando;
    return Response.json({ item: await criarRepresentante(dadosDoCorpo(corpo)) }, { status: 201 });
  } catch (erro) {
    return responderErroEventos(erro, "POST /api/representantes");
  }
}

export async function PUT(request: Request) {
  const { bloqueio, comando } = await prepararEscrita(request);
  if (bloqueio) return bloqueio;
  try {
    const { corpo } = comando;
    if (corpo.acao === "consulta_publica") {
      const { resposta } = await exigirAdministradorApi("geral");
      if (resposta) return resposta;
      return Response.json({ item: await alterarConsultaRepresentante(corpo.id, corpo.visivel) });
    }
    if (corpo.acao === "destituir") {
      if (corpo.confirmado !== true)
        throw new ErroEventos("Confirme o encerramento do mandato antes de salvar.");
      return Response.json({ item: await destituirRepresentante(corpo.id, dadosDoCorpo(corpo)) });
    }
    return Response.json({ item: await atualizarRepresentante(corpo.id, dadosDoCorpo(corpo)) });
  } catch (erro) {
    return responderErroEventos(erro, "PUT /api/representantes");
  }
}

export async function DELETE(request: Request) {
  const { bloqueio } = await prepararEscrita(request);
  if (bloqueio) return bloqueio;
  try {
    const parametros = new URL(request.url).searchParams;
    return Response.json(
      await (
        parametros.get("acao") === "excluir" ? excluirRascunhoRepresentante : arquivarRepresentante
      )(parametros.get("id")),
    );
  } catch (erro) {
    return responderErroEventos(erro, "DELETE /api/representantes");
  }
}
