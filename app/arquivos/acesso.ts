// mantém os anexos privados dentro da área que os enviou
import { getD1 } from "../../db";
import { dataDoPortal } from "../conteudo/periodos";
import { areaPermitida } from "../lib/areas-registros";
import { enderecoPortal } from "../lib/endereco-portal";
import {
  areaRestrita,
  cargoComPermissoes,
  podeAcessar,
  recursoConteudo,
  type RecursoPainel,
} from "../lib/cargos";
import type { UsuarioPainel } from "../lib/sessao";
import { obterAmbiente } from "../../worker/ambiente";
import { listarUsos, possuiReferenciaPublica, usosDoArquivo, type UsoArquivo } from "./publicacao";
import { ErroJsonInvalido } from "../lib/corpo-json";
import { gerarCodigoOcorrencia, registrar, tipoDoErro } from "../lib/registro";

export async function podeUsarArquivo(
  chave: string,
  usuario: UsuarioPainel,
  metadados?: Record<string, string>,
) {
  const area = areaRestrita(usuario.cargo);
  if (!area) return true;
  let dados = metadados;
  if (!dados) {
    const bucket = obterAmbiente().BUCKET;
    if (!bucket) throw new ErroArmazenamento();
    try {
      dados = (await bucket.head(chave))?.customMetadata;
    } catch (erro) {
      throw new ErroArmazenamento(erro);
    }
  }
  return dados?.areaResponsavel === area || (await possuiReferenciaPublica(chave));
}

// separa a recusa por área de um endereço escrito errado
export class ErroArquivoPrivado extends ErroJsonInvalido {}

export class ErroArquivoAusente extends ErroJsonInvalido {
  constructor() {
    super(
      "Um dos arquivos não foi encontrado. Escolha o arquivo na biblioteca ou envie novamente.",
    );
  }
}

export class ErroArmazenamento extends Error {
  constructor(causa?: unknown) {
    super("Não foi possível conferir os arquivos agora. Nada foi salvo. Tente novamente.", {
      cause: causa,
    });
  }
}

export class ErroMuitosArquivos extends ErroJsonInvalido {
  constructor() {
    super(`Use até ${MAXIMO_ARQUIVOS} arquivos por salvamento. Divida o cadastro em partes.`);
  }
}

const MAXIMO_ARQUIVOS = 500;

