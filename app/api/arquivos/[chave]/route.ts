import { exigirAdministradorApi, origemValida } from "../../../lib/autorizacao";
import { obterAmbiente } from "../../../../worker/ambiente";
// confere a publicação atual antes de liberar o arquivo
import { garantirBanco } from "../../../../db/inicializar";
import { versaoOficialArquivada } from "../../../arquivos/documentos-oficiais";
import { podeUsarArquivo } from "../../../arquivos/acesso";
import {
  possuiComprovanteArquivado,
  possuiReferenciaHistorica,
  possuiReferenciaPublica,
} from "../../../arquivos/publicacao";

// devolve um arquivo guardado no armazenamento
export async function GET(_request: Request, { params }: { params: Promise<{ chave: string }> }) {
  // verifica se o armazenamento está disponível
  const bucket = obterAmbiente().BUCKET;
  if (!bucket) return new Response("Arquivo indisponível.", { status: 503 });
  // busca o arquivo pela chave recebida
  const { chave } = await params;
  const objeto = await bucket.get(chave);
  if (!objeto) return new Response("Arquivo não encontrado.", { status: 404 });

  // anexos explicitamente privados exigem a mesma sessão do painel
  await garantirBanco();
  const privado = !(await possuiReferenciaPublica(chave));
  if (privado) {
    const { acesso, resposta } = await exigirAdministradorApi("arquivos", false);
    if (!acesso.usuario) return resposta!;
    if (resposta || !(await podeUsarArquivo(chave, acesso.usuario, objeto.customMetadata))) {
      const normas = await exigirAdministradorApi("oficiais", false);
      if (normas.resposta || !(await versaoOficialArquivada(chave)))
        return resposta || new Response("Acesso negado.", { status: 403 });
    }
  }

  // copia os metadados e configura o cache do arquivo
  const cabecalhos = new Headers();
  objeto.writeHttpMetadata(cabecalhos);
  cabecalhos.set("etag", objeto.httpEtag);
  cabecalhos.set("cache-control", privado ? "private, no-store" : "public, no-store");
  cabecalhos.set("x-content-type-options", "nosniff");
  const nomeOriginal = objeto.customMetadata?.nomeOriginal?.replace(/[\r\n"\\]/g, "-") || "arquivo";
  const abrirNoNavegador = /^(image\/(png|jpeg|webp)|application\/pdf)$/.test(
    objeto.httpMetadata?.contentType || "",
  );
  cabecalhos.set(
    "content-disposition",
    `${abrirNoNavegador ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(nomeOriginal)}`,
  );
  return new Response(objeto.body, { headers: cabecalhos });
}

// altera a visibilidade de um arquivo já associado a um registro
export async function PUT(request: Request, { params }: { params: Promise<{ chave: string }> }) {
  if (!origemValida(request)) return Response.json({ erro: "Origem inválida." }, { status: 403 });
  const { acesso, resposta } = await exigirAdministradorApi("arquivos");
  if (resposta) return resposta;
  const bucket = obterAmbiente().BUCKET;
  if (!bucket) return Response.json({ erro: "Armazenamento indisponível." }, { status: 503 });

  const corpo = (await request.json().catch(() => null)) as { visibilidade?: unknown } | null;
  if (!corpo || (corpo.visibilidade !== "publica" && corpo.visibilidade !== "privada")) {
    return Response.json({ erro: "Escolha visibilidade pública ou privada." }, { status: 400 });
  }
  const { chave } = await params;
  await garantirBanco();
  if (!(await podeUsarArquivo(chave, acesso.usuario!)))
    return Response.json({ erro: "Arquivo de outra área." }, { status: 403 });
  if (corpo.visibilidade === "publica" && !(await possuiReferenciaPublica(chave))) {
    return Response.json(
      { erro: "Vincule o arquivo a uma publicação para torná-lo público." },
      { status: 400 },
    );
  }
  const objeto = await bucket.get(chave);
  if (!objeto) return Response.json({ erro: "Arquivo não encontrado." }, { status: 404 });
  // materializa o conteúdo antes de substituir os metadados do mesmo objeto
  const conteudo = await objeto.arrayBuffer();
  await bucket.put(chave, conteudo, {
    httpMetadata: objeto.httpMetadata,
    customMetadata: { ...objeto.customMetadata, visibilidade: corpo.visibilidade },
  });
  return Response.json({ chave, visibilidade: corpo.visibilidade });
}

// exclui um arquivo do armazenamento
export async function DELETE(request: Request, { params }: { params: Promise<{ chave: string }> }) {
  // exige uma chamada válida de administrador
  if (!origemValida(request)) return Response.json({ erro: "Origem inválida." }, { status: 403 });
  const { acesso, resposta } = await exigirAdministradorApi("arquivos");
  if (resposta) return resposta;
  // verifica se o armazenamento está disponível
  const bucket = obterAmbiente().BUCKET;
  if (!bucket) return Response.json({ erro: "Armazenamento indisponível." }, { status: 503 });
  // remove o arquivo pela chave recebida
  const { chave } = await params;
  await garantirBanco();
  if (!(await podeUsarArquivo(chave, acesso.usuario!)))
    return Response.json({ erro: "Arquivo de outra área." }, { status: 403 });
  // o lançamento encerrado não pode mais ser retirado para liberar o arquivo
  if (await possuiComprovanteArquivado(chave))
    return Response.json(
      { erro: "Este comprovante faz parte do histórico da Transparência." },
      { status: 409 },
    );
  if (await possuiReferenciaPublica(chave))
    return Response.json(
      { erro: "Retire o arquivo das publicações antes de excluí-lo." },
      { status: 409 },
    );
  if (await possuiReferenciaHistorica(chave))
    return Response.json(
      { erro: "Este arquivo faz parte do histórico de uma publicação." },
      { status: 409 },
    );
  await bucket.delete(chave);
  return Response.json({ removido: true });
}
