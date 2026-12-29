import { ErroArmazenamento, ErroArquivoPrivado, reservarArquivos } from "../../arquivos/acesso";
import { ErroJsonInvalido } from "../../lib/corpo-json";
import { ehIndisponibilidadeServico, responderErro } from "../../lib/erros-api";
import { gerarCodigoOcorrencia, registrar, tipoDoErro } from "../../lib/registro";
import { getD1 } from "../../../db";
import { areaRestrita, type RecursoPainel } from "../../lib/cargos";
import { escolherArea } from "../../lib/areas-registros";
import { obterUsuarioPainel } from "../../lib/sessao";
import { garantirBanco } from "../../../db/inicializar";
import { possuiReferenciaPublica } from "../../arquivos/publicacao";
import { obterAmbiente } from "../../../worker/ambiente";
import { exigirAdministradorApi, origemValida } from "../../lib/autorizacao";
import {
  booleano,
  dadosDoCorpo,
  ErroEventos,
  objetoRecebido,
  validarDocumento,
} from "../../eventos/validacao";
import { resolverRegistro, visibilidadeAoSalvar } from "../../eventos/banco/comum";
import { interpretarComando, type ComandoEscrita } from "./comando";

// prepara as tabelas e protege consultas que incluem rascunhos e dados internos
export async function prepararLeitura(request: Request, identificador?: string) {
  await garantirBanco();
  const parametros = new URL(request.url).searchParams;
  const todos = parametros.get("todos") === "1";
  let registroId: number | null = null;
  if (todos) {
    const recurso = recursoDaChamada(request);
    const { acesso, resposta } = await exigirAdministradorApi(recurso, false);
    if (resposta) return { parametros, todos, registroId, bloqueio: resposta };
    const area = areaRestrita(acesso.usuario!.cargo);
    parametros.delete("areaResponsavel");
    if (recurso === "eventos" || recurso === "reunioes") {
      // descobre o registro uma vez e devolve o número que a rota deve abrir
      if (identificador !== undefined)
        registroId = await resolverRegistro(recurso, identificadorDaRota(identificador));
      if (area) {
        parametros.set("areaResponsavel", area);
        if (identificador !== undefined && !(await registroDaArea(recurso, registroId, area)))
          return { parametros, todos, registroId, bloqueio: respostaOutraArea() };
      }
    }
  }
  return { parametros, todos, registroId, bloqueio: null };
}

// aplica a proteção comum a toda mutação do novo domínio
export async function prepararEscrita(request: Request): Promise<{
  bloqueio: Response | null;
  comando: ComandoEscrita;
  liberar: () => Promise<void>;
}> {
  let liberar = async () => {};
  let comando: ComandoEscrita = {
    acao: "",
    entidade: "",
    registroId: null,
    paiId: null,
    corpo: {},
  };
  if (!origemValida(request))
    return {
      bloqueio: Response.json({ erro: "Origem inválida." }, { status: 403 }),
      comando,
      liberar,
    };
  const recurso = recursoDaChamada(request);
  const { acesso, resposta } = await exigirAdministradorApi(recurso);
  if (resposta) return { bloqueio: resposta, comando, liberar };
  const usuario = acesso.usuario!;
  try {
    await garantirBanco();
    const corpo = request.method === "DELETE" ? {} : await lerObjeto(request);
    if (recurso === "eventos" || recurso === "reunioes") {
      comando = await interpretarComando(request, recurso, corpo);
      const area = areaRestrita(usuario.cargo);
      const { acao, entidade, registroId, paiId } = comando;
      if (
        area &&
        (request.method !== "POST" || acao || entidade) &&
        !(await registroDaArea(recurso, entidade ? paiId : registroId, area))
      )
        return { bloqueio: respostaOutraArea(), comando, liberar };
    } else comando = { ...comando, corpo };
    const edicao = request.method === "PUT" ? await arquivosDaEdicao(recurso, comando) : null;
    // os valores de quando a tela abriu servem só para comparar e não são gravados
    liberar = await reservarArquivos(
      { pedido: request.url, recebido: { ...corpo, original: undefined }, ...edicao },
      usuario,
    );
    // os representantes não guardam arquivos
    if (!tabelasComArquivos[recurso]) await liberar();
    return { bloqueio: null, comando, liberar };
  } catch (erro) {
    await liberar();
    const falha =
      erro instanceof ErroJsonInvalido
        ? new ErroEventos(erro.message, erro instanceof ErroArquivoPrivado ? 403 : 400)
        : erro instanceof ErroArmazenamento
          ? new ErroEventos(erro.message, 503)
          : erro;
    return {
      bloqueio: responderErroEventos(falha, `${request.method} /api/${recurso}`),
      comando,
      liberar,
    };
  }
}

