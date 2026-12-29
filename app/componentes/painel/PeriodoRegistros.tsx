"use client";

import { anoDoRegistro } from "../../conteudo/ciclos";
import type { TipoConteudo } from "../../conteudo/tipos";
import SeletorAno from "../SeletorAno";
import type { RegistrosPainel } from "./useRegistrosPainel";

// escolhe entre o ano atual, a próxima gestão e os arquivados
export default function PeriodoRegistros({
  tipo,
  registros,
}: {
  tipo: TipoConteudo;
  registros: RegistrosPainel;
}) {
  const {
    itensDaSecao,
    anoAtual,
    anoConteudo,
    setAnoConteudo,
    arquivoConteudo,
    setArquivoConteudo,
    equipeAberta,
    proximaGestao,
  } = registros;
  return (
    <div className="ferramentas-ano-painel">
      <div className="abas-periodo-painel" role="group" aria-label="Período dos registros">
        <button
          className="pev-botao"
          type="button"
          aria-pressed={!arquivoConteudo && !proximaGestao}
          onClick={() => {
            setArquivoConteudo(false);
            setAnoConteudo(String(anoAtual));
          }}
        >
          {equipeAberta ? "Gestão atual" : "Ano atual"}
        </button>
        {equipeAberta && (
          <button
            className="pev-botao"
            type="button"
            aria-pressed={proximaGestao}
            onClick={() => {
              setArquivoConteudo(false);
              setAnoConteudo(String(anoAtual + 1));
            }}
          >
            Próxima gestão
          </button>
        )}
        <button
          className="pev-botao"
          type="button"
          aria-pressed={arquivoConteudo}
          onClick={() => {
            setArquivoConteudo(true);
            setAnoConteudo("todos");
          }}
        >
          Arquivados
        </button>
      </div>
      <SeletorAno
        key={tipo}
        id="ano-conteudo-painel"
        ano={anoConteudo}
        datas={itensDaSecao.map(
          (item) =>
            `${anoDoRegistro(item.dados as unknown as Record<string, unknown>, item.criadoEm)}-01-01`,
        )}
        alterar={(ano) => {
          setAnoConteudo(ano);
          setArquivoConteudo(
            ano !== String(anoAtual) && !(equipeAberta && ano === String(anoAtual + 1)),
          );
        }}
        rotuloTodos="Todos os anos arquivados"
      />
    </div>
  );
}
