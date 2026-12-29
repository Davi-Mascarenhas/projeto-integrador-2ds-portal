/* eslint-disable @next/next/no-img-element */
import type { ImgHTMLAttributes } from "react";

type ArquivoOtimizado = {
  src: string;
  width: number;
  height: number;
};

type FotoResponsiva = {
  src: string;
  srcSet: string;
  sizesPadrao: string;
};

// entrega a versão leve das marcas e reserva o espaço antes do carregamento
const marcas = new Map<string, ArquivoOtimizado>([
  ["/brasao-cep-v1.png", { src: "/brasao-cep-v1.png", width: 105, height: 105 }],
  [
    "/logo-gecep-cabecalho-v1.webp",
    { src: "/logo-gecep-cabecalho-v1.webp", width: 570, height: 272 },
  ],
  [
    "/logo-gecep-com-texto-v1.webp",
    { src: "/logo-gecep-com-texto-v1.webp", width: 660, height: 315 },
  ],
  [
    "/logo-gecep-com-texto.webp",
    { src: "/logo-gecep-com-texto-v1.webp", width: 660, height: 315 },
  ],
  ["/logo-gecep-v1.webp", { src: "/logo-gecep-v1.webp", width: 447, height: 447 }],
  ["/logo-gecep.webp", { src: "/logo-gecep-v1.webp", width: 447, height: 447 }],
  [
    "/logo-gecep-rodape-v1.webp",
    { src: "/logo-gecep-rodape-v1.webp", width: 240, height: 240 },
  ],
]);

// oferece três larguras apenas para as fotos fixas do próprio portal
const fotosDoPortal = new Map<string, FotoResponsiva>(
  ["copa-cep-2026", "patricia-ressurreicao", "visita-gamescola"].map((nome) => [
    `/noticias/${nome}.jpg`,
    {
      src: `/noticias/${nome}-960-v1.webp`,
      srcSet: [480, 960, 1400]
        .map((largura) => `/noticias/${nome}-${largura}-v1.webp ${largura}w`)
        .join(", "),
      sizesPadrao: "(max-width: 900px) calc(100vw - 32px), 850px",
    },
  ]),
);

type Imagem = Pick<
  ImgHTMLAttributes<HTMLImageElement>,
  | "alt"
  | "className"
  | "style"
  | "draggable"
  | "loading"
  | "onLoad"
  | "onError"
  | "fetchPriority"
  | "sizes"
> & { src: string };

// as imagens fixas já chegam otimizadas e os arquivos enviados pela gestão usam a sessão atual
export default function ImagemPortal({ src, alt, loading = "lazy", sizes, ...opcoes }: Imagem) {
  const marca = marcas.get(src);
  if (marca) {
    return (
      <img
        src={marca.src}
        alt={alt}
        width={marca.width}
        height={marca.height}
        loading={loading}
        decoding="async"
        {...opcoes}
      />
    );
  }

  const foto = fotosDoPortal.get(src);
  if (foto) {
    return (
      <img
        src={foto.src}
        srcSet={foto.srcSet}
        sizes={sizes ?? foto.sizesPadrao}
        alt={alt}
        loading={loading}
        decoding="async"
        {...opcoes}
      />
    );
  }

  return <img src={src} alt={alt} loading={loading} decoding="async" {...opcoes} />;
}
