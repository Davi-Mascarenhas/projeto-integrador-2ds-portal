import { validarArquivosDoCargo } from "../../arquivos/acesso";
import { ErroJsonInvalido } from "../../lib/corpo-json";
import { getD1 } from "../../../db";
import { areaRestrita, type RecursoPainel } from "../../lib/cargos";
import { escolherArea } from "../../lib/areas-registros";
import { obterUsuarioPainel } from "../../lib/sessao";
import { garantirBanco } from "../../../db/inicializar";
import { possuiReferenciaPublica } from "../../arquivos/publicacao";
import { obterAmbiente } from "../../../worker/ambiente";
import { exigirAdministradorApi, origemValida } from "../../lib/autorizacao";
import {
  dadosDoCorpo,
  ErroEventos,
  objetoRecebido,
  validarDocumento,
} from "../../eventos/validacao";
import { resolverRegistro } from "../../eventos/banco";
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
export async function prepararEscrita(
  request: Request,
): Promise<{ bloqueio: Response | null; comando: ComandoEscrita }> {
  let comando: ComandoEscrita = {
    acao: "",
    entidade: "",
    registroId: null,
    paiId: null,
    corpo: {},
  };
  if (!origemValida(request))
    return { bloqueio: Response.json({ erro: "Origem inválida." }, { status: 403 }), comando };
  const recurso = recursoDaChamada(request);
  const { acesso, resposta } = await exigirAdministradorApi(recurso);
  if (resposta) return { bloqueio: resposta, comando };
  await garantirBanco();
  const usuario = acesso.usuario!;
  try {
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
        return { bloqueio: respostaOutraArea(), comando };
    } else comando = { ...comando, corpo };
    // os valores de quando a tela abriu servem só para comparar e não são gravados
    await validarArquivosDoCargo({ ...corpo, original: undefined }, usuario);
    return { bloqueio: null, comando };
  } catch (erro) {
    const falha = erro instanceof ErroJsonInvalido ? new ErroEventos(erro.message, 403) : erro;
    return { bloqueio: responderErroEventos(falha, `${request.method} /api/${recurso}`), comando };
  }
}

// lê json como objeto e converte corpos quebrados em um erro de cliente claro
async function lerObjeto(request: Request) {
  try {
    return objetoRecebido(await request.json());
  } catch (erro) {
    if (erro instanceof ErroEventos) throw erro;
    throw new ErroEventos("Envie um corpo JSON válido.");
  }
}

// informa a versão e os valores que a tela mostrava ao abrir o formulário
export function edicaoDoCorpo(corpo: Record<string, unknown>) {
  return { versao: corpo.versao, original: corpo.original };
}

// evita repetir a forma pública dos erros e nunca devolve stack, sql ou segredos
export function responderErroEventos(erro: unknown, contexto: string) {
  if (erro instanceof ErroEventos) {
    return Response.json(
      { erro: erro.message, ...(erro.detalhes === undefined ? {} : { detalhes: erro.detalhes }) },
      { status: erro.status },
    );
  }
  if (erro instanceof Error && erro.message.includes("registro_ja_publicado")) {
    return Response.json(
      { erro: "Este registro já foi publicado. Use a opção Arquivar." },
      { status: 409 },
    );
  }
  console.error(`Falha interna em ${contexto}.`, erro);
  return Response.json({ erro: "Não foi possível concluir a operação." }, { status: 500 });
}

// confere os anexos antes de salvar uma reunião com vários documentos
export async function conferirArquivosAnexados(documentos: unknown) {
  if (!Array.isArray(documentos)) return;
  if (documentos.length > 30)
    throw new ErroEventos("Adicione no máximo 30 documentos por salvamento.");
  const normalizados = documentos.map(validarDocumento);
  const usuario = await obterUsuarioPainel();
  // confere também os nomes alternativos dos campos antes de usar um arquivo privado
  if (usuario) {
    try {
      await validarArquivosDoCargo(normalizados, usuario);
    } catch (erro) {
      if (erro instanceof ErroJsonInvalido) throw new ErroEventos(erro.message, 403);
      throw erro;
    }
  }
  for (const documento of normalizados) {
    const alvo = extrairArquivoInterno(documento);
    if (!alvo) continue;
    const bucket = obterAmbiente().BUCKET;
    if (!bucket) throw new ErroEventos("O armazenamento de arquivos não está configurado.", 503);
    if (!(await bucket.get(alvo.chave)))
      throw new ErroEventos(
        "Um dos arquivos anexados não foi encontrado. Escolha o arquivo na biblioteca ou envie novamente.",
      );
  }
}

// atualiza a visibilidade depois de conferir os vínculos salvos
export async function sincronizarVisibilidadeArquivo(dados: Record<string, unknown>) {
  const alvo = extrairArquivoInterno(dados);
  if (!alvo) return;
  const { chave, endereco } = alvo;
  const bucket = obterAmbiente().BUCKET;
  if (!bucket) throw new ErroEventos("O armazenamento de arquivos não está configurado.", 503);
  const objeto = await bucket.get(chave);
  if (!objeto) throw new ErroEventos("O arquivo associado não foi encontrado.", 400);
  // confere todos os usos salvos antes de mudar a visibilidade
  const visibilidade = (await possuiReferenciaPublica(chave, endereco)) ? "publica" : "privada";
  if (objeto.customMetadata?.visibilidade === visibilidade) return;
  const conteudo = await objeto.arrayBuffer();
  await bucket.put(chave, conteudo, {
    httpMetadata: objeto.httpMetadata,
    customMetadata: { ...objeto.customMetadata, visibilidade },
  });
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