const tabelasComArquivos: Record<
  string,
  { registro: string; capa: string; anexos: string; pai: string }
> = {
  eventos: {
    registro: "eventos_internos",
    capa: "imagem_capa_url",
    anexos: "documentos_eventos",
    pai: "evento_id",
  },
  interclasses: {
    registro: "campeonatos",
    capa: "imagem_capa_url",
    anexos: "documentos_campeonato",
    pai: "campeonato_id",
  },
  reunioes: { registro: "reunioes", capa: "''", anexos: "documentos_reuniao", pai: "reuniao_id" },
};

// separa o que o registro já usa do que passa a valer com a edição
async function arquivosDaEdicao(
  recurso: string,
  { acao, entidade, registroId, corpo }: ComandoEscrita,
) {
  const tabelas = tabelasComArquivos[recurso];
  const parte = entidade || String(corpo.entidade ?? "");
  const id = Number(registroId ?? corpo.id);
  if (!tabelas || acao || corpo.acao || (parte && parte !== "documentos") || !id) return null;
  const banco = getD1();
  const dados = dadosDoCorpo(corpo);
  const manter = (campo: string, valor: string) => (dados[campo] === undefined ? valor : "");
  const camposAnexo = `arquivo_chave AS arquivoChave, arquivo_url AS arquivoUrl, link_externo AS linkExterno,
    tipo, publicado, ativo`;
  type Anexo = {
    arquivoChave: string;
    arquivoUrl: string;
    linkExterno: string;
    tipo: string;
    publicado: number;
    ativo: number;
  };
  if (parte) {
    const anexo = await banco
      .prepare(`SELECT ${camposAnexo} FROM ${tabelas.anexos} WHERE id = ?`)
      .bind(id)
      .first<Anexo>();
    if (!anexo) return null;
    const { arquivoChave, arquivoUrl, linkExterno } = anexo;
    const salvo = { arquivoChave, arquivoUrl, linkExterno };
    const vaiAoAr =
      booleano(dados.publicado, Boolean(anexo.publicado)) &&
      booleano(dados.ativo, Boolean(anexo.ativo));
    return {
      salvo,
      publicando: vaiAoAr && !(anexo.publicado && anexo.ativo),
      guardado: {
        arquivoChave: manter("arquivoChave", arquivoChave),
        arquivoUrl: manter("arquivoUrl", arquivoUrl),
        linkExterno: manter("linkExterno", linkExterno),
      },
    };
  }
  const [registros, anexos] = await banco.batch<
    Anexo & { capa: string; jaPublicado: number; arquivadoEm: string | null }
  >([
    banco
      .prepare(
        `SELECT ${tabelas.capa} AS capa, publicado, ativo, ja_publicado AS jaPublicado, arquivado_em AS arquivadoEm
        FROM ${tabelas.registro} WHERE id = ?`,
      )
      .bind(id),
    banco
      .prepare(
        `SELECT ${camposAnexo} FROM ${tabelas.anexos} WHERE ${tabelas.pai} = ? AND ativo = 1`,
      )
      .bind(id),
  ]);
  const registro = registros.results[0];
  if (!registro) return null;
  const existente = {
    publicado: Boolean(registro.publicado),
    ativo: Boolean(registro.ativo),
    jaPublicado: Boolean(registro.jaPublicado),
    arquivadoEm: registro.arquivadoEm,
  };
  // vale o que o público passa a ver e não só a opção de publicar
  const visivel = existente.publicado && existente.ativo && !existente.arquivadoEm;
  const publicando = visibilidadeAoSalvar(existente, dados).publicado && !visivel;
  const imagemCapaUrl = manter("imagemCapaUrl", registro.capa);
  // o evento publica junto as listas do formulário e os outros anexos seguem a própria escolha
  const listas: Record<string, string> = { documento: "documentos", imagem: "imagens" };
  const vaiAoAr = (anexo: Anexo) => {
    const lista = recurso === "eventos" ? listas[anexo.tipo] : undefined;
    return lista ? dados[lista] === undefined : Boolean(anexo.publicado);
  };
  return {
    salvo: [registro.capa, anexos.results],
    publicando,
    guardado: { imagemCapaUrl, anexos: publicando ? anexos.results.filter(vaiAoAr) : [] },
  };
}

