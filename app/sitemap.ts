import type { MetadataRoute } from "next";
import { getD1 } from "../db";
import { garantirBanco } from "../db/inicializar";
import { obterAmbiente } from "../worker/ambiente";
import { enderecoPortal } from "./lib/endereco-portal";
import { ehIndisponibilidadeServico } from "./lib/erros-api";
import { gerarCodigoOcorrencia, registrar, tipoDoErro } from "./lib/registro";
import { modulosPadrao } from "./servicos/tipos";

// lê os registros públicos atuais sem guardar cópia fixa
export const dynamic = "force-dynamic";

// limita a quantidade lida por categoria para manter o sitemap leve no banco
const LIMITE_POR_TIPO = 1000;

const paginasFixas = [
  "/",
  "/noticias",
  "/o-gecep",
  "/gestao",
  "/estatuto",
  "/crt",
  "/representantes",
  "/eventos",
  "/eventos/internos",
  "/eventos/reunioes",
  "/eventos/interclasses",
  "/projetos",
  "/transparencia",
  "/sugestoes",
  "/contato",
  "/documentos",
  "/mapa-do-colegio",
  "/privacidade",
] as const;

type LinhaModulos = { dados_json: string };
type LinhaNoticia = { id: number; atualizado_em: string | null };
type LinhaSlug = { slug: string; atualizado_em: string | null };

function urlCanonica(base: URL, caminho: string) {
  return caminho === "/" ? base.origin : new URL(caminho, base).href;
}

function lerData(valor: string | null | undefined): Date | undefined {
  if (!valor) return undefined;
  const iso = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(valor)
    ? `${valor.replace(" ", "T")}Z`
    : valor;
  const data = new Date(iso);
  return Number.isNaN(data.getTime()) ? undefined : data;
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap | Response> {
  const base = enderecoPortal();
  if (!base) {
    return new Response("Recurso não encontrado.", {
      status: 404,
      headers: {
        "content-type": "text/plain; charset=utf-8",
        "cache-control": "private, no-store",
      },
    });
  }

  if (!obterAmbiente().DB) {
    return new Response("Sitemap temporariamente indisponível.", {
      status: 503,
      headers: {
        "content-type": "text/plain; charset=utf-8",
        "cache-control": "private, no-store",
        "retry-after": "60",
      },
    });
  }

  try {
    await garantirBanco();
    const d1 = getD1();
    const [modulosRes, noticiasRes, eventosRes, reunioesRes, campeonatosRes] = await d1.batch([
      d1.prepare("SELECT dados_json FROM modulos_portal WHERE chave = 'paginas'"),
      d1
        .prepare(
          "SELECT id, atualizado_em FROM conteudos WHERE tipo = 'noticias' AND publicado = 1 ORDER BY id DESC LIMIT ?",
        )
        .bind(LIMITE_POR_TIPO),
      d1
        .prepare(
          "SELECT slug, atualizado_em FROM eventos_internos WHERE publicado = 1 AND ativo = 1 AND arquivado_em IS NULL ORDER BY id DESC LIMIT ?",
        )
        .bind(LIMITE_POR_TIPO),
      d1
        .prepare(
          "SELECT slug, atualizado_em FROM reunioes WHERE publicado = 1 AND ativo = 1 AND arquivado_em IS NULL ORDER BY id DESC LIMIT ?",
        )
        .bind(LIMITE_POR_TIPO),
      d1
        .prepare(
          "SELECT slug, atualizado_em FROM campeonatos WHERE publicado = 1 AND ativo = 1 AND arquivado_em IS NULL ORDER BY id DESC LIMIT ?",
        )
        .bind(LIMITE_POR_TIPO),
    ]);

    const linhaModulos = (modulosRes.results as LinhaModulos[])[0];
    const dadosModulos = linhaModulos ? (JSON.parse(linhaModulos.dados_json) as Record<string, unknown>) : {};
    const calendarioAtivo =
      typeof dadosModulos.calendario === "boolean"
        ? dadosModulos.calendario
        : modulosPadrao.calendario;
    const cantinaAtiva =
      typeof dadosModulos.cantina === "boolean" ? dadosModulos.cantina : modulosPadrao.cantina;

    const entradas: MetadataRoute.Sitemap = paginasFixas.map((caminho) => ({
      url: urlCanonica(base, caminho),
    }));

    if (calendarioAtivo) entradas.push({ url: urlCanonica(base, "/calendario") });
    if (cantinaAtiva) entradas.push({ url: urlCanonica(base, "/cantina") });

    for (const item of noticiasRes.results as LinhaNoticia[]) {
      const lastModified = lerData(item.atualizado_em);
      entradas.push({
        url: urlCanonica(base, `/noticias/${item.id}`),
        ...(lastModified ? { lastModified } : {}),
      });
    }

    for (const item of eventosRes.results as LinhaSlug[]) {
      const lastModified = lerData(item.atualizado_em);
      entradas.push({
        url: urlCanonica(base, `/eventos/internos/${encodeURIComponent(item.slug)}`),
        ...(lastModified ? { lastModified } : {}),
      });
    }

    for (const item of reunioesRes.results as LinhaSlug[]) {
      const lastModified = lerData(item.atualizado_em);
      entradas.push({
        url: urlCanonica(base, `/eventos/reunioes/${encodeURIComponent(item.slug)}`),
        ...(lastModified ? { lastModified } : {}),
      });
    }

    for (const item of campeonatosRes.results as LinhaSlug[]) {
      const lastModified = lerData(item.atualizado_em);
      entradas.push({
        url: urlCanonica(base, `/eventos/interclasses/${encodeURIComponent(item.slug)}`),
        ...(lastModified ? { lastModified } : {}),
      });
    }

    return entradas;
  } catch (erro) {
    const indisponivel = ehIndisponibilidadeServico(erro);
    registrar(indisponivel ? "servico_indisponivel" : "falha_interna", {
      rota: "/sitemap.xml",
      status: 503,
      id: gerarCodigoOcorrencia(),
      tipoErro: tipoDoErro(erro),
      ponto: "sitemap",
    });
    return new Response("Sitemap temporariamente indisponível.", {
      status: 503,
      headers: {
        "content-type": "text/plain; charset=utf-8",
        "cache-control": "private, no-store",
        "retry-after": "60",
      },
    });
  }
}
