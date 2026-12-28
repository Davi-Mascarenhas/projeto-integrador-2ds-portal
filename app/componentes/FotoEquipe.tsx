import ImagemPortal from "./ImagemPortal";
import { enquadramentoDaFoto, type EnquadramentoFoto } from "../conteudo/foto-equipe";

// usa o mesmo recorte no cadastro e no cartão e abre a foto inteira na ficha
export default function FotoEquipe({
  foto,
  descricao,
  ajuste,
  inteira = false,
  aoCarregar,
  aoFalhar,
  carregamento,
}: {
  foto: string;
  descricao: string;
  ajuste?: EnquadramentoFoto;
  inteira?: boolean;
  aoCarregar?: (proporcao: number) => void;
  aoFalhar?: () => void;
  carregamento?: "lazy" | "eager";
}) {
  const { x, y, zoom } = enquadramentoDaFoto(ajuste);
  const imagem = (
    <ImagemPortal
      src={foto}
      alt={descricao}
      draggable={false}
      loading={carregamento ?? "eager"}
      onLoad={
        aoCarregar &&
        ((evento) => {
          const { naturalWidth, naturalHeight } = evento.currentTarget;
          if (naturalHeight) aoCarregar(naturalWidth / naturalHeight);
        })
      }
      onError={aoFalhar}
      style={
        inteira
          ? undefined
          : {
              width: `${zoom * 100}%`,
              height: `${zoom * 100}%`,
              left: `${x}%`,
              top: `${y}%`,
              transform: `translate(-${x}%, -${y}%)`,
              objectPosition: `${x}% ${y}%`,
            }
      }
    />
  );
  return inteira ? imagem : <div className="miniatura-equipe">{imagem}</div>;
}
