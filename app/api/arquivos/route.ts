import { exigirAdministradorApi, origemValida } from "../../lib/autorizacao";
import { obterAmbiente } from "../../../worker/ambiente";
import { garantirBanco } from "../../../db/inicializar";
import { getD1 } from "../../../db";
import { consultaReferenciaPublica } from "../../arquivos/publicacao";
import { podeUsarArquivo, reservarEnvio } from "../../arquivos/acesso";
import { areaRestrita } from "../../lib/cargos";
import { tipoArquivoValido } from "../../arquivos/formatos";
import {
  ErroServicoIndisponivel,
  executarArmazenamento,
  responderErro,
} from "../../lib/erros-api";
import { gerarCodigoOcorrencia, registrar } from "../../lib/registro";

// lista a biblioteca somente para quem entrou no painel
export async function GET(request: Request) {
  const { acesso, resposta } = await exigirAdministradorApi("arquivos", request.method !== "GET");
  if (resposta) return resposta;
  try {
    const bucket = obterAmbiente().BUCKET;
    if (!bucket)
      return responderErro(
        new ErroServicoIndisponivel("Armazenamento indisponível.", "armazenamento"),
        "/api/arquivos",
      );
    await garantirBanco();
    const cursor = new URL(request.url).searchParams.get("cursor") || undefined;
    const lista = await executarArmazenamento(() =>
      bucket.list({
        limit: 30,
        cursor,
        include: ["httpMetadata", "customMetadata"],
      }),
    );
    const referencias = lista.objects.length
      ? await getD1().batch(lista.objects.map((item) => consultaReferenciaPublica(item.key)))
      : [];
    const permitidos = await Promise.all(
      lista.objects.map((item) => podeUsarArquivo(item.key, acesso.usuario!, item.customMetadata)),
    );
    return Response.json(
      {
        itens: lista.objects
          .map((item, indice) => ({
            chave: item.key,
            url: `/api/arquivos/${encodeURIComponent(item.key)}`,
            nome: item.customMetadata?.nomeOriginal || item.key,
            tipo: item.httpMetadata?.contentType || "application/octet-stream",
            tamanho: item.size,
            enviadoEm: item.uploaded.toISOString(),
            publico: Boolean(referencias[indice]?.results.length),
          }))
          .filter((_, indice) => permitidos[indice]),
        cursor: lista.truncated ? lista.cursor : null,
      },
      { headers: { "cache-control": "private, no-store" } },
    );
  } catch (erro) {
    return responderErro(erro, "/api/arquivos");
  }
}

// corta só nomes maiores do que os aparelhos aceitam e mantém a extensão
function nomeGuardado(nome: string) {
  if (nome.length <= 255) return nome;
  const extensao = nome.slice(nome.lastIndexOf("."));
  let inicio = "";
  for (const letra of nome) {
    if (inicio.length + letra.length + extensao.length > 255) break;
    inicio += letra;
  }
  return inicio + extensao;
}

// recebe arquivos privados que poderão ser usados em uma publicação depois
export async function POST(request: Request) {
  if (!origemValida(request)) return Response.json({ erro: "Origem inválida." }, { status: 403 });
  const { acesso, resposta } = await exigirAdministradorApi("arquivos", request.method !== "GET");
  if (resposta) return resposta;
  try {
    const bucket = obterAmbiente().BUCKET;
    if (!bucket)
      return responderErro(
        new ErroServicoIndisponivel(
          "O armazenamento de arquivos não está configurado.",
          "armazenamento",
        ),
        "/api/arquivos",
      );
    let formulario: FormData;
    try {
      formulario = await request.formData();
    } catch {
      return Response.json({ erro: "Envio de arquivo inválido." }, { status: 400 });
    }
    const arquivo = formulario.get("arquivo");
    if (!(arquivo instanceof File))
      return Response.json({ erro: "Escolha um arquivo." }, { status: 400 });
    if (arquivo.size > 10 * 1024 * 1024)
      return Response.json({ erro: "O arquivo deve ter no máximo 10 MB." }, { status: 400 });
    if (arquivo.size === 0) return Response.json({ erro: "O arquivo está vazio." }, { status: 400 });
    const bytes = new Uint8Array(await arquivo.arrayBuffer());
    let tipo: string;
    try {
      tipo = tipoArquivoValido(arquivo.name, arquivo.type, bytes);
    } catch (erro) {
      return Response.json(
        { erro: erro instanceof Error ? erro.message : "Arquivo inválido." },
        { status: 400 },
      );
    }
    const nome = nomeGuardado(arquivo.name);
    const nomeSeguro = nome
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, "-")
      .slice(-80);
    const chave = `${Date.now()}-${crypto.randomUUID()}-${nomeSeguro || "arquivo"}`;
    await garantirBanco();
    const devolver = await reservarEnvio(acesso.usuario!.acessoId, bytes.length);
    if (!devolver) {
      registrar("limite_atingido", {
        rota: "/api/arquivos",
        status: 429,
        id: gerarCodigoOcorrencia(),
        ponto: "arquivos_limite_diario",
      });
      return Response.json(
        {
          erro: "Este envio passa do limite de 500 MB de arquivos por dia deste acesso. Envie um arquivo menor ou tente novamente amanhã.",
        },
        { status: 429 },
      );
    }
    try {
      await bucket.put(chave, bytes, {
        httpMetadata: { contentType: tipo },
        customMetadata: {
          nomeOriginal: nome,
          visibilidade: "privada",
          areaResponsavel: areaRestrita(acesso.usuario!.cargo) || "geral",
        },
      });
    } catch (erro) {
      await devolver();
      return responderErro(
        new ErroServicoIndisponivel(
          "Não deu para confirmar se o arquivo foi guardado. " +
            "Confira a biblioteca antes de enviar de novo.",
          "armazenamento",
          erro,
        ),
        "/api/arquivos",
        { ponto: "r2_put" },
      );
    }
    return Response.json(
      {
        chave,
        url: `/api/arquivos/${encodeURIComponent(chave)}`,
        nome,
        visibilidade: "privada",
      },
      { status: 201 },
    );
  } catch (erro) {
    return responderErro(erro, "/api/arquivos", { escrita: true });
  }
}
