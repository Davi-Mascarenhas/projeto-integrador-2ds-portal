"use client";

// edita anos e modalidades sem reaproveitar feriados de outro calendário
import { useEffect, useState } from "react";
import { anoDoPortal } from "../conteudo/periodos";
import {
  calendarioVazio,
  datasEntre,
  diaDaSemana,
  formatarDia,
  validarCalendario,
  hojeNoParana,
} from "../servicos/calendario";
import {
  modalidades,
  tiposDia,
  type CalendarioEscolar,
  type DiaEscolar,
  type ModalidadeCalendario,
} from "../servicos/tipos";
import GradeMesEscolar, { LegendaCalendario } from "./GradeMesEscolar";
import CheckboxComAjuda from "./CheckboxComAjuda";
import { confirmarSaida, type AoMudarEstadoSujo } from "./painel-eventos-comum";
import { confirmarNoPainel, confirmarPublicacao } from "./confirmacao-painel";
import { useResultadoPublicacao } from "./ResultadoPublicacao";
import AvisoErro, { AvisoLista, useErro } from "./AvisoErro";
import { requisitar, textoDoErro } from "../lib/requisicao";

// as regras do calendário já explicam em português o que corrigir
function avisoDaRegra(regra: () => void) {
  try {
    regra();
    return "";
  } catch (falha) {
    return (falha as Error).message;
  }
}

