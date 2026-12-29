import ImagemPortal from "./ImagemPortal";
import type { NoticiaGecep } from "../conteudo/tipos";

// mostra os dados de uma notícia
export default function CartaoNoticia({
  noticia,
  prioritaria = false,
}: {
  noticia: NoticiaGecep;
  // só para a foto que já aparece na primeira tela
  prioritaria?: boolean;
}) {
  // escolhe o endereço da notícia
  const link = noticia.id ? `/noticias/${noticia.id}` : noticia.link || "/noticias";
  // verifica se o endereço é externo
  const externo = link.startsWith("http");

  return (
    <article className="cartao-noticia">
      {/* imagem e data da notícia */}
      <div
        className={`imagem-noticia imagem-${noticia.cor}${noticia.imagemUrl ? " imagem-noticia-com-foto" : ""}`}
      >
        <a
          href={link}
          aria-label={`Ler: ${noticia.titulo}`}
          target={externo ? "_blank" : undefined}
          rel={externo ? "noreferrer" : undefined}
        >
          <ImagemPortal
            src={noticia.imagemUrl || "/logo-gecep-rodape-v1.webp"}
            alt={noticia.imagemAlt || ""}
            sizes="(max-width: 780px) calc(100vw - 32px), (max-width: 1050px) calc(50vw - 32px), 370px"
            loading={prioritaria ? "eager" : "lazy"}
            fetchPriority={prioritaria ? "high" : undefined}
          />
        </a>
      </div>
      {/* texto e link da notícia */}
      <div className="corpo-noticia">
        <time dateTime={noticia.data}>{formatarData(noticia.data)}</time>
        <small>{noticia.categoria}</small>
        <h3>
          <a
            href={link}
            target={externo ? "_blank" : undefined}
            rel={externo ? "noreferrer" : undefined}
          >
            {noticia.titulo}
          </a>
        </h3>
        <p>{noticia.resumo}</p>
        <a
          href={link}
          target={externo ? "_blank" : undefined}
          rel={externo ? "noreferrer" : undefined}
        >
          Ler notícia completa <span aria-hidden="true">›</span>
        </a>
      </div>
    </article>
  );
}

// transforma a data para leitura
function formatarData(data: string) {
  // mantém datas fora do padrão
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return data;
  // separa as partes da data
  const [ano, mes, dia] = data.split("-");
  // guarda as abreviações dos meses
  const meses = [
    "JAN",
    "FEV",
    "MAR",
    "ABR",
    "MAI",
    "JUN",
    "JUL",
    "AGO",
    "SET",
    "OUT",
    "NOV",
    "DEZ",
  ];
  return `${dia} ${meses[Number(mes) - 1]} ${ano}`;
}
