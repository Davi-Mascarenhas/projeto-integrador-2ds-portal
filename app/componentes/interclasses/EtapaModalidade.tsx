"use client";

import type { FormEvent } from "react";
import { esportesInterclasse } from "../../eventos/interclasse-utilitarios";
import { Campo, turnosPainel } from "../painel-eventos-comum";
import type {
  AtualizacaoPainel as AtualizacaoCampeonato,
  DetalhesCampeonatoPainel as DetalhesCampeonato,
  DocumentoCampeonatoPainel as DocumentoCampeonato,
} from "../../eventos/respostas-painel";
import { camposCampeonato } from "../../eventos/campos-texto";
import GestaoConteudoInterclasse from "./ConteudoInterclasse";
import type { FormularioAtualizacao, FormularioCampeonato } from "./formularios";

export default function EtapaModalidade({
  formulario,
  mudar,
  detalhes,
  salvo,
  documento,
  setDocumento,
  salvarDocumento,
  enviarDocumento,
  removerDocumento,
  atualizacao,
  setAtualizacao,
  salvarAtualizacao,
  removerAtualizacao,
  salvando,
  enviandoDocumento,
}: {
  formulario: FormularioCampeonato;
  mudar: <K extends keyof FormularioCampeonato>(chave: K, valor: FormularioCampeonato[K]) => void;
  detalhes: DetalhesCampeonato | null;
  salvo: boolean;
  documento: DocumentoCampeonato | null;
  setDocumento: (valor: DocumentoCampeonato | null) => void;
  salvarDocumento: (evento: FormEvent<HTMLFormElement>) => void;
  enviarDocumento: (arquivo?: File) => void;
  removerDocumento: (item: DocumentoCampeonato) => void;
  atualizacao: FormularioAtualizacao | null;
  setAtualizacao: (valor: FormularioAtualizacao | null) => void;
  salvarAtualizacao: (evento: FormEvent<HTMLFormElement>) => void;
  removerAtualizacao: (item: AtualizacaoCampeonato) => void;
  salvando: boolean;
  enviandoDocumento: boolean;
}) {
  if ((documento || atualizacao) && detalhes)
    return (
      <GestaoConteudoInterclasse
        detalhes={detalhes}
        documento={documento}
        setDocumento={setDocumento}
        salvarDocumento={salvarDocumento}
        enviarDocumento={enviarDocumento}
        removerDocumento={removerDocumento}
        atualizacao={atualizacao}
        setAtualizacao={setAtualizacao}
        salvarAtualizacao={salvarAtualizacao}
        removerAtualizacao={removerAtualizacao}
        salvando={salvando}
        enviandoDocumento={enviandoDocumento}
      />
    );
  return (
    <>
      <div className="pev-grade-campos">
        <Campo rotulo="Esporte">
          <select
            value={formulario.modalidade}
            onChange={(e) => mudar("modalidade", e.target.value)}
            required
          >
            <option value="">Selecione o esporte</option>
            {esportesInterclasse.map((esporte) => (
              <option key={esporte.nome} value={esporte.nome}>
                {esporte.simbolo} {esporte.nome}
              </option>
            ))}
            {formulario.modalidade &&
              !esportesInterclasse.some((item) => item.nome === formulario.modalidade) && (
                <option value={formulario.modalidade}>{formulario.modalidade}</option>
              )}
          </select>
        </Campo>
        <Campo rotulo="Categoria">
          <input
            value={formulario.categoria}
            maxLength={camposCampeonato.categoria[1]}
            onChange={(e) => mudar("categoria", e.target.value)}
            placeholder="Ex.: feminino, masculino ou mista"
          />
        </Campo>
        <Campo rotulo="Turno">
          <select value={formulario.turno} onChange={(e) => mudar("turno", e.target.value)}>
            {turnosPainel.map(([valor, nome]) => (
              <option key={valor} value={valor}>
                {nome}
              </option>
            ))}
          </select>
        </Campo>
        <Campo rotulo="Fase atual">
          <input
            value={formulario.faseAtual}
            maxLength={camposCampeonato.faseAtual[1]}
            onChange={(e) => mudar("faseAtual", e.target.value)}
            placeholder="Ex.: quartas de final"
          />
        </Campo>
        <Campo rotulo="Regulamento" largo>
          <textarea
            rows={8}
            value={formulario.regulamento}
            maxLength={camposCampeonato.regulamento[1]}
            onChange={(e) => mudar("regulamento", e.target.value)}
          />
        </Campo>
        <Campo rotulo="Observações públicas">
          <textarea
            rows={4}
            value={formulario.observacoesPublicas}
            maxLength={camposCampeonato.observacoesPublicas[1]}
            onChange={(e) => mudar("observacoesPublicas", e.target.value)}
          />
        </Campo>
        <Campo rotulo="Observações internas" dica="Não aparecem no portal.">
          <textarea
            rows={4}
            value={formulario.observacoesInternas}
            maxLength={camposCampeonato.observacoesInternas[1]}
            onChange={(e) => mudar("observacoesInternas", e.target.value)}
          />
        </Campo>
      </div>
      {salvo && detalhes ? (
        <GestaoConteudoInterclasse
          detalhes={detalhes}
          documento={documento}
          setDocumento={setDocumento}
          salvarDocumento={salvarDocumento}
          enviarDocumento={enviarDocumento}
          removerDocumento={removerDocumento}
          atualizacao={atualizacao}
          setAtualizacao={setAtualizacao}
          salvarAtualizacao={salvarAtualizacao}
          removerAtualizacao={removerAtualizacao}
          salvando={salvando}
          enviandoDocumento={enviandoDocumento}
        />
      ) : (
        <p className="pev-aviso pev-aviso--atencao">
          Salve o campeonato como rascunho para adicionar documentos e atualizações.
        </p>
      )}
    </>
  );
}
