"use client";

import { useState } from "react";
import CartaoNoticia from "./CartaoNoticia";
import { EstadoAnoNovo, EstadoCarregando, EstadoErro } from "./EstadoConsultaPublica";
import { useConteudoPublico } from "../conteudo/useConteudoPublico";
import SeletorAno from "./SeletorAno";
import { anoAnteriorPublicado, anoDoPortal, anoInicial } from "../conteudo/periodos";
import { filtrarNoticias, noticiasNaAbertura } from "../conteudo/noticias-publicas";
import type { NoticiaGecep } from "../conteudo/tipos";

// mostra e filtra todas as notícias
export default function ListaNoticias({
  iniciais,
  buscaInicial = "",
  anoEscolhido,
  ultimoAno = null,
}: {
  iniciais: NoticiaGecep[] | null;
  buscaInicial?: string;
  anoEscolhido?: string;
  ultimoAno?: number | null;
}) {
  // começa com a busca que veio do cabeçalho
  const [busca, setBusca] = useState(buscaInicial);
  const [ano, setAno] = useState(() => anoInicial(anoEscolhido));
  // usa as notícias publicadas que vieram com a página
  const {
    dados: noticiasPublicadas,
    carregando,
    erro,
    recarregar,
  } = useConteudoPublico("noticias", iniciais);

  // guarda a consulta de abertura para saber se o servidor já trouxe tudo dela
  const [abertura] = useState({
    ano,
    busca,
    completa: iniciais !== null && iniciais.length < noticiasNaAbertura,
  });

  // filtra as notícias pelo ano e pelo texto digitado
  const filtradas = filtrarNoticias(noticiasPublicadas, ano, busca);
  // só conta os resultados quando a lista está inteira
  const completa =
    (!carregando && !erro) ||
    (abertura.completa && ano === abertura.ano && busca === abertura.busca);
  // a lista incompleta ainda não mostra todos os anos
  const anterior =
    ano === String(anoDoPortal()) &&
    anoAnteriorPublicado(
      carregando ? [] : noticiasPublicadas.map((noticia) => Number(noticia.data.slice(0, 4))),
      ultimoAno,
    );

  return (
    <>
      {/* período e campo de busca das notícias */}
      <SeletorAno
        id="ano-noticias"
        ano={ano}
        datas={noticiasPublicadas.map((noticia) => noticia.data)}
        alterar={setAno}
      />
      <div className="filtro-noticias">
        <label htmlFor="busca-noticias">Buscar nas notícias</label>
        <div>
          <input
            id="busca-noticias"
            type="search"
            value={busca}
            onChange={(evento) => setBusca(evento.target.value)}
            placeholder="Digite um projeto, assunto ou palavra"
          />
          <button type="button" onClick={() => setBusca("")}>
            Limpar
          </button>
        </div>
        {busca && completa && (
          <p>
            {filtradas.length} resultado(s) para “{busca}”
          </p>
        )}
        {carregando && !erro && <p>Atualizando notícias...</p>}
      </div>
      {erro &&
        (carregando ? (
          <EstadoCarregando />
        ) : (
          <EstadoErro mensagem={erro} tentarNovamente={recarregar} />
        ))}
      {/* resultado da busca */}
      <div className="grade-noticias grade-noticias-completa">
        {filtradas.map((noticia) => (
          <CartaoNoticia
            noticia={noticia}
            prioritaria={noticia.id !== undefined && noticia.id === iniciais?.[0]?.id}
            key={noticia.id ?? noticia.titulo}
          />
        ))}
      </div>
      {/* aviso de busca sem resultado */}
      {filtradas.length === 0 &&
        !erro &&
        completa &&
        (anterior ? (
          <EstadoAnoNovo
            titulo={`As notícias de ${ano} ainda não foram publicadas`}
            botao={`Ver notícias de ${anterior}`}
            escolher={() => setAno(String(anterior))}
            seletor="ano-noticias"
          />
        ) : (
          <p className="sem-resultados">Nenhuma notícia corresponde a essa busca.</p>
        ))}
    </>
  );
}
