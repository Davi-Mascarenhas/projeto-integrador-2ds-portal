"use client";

import type { FormEvent } from "react";
import AreaResponsavel from "../AreaResponsavel";
import CheckboxComAjuda, { descricaoCheckbox } from "../CheckboxComAjuda";
import MembrosPresentesReuniao from "../MembrosPresentesReuniao";
import { Campo, turnosPainel, type Identificador } from "../painel-eventos-comum";
import type {
  DocumentoReuniaoPainel as DocumentoReuniao,
  ReuniaoPainel as Reuniao,
} from "../../eventos/respostas-painel";
import { camposReuniao } from "../../eventos/campos-texto";
import AnexosNovosReuniao from "./AnexosNovosReuniao";
import { situacoesReuniao, type FormularioReuniao } from "./formularios";

export default function FormularioInformacoes({
  cargo,
  formulario,
  idEditando,
  mudou,
  salvando,
  mudar,
  salvar,
  fechar,
  documentosNovos,
  mudarDocumentosNovos,
  enviarDocumentosNovos,
  enviando,
}: {
  cargo: string;
  formulario: FormularioReuniao;
  idEditando: Identificador | null;
  mudou: boolean;
  salvando: boolean;
  mudar: <K extends keyof FormularioReuniao>(chave: K, valor: FormularioReuniao[K]) => void;
  salvar: (evento: FormEvent<HTMLFormElement>) => void;
  fechar: () => void;
  documentosNovos: DocumentoReuniao[];
  mudarDocumentosNovos: (valor: DocumentoReuniao[]) => void;
  enviarDocumentosNovos: (arquivos: FileList | null) => void;
  enviando: boolean;
}) {
  return (
    <form className="pev-formulario" onSubmit={salvar}>
      <div className="pev-formulario__topo">
        <div>
          <small>{idEditando === null ? "NOVA REUNIÃO" : "RESUMO E INFORMAÇÕES"}</small>
          <h2 id="titulo-painel-reunioes">
            {idEditando === null ? "Cadastrar reunião" : formulario.titulo}
          </h2>
        </div>
        <button
          type="button"
          className="pev-botao pev-botao--texto"
          onClick={fechar}
          disabled={salvando || enviando}
        >
          Fechar
        </button>
      </div>
      <fieldset className="pev-bloco">
        <legend>Identificação</legend>
        <div className="pev-grade-campos pev-grade-campos--tres">
          <AreaResponsavel
            cargo={cargo}
            valor={formulario.areaResponsavel}
            mudar={(valor) => mudar("areaResponsavel", valor)}
          />
          <Campo rotulo="Título">
            <input
              value={formulario.titulo}
              maxLength={camposReuniao.titulo[1]}
              onChange={(e) => mudar("titulo", e.target.value)}
              required
            />
          </Campo>
          <Campo rotulo="Tipo">
            <select
              value={formulario.tipo}
              onChange={(e) => mudar("tipo", e.target.value as Reuniao["tipo"])}
            >
              <option value="representantes">Com representantes de turma</option>
              <option value="interna_gecep">Interna do GECEP</option>
            </select>
          </Campo>
          <Campo rotulo="Situação">
            <select
              value={formulario.situacao}
              onChange={(e) => mudar("situacao", e.target.value as Reuniao["situacao"])}
            >
              {situacoesReuniao.map(([valor, nome]) => (
                <option key={valor} value={valor}>
                  {nome}
                </option>
              ))}
            </select>
          </Campo>
          <Campo rotulo="Data">
            <input
              type="date"
              value={formulario.data}
              onChange={(e) => mudar("data", e.target.value)}
              required
            />
          </Campo>
          <Campo rotulo="Horário inicial">
            <input
              type="time"
              value={formulario.horarioInicial}
              onChange={(e) => mudar("horarioInicial", e.target.value)}
            />
          </Campo>
          <Campo rotulo="Horário final">
            <input
              type="time"
              value={formulario.horarioFinal}
              onChange={(e) => mudar("horarioFinal", e.target.value)}
            />
          </Campo>
          <Campo rotulo="Local">
            <input
              value={formulario.local}
              maxLength={camposReuniao.local[1]}
              onChange={(e) => mudar("local", e.target.value)}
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
          <div className="pev-campo">
            <span>Níveis de ensino</span>
            <div className="pev-opcoes">
              <label>
                <CheckboxComAjuda
                  checked={formulario.niveisEnsino.includes("fundamental")}
                  onChange={(e) =>
                    mudar(
                      "niveisEnsino",
                      e.target.checked
                        ? [...formulario.niveisEnsino, "fundamental"]
                        : formulario.niveisEnsino.filter((nivel) => nivel !== "fundamental"),
                    )
                  }
                  explicacao={descricaoCheckbox("fundamental")}
                  aria-label={"Fundamental"}
                />{" "}
                Fundamental
              </label>
              <label>
                <CheckboxComAjuda
                  checked={formulario.niveisEnsino.includes("medio")}
                  onChange={(e) =>
                    mudar(
                      "niveisEnsino",
                      e.target.checked
                        ? [...formulario.niveisEnsino, "medio"]
                        : formulario.niveisEnsino.filter((nivel) => nivel !== "medio"),
                    )
                  }
                  explicacao={descricaoCheckbox("medio")}
                  aria-label={"Médio"}
                />{" "}
                Médio
              </label>
            </div>
          </div>
          <Campo rotulo="Responsáveis" largo>
            <input
              value={formulario.responsaveis}
              maxLength={camposReuniao.responsaveis[1]}
              onChange={(e) => mudar("responsaveis", e.target.value)}
              placeholder="Nomes ou funções responsáveis"
            />
          </Campo>
          <Campo rotulo="Descrição curta" largo>
            <textarea
              rows={3}
              value={formulario.descricaoCurta}
              maxLength={camposReuniao.descricaoCurta[1]}
              onChange={(e) => mudar("descricaoCurta", e.target.value)}
            />
          </Campo>
        </div>
      </fieldset>
      <MembrosPresentesReuniao
        valor={formulario.membrosGecepPresentes}
        mudar={(valor) => mudar("membrosGecepPresentes", valor)}
        desabilitado={salvando}
      />
      <fieldset className="pev-bloco">
        <legend>Resumo, decisões e ata</legend>
        <div className="pev-grade-campos">
          <Campo rotulo="Pauta pública" dica="Um item por linha.">
            <textarea
              rows={6}
              value={formulario.pauta}
              maxLength={camposReuniao.pauta[1]}
              onChange={(e) => mudar("pauta", e.target.value)}
            />
          </Campo>
          <Campo rotulo="Pauta interna" dica="Nunca aparece no portal.">
            <textarea
              rows={6}
              value={formulario.pautaInterna}
              maxLength={camposReuniao.pautaInterna[1]}
              onChange={(e) => mudar("pautaInterna", e.target.value)}
            />
          </Campo>
          <Campo rotulo="Assuntos discutidos">
            <textarea
              rows={6}
              value={formulario.discussoes}
              maxLength={camposReuniao.discussoes[1]}
              onChange={(e) => mudar("discussoes", e.target.value)}
            />
          </Campo>
          <Campo rotulo="Resumo público">
            <textarea
              rows={6}
              value={formulario.resumo}
              maxLength={camposReuniao.resumo[1]}
              onChange={(e) => mudar("resumo", e.target.value)}
            />
          </Campo>
          <Campo rotulo="Decisões tomadas">
            <textarea
              rows={5}
              value={formulario.decisoes}
              maxLength={camposReuniao.decisoes[1]}
              onChange={(e) => mudar("decisoes", e.target.value)}
            />
          </Campo>
          <Campo rotulo="Propostas apresentadas">
            <textarea
              rows={5}
              value={formulario.propostas}
              maxLength={camposReuniao.propostas[1]}
              onChange={(e) => mudar("propostas", e.target.value)}
            />
          </Campo>
          <Campo rotulo="Encaminhamentos" largo>
            <textarea
              rows={5}
              value={formulario.encaminhamentos}
              maxLength={camposReuniao.encaminhamentos[1]}
              onChange={(e) => mudar("encaminhamentos", e.target.value)}
            />
          </Campo>
          <Campo rotulo="Ata completa escrita no sistema" largo>
            <textarea
              rows={9}
              value={formulario.ata}
              maxLength={camposReuniao.ata[1]}
              onChange={(e) => mudar("ata", e.target.value)}
            />
          </Campo>
          <Campo rotulo="Transcrição" largo>
            <textarea
              rows={7}
              value={formulario.transcricao}
              maxLength={camposReuniao.transcricao[1]}
              onChange={(e) => mudar("transcricao", e.target.value)}
            />
          </Campo>
          <Campo rotulo="Observações públicas">
            <textarea
              rows={4}
              value={formulario.observacoesPublicas}
              maxLength={camposReuniao.observacoesPublicas[1]}
              onChange={(e) => mudar("observacoesPublicas", e.target.value)}
            />
          </Campo>
          <Campo rotulo="Observações internas" dica="Nunca aparecem na página pública.">
            <textarea
              rows={4}
              value={formulario.observacoesInternas}
              maxLength={camposReuniao.observacoesInternas[1]}
              onChange={(e) => mudar("observacoesInternas", e.target.value)}
            />
          </Campo>
        </div>
      </fieldset>
      <AnexosNovosReuniao
        documentos={documentosNovos}
        mudar={mudarDocumentosNovos}
        enviar={enviarDocumentosNovos}
        enviando={enviando}
      />
      <div className="pev-publicacao">
        <label>
          <CheckboxComAjuda
            checked={formulario.publicado}
            onChange={(e) => mudar("publicado", e.target.checked)}
            explicacao={descricaoCheckbox("publicado")}
            aria-label={"Publicar reunião no portal"}
          />
          <span>Publicar reunião no portal</span>
        </label>
        <label>
          <CheckboxComAjuda
            checked={formulario.quantidadeParticipantesPublicada}
            onChange={(e) => mudar("quantidadeParticipantesPublicada", e.target.checked)}
            explicacao={descricaoCheckbox("quantidadeParticipantesPublicada")}
            aria-label={"Publicar a quantidade total de participantes"}
          />
          <span>Publicar a quantidade total de participantes</span>
        </label>
        <p>
          Somente conteúdo marcado como público será exibido. Observações internas permanecem
          protegidas.
        </p>
      </div>
      {mudou && <p className="pev-alteracoes">Há mudanças não salvas.</p>}
      <div className="pev-acoes-formulario">
        <button
          type="button"
          className="pev-botao"
          onClick={fechar}
          disabled={salvando || enviando}
        >
          Cancelar
        </button>
        <button
          type="submit"
          className="pev-botao pev-botao--primario"
          disabled={salvando || enviando}
        >
          {enviando
            ? "Enviando anexos…"
            : salvando
              ? "Salvando…"
              : formulario.publicado
                ? "Salvar e publicar reunião"
                : idEditando === null
                  ? "Criar rascunho"
                  : "Salvar reunião"}
        </button>
      </div>
    </form>
  );
}