// tira o domínio quando o endereço completo é do próprio portal
function caminhoNoPortal(endereco: string, pedido?: string) {
  const texto = endereco.trim();
  if (!/^(https?:)?\/\//i.test(texto)) return texto;
  try {
    const { host, pathname } = new URL(texto, pedido);
    const portal = [pedido && new URL(pedido).host, enderecoPortal()?.host];
    return portal.includes(host) ? pathname : texto;
  } catch {
    return texto;
  }
}

// lê a chave de um arquivo da biblioteca e recusa endereços malformados
export function chaveDoEndereco(endereco: string, pedido?: string) {
  const caminho = caminhoNoPortal(endereco, pedido).match(
    /^\/api\/arquivos\/([^/?#]+)(?:[?#].*)?$/,
  );
  if (!caminho) return null;
  try {
    const chave = decodeURIComponent(caminho[1]);
    if (chave.length <= 500) return chave;
  } catch {
    // a mensagem abaixo também cobre endereços longos demais
  }
  throw new ErroJsonInvalido("Arquivo inválido.");
}

// separa os campos que abrem um arquivo ou link dos textos escritos pela pessoa
const campoDeArquivo =
  /url$|^link|link$|^(arquivo|arquivoChave|chave|imagem|imagens|fotos|documentos|contato|contatos)$/i;

// encontra os arquivos citados e diz quais deles estão em um campo de arquivo ou link
function arquivosCitados(valor: unknown, pedido?: string, jaSalvo = false) {
  const chaves = new Map<string, boolean>();
  const guardar = (chave: string, exigido: boolean) =>
    chaves.set(chave, exigido || Boolean(chaves.get(chave)));
  function visitar(item: unknown, exigido: boolean) {
    if (typeof item === "string") {
      try {
        const chave = chaveDoEndereco(item, pedido);
        if (chave) guardar(chave, exigido);
      } catch (erro) {
        // um texto ou um endereço antigo malformado não impede corrigir o registro
        if (exigido && !jaSalvo) throw erro;
      }
    } else if (Array.isArray(item)) item.forEach((parte) => visitar(parte, exigido));
    else if (item && typeof item === "object") {
      const objeto = item as Record<string, unknown>;
      // os documentos aceitam os dois nomes para a chave do arquivo
      for (const chave of [objeto.arquivoChave, objeto.chave])
        if (typeof chave === "string" && chave.trim()) guardar(chave.trim(), true);
      for (const [campo, parte] of Object.entries(objeto))
        // os contatos da equipe guardam o link neste campo
        visitar(parte, campoDeArquivo.test(campo) || (exigido && campo === "valor"));
    }
  }
  visitar(valor, false);
  return chaves;
}

type Vinculo = {
  // endereço do pedido, que mostra o domínio usado pelo portal
  pedido: string;
  // campos enviados pela tela
  recebido: unknown;
  // o que o registro já usava, quando é uma edição
  salvo?: unknown;
  // arquivos que já estavam no registro e continuam nele
  guardado?: unknown;
  // ao publicar, os arquivos mantidos também precisam existir
  publicando?: boolean;
};

const reservaDoArquivo = "arquivo:";
const exclusaoEmCurso = "exclusao";
// cobre a duração de um pedido e solta sozinha o que uma queda do servidor deixar preso
const PRAZO_RESERVA = 10 * 60;
const segundos = () => Math.floor(Date.now() / 1000);

// confere os arquivos e impede que sejam excluídos até a gravação terminar
export async function reservarArquivos(
  { pedido, recebido, salvo, guardado, publicando = false }: Vinculo,
  usuario: UsuarioPainel,
): Promise<() => Promise<void>> {
  const enviados = arquivosCitados(recebido, pedido);
  const anteriores = arquivosCitados(salvo, pedido, true);
  const mantidos = arquivosCitados(guardado, pedido, true);
  const chaves = [...new Set([...enviados.keys(), ...mantidos.keys()])];
  if (!chaves.length) return async () => {};
  // o que só continua no registro é conferido de novo quando vai ao ar
  const conferidos = publicando ? chaves : [...enviados.keys()];
  if (conferidos.length > MAXIMO_ARQUIVOS) throw new ErroMuitosArquivos();
  const banco = getD1();
  const acao = `vinculo:${crypto.randomUUID()}`;
  const nomes = JSON.stringify(chaves.map((chave) => reservaDoArquivo + chave));
  const agora = segundos();
  const liberar = async () => {
    try {
      await banco
        .prepare(
          "DELETE FROM limites_navegador WHERE acao = ? AND navegador IN (SELECT value FROM json_each(?))",
        )
        .bind(acao, nomes)
        .run();
    } catch (erro) {
      registrar("servico_indisponivel", {
        rota: "/api/arquivos",
        status: 503,
        id: gerarCodigoOcorrencia(),
        tipoErro: tipoDoErro(erro),
        ponto: "arquivos_liberar_reserva",
      });
    }
  };
  // no mesmo lote a reserva aparece para a exclusão e a exclusão aparece aqui
  const [, excluindo] = await banco.batch([
    banco
      .prepare(
        `INSERT INTO limites_navegador (navegador, acao, tentativas, expira_em, bloqueado_ate)
        SELECT value, ?, 1, ?, 0 FROM json_each(?)`,
      )
      .bind(acao, agora + PRAZO_RESERVA, nomes),
    banco
      .prepare(
        `SELECT navegador FROM limites_navegador WHERE acao = ? AND expira_em > ?
        AND navegador IN (SELECT value FROM json_each(?))`,
      )
      .bind(exclusaoEmCurso, agora, nomes),
  ]);
  try {
    const saindo = new Set(
      (excluindo.results as { navegador: string }[]).map((linha) => linha.navegador),
    );
    // manter um arquivo que está sendo excluído deixaria o registro sem ele
    if ([...mantidos.keys()].some((chave) => saindo.has(reservaDoArquivo + chave)))
      throw new ErroArquivoAusente();
    const encontrados = await Promise.all(conferidos.map(dadosDoArquivo));
    // confere na ordem recebida para o mesmo pedido dar sempre o mesmo aviso
    for (const [posicao, chave] of conferidos.entries()) {
      const dados = encontrados[posicao];
      const excluido = saindo.has(reservaDoArquivo + chave);
      if (!dados || excluido) {
        const exigido = enviados.get(chave) || mantidos.get(chave);
        const antigo = anteriores.has(chave) && !publicando && !excluido;
        // um registro antigo continua editável mesmo que o arquivo já tenha sumido
        if (exigido && !(antigo && (await usosDoArquivo(chave)).length))
          throw new ErroArquivoAusente();
      }
      if (
        dados &&
        enviados.has(chave) &&
        !(await podeUsarArquivo(chave, usuario, dados.customMetadata ?? {}))
      )
        throw new ErroArquivoPrivado("Este arquivo é privado de outra área do grêmio.");
    }
  } catch (erro) {
    await liberar();
    throw erro;
  }
  return liberar;
}

async function dadosDoArquivo(chave: string) {
  const bucket = obterAmbiente().BUCKET;
  if (!bucket) throw new ErroArmazenamento();
  // o armazenamento não aceita nomes maiores e por isso eles não existem
  if (new TextEncoder().encode(chave).length > 1024) return null;
  try {
    return await bucket.head(chave);
  } catch (erro) {
    throw new ErroArmazenamento(erro);
  }
}

// começa a exclusão só quando nenhum registro está sendo salvo com o arquivo
export async function reservarExclusao(chave: string) {
  const banco = getD1();
  const nome = reservaDoArquivo + chave;
  const agora = segundos();
  const reserva = await banco
    .prepare(
      `INSERT INTO limites_navegador (navegador, acao, tentativas, expira_em, bloqueado_ate)
      SELECT ?1, ?2, 1, ?3, 0 WHERE NOT EXISTS (
        SELECT 1 FROM limites_navegador WHERE navegador = ?1 AND acao <> ?2 AND expira_em > ?4)
      ON CONFLICT (navegador, acao) DO UPDATE SET expira_em = excluded.expira_em
      WHERE expira_em <= ?4 RETURNING expira_em`,
    )
    .bind(nome, exclusaoEmCurso, agora + PRAZO_RESERVA, agora)
    .first<{ expira_em: number }>();
  if (!reserva) return null;
  return async () => {
    try {
      await banco
        .prepare("DELETE FROM limites_navegador WHERE navegador = ? AND acao = ? AND expira_em = ?")
        .bind(nome, exclusaoEmCurso, reserva.expira_em)
        .run();
    } catch (erro) {
      registrar("servico_indisponivel", {
        rota: "/api/arquivos/[chave]",
        status: 503,
        id: gerarCodigoOcorrencia(),
        tipoErro: tipoDoErro(erro),
        ponto: "arquivos_liberar_exclusao",
      });
    }
  };
}

const conteudosComArea = ["noticias", "projetos", "documentos", "eventos", "agenda", "cardapios"];

// mostra os registros que o cargo já consulta no painel e só conta os outros
export async function usosVisiveis(chave: string, usuario: UsuarioPainel) {
  const usos: UsoArquivo[] = [];
  let outrosUsos = 0;
  const cargo = cargoComPermissoes(usuario.cargo, usuario.permissoes);
  for (const { recurso, area, ...uso } of await listarUsos(chave)) {
    const conteudo = recurso === "conteudo";
    const menu = conteudo ? recursoConteudo(uso.tipo) : (recurso as RecursoPainel);
    const temArea = conteudo ? conteudosComArea.includes(uso.tipo) : Boolean(area);
    const permitido =
      !cargo?.publicos &&
      podeAcessar(usuario.cargo, menu, false, usuario.permissoes) &&
      (!temArea || areaPermitida(usuario, area));
    if (permitido) usos.push(uso);
    else outrosUsos += 1;
  }
  return { usos, outrosUsos };
}

const LIMITE_DIARIO = 500 * 1024 * 1024;

// soma o que cada acesso guardou no dia e separa o espaço antes de gravar
export async function reservarEnvio(acessoId: number, tamanho: number) {
  const banco = getD1();
  const conta = `acesso:${acessoId}`;
  const acao = `arquivos:${dataDoPortal()}`;
  const reserva = await banco
    .prepare(
      `INSERT INTO limites_navegador (navegador, acao, tentativas, expira_em, bloqueado_ate)
      VALUES (?1, ?2, ?3, ?4, 0)
      ON CONFLICT (navegador, acao) DO UPDATE SET tentativas = tentativas + excluded.tentativas
      WHERE tentativas + excluded.tentativas <= ?5 RETURNING tentativas`,
    )
    .bind(conta, acao, tamanho, segundos() + 24 * 60 * 60, LIMITE_DIARIO)
    .first();
  if (!reserva) return null;
  // um envio que falhou não ocupa o espaço do dia
  return async () => {
    try {
      await banco
        .prepare(
          "UPDATE limites_navegador SET tentativas = MAX(0, tentativas - ?) WHERE navegador = ? AND acao = ?",
        )
        .bind(tamanho, conta, acao)
        .run();
    } catch (erro) {
      registrar("servico_indisponivel", {
        rota: "/api/arquivos",
        status: 503,
        id: gerarCodigoOcorrencia(),
        tipoErro: tipoDoErro(erro),
        ponto: "arquivos_devolver_espaco",
      });
    }
  };
}
