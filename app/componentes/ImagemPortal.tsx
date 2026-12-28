import Image, { type ImageProps } from "next/image";

// reserva o espaço das marcas antes de elas chegarem ao navegador
const tamanhos = new Map([
  ["/logo-gecep.webp", { width: 447, height: 447 }],
  ["/logo-gecep-com-texto.webp", { width: 1307, height: 623 }],
  ["https://web.celepar.pr.gov.br/drupal/images/seed/logo-cep-105x105.png", { width: 105, height: 105 }],
]);

type Imagem = Pick<
  ImageProps,
  "alt" | "className" | "style" | "draggable" | "loading" | "onLoad" | "onError" | "fetchPriority"
> & { src: string };

// as marcas já chegam comprimidas e as fotos da biblioteca precisam da sessão do navegador
export default function ImagemPortal({ src, alt, loading = "lazy", ...opcoes }: Imagem) {
  return (
    <Image
      src={src}
      alt={alt}
      {...tamanhos.get(src)}
      loading={loading}
      unoptimized
      {...opcoes}
    />
  );
}
