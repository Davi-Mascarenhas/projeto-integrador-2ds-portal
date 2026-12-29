"use client";

import { useState } from "react";
import SeletorAno from "./SeletorAno";
import { anoDoPortal, pertenceAoAno } from "../conteudo/periodos";
import type { DocumentoGecep } from "../conteudo/tipos";
import { useConteudoPublico } from "../conteudo/useConteudoPublico";
import { EstadoCarregando, EstadoErro } from "./EstadoConsultaPublica";

// mostra a grade de documentos
export default function GradeDocumentos({ iniciais }: { iniciais: DocumentoGecep[] | null }) {
  // usa os documentos publicados que vieram com a página
  const { dados, carregando, erro, recarregar } = useConteudoPublico("documentos", iniciais);
  const [ano, setAno] = useState(() => String(anoDoPortal()));
  const filtrados = dados.filter(
    (documento) => documento.documentoOficial || pertenceAoAno(documento.dataDocumento || "", ano),
  );

  // os outros anos chegam depois da abertura da página
  const aguardandoAno = carregando && ano !== String(anoDoPortal());

  // mostra o aviso quando não há documentos
  if (!dados.length && !erro)
    return <p className="sem-resultados">Nenhum documento publicado no momento.</p>;

  return (
    <>
      {erro &&
        (carregando ? (
          <EstadoCarregando />
        ) : (
          <EstadoErro mensagem={erro} tentarNovamente={recarregar} />
        ))}
      <SeletorAno
        id="ano-documentos"
        ano={ano}
        datas={dados.map((documento) => documento.dataDocumento || "")}
        alterar={setAno}
      />
      {dados.some((documento) => documento.documentoOficial) && (
        <p className="nota-documentos-oficiais">
          Estatuto e Regimento mostram sempre a última versão disponível.
        </p>
      )}
      {aguardandoAno && !erro && <p role="status">Carregando documentos…</p>}
      {!filtrados.length && !erro && !aguardandoAno && (
        <p className="sem-resultados">Nenhum documento publicado neste ano.</p>
      )}
      <div className="grade-documentos grade-documentos-completa">
        {/* cartões dos documentos */}
        {filtrados.map((documento) => {
          /* verifica se o link é externo */
          const externo = documento.link.startsWith("http");
          return (
            <a
              href={documento.link}
              className="cartao-documento"
              key={`${documento.titulo}-${documento.id ?? "arquivo"}`}
              target={externo ? "_blank" : undefined}
              rel={externo ? "noreferrer" : undefined}
            >
              <span className="icone-documento">{documento.tipo}</span>
              <span>
                <small>{documento.categoria}</small>
                <strong>{documento.titulo}</strong>
                <p>{documento.texto}</p>
                <b>
                  {documento.documentoOficial
                    ? "Última versão"
                    : documento.real
                      ? "Documento oficial"
                      : "Publicação do GECEP"}
                </b>
              </span>
              <i aria-hidden="true">›</i>
            </a>
          );
        })}
      </div>
    </>
  );
}
