import { exigirAdministradorApi, origemValida } from "../../../lib/autorizacao";
import { obterAmbiente } from "../../../../worker/ambiente";
// confere a publicação atual antes de liberar o arquivo
import { garantirBanco } from "../../../../db/inicializar";
import { versaoOficialArquivada } from "../../../arquivos/documentos-oficiais";
import { podeUsarArquivo, reservarExclusao, usosVisiveis } from "../../../arquivos/acesso";
import {
  jaFoiPublicado,
  possuiComprovanteArquivado,
  possuiReferenciaPublica,
} from "../../../arquivos/publicacao";
import { lerObjetoJson } from "../../../lib/corpo-json";
import {
  ErroServicoIndisponivel,
  executarArmazenamento,
  responderErro,
} from "../../../lib/erros-api";

// devolve um arquivo guardado no armazenamento
export async function GET(request: Request, { params }: { params: Promise<{ chave: string }> }) {
  try {
    // verifica se o armazenamento está disponível
    const bucket = obterAmbiente().BUCKET;
    if (!bucket)
      return responderErro(
        new ErroServicoIndisponivel("Arquivo indisponível.", "armazenamento"),
        "/api/arquivos/[chave]",
        { formato: "texto" },
      );
    // busca o arquivo pela chave recebida
    const { chave } = await params;
    const versoes = request.headers.get("if-none-match");
    // quem já tem uma cópia só precisa saber se ela continua igual
    const dados = await executarArmazenamento(
      () => (versoes ? bucket.head(chave) : bucket.get(chave)),
      "Armazenamento temporariamente indisponível. Tente novamente em alguns instantes.",
    );
    if (!dados) return new Response("Arquivo não encontrado.", { status: 404 });

    // anexos explicitamente privados exigem a mesma sessão do painel
    await garantirBanco();
    const privado = !(await possuiReferenciaPublica(chave));
    if (privado) {
      const { acesso, resposta } = await exigirAdministradorApi("arquivos", false);
      if (!acesso.usuario) return resposta!;
      if (resposta || !(await podeUsarArquivo(chave, acesso.usuario, dados.customMetadata))) {
        const normas = await exigirAdministradorApi("oficiais", false);
        if (normas.resposta || !(await versaoOficialArquivada(chave)))
          return resposta || new Response("Acesso negado.", { status: 403 });
      }
    }

    // o navegador guarda o arquivo público, mas pergunta por ele em cada visita
    const cabecalhos = new Headers();
    cabecalhos.set("etag", dados.httpEtag);
    cabecalhos.set("cache-control", privado ? "private, no-store" : "public, no-cache");
    cabecalhos.set("x-content-type-options", "nosniff");
    if (!privado && versoes && mesmaVersao(versoes, dados.httpEtag))
      return new Response(null, { status: 304, headers: cabecalhos });
    const objeto =
      "body" in dados
        ? (dados as R2ObjectBody)
        : await executarArmazenamento(
            () => bucket.get(chave),
            "Armazenamento temporariamente indisponível. Tente novamente em alguns instantes.",
          );
    if (!objeto) return new Response("Arquivo não encontrado.", { status: 404 });
    objeto.writeHttpMetadata(cabecalhos);
    cabecalhos.set("etag", objeto.httpEtag);
    const nomeOriginal =
      objeto.customMetadata?.nomeOriginal?.replace(/[\u0000-\u001f\u007f]/g, "-") || "arquivo";
    const abrirNoNavegador = /^(image\/(png|jpeg|webp)|application\/pdf)$/.test(
      objeto.httpMetadata?.contentType || "",
    );
    cabecalhos.set(
      "content-disposition",
      `${abrirNoNavegador ? "inline" : "attachment"}; filename*=UTF-8''${nomeNoCabecalho(nomeOriginal)}`,
    );
    return new Response(objeto.body, { headers: cabecalhos });
  } catch (erro) {
    return responderErro(erro, "/api/arquivos/[chave]", { formato: "texto" });
  }
}

