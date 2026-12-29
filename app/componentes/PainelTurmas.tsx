// ativa os recursos do navegador
"use client";

// reúne as turmas e suas salas sem duplicar os cadastros do mapa
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import CheckboxComAjuda, { descricaoCheckbox } from "./CheckboxComAjuda";
import type { DadosMapa, TurmaAtividadeMapa } from "../mapa/tipos";
import { nomesTurnos } from "../mapa/tipos";
import { diasDeAula, rotuloDiasDeAula, type DiaDeAula } from "../mapa/dias-de-aula";
import {
  CabecalhoPainel,
  Campo,
  MensagensPainel,
  confirmarSaida,
  useAvisoMudancas,
  type AoMudarEstadoSujo,
} from "./painel-eventos-comum";
import { confirmarNoPainel, confirmarPublicacao } from "./confirmacao-painel";
import { useResultadoPublicacao } from "./ResultadoPublicacao";
import { anoDoPortal } from "../conteudo/periodos";
import ArquivoAnual from "./ArquivoAnual";
import HistoricoTurmaPainel from "./HistoricoTurmaPainel";
import { depoisDoAviso, useErro } from "./AvisoErro";
import { requisitar, textoDoErro } from "../lib/requisicao";
import { conflitosDaSala } from "../mapa/conflitos";
import { camposTurma } from "../mapa/campos-texto";

type RespostaTurma = { item?: TurmaAtividadeMapa };
const turmaVazia = {
  ano: anoDoPortal(),
  nome: "",
  nivelEnsino: "medio",
  serie: "",
  turma: "",
  turno: "manha",
  turnoParcial: false,
  horarioInicial: "",
  horarioFinal: "",
  diasSemana: [] as DiaDeAula[],
  tipo: "aula_regular",
  curso: "",
  inicioValidade: "",
  fimValidade: "",
  ativo: true,
  publicado: true,
};