// lê json como objeto e converte apenas erros de sintaxe em json inválido
async function lerObjeto(request: Request) {
  let valor: unknown;
  try {
    valor = await request.json();
  } catch (erro) {
    if (!(erro instanceof SyntaxError)) throw erro;
    throw new ErroEventos("Envie um corpo JSON válido.");
  }
  return objetoRecebido(valor);
}

// informa a versão e os valores que a tela mostrava ao abrir o formulário
export function edicaoDoCorpo(corpo: Record<string, unknown>) {
  return { versao: corpo.versao, original: corpo.original };
}

// evita repetir a forma pública dos erros e nunca devolve stack, sql ou segredos
export function responderErroEventos(erro: unknown, contexto: string) {
  if (erro instanceof Error && erro.message.includes("registro_ja_publicado")) {
    return Response.json(
      { erro: "Este registro já foi publicado. Use a opção Arquivar." },
      { status: 409 },
    );
  }
  const escrita = /^(POST|PUT|DELETE)\b/i.test(contexto);
  return responderErro(erro, contexto, { escrita });
}

// confere o formato dos anexos antes de salvar uma reunião com vários documentos
export function conferirAnexos(documentos: unknown) {
  if (!Array.isArray(documentos)) return;
  if (documentos.length > 30)
    throw new ErroEventos("Adicione no máximo 30 documentos por salvamento.");
  documentos.forEach((documento) => validarDocumento(documento));
}

// atualiza a visibilidade depois de conferir os vínculos salvos
export async function sincronizarVisibilidadeArquivo(dados: Record<string, unknown>) {
  const alvo = extrairArquivoInterno(dados);
  if (!alvo) return;
  const { chave, endereco } = alvo;
  // o registro já foi salvo e o banco decide o acesso, então uma falha aqui não vira erro
  try {
    const bucket = obterAmbiente().BUCKET;
    const atual = await bucket?.head(chave);
    if (!bucket || !atual) return;
    // confere todos os usos salvos antes de mudar a visibilidade
    const visibilidade = (await possuiReferenciaPublica(chave, endereco)) ? "publica" : "privada";
    if (atual.customMetadata?.visibilidade === visibilidade) return;
    const objeto = await bucket.get(chave);
    if (!objeto) return;
    // não recria um arquivo excluído enquanto o conteúdo era lido
    await bucket.put(chave, await objeto.arrayBuffer(), {
      onlyIf: { etagMatches: objeto.etag },
      httpMetadata: objeto.httpMetadata,
      customMetadata: { ...objeto.customMetadata, visibilidade },
    });
  } catch (erro) {
    const indisponivel = ehIndisponibilidadeServico(erro);
    registrar(indisponivel ? "servico_indisponivel" : "falha_interna", {
      rota: "/api/arquivos/[chave]",
      status: indisponivel ? 503 : 500,
      id: gerarCodigoOcorrencia(),
      tipoErro: tipoDoErro(erro),
      ponto: "sincronizar_visibilidade",
    });
  }
}

