import { garantirBanco } from "../../../db/inicializar";
import { anosComRegistros } from "../../conteudo/consulta-publica";
import { anoDoPortal } from "../../conteudo/periodos";
import {
  alterarConsultaTurma,
  atualizarRegistroMapa,
  criarRegistroMapa,
  erroFotosMudaram,
  excluirRegistroMapa,
  exportarDadosMapa,
  importarDadosMapa,
  obterDadosMapa,
  obterMapaAnterior,
  obterHistoricoTurma,
  fotosParaConferir,
  type FotosReservadas,
  type SecaoMapa,
} from "../../mapa/banco";
import type { EntidadeMapa } from "../../mapa/tipos";
import { dadosPublicos } from "../../mapa/consulta-publica";
import { normalizarTurno } from "../../mapa/normalizacao";
import { ErroMapa, objetoRecebido } from "../../mapa/validacao";
import { exigirAdministradorApi, origemValida } from "../../lib/autorizacao";
import { ErroJsonInvalido } from "../../lib/corpo-json";
import { ErroEntrada } from "../../lib/entrada";
import { responderErro as responderErroApi } from "../../lib/erros-api";
import type { UsuarioPainel } from "../../lib/sessao";
import {
  ErroArmazenamento,
  ErroArquivoAusente,
  ErroArquivoPrivado,
  ErroMuitosArquivos,
  reservarArquivos,
} from "../../arquivos/acesso";

// lista as entidades aceitas pela api
const entidades: EntidadeMapa[] = ["categorias", "locais", "turmas", "ensalamentos"];

// lista ou exporta os dados do mapa
export async function GET(request: Request) {
  try {
    // prepara o banco e lê os parâmetros
    await garantirBanco();
    const parametros = new URL(request.url).searchParams;
    const todos = parametros.get("todos") === "1";
    const exportar = parametros.get("exportar") === "1";
    if (parametros.has("historico")) {
      const { resposta } = await exigirAdministradorApi("turmas", false);
      if (resposta) return resposta;
      return respostaJson(await obterHistoricoTurma(parametros.get("historico")), 200, true);
    }
    if (!todos && !exportar && parametros.get("anos") === "1")
      return respostaJson({ anos: await anosComRegistros("turmas") }, 200, true);
    const anoPedido = todos || exportar ? "" : parametros.get("ano");
    if (anoPedido && !/^(19|20|21)\d{2}$/.test(anoPedido))
      throw new ErroMapa("Informe um ano válido.");
    let secaoPermitida: SecaoMapa | null = null;
    // exige administrador para dados privados ou exportação
    if (todos || exportar) {
      const secao = parametros.get("secao");
      if (secao && !["turmas", "locais"].includes(secao))
        throw new ErroMapa("Escolha uma seção válida do mapa.");
      const [salas, turmas] = await conferirPermissoes(false);
      // a exportação leva as duas seções e exige as duas permissões
      const bloqueio = exportar
        ? salas.resposta || turmas.resposta
        : secao
          ? (secao === "turmas" ? turmas : salas).resposta
          : salas.resposta && turmas.resposta;
      if (bloqueio) return bloqueio;
      secaoPermitida = salas.resposta ? "turmas" : turmas.resposta ? "locais" : null;
    }
    // valida o turno recebido
    const turnoRecebido = parametros.get("turno")?.slice(0, 20);
    if (turnoRecebido && !normalizarTurno(turnoRecebido)) {
      throw new ErroMapa("Escolha um turno válido.");
    }

    // exporta a cópia completa quando solicitado
    if (exportar) return respostaJson(await exportarDadosMapa(), 200, true);
    // busca os dados com os filtros recebidos
    const filtros = {
      busca: parametros.get("busca")?.slice(0, 120),
      turno: turnoRecebido,
      tipo: parametros.get("tipo")?.slice(0, 80),
    };
    // o ano em andamento continua com a resposta de sempre
    if (anoPedido && Number(anoPedido) !== anoDoPortal())
      return respostaJson(
        dadosPublicos(await obterMapaAnterior(Number(anoPedido), filtros)),
        200,
        true,
      );
    const dados = await obterDadosMapa({ ...filtros, todos, secao: secaoPermitida });
    // esconde os campos internos da resposta pública
    return respostaJson(todos ? dados : dadosPublicos(dados), 200, todos);
  } catch (erro) {
    return responderErro(erro);
  }
}

// cria um registro ou importa uma cópia do mapa
export async function POST(request: Request) {
  let liberar: (() => Promise<void>) | undefined;
  try {
    const { bloqueio, comando, fotos } = await prepararEscrita(request);
    if (bloqueio) return bloqueio;
    liberar = fotos?.liberar;
    // executa a importação quando solicitada
    if (comando.acao === "importar") {
      if (comando.corpo.confirmar !== true) {
        throw new ErroMapa("Confirme a importação antes de alterar os dados.");
      }
      return Response.json(await importarDadosMapa(comando.corpo.dados, fotos?.reservadas));
    }

    // cria um registro na entidade informada
    const item = await criarRegistroMapa(
      validarEntidade(comando.entidade),
      comando.corpo.dados,
      fotos?.reservadas,
    );
    if (!item) throw new Error("O banco não devolveu o registro criado.");
    return Response.json({ item }, { status: 201 });
  } catch (erro) {
    return responderErro(erro, true);
  } finally {
    await liberar?.();
  }
}