// organiza a busca e a edição das turmas do colégio
export default function PainelTurmas({
  aoMudarEstadoSujo,
  cargo = "",
}: {
  aoMudarEstadoSujo?: AoMudarEstadoSujo;
  cargo?: string;
}) {
  const [dados, setDados] = useState<DadosMapa>({
    categorias: [],
    locais: [],
    turmas: [],
    ensalamentos: [],
  });
  const [turma, setTurma] = useState<(typeof turmaVazia & { id?: number }) | null>(null);
  const [vincularSala, setVincularSala] = useState(false);
  const [salaId, setSalaId] = useState("");
  const [arquivoAberto, setArquivoAberto] = useState(false);
  const [busca, setBusca] = useState("");
  const [visao, setVisao] = useState("ativas");
  const [erro, setErro] = useErro();
  const [erroLista, setErroLista] = useState("");
  const [sucesso, setSucesso] = useState("");
  const mostrarResultado = useResultadoPublicacao();
  const [salvando, setSalvando] = useState(false);
  const [carregando, setCarregando] = useState(true);
  const [mudou, setMudou] = useState(false);
  const [conflitos, setConflitos] = useState<Array<{ id: number; nome: string }> | null>(null);
  const dialogo = useRef<HTMLDialogElement>(null);
  const primeiroDia = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (conflitos) dialogo.current?.showModal();
    else dialogo.current?.close();
  }, [conflitos]);
  useAvisoMudancas(mudou, aoMudarEstadoSujo);
  // carrega os cadastros internos junto com as salas disponíveis
  const carregar = useCallback(async () => {
    try {
      setDados(await requisitar<DadosMapa>("/api/mapa?todos=1"));
      setErroLista("");
    } catch (falha) {
      setErroLista(textoDoErro(falha, "Não foi possível carregar as turmas."));
    } finally {
      setCarregando(false);
    }
  }, []);
  useEffect(() => {
    const inicio = setTimeout(() => {
      void carregar();
    }, 0);
    return () => clearTimeout(inicio);
  }, [carregar]);
  function tentarNovamente() {
    setCarregando(true);
    void carregar();
  }
  // pede confirmação antes de descartar alterações do formulário
  async function fechar() {
    if (salvando || !(await confirmarSaida(mudou))) return false;
    setTurma(null);
    setMudou(false);
    setErro("");
    return true;
  }
  // abre o cadastro com os dados da turma e seu vínculo atual
  async function editarTurma(item?: TurmaAtividadeMapa) {
    if (!(await fechar())) return;
    setTurma(item ? { ...item } : { ...turmaVazia, ano: anoDoPortal() });
    const vinculo = dados.ensalamentos.find(
      (registro) => registro.turmaAtividadeId === item?.id && registro.ativo && registro.localId,
    );
    setVincularSala(Boolean(vinculo));
    setSalaId(vinculo?.localId ? String(vinculo.localId) : "");
    setSucesso("");
  }
  // publica a turma e seu vínculo na mesma operação do servidor
  async function salvar(substituirOcupacoes: number[] = []) {
    if (salvando || !turma) return;
    if (turma.turnoParcial && !turma.diasSemana.length) {
      setErro("Selecione pelo menos um dia da semana para o turno parcial.");
      depoisDoAviso(() => primeiroDia.current?.focus());
      return;
    }
    const vaiPublicar = turma.ativo && turma.publicado && turma.ano === anoDoPortal();
    if (vaiPublicar && !substituirOcupacoes.length && !(await confirmarPublicacao(turma.nome)))
      return;
    setSalvando(true);
    setErro("");
    setSucesso("");
    try {
      // mantém os vínculos existentes quando a sala não foi trocada
      const vinculoAtual = dados.ensalamentos.find(
        (registro) => registro.turmaAtividadeId === turma.id && registro.ativo && registro.localId,
      );
      const escolhaSala = !vincularSala
        ? { desvincularSala: true }
        : vinculoAtual?.localId === Number(salaId)
          ? {}
          : { salaId: Number(salaId) };
      const resultado = await requisitar<RespostaTurma>("/api/mapa", {
        method: turma.id ? "PUT" : "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          entidade: "turmas",
          id: turma.id,
          dados: {
            ...turma,
            publicado: turma.ativo && turma.publicado,
            ...escolhaSala,
            substituirOcupacoes,
          },
        }),
      });
      setTurma(null);
      setMudou(false);
      if (resultado.item?.ativo && resultado.item.publicado) mostrarResultado(turma.nome);
      else setSucesso("Turma salva fora do público.");
      await carregar();
    } catch (falha) {
      const ocupacoes = conflitosDaSala(falha);
      if (ocupacoes) setConflitos(ocupacoes);
      else setErro(textoDoErro(falha, "Não foi possível salvar a turma."));
    } finally {
      setSalvando(false);
    }
  }
  // revisa cada mudança da lista usando uma janela do site
  async function alterarEstado(
    item: TurmaAtividadeMapa,
    acao: "publicar" | "arquivar" | "restaurar" | "excluir",
  ) {
    if (salvando) return;
    const perguntas = {
      arquivar: `Arquivar a turma “${item.nome}”? Ela sairá do público e sua ocupação de sala será liberada.`,
      restaurar: `Restaurar a turma “${item.nome}” fora do público? Confira sua sala antes de publicar novamente.`,
      excluir: `Excluir definitivamente o rascunho da turma “${item.nome}”? Os vínculos de sala serão removidos. Os representantes e os registros de campeonatos e reuniões serão preservados.`,
    };
    const confirmado =
      acao === "publicar"
        ? await confirmarPublicacao(item.nome)
        : await confirmarNoPainel(
            "Confirmar alteração da turma",
            perguntas[acao],
            "Confirmar",
            "Cancelar",
          );
    if (!confirmado) return;
    setSalvando(true);
    setErro("");
    setSucesso("");
    try {
      const resultado = await requisitar<RespostaTurma>(
        acao === "excluir" ? `/api/mapa?entidade=turmas&id=${item.id}` : "/api/mapa",
        {
          method: acao === "excluir" ? "DELETE" : "PUT",
          headers: { "content-type": "application/json" },
          ...(acao === "excluir"
            ? {}
            : {
                body: JSON.stringify({
                  entidade: "turmas",
                  id: item.id,
                  dados: { ...item, ativo: acao !== "arquivar", publicado: acao === "publicar" },
                }),
              }),
        },
      );
      setSucesso(
        acao === "excluir"
          ? "Turma excluída. Os registros históricos foram preservados."
          : acao === "restaurar"
            ? "Turma restaurada fora do público. Confira a sala e publique quando estiver pronta."
            : "Turma atualizada.",
      );
      if (acao === "publicar" && resultado.item?.publicado) mostrarResultado(item.nome);
      await carregar();
    } catch (falha) {
      const ocupacoes = conflitosDaSala(falha);
      if (!ocupacoes) {
        setErro(textoDoErro(falha, "Não foi possível alterar a turma."));
        return;
      }
      const vinculo = dados.ensalamentos.find(
        (registro) => registro.turmaAtividadeId === item.id && registro.ativo && registro.localId,
      );
      setTurma({ ...item, ativo: true, publicado: true });
      setVincularSala(Boolean(vinculo));
      setSalaId(String(vinculo?.localId || ""));
      setMudou(true);
      setConflitos(ocupacoes);
    } finally {
      setSalvando(false);
    }
  }
  // retira ou devolve uma turma antiga na consulta por ano
  async function mudarConsulta({ id }: { id: string | number }, visivel: boolean) {
    await requisitar("/api/mapa", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ acao: "consulta_publica", id, visivel }),
    });
    await carregar();
  }
  // aplica os filtros sem esconder os registros arquivados da administração
  const salasDisponiveis = dados.locais.filter(
    (item) =>
      item.ativo &&
      item.publicado &&
      dados.categorias.some(
        (categoria) =>
          categoria.grupo === "local" && categoria.slug === item.tipo && categoria.ativo,
      ),
  );
  const termo = busca
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR")
    .trim();
  const turmas = dados.turmas.filter(
    (item) =>
      (item.ano === anoDoPortal() || visao === "arquivadas") &&
      (visao === "todas" ||
        (visao === "arquivadas"
          ? !item.ativo || (item.jaPublicado && !item.publicado)
          : visao === "ocultas"
            ? item.ativo && !item.publicado
            : item.ativo)) &&
      `${item.nome} ${item.curso} ${item.serie} ${nomesTurnos[item.turno]}`
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLocaleLowerCase("pt-BR")
        .includes(termo),
  );
  const semDados = Boolean(erroLista) && !dados.turmas.length;
  return (
    <section className="pev-painel painel-turmas">
      <CabecalhoPainel
        rotulo="COMUNIDADE ESCOLAR"
        titulo="Turmas"
        descricao="Cadastre turmas, defina o turno e vincule cada uma a uma sala publicada no mapa."
        acao={turma || semDados ? undefined : () => void editarTurma()}
        nomeAcao="+ Cadastrar turma"
      />
      <MensagensPainel
        erro={erro}
        sucesso={sucesso}
        erroLista={turma ? "" : erroLista}
        tentarNovamente={tentarNovamente}
        carregando={carregando}
      />
      {arquivoAberto && (
        <ArquivoAnual
          titulo="Turmas arquivadas"
          itens={dados.turmas
            .filter(
              (item) =>
                !item.ativo || item.ano !== anoDoPortal() || (item.jaPublicado && !item.publicado),
            )
            .map((item) => ({
              id: item.id,
              ano: item.ano,
              titulo: item.nome,
              descricao: [item.serie, nomesTurnos[item.turno], item.curso]
                .filter(Boolean)
                .join(" · "),
              observacao: item.observacoes,
              publico:
                cargo === "geral" && item.ano < anoDoPortal() && item.jaPublicado
                  ? item.visivelNoHistorico
                  : undefined,
            }))}
          alternarConsulta={mudarConsulta}
          avisoRetirada="A sala e os representantes daquele ano ligados a esta turma também deixam de aparecer."
          detalhar={(item) => <HistoricoTurmaPainel id={item.id} />}
          fechar={() => setArquivoAberto(false)}
          erro={erroLista}
          tentarNovamente={tentarNovamente}
        />
      )}
      {/* mostra a ocupação existente antes de trocar uma turma de sala */}
      <dialog
        ref={dialogo}
        className="dialogo-anonimato"
        aria-labelledby="titulo-substituir-sala"
        onCancel={(evento) => {
          evento.preventDefault();
          setConflitos(null);
        }}
      >
        <h2 id="titulo-substituir-sala">Substituir a ocupação desta sala?</h2>
        <p>Os dias e horários coincidem com {conflitos?.map((item) => item.nome).join(", ")}.</p>
        <p>As ocupações anteriores serão desativadas e permanecerão no histórico.</p>
        <div className="acoes-dialogo-anonimato">
          <button className="botao-secundario" type="button" onClick={() => setConflitos(null)}>
            Cancelar substituição
          </button>
          <button
            className="botao-primario"
            type="button"
            onClick={() => {
              const ids = conflitos?.map((item) => item.id) || [];
              setConflitos(null);
              void salvar(ids);
            }}
          >
            Sim, substituir ocupação
          </button>
        </div>
      </dialog>
      {!turma ? (
        <>
          <div className="ferramentas-turmas">
            <label>
              <span>Buscar turma</span>
              <input
                type="search"
                value={busca}
                onChange={(evento) => setBusca(evento.target.value)}
                placeholder="Nome, série, curso ou turno"
              />
            </label>
            <label>
              <span>Exibir</span>
              <select value={visao} onChange={(evento) => setVisao(evento.target.value)}>
                <option value="ativas">Ativas</option>
                <option value="ocultas">Fora do público</option>
                <option value="arquivadas">Arquivadas</option>
                <option value="todas">Todas</option>
              </select>
            </label>
            <button
              className="pev-botao botao-arquivo-turmas"
              type="button"
              onClick={() => setArquivoAberto(true)}
            >
              Ver turmas arquivadas ›
            </button>
          </div>
          {carregando ? (
            <p role="status">Carregando turmas...</p>
          ) : (
            !semDados && (
              <p className="ajuda-busca">
                {turmas.length} {turmas.length === 1 ? "turma encontrada" : "turmas encontradas"}
              </p>
            )
          )}
          <div className="pev-lista">
            {turmas.map((item) => {
              const vinculos = dados.ensalamentos.filter(
                (registro) =>
                  registro.turmaAtividadeId === item.id && registro.ativo && registro.localId,
              );
              return (
                <article className="cartao-turma" key={item.id}>
                  <div>
                    <span
                      className={
                        item.ativo && item.publicado ? "estado-publicado" : "estado-rascunho"
                      }
                    >
                      {!item.ativo || (item.jaPublicado && !item.publicado)
                        ? "Arquivada"
                        : item.publicado
                          ? "Publicada"
                          : "Rascunho"}
                    </span>
                    <h2>{item.nome}</h2>
                    <p>
                      {nomesTurnos[item.turno]} · {item.serie || "Série não informada"}
                      {item.curso ? ` · ${item.curso}` : ""} · {item.ano}
                    </p>
                    {item.turnoParcial && (
                      <p>
                        {rotuloDiasDeAula(item.diasSemana, true)} · {item.horarioInicial}–
                        {item.horarioFinal}
                      </p>
                    )}
                    <small>
                      {vinculos.length
                        ? vinculos
                            .map(
                              (vinculo) =>
                                dados.locais.find((local) => local.id === vinculo.localId)?.nome ||
                                "Sala cadastrada",
                            )
                            .join(", ")
                        : "Sem sala vinculada"}
                    </small>
                  </div>
                  <div className="acoes-turma">
                    <button
                      className="pev-botao"
                      type="button"
                      disabled={salvando}
                      onClick={() => void editarTurma(item)}
                    >
                      Editar
                    </button>
                    {item.ativo ? (
                      <>
                        {!item.publicado && (
                          <button
                            className="pev-botao"
                            type="button"
                            disabled={salvando}
                            onClick={() => void alterarEstado(item, "publicar")}
                          >
                            {item.jaPublicado ? "Republicar" : "Publicar"}
                          </button>
                        )}
                        <button
                          className="pev-botao"
                          type="button"
                          disabled={salvando}
                          onClick={() => void alterarEstado(item, "arquivar")}
                        >
                          Arquivar
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          className="pev-botao"
                          type="button"
                          onClick={() => void alterarEstado(item, "restaurar")}
                          disabled={salvando || item.ano !== anoDoPortal()}
                        >
                          Restaurar
                        </button>
                      </>
                    )}
                    {item.ativo && !item.jaPublicado && !item.publicado && (
                      <button
                        className="pev-botao pev-botao--perigoso"
                        type="button"
                        disabled={salvando}
                        onClick={() => void alterarEstado(item, "excluir")}
                      >
                        Excluir rascunho
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
          {!carregando && !erroLista && !turmas.length && (
            <p>Nenhuma turma encontrada. Altere os filtros ou cadastre uma turma.</p>
          )}
        </>
      ) : (
        <form
          className="pev-formulario"
          onSubmit={(evento: FormEvent<HTMLFormElement>) => {
            evento.preventDefault();
            void salvar();
          }}
        >
          <div className="pev-formulario__topo">
            <h2>Cadastro da turma</h2>
            <button className="pev-botao" type="button" onClick={fechar} disabled={salvando}>
              Fechar
            </button>
          </div>
          <div className="pev-grade-campos">
            <>
              {/* usa nome nível tipo e turno para identificar a turma */}
              <Campo rotulo="Nome da turma">
                <input
                  required
                  value={turma.nome}
                  maxLength={camposTurma.nome[1]}
                  onChange={(e) => {
                    setTurma({ ...turma, nome: e.target.value });
                    setMudou(true);
                  }}
                  placeholder="Ex.: 2DS"
                />
              </Campo>
              <Campo rotulo="Nível de ensino">
                <select
                  value={turma.nivelEnsino}
                  onChange={(e) => {
                    setTurma({ ...turma, nivelEnsino: e.target.value });
                    setMudou(true);
                  }}
                >
                  <option value="medio">Ensino Médio</option>
                  <option value="fundamental">Ensino Fundamental</option>
                  <option value="outro">Outro</option>
                </select>
              </Campo>
              <Campo rotulo="Ano ou série">
                <input
                  value={turma.serie}
                  maxLength={camposTurma.serie[1]}
                  onChange={(e) => {
                    setTurma({ ...turma, serie: e.target.value });
                    setMudou(true);
                  }}
                  placeholder="Ex.: 2ª série"
                />
              </Campo>
              <Campo rotulo="Tipo">
                <select
                  value={turma.tipo}
                  onChange={(e) => {
                    setTurma({ ...turma, tipo: e.target.value });
                    setMudou(true);
                  }}
                >
                  {dados.categorias
                    .filter((item) => item.grupo === "atividade" && item.ativo)
                    .map((item) => (
                      <option key={item.id} value={item.slug}>
                        {item.nome}
                      </option>
                    ))}
                </select>
              </Campo>
              <Campo rotulo="Turno">
                <select
                  required
                  value={turma.turno}
                  onChange={(e) => {
                    setTurma({ ...turma, turno: e.target.value });
                    setMudou(true);
                  }}
                >
                  {Object.entries(nomesTurnos).map(([valor, nome]) => (
                    <option key={valor} value={valor}>
                      {nome}
                    </option>
                  ))}
                </select>
              </Campo>
              <Campo rotulo="Curso (opcional)">
                <input
                  value={turma.curso}
                  maxLength={camposTurma.curso[1]}
                  onChange={(e) => {
                    setTurma({ ...turma, curso: e.target.value });
                    setMudou(true);
                  }}
                />
              </Campo>
              <Campo
                rotulo="Ano escolar"
                dica="Turmas de outros anos ficam arquivadas e não ocupam salas nem recebem novos representantes."
              >
                <select
                  value={turma.ano}
                  onChange={async (evento) => {
                    const ano = Number(evento.target.value);
                    if (ano === turma.ano) return;
                    if (
                      !(await confirmarNoPainel(
                        "Alterar o ano da turma?",
                        `Você está alterando a turma para ${ano}. ${ano !== anoDoPortal() ? "Como esse não é o ano atual, ela ficará arquivada e seus representantes serão encerrados." : "Confira os dados antes de publicar esta turma no ano atual."}`,
                        "Alterar ano",
                        "Cancelar",
                      ))
                    )
                      return;
                    setTurma({
                      ...turma,
                      ano,
                      ...(ano !== anoDoPortal() ? { ativo: false, publicado: false } : {}),
                    });
                    setMudou(true);
                  }}
                >
                  {Array.from({ length: 300 }, (_, indice) => 2199 - indice).map((ano) => (
                    <option key={ano}>{ano}</option>
                  ))}
                </select>
              </Campo>
            </>
          </div>
          {/* a atribuição de sala é opcional mas exige uma sala publicada quando usada */}
          {
            <details open={vincularSala || undefined} className="salas-vinculo">
              <summary>Vincular a uma sala (opcional)</summary>
              <label>
                <CheckboxComAjuda
                  checked={vincularSala}
                  onChange={(e) => {
                    setVincularSala(e.target.checked);
                    setMudou(true);
                  }}
                  explicacao="Marcado: vincula esta turma a uma sala publicada no turno e período escolhidos. Desmarcado: remove o vínculo atual ao salvar, preservando seu histórico."
                  aria-label={"Escolher uma sala para esta turma"}
                />
                Escolher uma sala para esta turma
              </label>
              {vincularSala && (
                <Campo
                  rotulo={`Sala publicada · turno ${nomesTurnos[turma.turno as keyof typeof nomesTurnos]}`}
                >
                  <select
                    required
                    value={salaId}
                    onChange={(e) => {
                      setSalaId(e.target.value);
                      setMudou(true);
                    }}
                  >
                    <option value="">Selecione a sala</option>
                    {salasDisponiveis.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.nome || item.numero}
                      </option>
                    ))}
                  </select>
                </Campo>
              )}
              <p>
                A ocupação usa o turno e o ano escolar da turma. Alterar esses campos também confere
                conflitos. Ao desmarcar a escolha, o vínculo atual será retirado quando você salvar.
              </p>
            </details>
          }
          <div className="pev-opcoes">
            {(["ativo", "publicado"] as const).map((campo) => (
              <label key={campo}>
                <CheckboxComAjuda
                  disabled={turma.ano !== anoDoPortal()}
                  checked={turma[campo]}
                  onChange={(evento) => {
                    setTurma({ ...turma, [campo]: evento.target.checked });
                    setMudou(true);
                  }}
                  explicacao={descricaoCheckbox(campo)}
                  aria-label={campo === "ativo" ? "Turma ativa" : "Publicar turma"}
                />
                {campo === "ativo" ? "Turma ativa" : "Publicar turma"}
              </label>
            ))}
            <label>
              <CheckboxComAjuda
                checked={turma.turnoParcial}
                onChange={(evento) => {
                  setTurma({ ...turma, turnoParcial: evento.target.checked });
                  setMudou(true);
                }}
                explicacao="Marcado: você escolhe os dias e horários das aulas. A turma pode dividir a sala com outras turmas parciais quando os dias ou os horários não coincidem. Desmarcado: a turma usa a sala durante todo o turno."
                aria-label="Turno parcial ou extracurricular"
              />
              Turno parcial / extracurricular
            </label>
          </div>
          {/* limita a ocupação da sala aos dias e horários escolhidos */}
          {turma.turnoParcial && (
            <fieldset className="pev-bloco campos-turno-parcial">
              <legend>Dias e horários das aulas</legend>
              <div
                className="dias-aula-turma"
                role="group"
                aria-label="Dias da semana"
                aria-describedby="dica-dias-aula"
              >
                {diasDeAula.map((dia, indice) => {
                  const selecionado = turma.diasSemana.includes(dia.chave);
                  return (
                    <button
                      key={dia.chave}
                      ref={indice === 0 ? primeiroDia : undefined}
                      className="pev-botao"
                      type="button"
                      aria-label={dia.nome}
                      aria-pressed={selecionado}
                      onClick={() => {
                        const diasSemana = selecionado
                          ? turma.diasSemana.filter((chave) => chave !== dia.chave)
                          : [...turma.diasSemana, dia.chave];
                        setTurma({ ...turma, diasSemana });
                        setErro("");
                        setMudou(true);
                      }}
                    >
                      {dia.curto}
                    </button>
                  );
                })}
              </div>
              <p id="dica-dias-aula">Selecione pelo menos um dia da semana.</p>
              <div className="pev-grade-campos">
                <Campo rotulo="Das">
                  <input
                    type="time"
                    required
                    value={turma.horarioInicial}
                    onChange={(evento) => {
                      setTurma({ ...turma, horarioInicial: evento.target.value });
                      setMudou(true);
                    }}
                  />
                </Campo>
                <Campo rotulo="Até">
                  <input
                    type="time"
                    required
                    value={turma.horarioFinal}
                    onChange={(evento) => {
                      setTurma({ ...turma, horarioFinal: evento.target.value });
                      setMudou(true);
                    }}
                  />
                </Campo>
              </div>
            </fieldset>
          )}
          <div className="pev-acoes-formulario">
            <button className="pev-botao" type="button" onClick={fechar} disabled={salvando}>
              Cancelar
            </button>
            <button className="pev-botao pev-botao--primario" type="submit" disabled={salvando}>
              {salvando ? "Salvando…" : "Salvar turma"}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
