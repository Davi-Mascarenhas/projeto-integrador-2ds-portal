"use client";

import EscolherArquivo from "../BibliotecaArquivos";
import { ANO_MAXIMO, ANO_MINIMO } from "../../eventos/validacao";
import { Campo } from "../painel-eventos-comum";
import type { CampeonatoPainel as Campeonato } from "../../eventos/respostas-painel";
import { camposCampeonato } from "../../eventos/campos-texto";
import { situacoes, type FormularioCampeonato } from "./formularios";

export default function EtapaInformacoes({
  formulario,
  salvo,
  mudar,
  enviarCapa,
  enviando,
}: {
  formulario: FormularioCampeonato;
  salvo?: Campeonato;
  mudar: <K extends keyof FormularioCampeonato>(chave: K, valor: FormularioCampeonato[K]) => void;
  enviarCapa: (arquivo?: File) => void;
  enviando: boolean;
}) {
  // um registro antigo fora da faixa pode manter o ano e a data que já tinha
  const limitarAno = formulario.ano !== null && formulario.ano !== salvo?.ano;
  const limitarData = formulario.ano === null && formulario.dataInicial !== salvo?.dataInicial;
  return (
    <>
      <p className="pev-introducao">
        Comece pela identificação pública. Você poderá salvar o rascunho a qualquer momento.
      </p>
      <div className="pev-grade-campos">
        <Campo rotulo="Nome do campeonato">
          <input
            value={formulario.nome}
            maxLength={camposCampeonato.nome[1]}
            onChange={(e) => mudar("nome", e.target.value)}
            required
          />
        </Campo>
        <Campo rotulo="Edição">
          <input
            value={formulario.edicao}
            maxLength={camposCampeonato.edicao[1]}
            onChange={(e) => mudar("edicao", e.target.value)}
            placeholder="Ex.: 2026 ou 12ª edição"
          />
        </Campo>
        <Campo rotulo="Ano">
          <input
            type="number"
            min={limitarAno ? ANO_MINIMO : undefined}
            max={limitarAno ? ANO_MAXIMO : undefined}
            value={formulario.ano ?? ""}
            onChange={(e) => mudar("ano", e.target.value ? Number(e.target.value) : null)}
          />
        </Campo>
        <Campo rotulo="Situação">
          <select
            value={formulario.situacao}
            onChange={(e) => mudar("situacao", e.target.value as Campeonato["situacao"])}
          >
            {situacoes.map(([valor, nome]) => (
              <option key={valor} value={valor}>
                {nome}
              </option>
            ))}
          </select>
        </Campo>
        <Campo rotulo="Data inicial">
          <input
            type="date"
            min={limitarData ? `${ANO_MINIMO}-01-01` : undefined}
            max={limitarData ? `${ANO_MAXIMO}-12-31` : undefined}
            value={formulario.dataInicial}
            onChange={(e) => mudar("dataInicial", e.target.value)}
          />
        </Campo>
        <Campo rotulo="Data prevista para encerramento">
          <input
            type="date"
            min={formulario.dataInicial || undefined}
            value={formulario.dataFinal}
            onChange={(e) => mudar("dataFinal", e.target.value)}
          />
        </Campo>
        <Campo rotulo="Descrição completa" largo>
          <textarea
            rows={7}
            value={formulario.descricao}
            maxLength={camposCampeonato.descricao[1]}
            onChange={(e) => mudar("descricao", e.target.value)}
          />
        </Campo>
        <Campo
          rotulo="Premiação"
          dica="Informe os prêmios e as colocações. Esta informação aparece acima da chave pública."
          largo
        >
          <textarea
            rows={3}
            value={formulario.premiacao}
            maxLength={camposCampeonato.premiacao[1]}
            onChange={(e) => mudar("premiacao", e.target.value)}
            placeholder="1º lugar: troféu e medalhas&#10;2º lugar: medalhas"
          />
        </Campo>
        <Campo rotulo="Organização">
          <input
            value={formulario.organizacao}
            maxLength={camposCampeonato.organizacao[1]}
            onChange={(e) => mudar("organizacao", e.target.value)}
          />
        </Campo>
        <Campo rotulo="Local ou locais">
          <input
            value={formulario.locais}
            maxLength={camposCampeonato.locais[1]}
            onChange={(e) => mudar("locais", e.target.value)}
          />
        </Campo>
        <Campo rotulo="Endereço da imagem de capa" dica="Aceita endereço HTTPS ou arquivo interno.">
          <input
            type="text"
            value={formulario.imagemCapaUrl}
            maxLength={camposCampeonato.imagemCapaUrl[1]}
            onChange={(e) => mudar("imagemCapaUrl", e.target.value)}
            placeholder="https:// ou /api/arquivos/…"
          />
          {formulario.imagemCapaUrl && (
            <span className="pev-arquivo-salvo">
              <a href={formulario.imagemCapaUrl} target="_blank" rel="noreferrer">
                Abrir imagem atual
              </a>
              <button type="button" onClick={() => mudar("imagemCapaUrl", "")}>
                Remover
              </button>
            </span>
          )}
        </Campo>
        <Campo
          rotulo="Enviar nova imagem"
          dica="O upload sempre começa privado e só é associado depois de salvar."
        >
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={(e) => void enviarCapa(e.target.files?.[0])}
            disabled={enviando}
          />
          <EscolherArquivo
            aceitar="imagem"
            selecionar={(arquivo) => mudar("imagemCapaUrl", arquivo.url)}
          />
        </Campo>
      </div>
    </>
  );
}
