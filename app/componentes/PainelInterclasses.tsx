"use client";

import { useRef, useState } from "react";
import { anoDoPortal } from "../conteudo/periodos";
import { placarObrigatorio } from "../eventos/interclasse-utilitarios";
import type { CampeonatoPainel as Campeonato } from "../eventos/respostas-painel";
import { textoDoErro } from "../lib/requisicao";
import ArquivoPublicacao from "./ArquivoPublicacao";
import { depoisDoAviso, useErro } from "./AvisoErro";
import { confirmarNoPainel } from "./confirmacao-painel";
import EtapaChave from "./interclasses/EtapaChave";
import EtapaFormato from "./interclasses/EtapaFormato";
import EtapaInformacoes from "./interclasses/EtapaInformacoes";
import EtapaModalidade from "./interclasses/EtapaModalidade";
import EtapaParticipantes from "./interclasses/EtapaParticipantes";
import EtapaPublicacao from "./interclasses/EtapaPublicacao";
import EtapaRevisao from "./interclasses/EtapaRevisao";
import { formularioVazio, nomesEtapas } from "./interclasses/formularios";
import FormularioResultado from "./interclasses/FormularioResultado";
import FormularioResultadoRapido from "./interclasses/FormularioResultadoRapido";
import ListaInterclasses from "./interclasses/ListaInterclasses";
import PreviaChave from "./interclasses/PreviaChave";
import { useCadastroInterclasse } from "./interclasses/useCadastroInterclasse";
import { carregarDetalhes, useCampeonatoAberto } from "./interclasses/useCampeonatoAberto";
import { useChaveInterclasse } from "./interclasses/useChaveInterclasse";
import { useConteudoInterclasse } from "./interclasses/useConteudoInterclasse";
import { useListaInterclasses } from "./interclasses/useListaInterclasses";
import { useParticipantes } from "./interclasses/useParticipantes";
import { useResultadoInterclasse } from "./interclasses/useResultadoInterclasse";
import {
  CabecalhoPainel,
  MensagensPainel,
  confirmarSaida,
  useAvisoMudancas,
  useUltimaAbertura,
  type AoMudarEstadoSujo,
} from "./painel-eventos-comum";

