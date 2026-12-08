"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";
import type { ChapaGecep } from "../conteudo/tipos";
import FotoEquipe from "./FotoEquipe";

const numero = new Intl.NumberFormat("pt-BR");

// ocupa a largura da equipe e abre os materiais da chapa eleita
export default function BannerChapa({ chapa, ano }: { chapa: ChapaGecep; ano: number }) {
  const [acionador, setAcionador] = useState<HTMLButtonElement | null>(null);
  return (
    <>
      <article className="banner-chapa" aria-label={`Chapa eleita de ${ano}`}>
        <button
          type="button"
          aria-haspopup="dialog"
          aria-label={`Conhecer a chapa ${chapa.nome}`}
          onClick={(evento) => setAcionador(evento.currentTarget)}
        >
          <LogoChapa chapa={chapa} />
          <span className="resumo-banner-chapa">
            <span className="rotulo-chapa">
              {chapa.tituloBanner || "Chapa eleita"} · Gestão {ano}
            </span>
            <strong>{chapa.nome}</strong>
            <span className="texto-banner-chapa">{chapa.resumo}</span>
            {chapa.votos !== "" && chapa.votos !== undefined && (
              <span className="votos-banner-chapa">
                {numero.format(chapa.votos)} votos recebidos
              </span>
            )}
            <span className="abrir-banner-chapa">
              Conheça a chapa e o plano de ação <span aria-hidden="true">›</span>
            </span>
          </span>
        </button>
      </article>
      {acionador && (
        <FichaChapa
          chapa={chapa}
          ano={ano}
          fechar={() => setAcionador(null)}
          acionador={acionador}
        />
      )}
    </>
  );
}

// mostra a logo inteira e usa o nome quando a imagem estiver indisponível
function LogoChapa({ chapa }: { chapa: ChapaGecep }) {
  const [falhou, setFalhou] = useState(false);
  return (
    <span className="logo-chapa">
      {chapa.logoUrl && !falhou ? (
        <FotoEquipe
          foto={chapa.logoUrl}
          descricao={`Logo da chapa ${chapa.nome}`}
          inteira
          aoFalhar={() => setFalhou(true)}
        />
      ) : (
        <span aria-hidden="true">
          {chapa.nome
            .split(/\s+/)
            .slice(0, 2)
            .map((palavra) => palavra[0])
            .join("")
            .toUpperCase()}
        </span>
      )}
    </span>
  );
}

// mantém a apresentação a eleição e o plano de ação na mesma ficha
function FichaChapa({
  chapa,
  ano,
  fechar,
  acionador,
}: {
  chapa: ChapaGecep;
  ano: number;
  fechar: () => void;
  acionador: HTMLButtonElement | null;
}) {
  const janela = useRef<HTMLDialogElement>(null);
  const titulo = useId();
  useLayoutEffect(() => {
    const elemento = janela.current!;
    elemento.showModal();
    return () => {
      elemento.close();
      acionador?.focus({ preventScroll: true });
    };
  }, [acionador]);
  const porcentagem =
    typeof chapa.votos === "number" && Number(chapa.votosValidos) > 0
      ? ((100 * chapa.votos) / Number(chapa.votosValidos)).toLocaleString("pt-BR", {
          maximumFractionDigits: 1,
        }) + "%"
      : "";
  return (
    <dialog
      ref={janela}
      className="dialogo-integrante dialogo-chapa"
      aria-labelledby={titulo}
      onCancel={(evento) => {
        evento.preventDefault();
        fechar();
      }}
    >
      <header className="topo-ficha-integrante">
        <div>
          <small>CHAPA ELEITA · GESTÃO {ano}</small>
          <h2 id={titulo}>{chapa.nome}</h2>
        </div>
        <button
          type="button"
          className="botao-secundario"
          aria-label="Fechar ficha da chapa"
          onClick={fechar}
        >
          Fechar
        </button>
      </header>
      <div className="corpo-ficha-chapa">
        <div className="apresentacao-logo-chapa">
          <LogoChapa chapa={chapa} />
        </div>
        <div className="apresentacao-texto-chapa">
          <p className="introducao-chapa">{chapa.resumo}</p>
          {chapa.descricao && <p className="descricao-chapa">{chapa.descricao}</p>}
          {(chapa.dataEleicao || chapa.numeroChapa || typeof chapa.votos === "number") && (
            <section className="eleicao-chapa">
              <h3>Eleição</h3>
              <dl>
                {chapa.numeroChapa && (
                  <div>
                    <dt>Chapa</dt>
                    <dd>{chapa.numeroChapa}</dd>
                  </div>
                )}
                {chapa.dataEleicao && (
                  <div>
                    <dt>Data da eleição</dt>
                    <dd>
                      {new Date(chapa.dataEleicao + "T12:00:00Z").toLocaleDateString("pt-BR", {
                        timeZone: "America/Sao_Paulo",
                      })}
                    </dd>
                  </div>
                )}
                {typeof chapa.votos === "number" && (
                  <div>
                    <dt>Votos recebidos</dt>
                    <dd>
                      {numero.format(chapa.votos)}
                      {porcentagem && ` · ${porcentagem} dos votos válidos`}
                    </dd>
                  </div>
                )}
                {typeof chapa.votosValidos === "number" && (
                  <div>
                    <dt>Total de votos válidos</dt>
                    <dd>{numero.format(chapa.votosValidos)}</dd>
                  </div>
                )}
              </dl>
            </section>
          )}
          {chapa.planoAcaoUrl && (
            <section className="plano-acao-chapa">
              <h3>Plano de ação</h3>
              <p>Conheça as propostas apresentadas pela chapa durante a eleição.</p>
              <a
                className="botao-primario"
                href={chapa.planoAcaoUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                Abrir plano de ação <span aria-hidden="true">↗</span>
              </a>
            </section>
          )}
          {chapa.links?.length > 0 && (
            <section className="links-ficha-chapa">
              <h3>Saiba mais</h3>
              <ul>
                {chapa.links.map((link, indice) => (
                  <li key={indice}>
                    <a href={link.url} target="_blank" rel="noopener noreferrer">
                      {link.titulo} <span aria-hidden="true">↗</span>
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
        {chapa.fotos?.length > 0 && (
          <section className="fotos-ficha-chapa">
            <h3>Fotos da chapa e da eleição</h3>
            <div>
              {chapa.fotos.map((foto, indice) => (
                <figure key={indice}>
                  <FotoEquipe
                    foto={foto.url}
                    descricao={foto.descricao}
                    carregamento="lazy"
                    inteira
                  />
                  <figcaption>{foto.descricao}</figcaption>
                </figure>
              ))}
            </div>
          </section>
        )}
      </div>
    </dialog>
  );
}
