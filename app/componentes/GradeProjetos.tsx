"use client";

import { useEffect, useRef, useState } from "react";
import SeletorAno from "./SeletorAno";
import { anoAnteriorPublicado, anoDoPortal } from "../conteudo/periodos";
import { anoDoRegistro } from "../conteudo/ciclos";
import type { ProjetoGecep } from "../conteudo/tipos";
import { useConteudoPublico } from "../conteudo/useConteudoPublico";
import { EstadoAnoNovo, EstadoCarregando, EstadoErro } from "./EstadoConsultaPublica";

// mostra a grade de projetos
export default function GradeProjetos({
  iniciais,
  ultimoAno = null,
}: {
  iniciais: ProjetoGecep[] | null;
  ultimoAno?: number | null;
}) {
  // usa os projetos publicados que vieram com a página
  const { dados, carregando, erro, recarregar } = useConteudoPublico("projetos", iniciais);

  const [ano, setAno] = useState(String(anoDoPortal()));
  const abriuDestino = useRef(false);
  const exibidos = dados.filter(
    (item) =>
      ano === "todos" ||
      anoDoRegistro(item as unknown as Record<string, unknown>, item.criadoEm) === Number(ano),
  );

  // abre o ano do projeto quando uma notícia aponta diretamente para seu cartão
  useEffect(() => {
    if (abriuDestino.current) return;
    const id = window.location.hash.match(/^#projeto-(\d+)$/)?.[1];
    const projeto = id && dados.find((item) => String(item.id) === id);
    if (!projeto) return;
    const inicio = setTimeout(() => {
      abriuDestino.current = true;
      setAno(
        String(anoDoRegistro(projeto as unknown as Record<string, unknown>, projeto.criadoEm)),
      );
      document
        .getElementById(`projeto-${projeto.id}`)
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 0);
    return () => clearTimeout(inicio);
  }, [dados]);
  useEffect(() => {
    if (!abriuDestino.current) return;
    const id = window.location.hash.slice(1);
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [ano, dados]);

  // os outros anos chegam depois da abertura da página
  const aguardandoAno = carregando && ano !== String(anoDoPortal());
  const anosPublicados = dados.map((item) =>
    anoDoRegistro(item as unknown as Record<string, unknown>, item.criadoEm),
  );
  const anterior =
    ano === String(anoDoPortal()) && anoAnteriorPublicado(anosPublicados, ultimoAno);

  // mantém todos os anos disponíveis mesmo quando o ano atual está vazio
  return (
    <>
      <SeletorAno
        id="ano-projetos-publicos"
        ano={ano}
        datas={anosPublicados.map((valor) => `${valor}-01-01`)}
        alterar={setAno}
      />
      {erro &&
        (carregando ? (
          <EstadoCarregando />
        ) : (
          <EstadoErro mensagem={erro} tentarNovamente={recarregar} />
        ))}
      {!exibidos.length &&
        !erro &&
        !aguardandoAno &&
        (anterior ? (
          <EstadoAnoNovo
            titulo={`Os projetos de ${ano} ainda não foram publicados`}
            botao={`Ver projetos de ${anterior}`}
            escolher={() => setAno(String(anterior))}
            seletor="ano-projetos-publicos"
          />
        ) : (
          <p className="sem-resultados">Nenhum projeto publicado neste ano.</p>
        ))}
      <div className="grade-projetos">
        {/* cartões dos projetos */}
        {exibidos.map((projeto, indice) => (
          <article
            id={`projeto-${projeto.id}`}
            className="cartao-projeto"
            key={`${projeto.titulo}-${projeto.id ?? indice}`}
          >
            <div className="topo-projeto">
              <span aria-hidden="true">{String(indice + 1).padStart(2, "0")}</span>
              <small>{projeto.estado}</small>
            </div>
            <b>{projeto.categoria}</b>
            <h3>{projeto.titulo}</h3>
            <p>{projeto.texto}</p>
            {projeto.link && (
              <a href={projeto.link} target="_blank" rel="noreferrer">
                Conhecer esta ação ›
              </a>
            )}
          </article>
        ))}
      </div>
    </>
  );
}