// atualiza um registro do mapa
export async function PUT(request: Request) {
  let liberar: (() => Promise<void>) | undefined;
  try {
    const { bloqueio, comando, fotos } = await prepararEscrita(request);
    if (bloqueio) return bloqueio;
    liberar = fotos?.liberar;
    if (comando.acao === "consulta_publica") {
      const { resposta } = await exigirAdministradorApi("geral");
      if (resposta) return resposta;
      return Response.json({
        item: await alterarConsultaTurma(comando.id, comando.corpo.visivel),
      });
    }
    // atualiza o registro na entidade informada
    const entidade = validarEntidade(comando.entidade);
    const item = await atualizarRegistroMapa(
      entidade,
      comando.id,
      comando.corpo.dados,
      fotos?.reservadas,
    );
    if (!item) throw new Error("O banco não devolveu o registro atualizado.");
    return Response.json({ item });
  } catch (erro) {
    return responderErro(erro, true);
  } finally {
    await liberar?.();
  }
}

// exclui um registro do mapa
export async function DELETE(request: Request) {
  let liberar: (() => Promise<void>) | undefined;
  try {
    const { bloqueio, comando, fotos } = await prepararEscrita(request);
    if (bloqueio) return bloqueio;
    liberar = fotos?.liberar;
    return Response.json(await excluirRegistroMapa(validarEntidade(comando.entidade), comando.id));
  } catch (erro) {
    return responderErro(erro, true);
  } finally {
    await liberar?.();
  }
}

type ComandoMapa = {
  acao: string;
  entidade: unknown;
  id: unknown;
  corpo: Record<string, unknown>;
};

// confere as permissões de salas e de turmas separadamente
async function conferirPermissoes(escrita: boolean) {
  return [
    await exigirAdministradorApi("mapa", escrita),
    await exigirAdministradorApi("turmas", escrita),
  ];
}

// lê o pedido uma única vez para a permissão e a gravação usarem os mesmos dados
async function interpretarComando(request: Request): Promise<ComandoMapa> {
  const parametros = new URL(request.url).searchParams;
  const exclusao = request.method === "DELETE";
  // só a exclusão recebe o registro pelo endereço, e nesse caso sem corpo
  const peloEndereco = Boolean(parametros.get("entidade") || parametros.get("id"));
  const texto = await request.text();
  const corpo = exclusao && peloEndereco && !texto ? {} : objetoRecebido(JSON.parse(texto));
  // recusa objetos onde a api espera um texto ou um número
  for (const valor of [corpo.acao, corpo.entidade])
    if (valor && typeof valor !== "string")
      throw new ErroMapa("Escolha uma operação válida do mapa.");
  if (corpo.id && typeof corpo.id === "object" && !Array.isArray(corpo.id))
    throw new ErroMapa("Escolha um registro válido.");
  const acao = exclusao ? "" : String(corpo.acao || "");
  const misturado = exclusao
    ? peloEndereco && Boolean(corpo.entidade || corpo.id)
    : parametros.has("entidade") || Boolean(acao && corpo.entidade);
  if (misturado) throw new ErroMapa("O pedido mistura operações diferentes. Envie uma por vez.");
  return exclusao && peloEndereco
    ? { acao, entidade: parametros.get("entidade"), id: parametros.get("id"), corpo }
    : { acao, entidade: corpo.entidade, id: corpo.id, corpo };
}

type FotosDoPedido = { reservadas: FotosReservadas; liberar: () => Promise<void> };

// protege as operações de escrita
async function prepararEscrita(
  request: Request,
): Promise<
  | { bloqueio: Response; comando?: undefined; fotos?: undefined }
  | { bloqueio: null; comando: ComandoMapa; fotos?: FotosDoPedido }
> {
  // bloqueia chamadas de outra origem
  if (!origemValida(request)) {
    return { bloqueio: Response.json({ erro: "Origem inválida." }, { status: 403 }) };
  }
  const [salas, turmas] = await conferirPermissoes(true);
  if (salas.resposta && turmas.resposta) return { bloqueio: salas.resposta };
  await garantirBanco();
  const comando = await interpretarComando(request);
  // importar, mudar categorias e vincular uma turma pela sala alteram as duas seções
  const dados = comando.corpo.dados as Record<string, unknown> | null | undefined;
  const vinculaTurma = comando.entidade === "locais" && dados?.turmaId !== undefined;
  const bloqueio =
    comando.acao === "importar" || comando.entidade === "categorias" || vinculaTurma
      ? salas.resposta || turmas.resposta
      : ["turmas", "ensalamentos"].includes(String(comando.entidade))
        ? turmas.resposta
        : salas.resposta;
  if (bloqueio) return { bloqueio };
  const fotos = await conferirFotos(comando, request, salas.acesso.usuario!);
  return { bloqueio: null, comando, fotos };
}