export default function PainelInterclasses({
  aoMudarEstadoSujo,
}: { aoMudarEstadoSujo?: AoMudarEstadoSujo } = {}) {
  const [etapa, setEtapa] = useState(0);
  const [etapaLiberada, setEtapaLiberada] = useState(0);
  const editorEtapas = useRef<HTMLDivElement>(null);
  // separa a atualização dos jogos da criação do campeonato
  const [atualizandoJogos, setAtualizandoJogos] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [enviando, setEnviando] = useState<"capa" | "documento" | "">("");
  const [erro, setErro] = useErro();
  const [sucesso, setSucesso] = useState("");
  const [alterouCadastro, setMudou] = useState(false);
  const envio = { salvando, setSalvando, setErro, setSucesso, setMudou };

  const {
    formulario,
    setFormulario,
    detalhes,
    setDetalhes,
    idEditando,
    setIdEditando,
    campeonatoPublico,
    chavePublica,
    fasePublica,
    atualizarDetalhes,
  } = useCampeonatoAberto(setErro);
  const {
    participantes,
    participantesLocais,
    setParticipantesLocais,
    turmaPendente,
    limparDigitadas,
    ...turmas
  } = useParticipantes({
    ...envio,
    detalhes,
    setDetalhes,
    idEditando,
    campeonatoPublico,
    atualizarDetalhes,
  });
  const mudou = alterouCadastro || turmaPendente;
  useAvisoMudancas(mudou, aoMudarEstadoSujo);
  const iniciarAbertura = useUltimaAbertura();
  const lista = useListaInterclasses();
  const { carregando, carregar } = lista;
  const { documento, atualizacao, fecharConteudo, ...conteudo } = useConteudoInterclasse({
    ...envio,
    detalhes,
    idEditando,
    campeonatoPublico,
    atualizarDetalhes,
    mudou,
    setEnviando,
  });
  const { resultado, partidaResultado, descartarResultado, ...jogo } = useResultadoInterclasse({
    ...envio,
    formulario,
    setFormulario,
    setDetalhes,
    idEditando,
    fasePublica,
    atualizarDetalhes,
    mudou,
    atualizandoJogos,
    carregar,
    voltarVisaoGeral,
  });
  const cadastro = useCadastroInterclasse({
    ...envio,
    formulario,
    setFormulario,
    detalhes,
    setDetalhes,
    idEditando,
    setIdEditando,
    campeonatoPublico,
    atualizarDetalhes,
    participantes,
    participantesLocais,
    turmaPendente,
    mudou,
    setEnviando,
    setEtapa,
    carregar,
    voltarVisaoGeral,
  });
  const { mudar, salvarCampeonato, salvarEVoltar } = cadastro;
  const { fase, partida, gerarChave, fecharChave, ...chave } = useChaveInterclasse({
    ...envio,
    setFormulario,
    detalhes,
    setDetalhes,
    idEditando,
    chavePublica,
    fasePublica,
    atualizarDetalhes,
    participantes,
    mudou,
    jogoAberto: Boolean(resultado),
    salvarCampeonato,
    abrirEtapaChave() {
      setEtapaLiberada((atual) => Math.max(2, atual));
      setEtapa(2);
    },
  });

  async function novo() {
    if (!(await confirmarSaida(mudou))) return;
    iniciarAbertura();
    setAtualizandoJogos(false);
    setFormulario({ ...formularioVazio, ano: anoDoPortal() });
    setIdEditando(null);
    setDetalhes(null);
    setParticipantesLocais([]);
    limparDigitadas();
    fecharConteudo();
    setEtapa(0);
    setEtapaLiberada(0);
    setMudou(false);
    setErro("");
    setSucesso("");
  }

  async function editar(item: Campeonato, etapaInicial = 0, atualizarJogos = false) {
    if (!(await confirmarSaida(mudou))) return;
    const continuaAberta = iniciarAbertura();
    lista.setCarregando(true);
    setErro("");
    try {
      const completo = await carregarDetalhes(item.id);
      if (!continuaAberta()) return;
      const { id: _id, campeaoNome: _campeao, atualizadoEm: _atualizado, ...dados } = completo.item;
      void _id;
      void _campeao;
      void _atualizado;
      // abre a mesma chave em um menu próprio para resultados
      setAtualizandoJogos(atualizarJogos);
      fecharChave();
      descartarResultado();
      setSucesso("");
      limparDigitadas();
      // retoma um rascunho sem liberar etapas cujos dados ainda não existem
      const liberada =
        !dados.nome.trim() || !dados.modalidade.trim()
          ? 0
          : completo.participantes.filter((participante) => participante.ativo).length < 2
            ? 1
            : completo.fases.length || completo.partidas.length
              ? 3
              : 2;
      setFormulario(dados);
      setDetalhes(completo);
      setIdEditando(item.id);
      fecharConteudo();
      setEtapa(Math.min(etapaInicial, liberada));
      setEtapaLiberada(liberada);
      setMudou(false);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (falha) {
      if (continuaAberta()) setErro(textoDoErro(falha, "Não foi possível abrir o campeonato."));
    } finally {
      lista.setCarregando(false);
    }
  }

  // fecha os editores depois que os dados já foram salvos
  function voltarVisaoGeral() {
    limparDigitadas();
    setFormulario(null);
    setDetalhes(null);
    setIdEditando(null);
    setMudou(false);
    fecharChave();
    descartarResultado();
    fecharConteudo();
    setAtualizandoJogos(false);
    lista.limparFiltros();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function fechar() {
    if (salvando || !(await confirmarSaida(mudou))) return;
    iniciarAbertura();
    voltarVisaoGeral();
  }

  // só libera a próxima etapa depois de validar os campos e concluir a atual
  function conferirEtapa() {
    const campos = editorEtapas.current?.querySelectorAll<
      HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
    >("input, select, textarea");
    for (const campo of campos || [])
      if (etapa === 0 && !campo.closest("form") && !campo.disabled && !campo.checkValidity()) {
        depoisDoAviso(() => campo.reportValidity());
        setErro("Preencha e confira os campos desta etapa antes de continuar.");
        return false;
      }
    if (!formulario?.nome.trim() || !formulario.modalidade.trim()) {
      setErro("Informe o nome do campeonato e selecione o esporte para continuar.");
      return false;
    }
    if (etapa >= 1 && (participantes.length < 2 || turmaPendente)) {
      setErro(
        "Adicione pelo menos duas turmas e conclua os cadastros pendentes antes de continuar.",
      );
      return false;
    }
    return true;
  }

  async function continuarEtapa() {
    if (salvando || !conferirEtapa()) return;
    if (etapa === 1) {
      if (!detalhes?.fases.length && formulario?.formato === "mata_mata") {
        await gerarChave();
        return;
      }
      if (idEditando === null && (await salvarCampeonato(false)) === null) return;
    }
    setErro("");
    setEtapaLiberada((atual) => Math.max(atual, etapa + 1));
    setEtapa(etapa + 1);
  }

  // confirma a troca e mantém os dados que pertencem ao mesmo campeonato
  async function irEtapa(nova: number) {
    if (nova === etapa || salvando) return;
    if (nova > etapaLiberada) {
      setErro("Conclua a etapa atual pelo botão Continuar antes de abrir as próximas.");
      return;
    }
    if (nova > etapa && !conferirEtapa()) return;
    const subeditor = Boolean(documento || atualizacao || fase || partida || resultado);
    if (subeditor && !(await confirmarSaida(mudou))) return;
    if (
      !subeditor &&
      mudou &&
      !(await confirmarNoPainel(
        "Trocar de etapa?",
        "Há alterações ainda não salvas. Os dados preenchidos serão mantidos neste cadastro, mas você precisa salvar o campeonato antes de sair dele.",
        "Continuar para outra etapa",
        "Continuar editando",
      ))
    )
      return;
    if (subeditor) {
      fecharConteudo();
      fecharChave();
      descartarResultado();
      setMudou(false);
    }
    setEtapa(nova);
  }

  return (
    <section className="pev-painel" aria-labelledby="titulo-painel-interclasses">
      <CabecalhoPainel
        rotulo="ESPORTE E INTEGRAÇÃO"
        titulo="Interclasses e campeonatos"
        descricao="Escolha o esporte, adicione as turmas e gere os confrontos. Ajuste a chave visual, registre jogos e publique quando estiver pronto."
        acao={formulario ? undefined : novo}
        nomeAcao="+ Novo campeonato"
      />
      <MensagensPainel
        erro={erro}
        sucesso={sucesso}
        erroLista={formulario ? "" : lista.erroLista}
        tentarNovamente={() => void carregar()}
        carregando={carregando}
      />
      {formulario && idEditando !== null && (
        <ArquivoPublicacao area="interclasses" id={idEditando} cadastro={detalhes} />
      )}
      {formulario ? (
        <div className="pev-editor-completo">
          {atualizandoJogos ? (
            <div className="pev-formulario ic-atualizacao">
              <div className="pev-formulario__topo">
                <div>
                  <small>ATUALIZAR INTERCLASSE · {formulario.modalidade}</small>
                  <h2 id="titulo-painel-interclasses">{formulario.nome}</h2>
                </div>
                <button type="button" className="pev-botao" onClick={fechar} disabled={salvando}>
                  Voltar à visão geral
                </button>
              </div>
              <p className="pev-introducao">
                Clique em um jogo para informar o placar, escolher o vencedor ou atualizar data,
                horário e detalhes. Ao enviar, a atualização aparece no portal e você volta à visão
                geral.
              </p>
              <div className="ic-resumo-atualizacao">
                <span>
                  <strong>
                    {detalhes?.partidas.filter(
                      (jogo) =>
                        jogo.formaVitoria !== "bye" &&
                        (jogo.situacao === "encerrada" || jogo.situacao === "wo"),
                    ).length ?? 0}
                  </strong>{" "}
                  jogos concluídos
                </span>
                <span>
                  <strong>
                    {detalhes?.partidas.filter(
                      (jogo) => !["encerrada", "wo", "cancelada"].includes(jogo.situacao),
                    ).length ?? 0}
                  </strong>{" "}
                  jogos a acompanhar
                </span>
                <span>
                  <strong>{participantes.length}</strong> turmas
                </span>
              </div>
              <PreviaChave
                fases={detalhes?.fases ?? []}
                partidas={detalhes?.partidas ?? []}
                abrirResultado={jogo.abrirResultado}
                salvando={salvando}
                erro={erro}
              />
            </div>
          ) : (
            <>
              <nav className="pev-etapas" aria-label="Etapas do campeonato">
                {nomesEtapas.map((nome, indice) => (
                  <button
                    type="button"
                    className={
                      etapa === indice ? "ativo" : indice < etapaLiberada ? "concluida" : ""
                    }
                    aria-current={etapa === indice ? "step" : undefined}
                    onClick={() => irEtapa(indice)}
                    disabled={salvando || indice > etapaLiberada}
                    key={nome}
                  >
                    <span>{indice + 1}</span>
                    {nome}
                  </button>
                ))}
              </nav>
              <div className="pev-formulario" ref={editorEtapas}>
                <div className="pev-formulario__topo">
                  <div>
                    <small>
                      ETAPA {etapa + 1} DE {nomesEtapas.length}
                    </small>
                    <h2 id="titulo-painel-interclasses">{nomesEtapas[etapa]}</h2>
                  </div>
                  <button
                    type="button"
                    className="pev-botao pev-botao--texto"
                    onClick={fechar}
                    disabled={salvando || Boolean(enviando)}
                  >
                    Fechar
                  </button>
                </div>
                {etapa === 0 && !documento && !atualizacao && (
                  <EtapaInformacoes
                    formulario={formulario}
                    salvo={detalhes?.item}
                    mudar={mudar}
                    enviarCapa={cadastro.enviarCapa}
                    enviando={enviando === "capa"}
                  />
                )}
                {etapa === 0 && (
                  <EtapaModalidade
                    formulario={formulario}
                    mudar={mudar}
                    detalhes={detalhes}
                    salvo={idEditando !== null}
                    documento={documento}
                    setDocumento={conteudo.definirDocumento}
                    salvarDocumento={conteudo.salvarDocumento}
                    enviarDocumento={conteudo.enviarDocumento}
                    removerDocumento={conteudo.removerDocumento}
                    atualizacao={atualizacao}
                    setAtualizacao={conteudo.definirAtualizacao}
                    salvarAtualizacao={conteudo.salvarAtualizacao}
                    removerAtualizacao={conteudo.removerAtualizacao}
                    salvando={salvando}
                    enviandoDocumento={enviando === "documento"}
                  />
                )}
                {etapa === 1 && (
                  <EtapaParticipantes
                    textoTurmas={turmas.textoTurmas}
                    mudarTextoTurmas={turmas.setTextoTurmas}
                    participantes={participantes}
                    novoParticipante={turmas.novoParticipante}
                    setNovoParticipante={turmas.setNovoParticipante}
                    adicionar={turmas.adicionarParticipante}
                    adicionarLote={turmas.adicionarLote}
                    renomear={turmas.renomearParticipante}
                    remover={turmas.removerParticipante}
                    salvando={salvando}
                  />
                )}
                {etapa === 1 && (
                  <EtapaFormato
                    formulario={formulario}
                    mudar={mudar}
                    participantes={participantes}
                    gerar={gerarChave}
                    podeGerar={true}
                    salvando={salvando}
                    temChave={Boolean(detalhes?.fases.length)}
                  />
                )}
                {etapa === 2 && (
                  <EtapaFormato
                    formulario={formulario}
                    mudar={mudar}
                    participantes={participantes}
                    gerar={gerarChave}
                    podeGerar={true}
                    salvando={salvando || Boolean(fase || partida || resultado)}
                    temChave={Boolean(detalhes?.fases.length)}
                    mostrarFormatos={false}
                  />
                )}
                {etapa === 2 && (
                  <EtapaChave
                    detalhes={detalhes}
                    participantes={participantes}
                    fase={fase}
                    setFase={chave.definirFase}
                    salvarFase={chave.salvarFase}
                    partida={partida}
                    setPartida={chave.definirPartida}
                    salvarPartida={chave.salvarPartida}
                    abrirResultado={jogo.abrirResultado}
                    trocar={chave.trocarTurmas}
                    salvando={salvando}
                    erro={erro}
                    sucesso={sucesso}
                  />
                )}
                {etapa === 3 && (
                  <EtapaRevisao
                    formulario={formulario}
                    participantes={participantes}
                    detalhes={detalhes}
                  />
                )}
                {etapa === 3 && (
                  <EtapaPublicacao
                    formulario={formulario}
                    mudar={mudar}
                    participantes={participantes}
                    detalhes={detalhes}
                    salvar={() => void salvarEVoltar(true)}
                    salvarRascunho={() => void salvarEVoltar(false)}
                    campeaoSelecionado={cadastro.campeaoSelecionado}
                    setCampeaoSelecionado={cadastro.setCampeaoSelecionado}
                    definirCampeao={cadastro.definirCampeao}
                    salvando={salvando}
                  />
                )}
                {!resultado && !documento && !atualizacao && !fase && !partida && (
                  <div className="pev-navegacao-etapas">
                    <button
                      type="button"
                      className="pev-botao"
                      onClick={() => (etapa === 0 ? fechar() : irEtapa(etapa - 1))}
                      disabled={salvando || Boolean(enviando)}
                    >
                      {etapa === 0 ? "Cancelar" : "Voltar"}
                    </button>
                    <div>
                      <button
                        type="button"
                        className="pev-botao"
                        onClick={() => void salvarEVoltar(Boolean(detalhes?.item.publicado))}
                        disabled={salvando}
                      >
                        {salvando
                          ? "Salvando…"
                          : detalhes?.item.publicado
                            ? "Salvar alterações"
                            : "Salvar rascunho"}
                      </button>
                      {etapa < nomesEtapas.length - 1 && (
                        <button
                          type="button"
                          className="pev-botao pev-botao--primario"
                          onClick={() => void continuarEtapa()}
                          disabled={salvando}
                        >
                          Continuar
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      ) : (
        <ListaInterclasses
          lista={lista}
          salvando={salvando}
          editar={editar}
          remover={cadastro.removerEdicao}
        />
      )}
      {resultado &&
        partidaResultado &&
        (atualizandoJogos ? (
          <FormularioResultadoRapido
            jogo={partidaResultado}
            exigePlacar={placarObrigatorio(formulario?.modalidade ?? "")}
            resultado={resultado}
            setResultado={jogo.mudarResultado}
            salvar={jogo.registrarResultado}
            fechar={jogo.fecharResultado}
            salvando={salvando}
            erro={erro}
            carregarAtual={jogo.conflito ? () => void jogo.carregarJogoAtual() : undefined}
          />
        ) : (
          <FormularioResultado
            jogo={partidaResultado}
            fases={detalhes?.fases ?? []}
            partidas={detalhes?.partidas ?? []}
            participantes={participantes}
            resultado={resultado}
            setResultado={jogo.mudarResultado}
            salvar={jogo.registrarResultado}
            fechar={jogo.fecharResultado}
            salvando={salvando}
            erro={erro}
            carregarAtual={jogo.conflito ? () => void jogo.carregarJogoAtual() : undefined}
          />
        ))}
    </section>
  );
}