// aplica a mesma visibilidade do registro à capa, galeria e documentos que
// pertencem ao armazenamento interno; links externos são ignorados
export async function sincronizarArquivosDoEvento(...registros: Record<string, unknown>[]) {
  const enderecos = new Set<string>();
  for (const dados of registros) {
    adicionarEndereco(enderecos, dados.imagemCapaUrl ?? dados.imagem);
    for (const campo of [dados.documentos, dados.imagens]) {
      if (!Array.isArray(campo)) continue;
      for (const item of campo) {
        if (typeof item === "string") adicionarEndereco(enderecos, item);
        else if (item && typeof item === "object") {
          const registro = item as Record<string, unknown>;
          if (registro.ativo === false) continue;
          adicionarEndereco(enderecos, registro.arquivoUrl ?? registro.url);
          if (typeof registro.arquivoChave === "string" && registro.arquivoChave.trim()) {
            adicionarEndereco(
              enderecos,
              `/api/arquivos/${encodeURIComponent(registro.arquivoChave.trim())}`,
            );
          }
        }
      }
    }
  }
  for (const arquivoUrl of enderecos) {
    await sincronizarVisibilidadeArquivo({ arquivoUrl });
  }
}

function extrairArquivoInterno(dados: Record<string, unknown>) {
  const chaveRecebida = typeof dados.arquivoChave === "string" ? dados.arquivoChave.trim() : "";
  const endereco = String(dados.arquivoUrl ?? dados.url ?? "").trim();
  if (chaveRecebida && !chaveRecebida.includes("/") && chaveRecebida.length <= 500) {
    return {
      chave: chaveRecebida,
      endereco: endereco || `/api/arquivos/${encodeURIComponent(chaveRecebida)}`,
    };
  }
  const correspondencia = endereco.match(/^\/api\/arquivos\/([^/?#]+)(?:[?#].*)?$/);
  if (!correspondencia) return null;
  try {
    const chave = decodeURIComponent(correspondencia[1]);
    if (!chave || chave.includes("/") || chave.length > 500) return null;
    return { chave, endereco };
  } catch {
    return null;
  }
}

function adicionarEndereco(destino: Set<string>, valor: unknown) {
  if (typeof valor === "string" && valor.trim()) destino.add(valor.trim());
}

export function identificadorDaRota(valor: string) {
  const recebido = decodeURIComponent(valor).trim();
  if (!recebido || recebido.length > 180) throw new ErroEventos("Informe um identificador válido.");
  return recebido;
}

// escolhe a permissão pelo caminho real da api
function recursoDaChamada(request: Request): RecursoPainel {
  return (
    (
      {
        eventos: "eventos",
        interclasses: "interclasses",
        reunioes: "reunioes",
        representantes: "representantes",
      } as Record<string, RecursoPainel>
    )[new URL(request.url).pathname.split("/")[2]] || "geral"
  );
}
async function registroDaArea(recurso: "eventos" | "reunioes", id: number | null, area: string) {
  const tabela = recurso === "eventos" ? "eventos_internos" : "reunioes";
  return Boolean(
    await getD1()
      .prepare(`SELECT id FROM ${tabela} WHERE id = ? AND area_responsavel = ?`)
      .bind(id ?? 0, area)
      .first(),
  );
}
const avisoOutraArea = "Registro de outra área ou não encontrado.";
function respostaOutraArea() {
  return Response.json({ erro: avisoOutraArea }, { status: 403 });
}
// escolhe a área ao salvar sem confiar no cargo informado pelo formulário
export async function areaDoPedido(corpo: Record<string, unknown>) {
  const usuario = await obterUsuarioPainel();
  if (!usuario) throw new ErroEventos("Sessão encerrada.", 401);
  const { areaResponsavel } = dadosDoCorpo(corpo);
  const restrita = areaRestrita(usuario.cargo);
  return (anterior?: string) => {
    // o registro pode ter ido para outra área depois da conferência do acesso
    if (restrita && anterior !== undefined && anterior !== restrita)
      throw new ErroEventos(avisoOutraArea, 403);
    return escolherArea(usuario, areaResponsavel, anterior);
  };
}
