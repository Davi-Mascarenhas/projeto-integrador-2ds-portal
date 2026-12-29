import type { Metadata } from "next";
import { obterAmbiente } from "../../worker/ambiente";

// imagem existente em public/ usada na prévia quando a página não tem foto própria
export const IMAGEM_PREVIA_PADRAO = "/logo-gecep-com-texto.png";

export const IMAGEM_PREVIA_DIMENSOES = {
  width: 1307,
  height: 623,
  alt: "GECEP — Grêmio Estudantil do Colégio Estadual do Paraná",
} as const;

// remove canônico e prévia das páginas de erro 404
export const metadadosNaoEncontrado: Metadata = {
  title: "Página não encontrada | GECEP",
  description: "O endereço procurado não existe ou não está disponível no portal do GECEP.",
  alternates: null,
  openGraph: null,
};

// lê e valida o endereço oficial configurado no ambiente da requisição
export function enderecoPortal(): URL | null {
  const bruto = obterAmbiente().ENDERECO_PORTAL;
  if (typeof bruto !== "string") return null;
  const texto = bruto.trim();
  if (!texto || !/^https:\/\//i.test(texto)) return null;
  if (/[\s\\@#?]/.test(texto)) return null;
  const corpo = texto.slice("https://".length);
  const semBarra = corpo.endsWith("/") ? corpo.slice(0, -1) : corpo;
  if (!semBarra || semBarra.includes("/")) return null;
  let url: URL;
  try {
    url = new URL(texto);
  } catch {
    return null;
  }
  if (
    url.protocol !== "https:" ||
    !url.hostname ||
    url.username !== "" ||
    url.password !== "" ||
    url.pathname !== "/" ||
    url.search !== "" ||
    url.hash !== ""
  ) {
    return null;
  }
  return new URL(url.origin);
}

// resolve uma foto pública para prévia sem aceitar esquemas inválidos
export function imagemPreviaPublica(url: string | null | undefined, base: URL): string | null {
  if (typeof url !== "string") return null;
  const texto = url.trim();
  if (!texto) return null;
  if (texto.startsWith("/")) {
    if (texto.startsWith("//")) return null;
    try {
      const resolvida = new URL(texto, base);
      return resolvida.origin === base.origin ? resolvida.href : null;
    } catch {
      return null;
    }
  }
  if (!/^https:\/\//i.test(texto)) return null;
  try {
    const externa = new URL(texto);
    if (externa.protocol !== "https:" || externa.username || externa.password) return null;
    return externa.href;
  } catch {
    return null;
  }
}

type OpcoesDetalhe = {
  titulo: string;
  descricao: string;
  caminho: string;
  tipo?: "website" | "article";
  imagemUrl?: string | null;
  imagemAlt?: string | null;
  publicadoEm?: string | null;
};

// monta título, descrição, canônico e prévia das páginas de detalhe
export function metadadosDetalhe(opcoes: OpcoesDetalhe): Metadata {
  const base = enderecoPortal();
  const dados: Metadata = {
    title: opcoes.titulo,
    description: opcoes.descricao,
  };
  if (!base) return dados;
  const foto = imagemPreviaPublica(opcoes.imagemUrl, base);
  const imagem = foto
    ? { url: foto, alt: opcoes.imagemAlt || opcoes.titulo }
    : { url: IMAGEM_PREVIA_PADRAO, ...IMAGEM_PREVIA_DIMENSOES };
  const publicado =
    opcoes.tipo === "article" &&
    typeof opcoes.publicadoEm === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(opcoes.publicadoEm)
      ? { publishedTime: opcoes.publicadoEm }
      : {};
  return {
    ...dados,
    alternates: { canonical: opcoes.caminho },
    openGraph: {
      type: opcoes.tipo ?? "website",
      locale: "pt_BR",
      siteName: "GECEP",
      title: opcoes.titulo,
      description: opcoes.descricao,
      url: opcoes.caminho,
      images: [imagem],
      ...publicado,
    },
  };
}
