import { exigirAdministradorApi, origemValida } from "../../lib/autorizacao";
import { listarDocumentosOficiais } from "../../arquivos/documentos-oficiais";
import { dataDoPortal } from "../../conteudo/periodos";
import { obterAmbiente } from "../../../worker/ambiente";
import { getD1 } from "../../../db";
import { garantirBanco } from "../../../db/inicializar";
import { lerObjetoJson, ErroJsonInvalido } from "../../lib/corpo-json";
import { chaveDoEndereco, reservarArquivos } from "../../arquivos/acesso";
import { executarArmazenamento, responderErro } from "../../lib/erros-api";

// mostra apenas os documentos oficiais já em uso no site
export async function GET(request: Request) {
  try {
    const comHistorico = new URL(request.url).searchParams.get("todos") === "1";
    if (comHistorico) {
      const { resposta } = await exigirAdministradorApi("oficiais", false);
      if (resposta) return resposta;
    }
    return Response.json(
      { itens: await listarDocumentosOficiais(comHistorico) },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (erro) {
    return responderErro(erro, "/api/documentos-oficiais");
  }
}

// troca o pdf e atualiza o catálogo público no mesmo lote
export async function PUT(request: Request) {
  if (!origemValida(request)) return Response.json({ erro: "Origem inválida." }, { status: 403 });
  const { acesso, resposta } = await exigirAdministradorApi("oficiais");
  if (resposta) return resposta;
  let liberar = async () => {};
  let gravacaoIniciada = false;
  try {
    await garantirBanco();
    const corpo = await lerObjetoJson(request);
    // só texto e número são aceitos para não converter objetos recebidos
    if ([corpo.chave, corpo.arquivoUrl, corpo.versao].some((valor) => Object(valor) === valor))
      throw new ErroJsonInvalido("Há um campo com formato inválido.");
    if (!["estatuto", "regimento"].includes(String(corpo.chave)))
      throw new ErroJsonInvalido("Escolha Estatuto ou Regimento.");
    const endereco = String(corpo.arquivoUrl || "");
    const chave = /^\/api\/arquivos\/[^/?#]+$/.test(endereco) ? chaveDoEndereco(endereco) : null;
    if (!chave) throw new ErroJsonInvalido("Escolha um PDF enviado à biblioteca.");
    const atual = await getD1()
      .prepare("SELECT arquivo_url FROM documentos_oficiais WHERE chave = ?")
      .bind(corpo.chave)
      .first<{ arquivo_url: string }>();
    liberar = await reservarArquivos(
      { pedido: request.url, recebido: { arquivoUrl: endereco }, salvo: atual?.arquivo_url },
      acesso.usuario!,
    );
    const bucket = obterAmbiente().BUCKET;
    const arquivo = bucket ? await executarArmazenamento(() => bucket.get(chave)) : null;
    // só a identificação pode mudar quando o pdf atual já não existe
    if (arquivo) {
      if (arquivo.httpMetadata?.contentType !== "application/pdf")
        throw new ErroJsonInvalido("Este espaço aceita apenas arquivos PDF.");
      const bytes = new Uint8Array(await executarArmazenamento(() => arquivo.arrayBuffer()));
      if (new TextDecoder().decode(bytes.slice(0, 5)) !== "%PDF-")
        throw new ErroJsonInvalido("O arquivo PDF é inválido.");
    }
    const versao = String(corpo.versao || "")
      .trim()
      .slice(0, 60);
    const titulo = corpo.chave === "estatuto" ? "Estatuto do GECEP" : "Regimento Escolar do CEP";
    gravacaoIniciada = true;
    await getD1().batch([
      // guarda o pdf anterior no mesmo passo em que o leitor público troca de versão
      getD1()
        .prepare(
          `INSERT INTO versoes_documentos_oficiais (chave, versao, arquivo_url)
        SELECT chave, versao, arquivo_url FROM documentos_oficiais
        WHERE chave = ? AND (arquivo_url <> ? OR versao <> ?)`,
        )
        .bind(corpo.chave, endereco, versao),
      getD1()
        .prepare(
          "UPDATE documentos_oficiais SET arquivo_url = ?, versao = ?, atualizado_em = CURRENT_TIMESTAMP WHERE chave = ?",
        )
        .bind(endereco, versao, corpo.chave),
      getD1()
        .prepare(
          `UPDATE conteudos SET titulo = ?, dados_json = json_set(dados_json, '$.titulo', ?, '$.link', ?, '$.dataDocumento', ?), atualizado_em = CURRENT_TIMESTAMP
        WHERE tipo = 'documentos' AND json_extract(dados_json, '$.documentoOficial') = ?`,
        )
        .bind(
          titulo,
          titulo,
          `/api/documentos-oficiais/${corpo.chave}`,
          dataDoPortal(),
          corpo.chave,
        ),
    ]);
    return Response.json({ itens: await listarDocumentosOficiais(true) });
  } catch (erro) {
    return responderErro(erro, "/api/documentos-oficiais", {
      escrita: gravacaoIniciada,
      mensagemIndisponivel: gravacaoIniciada
        ? "Não foi possível confirmar se o documento foi atualizado. Recarregue a página e confira antes de tentar novamente."
        : undefined,
      mensagemInterna: "Não foi possível atualizar o documento.",
    });
  } finally {
    await liberar();
  }
}
