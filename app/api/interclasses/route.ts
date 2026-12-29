import {
  arquivarCampeonato,
  excluirRascunhoCampeonato,
  arquivarAtualizacaoCampeonato,
  arquivarDocumentoCampeonato,
  arquivarFaseCampeonato,
  atualizarCampeonato,
  atualizarAtualizacaoCampeonato,
  atualizarDocumentoCampeonato,
  atualizarFaseCampeonato,
  criarAtualizacaoCampeonato,
  criarCampeonato,
  criarDocumentoCampeonato,
  criarFaseCampeonato,
  listarCampeonatos,
  obterCampeonato,
} from "../../eventos/banco/campeonatos";
import {
  adicionarTurmasCampeonato,
  trocarTurmasChave,
  arquivarParticipanteCampeonato,
  atualizarParticipanteCampeonato,
  criarParticipanteCampeonato,
} from "../../eventos/banco/participantes";
import { arquivarPartidaCampeonato, criarPartidaCampeonato } from "../../eventos/banco/partidas";
import {
  atualizarPartidaCampeonato,
  atualizarJogoPublicado,
  registrarResultadoPartida,
} from "../../eventos/banco/resultados";
import { definirCampeaoCampeonato, gerarChaveCampeonato } from "../../eventos/banco/chaves";
import {
  excluirRascunhoComplemento,
  obterDocumentoParaSincronizacao,
} from "../../eventos/banco/comum";
import { booleano, dadosDoCorpo, ErroEventos, objetoRecebido } from "../../eventos/validacao";
import { campoMotivo } from "../../eventos/campos-texto";
import { textoRecebido } from "../../lib/entrada";
import {
  edicaoDoCorpo,
  prepararEscrita,
  prepararLeitura,
  responderErroEventos,
  sincronizarArquivosDoEvento,
  sincronizarVisibilidadeArquivo,
} from "../eventos/apoio";

// a tela pergunta antes de repetir o pedido, menos quando outra edição chegou primeiro
function pedirConfirmacao(erro: unknown) {
  const conflito = (dados: unknown) => Boolean((dados as { conflito?: boolean })?.conflito);
  if (!(erro instanceof ErroEventos) || erro.status !== 409 || conflito(erro.detalhes)) throw erro;
  return Response.json(
    { erro: erro.message, exigeConfirmacao: true, impacto: erro.detalhes },
    { status: 409 },
  );
}

export async function GET(request: Request) {
  try {
    const { parametros, todos, bloqueio } = await prepararLeitura(request);
    if (bloqueio) return bloqueio;
    return Response.json(await listarCampeonatos(parametros, todos), {
      headers: { "cache-control": todos ? "private, no-store" : "public, max-age=30" },
    });
  } catch (erro) {
    return responderErroEventos(erro, "GET /api/interclasses");
  }
}

export async function POST(request: Request) {
  const { bloqueio, comando, liberar } = await prepararEscrita(request);
  if (bloqueio) return bloqueio;
  try {
    const { corpo } = comando;
    if (corpo.acao === "adicionar_turmas")
      return Response.json(await adicionarTurmasCampeonato(corpo.id, corpo.turmas), {
        status: 201,
      });
    if (corpo.acao === "duplicar") throw new ErroEventos("A duplicação de edições foi desativada.");
    const entidade = String(corpo.entidade ?? "");
    const campeonatoId = corpo.campeonatoId ?? corpo.id;
    if (entidade === "participantes")
      return Response.json(
        { item: await criarParticipanteCampeonato(campeonatoId, corpo.dados) },
        { status: 201 },
      );
    if (entidade === "fases")
      return Response.json(
        { item: await criarFaseCampeonato(campeonatoId, corpo.dados) },
        { status: 201 },
      );
    if (entidade === "partidas")
      return Response.json(
        { item: await criarPartidaCampeonato(campeonatoId, corpo.dados) },
        { status: 201 },
      );
    if (entidade === "documentos") {
      const dados = objetoRecebido(corpo.dados);
      const item = await criarDocumentoCampeonato(campeonatoId, dados);
      await sincronizarVisibilidadeArquivo(item);
      return Response.json({ item }, { status: 201 });
    }
    if (entidade === "atualizacoes")
      return Response.json(
        { item: await criarAtualizacaoCampeonato(campeonatoId, corpo.dados) },
        { status: 201 },
      );
    if (entidade) throw new ErroEventos("Escolha uma área válida do campeonato.");
    const item = await criarCampeonato(dadosDoCorpo(corpo));
    await sincronizarArquivosDoEvento(item);
    return Response.json({ item }, { status: 201 });
  } catch (erro) {
    return responderErroEventos(erro, "POST /api/interclasses");
  } finally {
    await liberar();
  }
}