// confere as fotos novas e as que a operação deixaria visíveis ao público
async function conferirFotos(
  comando: ComandoMapa,
  request: Request,
  usuario: UsuarioPainel,
): Promise<FotosDoPedido | undefined> {
  if (request.method === "DELETE") return;
  const editar = request.method === "PUT";
  let recebidos: unknown = [];
  if (comando.acao === "importar") {
    if (comando.corpo.confirmar !== true) return;
    recebidos = (comando.corpo.dados as Record<string, unknown> | null)?.locais;
  } else if (comando.entidade === "locais")
    recebidos = [{ ...objetoRecebido(comando.corpo.dados), id: editar ? comando.id : null }];
  if (!Array.isArray(recebidos) || !recebidos.length) return;
  try {
    // a foto pode sair da sala e ser apagada entre a leitura e a reserva
    for (let tentativa = 0; tentativa < 3; tentativa++) {
      const { novas, mantidas } = await fotosParaConferir(recebidos, editar);
      if (!novas.length && !mantidas.length) return;
      const liberar = await reservarArquivos(
        { pedido: request.url, recebido: { fotos: novas }, guardado: { fotos: mantidas } },
        usuario,
      );
      const reservadas = new Set([...novas, ...mantidas]);
      let continuam = false;
      try {
        const agora = await fotosParaConferir(recebidos, editar);
        const conferidas = new Set(novas);
        continuam =
          agora.novas.every((foto) => conferidas.has(foto)) &&
          agora.mantidas.every((foto) => reservadas.has(foto));
      } finally {
        if (!continuam) await liberar();
      }
      if (continuam) return { reservadas, liberar };
    }
    throw erroFotosMudaram();
  } catch (erro) {
    if (erro instanceof ErroEntrada) throw erro;
    if (erro instanceof ErroArquivoPrivado)
      throw new ErroMapa(
        "A foto da sala é privada de outra área do grêmio. Troque a foto ou peça ajuda à área que a enviou.",
        403,
      );
    if (erro instanceof ErroArmazenamento) throw new ErroMapa(erro.message, 503);
    if (erro instanceof ErroArquivoAusente)
      throw new ErroMapa(
        "A foto da sala não foi encontrada. Escolha a foto na biblioteca ou envie novamente.",
      );
    if (erro instanceof ErroMuitosArquivos) throw new ErroMapa(erro.message);
    if (erro instanceof ErroJsonInvalido)
      throw new ErroMapa("Informe um endereço válido para a foto da sala.");
    throw erro;
  }
}

// confirma se a entidade existe
function validarEntidade(valor: unknown): EntidadeMapa {
  if (!entidades.includes(valor as EntidadeMapa)) {
    throw new ErroMapa("Escolha uma entidade válida do mapa.");
  }
  return valor as EntidadeMapa;
}

// transforma erros em respostas da api
function responderErro(erro: unknown, escrita = false) {
  // mantém a mensagem e o estado dos erros esperados
  if (erro instanceof ErroMapa) {
    if (erro.status < 500) {
      return Response.json(
        { erro: erro.message, conflitos: erro.conflitos },
        { status: erro.status },
      );
    }
    return responderErroApi(erro, "/api/mapa", {
      escrita,
      mensagemInterna: "Não foi possível concluir a operação no mapa do colégio.",
    });
  }
  // explica qual campo precisa ser corrigido
  if (erro instanceof ErroEntrada)
    return Response.json({ erro: erro.message }, { status: erro.status });
  // informa quando o json recebido está quebrado
  if (erro instanceof SyntaxError) {
    return Response.json(
      { erro: "O corpo da solicitação não contém JSON válido." },
      { status: 400 },
    );
  }
  // explica conflitos entre registros relacionados
  if (erro instanceof Error && /sala_ocupada/i.test(erro.message)) {
    return Response.json(
      { erro: "A ocupação da sala mudou. Confira os dados antes de tentar novamente." },
      { status: 409 },
    );
  }
  if (erro instanceof Error && /foreign key constraint/i.test(erro.message)) {
    return Response.json(
      { erro: "O registro ainda está relacionado a outros dados do mapa." },
      { status: 409 },
    );
  }
  return responderErroApi(erro, "/api/mapa", {
    escrita,
    mensagemInterna: "Não foi possível concluir a operação no mapa do colégio.",
  });
}

// cria uma resposta com a regra de cache correta
function respostaJson(dados: unknown, status: number, privado: boolean) {
  return Response.json(dados, {
    status,
    headers: {
      "cache-control": privado
        ? "private, no-store"
        : "public, max-age=60, stale-while-revalidate=300",
    },
  });
}