export default function PainelCalendarioEscolar({
  aoMudarEstadoSujo,
  somenteConsulta = false,
  aoPublicar,
}: {
  aoMudarEstadoSujo: AoMudarEstadoSujo;
  somenteConsulta?: boolean;
  aoPublicar: () => void;
}) {
  const mostrarResultado = useResultadoPublicacao();
  const [salvos, setSalvos] = useState<CalendarioEscolar[]>([]);
  const [calendario, setCalendario] = useState<CalendarioEscolar | null>(null);
  const [ano, setAno] = useState(anoDoPortal());
  const [modalidade, setModalidade] = useState<ModalidadeCalendario>("anual");
  const [mes, setMes] = useState(hojeNoParana().slice(0, 7));
  const [selecionados, setSelecionados] = useState<string[]>([]);
  const [inicio, setInicio] = useState("");
  const [fim, setFim] = useState("");
  const [uteis, setUteis] = useState(true);
  const [tipo, setTipo] = useState<DiaEscolar["tipo"]>("letivo");
  const [descricao, setDescricao] = useState("");
  const [comAula, setComAula] = useState(true);
  const [sujo, setSujo] = useState(false);
  const [diaSujo, setDiaSujo] = useState(false);
  const [erro, setErro] = useErro();
  const [erroLista, setErroLista] = useState("");
  const [tentativa, setTentativa] = useState(0);
  const [aviso, setAviso] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [carregando, setCarregando] = useState(true);
  useEffect(() => {
    const controle = new AbortController();
    requisitar<{ itens: CalendarioEscolar[] }>("/api/calendario?todos=1", {
      cache: "no-store",
      signal: controle.signal,
    })
      .then((dados) => {
        setErroLista("");
        setSalvos(dados.itens);
        setCalendario(
          dados.itens.find((item) => item.ano === anoDoPortal() && item.modalidade === "anual") ||
            calendarioVazio(anoDoPortal(), "anual"),
        );
      })
      .catch((falha) => {
        if (!controle.signal.aborted)
          setErroLista(textoDoErro(falha, "Não foi possível carregar os calendários."));
      })
      .finally(() => {
        if (!controle.signal.aborted) setCarregando(false);
      });
    return () => controle.abort();
  }, [tentativa]);
  useEffect(() => {
    aoMudarEstadoSujo(sujo || diaSujo);
  }, [sujo, diaSujo, aoMudarEstadoSujo]);
  function mudar(dados: Partial<CalendarioEscolar>) {
    if (!calendario || somenteConsulta) return;
    setCalendario({ ...calendario, ...dados });
    setSujo(true);
    setAviso("");
  }
  async function abrir() {
    if (!Number.isInteger(ano) || ano < 1900 || ano > 2199) {
      setErro("Informe um ano entre 1900 e 2199.");
      return;
    }
    if (!(await confirmarSaida(sujo || diaSujo))) return;
    setCalendario(
      salvos.find((item) => item.ano === ano && item.modalidade === modalidade) ||
        calendarioVazio(ano, modalidade),
    );
    setMes(`${ano}-${hojeNoParana().slice(5, 7)}`);
    setSelecionados([]);
    setInicio("");
    setFim("");
    setSujo(false);
    setDiaSujo(false);
    setErro("");
    setAviso("");
  }
  function selecionar(data: string) {
    setSelecionados((atuais) =>
      atuais.includes(data) ? atuais.filter((item) => item !== data) : [...atuais, data],
    );
    const dia = calendario?.dias.find((item) => item.data === data);
    if (dia && !diaSujo) {
      setTipo(dia.tipo);
      setDescricao(dia.descricao);
      setComAula(dia.letivo);
    }
  }
  function selecionarIntervalo() {
    let datas: string[] = [];
    const aviso = avisoDaRegra(() => {
      datas = datasEntre(inicio, fim);
    });
    if (!aviso && datas.some((data) => data.slice(0, 4) !== String(calendario?.ano))) {
      setErro("Selecione datas do ano aberto.");
      return;
    }
    setErro(aviso);
    if (!aviso)
      setSelecionados(datas.filter((data) => !uteis || ![0, 6].includes(diaDaSemana(data))));
  }
  function aplicar() {
    if (!calendario || !selecionados.length) return;
    mudar({
      dias: calendario.dias.map((dia) =>
        selecionados.includes(dia.data)
          ? {
              ...dia,
              tipo,
              descricao: descricao.trim(),
              letivo: tipo === "letivo" || (tipo === "conselho" && comAula),
            }
          : dia,
      ),
    });
    setAviso(`${selecionados.length} dia(s) alterado(s). Salve o calendário para confirmar.`);
    setSelecionados([]);
    setDiaSujo(false);
  }
  async function salvar() {
    if (!calendario) return;
    const aviso = diaSujo
      ? "Aplique a marcação às datas selecionadas antes de salvar o calendário."
      : avisoDaRegra(() => validarCalendario(calendario));
    if (aviso) {
      setErro(aviso);
      return;
    }
    try {
      const nome = `Calendário ${calendario.modalidade} de ${calendario.ano}`;
      const dias = `${calendario.dias.filter((dia) => dia.letivo).length} dias letivos`;
      const confirmado = calendario.publicado
        ? await confirmarPublicacao(nome, { detalhe: `Os cálculos de faltas usarão ${dias}.` })
        : await confirmarNoPainel(
            "Salvar calendário escolar?",
            `${nome} · ${dias}. O calendário ficará apenas no painel.`,
            "Salvar calendário",
            "Revisar",
          );
      if (!confirmado) return;
      setSalvando(true);
      setErro("");
      const dados = await requisitar<{ item: CalendarioEscolar }>("/api/calendario", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ calendario }),
        precisa: "item",
      });
      setSalvos((atuais) => [
        ...atuais.filter(
          (item) => item.ano !== calendario.ano || item.modalidade !== calendario.modalidade,
        ),
        dados.item,
      ]);
      setCalendario(dados.item);
      setSujo(false);
      setAviso("Calendário salvo.");
      if (dados.item.publicado) {
        aoPublicar();
        mostrarResultado({
          titulo: "Calendário publicado",
          mensagem: `${nome}. A calculadora usará as datas salvas quando o calendário estiver habilitado no portal.`,
        });
      }
    } catch (falha) {
      setErro(textoDoErro(falha, "Não foi possível salvar."));
    } finally {
      setSalvando(false);
    }
  }
  const salvo = salvos.find(
    (item) => item.ano === calendario?.ano && item.modalidade === calendario?.modalidade,
  );

  // remove o rascunho salvo e reabre a grade vazia do mesmo ano
  async function excluirRascunho() {
    if (!salvo || salvo.jaPublicado || salvo.publicado || salvando) return;
    if (
      !(await confirmarNoPainel(
        "Excluir rascunho?",
        `Excluir o calendário ${salvo.modalidade} de ${salvo.ano} e suas alterações?`,
        "Excluir rascunho",
        "Cancelar",
      ))
    )
      return;
    setSalvando(true);
    setErro("");
    setAviso("");
    try {
      await requisitar(`/api/calendario?ano=${salvo.ano}&modalidade=${salvo.modalidade}`, {
        method: "DELETE",
      });
      setSalvos((atuais) =>
        atuais.filter((item) => item.ano !== salvo.ano || item.modalidade !== salvo.modalidade),
      );
      setCalendario(calendarioVazio(salvo.ano, salvo.modalidade));
      setSelecionados([]);
      setSujo(false);
      setDiaSujo(false);
      setAviso("Rascunho excluído.");
    } catch (falha) {
      setErro(textoDoErro(falha, "Não foi possível excluir o rascunho."));
    } finally {
      setSalvando(false);
    }
  }

  return (
    <section className="servicos-painel">
      <header className="topo-painel">
        <div>
          <h1 className="titulo-calendario-painel">Calendário escolar</h1>
          <p>
            Selecione um ano e a modalidade. Clique nos dias ou selecione um intervalo para aplicar
            uma marcação.
          </p>
        </div>
      </header>
      <div className="form-servico">
        <label>
          Ano
          <input
            type="number"
            min={1900}
            max={2199}
            value={ano}
            onChange={(evento) => setAno(Number(evento.target.value))}
          />
        </label>
        <label>
          Modalidade
          <select
            value={modalidade}
            onChange={(evento) => setModalidade(evento.target.value as ModalidadeCalendario)}
          >
            {modalidades.map((item) => (
              <option key={item.valor} value={item.valor}>
                {item.nome}
              </option>
            ))}
          </select>
        </label>
        <button
          className="botao-secundario"
          type="button"
          disabled={carregando || salvando || Boolean(erroLista)}
          onClick={() => void abrir()}
        >
          Abrir calendário
        </button>
      </div>
      <AvisoErro texto={erro} />
      <AvisoLista
        texto={erroLista}
        ocupado={carregando}
        tentarNovamente={() => {
          setCarregando(true);
          setTentativa((valor) => valor + 1);
        }}
      />
      {aviso && (
        <p role="status" className="resultado-faltas">
          {aviso}
        </p>
      )}
      {carregando ? (
        <p role="status">Carregando calendários…</p>
      ) : (
        calendario && (
          <>
            <div className="resumo-calendario-painel">
              <strong>
                {calendario.ano} · {calendario.modalidade === "anual" ? "Anual" : "Semestral"}
              </strong>
              <span>
                {calendario.dias.filter((dia) => dia.letivo).length} dias letivos ·{" "}
                {calendario.modalidade === "semestral" ? "2 semestres" : "3 trimestres"}
              </span>
            </div>
            <fieldset disabled={somenteConsulta || salvando} className="campos-calendario">
              <legend>Dados do calendário</legend>
              <div className="form-servico">
                <label>
                  Título
                  <input
                    value={calendario.titulo}
                    maxLength={150}
                    onChange={(evento) => mudar({ titulo: evento.target.value })}
                  />
                </label>
                {calendario.modalidade === "semestral" ? (
                  <label>
                    Início do 2º semestre
                    <input
                      type="date"
                      min={`${calendario.ano}-01-01`}
                      max={`${calendario.ano}-12-31`}
                      value={calendario.inicioSegundoSemestre}
                      onChange={(evento) => mudar({ inicioSegundoSemestre: evento.target.value })}
                    />
                  </label>
                ) : (
                  <>
                    <label>
                      Início do 2º trimestre
                      <input
                        type="date"
                        min={`${calendario.ano}-01-01`}
                        max={`${calendario.ano}-12-31`}
                        value={calendario.inicioSegundoTrimestre}
                        onChange={(evento) =>
                          mudar({ inicioSegundoTrimestre: evento.target.value })
                        }
                      />
                    </label>
                    <label>
                      Início do 3º trimestre
                      <input
                        type="date"
                        min={calendario.inicioSegundoTrimestre}
                        max={`${calendario.ano}-12-31`}
                        value={calendario.inicioTerceiroTrimestre}
                        onChange={(evento) =>
                          mudar({ inicioTerceiroTrimestre: evento.target.value })
                        }
                      />
                    </label>
                  </>
                )}
                <label>
                  Frequência mínima (%)
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={calendario.frequenciaMinima}
                    onChange={(evento) => mudar({ frequenciaMinima: Number(evento.target.value) })}
                  />
                </label>
              </div>
              <label className="campo-publicado">
                <CheckboxComAjuda
                  aria-label="Publicar calendário escolar"
                  explicacao="Marcado: disponibiliza os dias deste ano e modalidade no calendário e na calculadora. Desmarcado: mantém este calendário apenas no painel, sem apagar as datas."
                  checked={calendario.publicado}
                  onChange={(evento) => mudar({ publicado: evento.target.checked })}
                />
                Publicar calendário escolar
              </label>
            </fieldset>
            <div className="calendario-com-detalhes">
              <div>
                <GradeMesEscolar
                  anoLimite={calendario.ano}
                  mes={mes}
                  dias={calendario.dias}
                  selecionados={selecionados}
                  selecionar={selecionar}
                  mudarMes={(valor) => {
                    if (valor.startsWith(String(calendario.ano))) setMes(valor);
                  }}
                />
                <LegendaCalendario />
              </div>
              <div className="editor-dias">
                {somenteConsulta ? (
                  <>
                    <h3>Consulta dos dias</h3>
                    <p>Este acesso não permite mudanças.</p>
                    {selecionados.map((data) => {
                      const dia = calendario.dias.find((item) => item.data === data)!;
                      return (
                        <p key={data}>
                          {formatarDia(data)} · {tiposDia[dia.tipo]} ·{" "}
                          {dia.letivo ? "Com aulas" : "Sem aulas"} {dia.descricao}
                        </p>
                      );
                    })}
                  </>
                ) : (
                  <fieldset disabled={salvando}>
                    <legend>Selecionar e marcar dias</legend>
                    <div className="form-servico">
                      <label>
                        De
                        <input
                          type="date"
                          value={inicio}
                          onChange={(evento) => setInicio(evento.target.value)}
                        />
                      </label>
                      <label>
                        Até
                        <input
                          type="date"
                          value={fim}
                          onChange={(evento) => setFim(evento.target.value)}
                        />
                      </label>
                    </div>
                    <label className="campo-publicado">
                      <CheckboxComAjuda
                        checked={uteis}
                        onChange={(evento) => setUteis(evento.target.checked)}
                        aria-label="Selecionar apenas de segunda a sexta"
                        explicacao="Marcado: seleciona apenas de segunda a sexta no intervalo, incluindo feriados para que você possa revisá-los. Desmarcado: seleciona também sábados e domingos. A seleção sozinha não modifica as datas."
                      />
                      Apenas de segunda a sexta
                    </label>
                    <button
                      className="botao-cinza-pequeno"
                      type="button"
                      onClick={selecionarIntervalo}
                    >
                      Selecionar intervalo
                    </button>
                    <p>
                      {selecionados.length} dia(s) selecionado(s){" "}
                      <button
                        className="botao-cinza-pequeno"
                        type="button"
                        onClick={() => setSelecionados([])}
                      >
                        Limpar seleção
                      </button>
                    </p>
                    <label>
                      Marcação
                      <select
                        value={tipo}
                        onChange={(evento) => {
                          setTipo(evento.target.value as DiaEscolar["tipo"]);
                          setDiaSujo(true);
                        }}
                      >
                        {Object.entries(tiposDia).map(([valor, nome]) => (
                          <option value={valor} key={valor}>
                            {nome}
                          </option>
                        ))}
                      </select>
                    </label>
                    {tipo === "conselho" && (
                      <label className="campo-publicado">
                        <CheckboxComAjuda
                          checked={comAula}
                          onChange={(evento) => {
                            setComAula(evento.target.checked);
                            setDiaSujo(true);
                          }}
                          aria-label="Conselho com aulas"
                          explicacao="Marcado: o conselho acontece junto das aulas e o dia entra no cálculo de faltas. Desmarcado: o conselho ocorre sem aulas e o dia não entra no cálculo."
                        />
                        Também há aulas neste dia
                      </label>
                    )}
                    <label>
                      Descrição curta
                      <input
                        value={descricao}
                        maxLength={300}
                        onChange={(evento) => {
                          setDescricao(evento.target.value);
                          setDiaSujo(true);
                        }}
                        placeholder="Ex.: feriado municipal ou sábado letivo"
                      />
                    </label>
                    <button
                      className="botao-primario"
                      type="button"
                      disabled={!selecionados.length}
                      onClick={aplicar}
                    >
                      Aplicar às datas selecionadas
                    </button>
                  </fieldset>
                )}
              </div>
            </div>
            {!somenteConsulta && (
              <div className="acoes-formulario-painel">
                {salvo && !salvo.publicado && !salvo.jaPublicado && (
                  <button type="button" disabled={salvando} onClick={() => void excluirRascunho()}>
                    Excluir rascunho
                  </button>
                )}
                <button
                  type="button"
                  disabled={!(sujo || diaSujo) || salvando}
                  onClick={() => void abrir()}
                >
                  Cancelar alterações
                </button>
                <button
                  type="button"
                  disabled={!(sujo || diaSujo) || salvando}
                  onClick={() => void salvar()}
                >
                  {salvando ? "Salvando…" : "Salvar calendário"}
                </button>
              </div>
            )}
          </>
        )
      )}
    </section>
  );
}