// aceita a lista de versões e a marca que alguns servidores acrescentam
function mesmaVersao(recebidas: string, atual: string) {
  if (recebidas.trim() === "*") return true;
  const versoes: string[] = recebidas.match(/"[^"]*"/g) ?? [];
  return versoes.includes(atual.replace(/^W\//, ""));
}

// estes sinais têm outro sentido no cabeçalho e também precisam do código
function nomeNoCabecalho(nome: string) {
  return encodeURIComponent(nome.toWellFormed()).replace(
    /['()*]/g,
    (sinal) => `%${sinal.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

// altera a visibilidade de um arquivo já associado a um registro
export async function PUT(request: Request, { params }: { params: Promise<{ chave: string }> }) {
  if (!origemValida(request)) return Response.json({ erro: "Origem inválida." }, { status: 403 });
  const { acesso, resposta } = await exigirAdministradorApi("arquivos");
  if (resposta) return resposta;
  try {
    const bucket = obterAmbiente().BUCKET;
    if (!bucket)
      return responderErro(
        new ErroServicoIndisponivel("Armazenamento indisponível.", "armazenamento"),
        "/api/arquivos/[chave]",
      );

    const corpo = await lerObjetoJson(request);
    if (corpo.visibilidade !== "publica" && corpo.visibilidade !== "privada") {
      return Response.json({ erro: "Escolha visibilidade pública ou privada." }, { status: 400 });
    }
    const visibilidade = corpo.visibilidade;
    const { chave } = await params;
    await garantirBanco();
    if (!(await podeUsarArquivo(chave, acesso.usuario!)))
      return Response.json({ erro: "Arquivo de outra área." }, { status: 403 });
    if (visibilidade === "publica" && !(await possuiReferenciaPublica(chave))) {
      return Response.json(
        { erro: "Vincule o arquivo a uma publicação para torná-lo público." },
        { status: 400 },
      );
    }
    const objeto = await executarArmazenamento(() => bucket.get(chave));
    if (!objeto) return Response.json({ erro: "Arquivo não encontrado." }, { status: 404 });
    // materializa o conteúdo antes de substituir os metadados do mesmo objeto
    const conteudo = await executarArmazenamento(() => objeto.arrayBuffer());
    // não recria um arquivo excluído enquanto o conteúdo era lido
    const atualizado = await executarArmazenamento(
      () =>
        bucket.put(chave, conteudo, {
          onlyIf: { etagMatches: objeto.etag },
          httpMetadata: objeto.httpMetadata,
          customMetadata: { ...objeto.customMetadata, visibilidade },
        }),
      "Não foi possível confirmar se a visibilidade do arquivo foi atualizada. Confira a biblioteca antes de repetir.",
    );
    if (!atualizado)
      return Response.json(
        { erro: "O arquivo mudou. Confira a biblioteca antes de repetir." },
        { status: 409 },
      );
    return Response.json({ chave, visibilidade });
  } catch (erro) {
    return responderErro(erro, "/api/arquivos/[chave]", { escrita: true });
  }
}

// exclui um arquivo do armazenamento
export async function DELETE(request: Request, { params }: { params: Promise<{ chave: string }> }) {
  // exige uma chamada válida de administrador
  if (!origemValida(request)) return Response.json({ erro: "Origem inválida." }, { status: 403 });
  const { acesso, resposta } = await exigirAdministradorApi("arquivos");
  if (resposta) return resposta;
  try {
    // verifica se o armazenamento está disponível
    const bucket = obterAmbiente().BUCKET;
    if (!bucket)
      return responderErro(
        new ErroServicoIndisponivel("Armazenamento indisponível.", "armazenamento"),
        "/api/arquivos/[chave]",
      );
    // remove o arquivo pela chave recebida
    const { chave } = await params;
    await garantirBanco();
    if (!(await podeUsarArquivo(chave, acesso.usuario!)))
      return Response.json({ erro: "Arquivo de outra área." }, { status: 403 });
    const liberar = await reservarExclusao(chave);
    if (!liberar)
      return Response.json(
        { erro: "Este arquivo está sendo usado em um salvamento. Tente novamente em instantes." },
        { status: 409 },
      );
    try {
      const { usos, outrosUsos } = await usosVisiveis(chave, acesso.usuario!);
      const recusar = (erro: string) => Response.json({ erro, usos, outrosUsos }, { status: 409 });
      // o lançamento encerrado não pode mais ser retirado para liberar o arquivo
      if (await possuiComprovanteArquivado(chave))
        return recusar("Este comprovante faz parte do histórico da Transparência.");
      if (usos.length || outrosUsos)
        return recusar("Este arquivo ainda é usado em registros do portal e não pode ser excluído.");
      if (await jaFoiPublicado(chave))
        return recusar("Este arquivo já foi publicado e faz parte do histórico do portal.");
      await executarArmazenamento(
        () => bucket.delete(chave),
        "Não foi possível excluir o arquivo agora. Tente novamente.",
      );
      return Response.json({ removido: true });
    } finally {
      await liberar();
    }
  } catch (erro) {
    return responderErro(erro, "/api/arquivos/[chave]", { escrita: true });
  }
}