export async function PUT(request: Request) {
  const { bloqueio, comando, liberar } = await prepararEscrita(request);
  if (bloqueio) return bloqueio;
  try {
    const { corpo } = comando;
    if (corpo.acao === "trocar_turmas")
      return Response.json(await trocarTurmasChave(corpo.id, corpo.origem, corpo.destino));
    if (corpo.acao === "gerar_chave") {
      return Response.json(await gerarChaveCampeonato(corpo.id, booleano(corpo.confirmar, false)));
    }
    // usa o mesmo aviso de impacto no editor completo e na atualização simples
    if (corpo.acao === "registrar_resultado" || corpo.acao === "atualizar_jogo") {
      try {
        if (corpo.acao === "atualizar_jogo") {
          return Response.json(
            await atualizarJogoPublicado(
              corpo.id,
              corpo.partidaId,
              corpo.dados,
              booleano(corpo.confirmarImpacto, false),
              textoRecebido(corpo.motivo, ...campoMotivo),
              edicaoDoCorpo(corpo),
            ),
          );
        }
        return Response.json(
          await registrarResultadoPartida(
            corpo.partidaId,
            corpo.dados,
            booleano(corpo.confirmarImpacto, false),
            textoRecebido(corpo.motivo, ...campoMotivo),
            edicaoDoCorpo(corpo),
          ),
        );
      } catch (erro) {
        return pedirConfirmacao(erro);
      }
    }
    if (corpo.acao === "definir_campeao") {
      try {
        return Response.json({
          item: await definirCampeaoCampeonato(
            corpo.id,
            corpo.participanteId,
            booleano(corpo.confirmarDiferente, false),
          ),
        });
      } catch (erro) {
        return pedirConfirmacao(erro);
      }
    }
    const entidade = String(corpo.entidade ?? "");
    if (entidade === "participantes") {
      const dados = objetoRecebido(corpo.dados);
      if (dados.ativo === false)
        return Response.json(await arquivarParticipanteCampeonato(corpo.id));
      return Response.json({ item: await atualizarParticipanteCampeonato(corpo.id, dados) });
    }
    if (entidade === "fases")
      return Response.json({ item: await atualizarFaseCampeonato(corpo.id, corpo.dados) });
    if (entidade === "partidas") {
      const dados = objetoRecebido(corpo.dados ?? corpo);
      try {
        return Response.json({
          item: await atualizarPartidaCampeonato(
            corpo.id,
            dados,
            booleano(corpo.confirmarImpacto ?? dados.confirmarImpacto, false),
            textoRecebido(corpo.motivo ?? dados.motivo, ...campoMotivo),
            edicaoDoCorpo(corpo),
          ),
        });
      } catch (erro) {
        return pedirConfirmacao(erro);
      }
    }
    if (entidade === "documentos") {
      const dados = objetoRecebido(corpo.dados);
      const anterior = await obterDocumentoParaSincronizacao("campeonato", corpo.id);
      const item = await atualizarDocumentoCampeonato(corpo.id, dados);
      await sincronizarVisibilidadeArquivo(anterior);
      await sincronizarVisibilidadeArquivo(item);
      return Response.json({ item });
    }
    if (entidade === "atualizacoes") {
      return Response.json({ item: await atualizarAtualizacaoCampeonato(corpo.id, corpo.dados) });
    }
    if (entidade) throw new ErroEventos("Escolha uma área editável válida do campeonato.");
    const anterior = await obterCampeonato(String(corpo.id ?? ""), true);
    const item = await atualizarCampeonato(corpo.id, dadosDoCorpo(corpo));
    const atual = await obterCampeonato(String(corpo.id ?? ""), true);
    await sincronizarArquivosDoEvento(
      anterior.item,
      { documentos: anterior.documentos },
      atual.item,
      { documentos: atual.documentos },
    );
    return Response.json({ item });
  } catch (erro) {
    return responderErroEventos(erro, "PUT /api/interclasses");
  } finally {
    await liberar();
  }
}

export async function DELETE(request: Request) {
  const { bloqueio } = await prepararEscrita(request);
  if (bloqueio) return bloqueio;
  try {
    const parametros = new URL(request.url).searchParams;
    const id = parametros.get("id");
    const entidade = parametros.get("entidade");
    if (entidade === "participantes")
      return Response.json(await arquivarParticipanteCampeonato(id));
    if (entidade === "fases") return Response.json(await arquivarFaseCampeonato(id));
    if (entidade === "partidas") return Response.json(await arquivarPartidaCampeonato(id));
    if (entidade === "documentos") {
      const anterior = await obterDocumentoParaSincronizacao("campeonato", id);
      const resposta = await (parametros.get("acao") === "excluir"
        ? excluirRascunhoComplemento("documentos_campeonato", id)
        : arquivarDocumentoCampeonato(id));
      await sincronizarVisibilidadeArquivo(anterior);
      return Response.json(resposta);
    }
    if (entidade === "atualizacoes")
      return Response.json(
        await (parametros.get("acao") === "excluir"
          ? excluirRascunhoComplemento("atualizacoes_campeonato", id)
          : arquivarAtualizacaoCampeonato(id)),
      );
    if (entidade) throw new ErroEventos("Escolha uma área válida do campeonato.");
    const anterior = await obterCampeonato(String(id ?? ""), true);
    const resposta = await (
      parametros.get("acao") === "excluir" ? excluirRascunhoCampeonato : arquivarCampeonato
    )(id);
    await sincronizarArquivosDoEvento(anterior.item, { documentos: anterior.documentos });
    return Response.json(resposta);
  } catch (erro) {
    return responderErroEventos(erro, "DELETE /api/interclasses");
  }
}
