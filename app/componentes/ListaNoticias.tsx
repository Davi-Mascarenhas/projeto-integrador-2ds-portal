"use client";

import { useEffect, useRef } from "react";
import CartaoNoticia from "./CartaoNoticia";
import { EstadoAnoNovo, EstadoCarregando, EstadoErro } from "./EstadoConsultaPublica";
import { useNoticiasPublicas } from "../conteudo/useNoticiasPublicas";
import SeletorAno from "./SeletorAno";
import { anoAnteriorPublicado, anoDoPortal, anoInicial } from "../conteudo/periodos";
import type { PaginaNoticias } from "../conteudo/noticias-publicas";

// mostra e filtra todas as notícias
export default function ListaNoticias({
  iniciais,
  buscaInicial = "",
  anoEscolhido,
  paginasIniciais = 1,
}: {
  iniciais: PaginaNoticias | null;
  buscaInicial?: string;
  anoEscolhido?: string;
  paginasIniciais?: number;
}) {
  // começa com a busca que veio do cabeçalho
  const consulta = useNoticiasPublicas(
    iniciais,
    buscaInicial,
    anoInicial(anoEscolhido),
    paginasIniciais,
  );
  const { ano, busca, noticias, completa, carregando, falha, novas } = consulta;
  const grade = useRef<HTMLDivElement>(null);
  const botaoMais = useRef<HTMLButtonElement>(null);

  // leva o foco à primeira notícia nova, sem tirar a pessoa de outro campo
  useEffect(() => {
    if (!novas) return;
    const atual = document.activeElement;
    if (atual && atual !== document.body && atual !== botaoMais.current) return;
    const titulos = grade.current?.querySelectorAll<HTMLElement>("h2 a");
    if (titulos?.length)
      titulos[Math.min(novas.inicio, titulos.length - 1)].focus({ preventScroll: true });
  }, [novas]);

  const anterior = ano === String(anoDoPortal()) && anoAnteriorPublicado(consulta.anos);

  return (
    <>
      {/* período e campo de busca das notícias */}
      <SeletorAno
        id="ano-noticias"
        ano={ano}
        datas={consulta.anos.map(String)}
        alterar={consulta.mudarAno}
      />
      <div className="filtro-noticias">
        <label htmlFor="busca-noticias">Buscar nas notícias</label>
        <div>
          <input
            id="busca-noticias"
            type="search"
            value={busca}
            onChange={(evento) => consulta.mudarBusca(evento.target.value)}
            placeholder="Digite um projeto, assunto ou palavra"
          />
          <button type="button" onClick={() => consulta.mudarBusca("")}>
            Limpar
          </button>
        </div>
        {busca && completa && (
          <p>
            {consulta.total} resultado(s) para “{busca}”
          </p>
        )}
        {carregando && !falha && <p>Atualizando notícias...</p>}
      </div>
      {falha &&
        (carregando ? (
          <EstadoCarregando />
        ) : (
          <EstadoErro
            mensagem="Não foi possível atualizar os dados. Tente novamente em alguns instantes."
            tentarNovamente={consulta.tentar}
          />
        ))}
      {/* resultado da busca */}
      <div className="grade-noticias grade-noticias-completa" ref={grade}>
        {noticias.map((noticia) => (
          <CartaoNoticia
            noticia={noticia}
            prioritaria={noticia.id !== undefined && noticia.id === iniciais?.itens[0]?.id}
            nivelTitulo="h2"
            key={noticia.id ?? noticia.titulo}
          />
        ))}
      </div>
      {/* restante do arquivo e aviso para o leitor de tela */}
      <p className="somente-leitor" role="status">
        {novas &&
          `Mais ${novas.quantidade} ${novas.quantidade === 1 ? "notícia carregada" : "notícias carregadas"}. ${noticias.length} de ${consulta.total} na tela.`}
      </p>
      {consulta.temMais && (
        <div className="mais-noticias">
          {consulta.falhaMais && (
            <p className="erro-painel" role="alert">
              Não foi possível carregar mais notícias.
            </p>
          )}
          {/* o mesmo botão tenta de novo e assim não perde o foco */}
          <button
            type="button"
            className="botao-secundario"
            ref={botaoMais}
            onClick={consulta.verMais}
            aria-disabled={consulta.carregandoMais}
          >
            {consulta.carregandoMais
              ? "Carregando…"
              : consulta.falhaMais
                ? "Tentar novamente"
                : "Ver mais notícias"}
          </button>
        </div>
      )}
      {/* aviso de busca sem resultado */}
      {noticias.length === 0 &&
        !falha &&
        completa &&
        (anterior ? (
          <EstadoAnoNovo
            titulo={`As notícias de ${ano} ainda não foram publicadas`}
            botao={`Ver notícias de ${anterior}`}
            escolher={() => consulta.mudarAno(String(anterior))}
            seletor="ano-noticias"
          />
        ) : (
          <p className="sem-resultados">Nenhuma notícia corresponde a essa busca.</p>
        ))}
    </>
  );
}
