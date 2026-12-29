// ativa os recursos do navegador
"use client";

// mantém neste painel apenas o cadastro dos espaços físicos do colégio
import { FormEvent, useCallback, useEffect, useState } from "react";
import CheckboxComAjuda, { descricaoCheckbox } from "./CheckboxComAjuda";
import {
  alasMapa,
  nomesTurnos,
  type CategoriaMapa,
  type DadosMapa,
  type LocalMapa,
} from "../mapa/tipos";
import { confirmarSaida, useAvisoMudancas, type AoMudarEstadoSujo } from "./painel-eventos-comum";
import { confirmarNoPainel, confirmarPublicacao } from "./confirmacao-painel";
import { useResultadoPublicacao } from "./ResultadoPublicacao";
import { dataDoPortal } from "../conteudo/periodos";
import { rotuloDiasDeAula } from "../mapa/dias-de-aula";
import AvisoErro, { AvisoLista, useErro } from "./AvisoErro";
import { requisitar, textoDoErro } from "../lib/requisicao";
import { reduzirImagem } from "../lib/reduzir-imagem";
import { conflitosDaSala } from "../mapa/conflitos";
import { camposLocal } from "../mapa/campos-texto";
type ValorFormulario = string | number | boolean | null;
type FormularioMapa = Record<string, ValorFormulario>;
const dadosVazios: DadosMapa = { categorias: [], locais: [], turmas: [], ensalamentos: [] };
const alas = alasMapa.map((ala) => ({ valor: ala, nome: ala }));
// reúne as salas e os campos de localização usados no portal
export default function PainelMapaColegio({
  aoMudarEstadoSujo,
  podeVincularTurma,
}: {
  aoMudarEstadoSujo?: AoMudarEstadoSujo;
  podeVincularTurma: boolean;
}) {
  const [dados, setDados] = useState<DadosMapa>(dadosVazios);
  const [formulario, setFormulario] = useState<FormularioMapa | null>(null);
  const [idEditando, setIdEditando] = useState<number | null>(null);
  const [busca, setBusca] = useState("");
  const [filtroTipo, setFiltroTipo] = useState("");
  const [filtroEstado, setFiltroEstado] = useState("");
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [mudou, setMudou] = useState(false);
  const [erro, setErro] = useErro();
  const [erroLista, setErroLista] = useState("");
  const [sucesso, setSucesso] = useState("");
  const mostrarResultado = useResultadoPublicacao();
  const [vincularTurma, setVincularTurma] = useState(false);
  const [turmaId, setTurmaId] = useState("");
  useAvisoMudancas(mudou, aoMudarEstadoSujo);
  // consulta também as salas que ainda não estão públicas
  const carregar = useCallback(async () => {
    try {
      setDados(await buscarDadosMapa());
      setErroLista("");
    } catch (falha) {
      setErroLista(textoDoErro(falha, "Não foi possível carregar as salas."));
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
  const categoriasLocal = dados.categorias
    .filter((categoria) => categoria.grupo === "local")
    .sort(compararOrdemNome);
  const registros = dados.locais
    .filter(
      (local) =>
        (!busca ||
          normalizar(
            `${local.nome} ${local.numero} ${local.nomeAlternativo} ${local.ala}`,
          ).includes(normalizar(busca))) &&
        (!filtroTipo || local.tipo === filtroTipo) &&
        (!filtroEstado ||
          (filtroEstado === "publicado"
            ? local.publicado && local.ativo
            : !local.publicado || !local.ativo)),
    )
    .sort(compararOrdemNome);
  // prepara os campos para cadastrar uma nova sala
  function novoRegistro() {
    setFormulario({
      nome: "",
      numero: "",
      nomeAlternativo: "",
      tipo:
        categoriasLocal.find((item) => item.slug === "sala_aula")?.slug ||
        categoriasLocal[0]?.slug ||
        "outro",
      ala: "",
      andar: "",
      bloco: "",
      setor: "",
      corredor: "",
      referencia: "",
      descricao: "",
      instrucoes: "",
      observacoes: "",
      acessibilidade: "",
      horario: "",
      imagemUrl: "",
      ordem: 0,
      ativo: true,
      publicado: true,
    });
    setIdEditando(null);
    setMudou(false);
    setErro("");
    setSucesso("");
    setVincularTurma(false);
    setTurmaId("");
  }
  // acompanha as mudanças para avisar antes de fechar sem salvar
  function editarRegistro(local: LocalMapa) {
    setFormulario({ ...local });
    setIdEditando(local.id);
    setMudou(false);
    setErro("");
    setSucesso("");
    setVincularTurma(false);
    setTurmaId("");
  }
  function mudar(chave: string, valor: ValorFormulario) {
    setFormulario((atual) => (atual ? { ...atual, [chave]: valor } : atual));
    setMudou(true);
    setSucesso("");
  }
  async function fecharFormulario() {
    if (salvando || !(await confirmarSaida(mudou))) return;
    setFormulario(null);
    setMudou(false);
  }
  // salva apenas os dados físicos da sala neste painel
  async function salvar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (!formulario || salvando) return;
    const turma = dados.turmas.find((item) => item.id === Number(turmaId));
    const outrosLocais = vincularTurma
      ? dados.ensalamentos.filter(
          (item) =>
            item.turmaAtividadeId === turma?.id &&
            item.ativo &&
            item.localId &&
            item.localId !== idEditando,
        )
      : [];
    if (
      outrosLocais.length &&
      !(await confirmarNoPainel(
        "Transferir a turma para esta sala?",
        `A turma “${turma?.nome}” já possui uma sala vinculada. Ao salvar, ela será transferida para esta sala no turno ${nomesTurnos[turma!.turno]}. A ocupação anterior ficará no histórico.`,
        "Transferir turma",
        "Continuar editando",
      ))
    )
      return;
    const vaiPublicar = formulario.ativo && formulario.publicado;
    if (
      vaiPublicar &&
      !(await confirmarPublicacao(String(formulario.nome), {
        removivel: true,
        detalhe: "Para excluir a sala, ela precisa estar sem vínculos.",
      }))
    )
      return;
    setSalvando(true);
    setErro("");
    setSucesso("");
    try {
      // revisa conflitos antes de salvar a sala e a ocupação juntas
      let substituicoes: number[] = [];
      while (true) {
        try {
          await requisitar("/api/mapa", {
            method: idEditando ? "PUT" : "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              entidade: "locais",
              id: idEditando,
              dados: {
                ...formulario,
                ...(vincularTurma
                  ? { turmaId: Number(turmaId), substituirOcupacoes: substituicoes }
                  : {}),
              },
            }),
          });
          break;
        } catch (falha) {
          const ocupacoes = conflitosDaSala(falha);
          if (!ocupacoes) throw falha;
          if (
            !(await confirmarNoPainel(
              "Substituir a ocupação desta sala?",
              `Os dias e horários coincidem com ${ocupacoes.map((item) => item.nome).join(", ")}. A ocupação anterior ficará no histórico.`,
              "Substituir ocupação",
              "Continuar editando",
            ))
          )
            return;
          substituicoes = ocupacoes.map((item) => item.id);
        }
      }
      setFormulario(null);
      setMudou(false);
      if (vaiPublicar) mostrarResultado(String(formulario.nome));
      else setSucesso("Sala salva fora do público.");
      await carregar();
    } catch (falha) {
      setErro(textoDoErro(falha, "Não foi possível salvar a sala."));
    } finally {
      setSalvando(false);
    }
  }
  // oferece somente turmas que já podem aparecer no portal
  const hoje = dataDoPortal();
  const turmasDisponiveis = dados.turmas.filter(
    (item) =>
      item.ativo &&
      item.publicado &&
      (!item.inicioValidade || item.inicioValidade <= hoje) &&
      (!item.fimValidade || item.fimValidade >= hoje) &&
      dados.categorias.some(
        (categoria) =>
          categoria.grupo === "atividade" && categoria.slug === item.tipo && categoria.ativo,
      ),
  );
  // confirma a exclusão e impede remover uma sala ainda vinculada
  async function excluir(local: LocalMapa) {
    if (
      !(await confirmarNoPainel(
        "Excluir sala?",
        `Excluir “${local.nome}”? Salas com vínculos de turmas precisam ser desvinculadas antes.`,
        "Excluir sala",
        "Cancelar",
      ))
    )
      return;
    setErro("");
    setSalvando(true);
    try {
      await requisitar(`/api/mapa?entidade=locais&id=${local.id}`, { method: "DELETE" });
      setSucesso("Sala excluída.");
      await carregar();
    } catch (falha) {
      setErro(textoDoErro(falha, "Não foi possível excluir a sala."));
    } finally {
      setSalvando(false);
    }
  }
  // envia a imagem antes de associar seu endereço ao cadastro
  async function enviarImagem(arquivo?: File) {
    if (!arquivo) return;
    setSalvando(true);
    setErro("");
    try {
      const corpo = new FormData();
      corpo.append("arquivo", await reduzirImagem(arquivo));
      const resultado = await requisitar<{ url: string }>("/api/arquivos", {
        method: "POST",
        body: corpo,
        precisa: "url",
      });
      mudar("imagemUrl", resultado.url);
    } catch (falha) {
      setErro(textoDoErro(falha, "Não foi possível enviar a imagem."));
    } finally {
      setSalvando(false);
    }
  }
  // sem os tipos de local o cadastro ficaria incompleto
  const semDados = Boolean(erroLista) && !dados.categorias.length;
  return (
    <section className="painel-mapa">
      <header className="topo-painel">
        <div>
          <span className="rotulo-secao">GUIA DO COLÉGIO</span>
          <h1>Mapa e ensalamento</h1>
          <p>
            Cadastre e publique salas e locais do colégio. Para criar turmas e definir a ocupação
            por turno, use o menu Turmas.
          </p>
        </div>
        {!formulario && (
          <button
            type="button"
            disabled={carregando || salvando || semDados}
            onClick={novoRegistro}
          >
            + Cadastrar sala
          </button>
        )}
      </header>
      <AvisoErro texto={erro} />
      {!formulario && (
        <AvisoLista
          texto={erroLista}
          ocupado={carregando}
          tentarNovamente={() => {
            setCarregando(true);
            void carregar();
          }}
        />
      )}
      {sucesso && (
        <p className="sucesso-painel" role="status">
          {sucesso}
        </p>
      )}
      {formulario ? (
        <form className="formulario-painel formulario-mapa-painel" onSubmit={salvar}>
          <div className="titulo-formulario-painel">
            <h2>{idEditando ? "Atualizar sala" : "Cadastrar sala"}</h2>
            <button type="button" onClick={fecharFormulario} disabled={salvando}>
              Fechar
            </button>
          </div>
          <div className="grade-campos-painel">
            <CamposLocal
              formulario={formulario}
              mudar={mudar}
              categorias={categoriasLocal}
              enviarImagem={enviarImagem}
            />
          </div>
          {/* vincula uma turma existente para quem também edita as turmas */}
          {podeVincularTurma && (
            <details className="salas-vinculo">
              <summary>Vincular turma (opcional)</summary>
              <label>
                <CheckboxComAjuda
                  checked={vincularTurma}
                  onChange={(evento) => {
                    setVincularTurma(evento.target.checked);
                    setMudou(true);
                  }}
                  explicacao="Marcado: vincula uma turma já publicada e confere os horários da sala. Desmarcado: salva a sala sem adicionar ou trocar vínculos de turma."
                  aria-label="Escolher uma turma existente"
                />
                Escolher uma turma existente
              </label>
              {vincularTurma && (
                <div className="grade-campos-painel">
                  <label>
                    <span>Turma publicada</span>
                    <select
                      required
                      value={turmaId}
                      onChange={(evento) => {
                        setTurmaId(evento.target.value);
                        setMudou(true);
                      }}
                    >
                      <option value="">Selecione a turma</option>
                      {turmasDisponiveis.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.nome} · {nomesTurnos[item.turno]}
                          {item.turnoParcial
                            ? ` · ${rotuloDiasDeAula(item.diasSemana, true)} · ${item.horarioInicial}–${item.horarioFinal}`
                            : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              )}
              <p>
                O vínculo considera o turno, os dias de aula, o horário e a validade da turma. Se
                ela já tiver uma sala, você poderá confirmar a transferência. Para criar uma turma
                nova, use o menu Turmas.
              </p>
            </details>
          )}
          <div className="acoes-formulario-painel">
            <button type="button" onClick={fecharFormulario} disabled={salvando}>
              Cancelar
            </button>
            <button type="submit" disabled={salvando}>
              {salvando ? "Salvando..." : "Salvar sala"}
            </button>
          </div>
        </form>
      ) : (
        <>
          <div className="ferramentas-salas">
            <label>
              Buscar sala ou local
              <input
                type="search"
                value={busca}
                onChange={(evento) => setBusca(evento.target.value)}
                placeholder="Número, nome ou ala"
              />
            </label>
            <label>
              Tipo do local
              <select value={filtroTipo} onChange={(evento) => setFiltroTipo(evento.target.value)}>
                <option value="">Todos</option>
                {categoriasLocal.map((item) => (
                  <option key={item.id} value={item.slug}>
                    {item.nome}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Publicação
              <select
                value={filtroEstado}
                onChange={(evento) => setFiltroEstado(evento.target.value)}
              >
                <option value="">Todas</option>
                <option value="publicado">Publicadas</option>
                <option value="oculto">Fora do público</option>
              </select>
            </label>
          </div>
          {carregando && <p role="status">Carregando salas...</p>}
          <div className="lista-painel lista-mapa-painel" aria-busy={carregando}>
            {registros.map((local) => (
              <CartaoLocal
                local={local}
                dados={dados}
                editar={() => editarRegistro(local)}
                excluir={() => void excluir(local)}
                key={local.id}
              />
            ))}
          </div>
          {!carregando && !erroLista && !registros.length && <p>Nenhuma sala encontrada.</p>}
        </>
      )}
    </section>
  );
}

// mostra os campos de um local
function CamposLocal({
  formulario,
  mudar,
  categorias,
  enviarImagem,
}: {
  formulario: FormularioMapa;
  mudar: (chave: string, valor: ValorFormulario) => void;
  categorias: CategoriaMapa[];
  enviarImagem: (arquivo?: File) => void;
}) {
  return (
    <>
      {/* identificação e tipo do local */}
      <Campo chave="nome" rotulo="Nome" formulario={formulario} mudar={mudar} obrigatorio />
      <Campo chave="numero" rotulo="Número da sala" formulario={formulario} mudar={mudar} />
      <Campo
        chave="nomeAlternativo"
        rotulo="Nome alternativo ou apelido"
        formulario={formulario}
        mudar={mudar}
      />
      <CampoSelecao
        chave="tipo"
        rotulo="Tipo do local"
        formulario={formulario}
        mudar={mudar}
        opcoes={categorias.map((item) => ({ valor: item.slug, nome: item.nome }))}
        obrigatorio
      />
      {/* localização do espaço */}
      <CampoSelecao
        chave="ala"
        rotulo="Ala"
        formulario={formulario}
        mudar={mudar}
        opcoes={alas}
        obrigatorio={Boolean(formulario.publicado)}
      />
      <Campo chave="andar" rotulo="Andar" formulario={formulario} mudar={mudar} />
      <Campo chave="bloco" rotulo="Bloco" formulario={formulario} mudar={mudar} />
      <Campo chave="setor" rotulo="Setor" formulario={formulario} mudar={mudar} />
      <Campo chave="corredor" rotulo="Corredor" formulario={formulario} mudar={mudar} />
      {/* descrições do local */}
      <Campo
        chave="referencia"
        rotulo="Ponto de referência"
        formulario={formulario}
        mudar={mudar}
        largo
      />
      <Campo
        chave="descricao"
        rotulo="Descrição"
        formulario={formulario}
        mudar={mudar}
        largo
        textarea
      />
      <Campo
        chave="instrucoes"
        rotulo="Instruções de como chegar"
        formulario={formulario}
        mudar={mudar}
        largo
        textarea
      />
      <Campo
        chave="observacoes"
        rotulo="Observações deste local"
        formulario={formulario}
        mudar={mudar}
        largo
        textarea
      />
      <Campo
        chave="acessibilidade"
        rotulo="Informações de acessibilidade"
        formulario={formulario}
        mudar={mudar}
        largo
        textarea
      />
      <Campo
        chave="horario"
        rotulo="Horário ou funcionamento"
        formulario={formulario}
        mudar={mudar}
        largo
      />
      {/* imagem do local */}
      <Campo
        chave="imagemUrl"
        rotulo="Imagem ou mapa relacionado"
        formulario={formulario}
        mudar={mudar}
        tipo="url"
        largo
      />
      <label className="campo-largo campo-envio-mapa">
        <span>Enviar imagem</span>
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={(evento) => enviarImagem(evento.target.files?.[0])}
        />
        <small>A imagem só será associada depois que o registro for salvo.</small>
      </label>
      {/* ordem e publicação */}
      <Campo
        chave="ordem"
        rotulo="Ordem de exibição"
        formulario={formulario}
        mudar={mudar}
        tipo="number"
      />
      <CampoBooleano chave="ativo" rotulo="Local ativo" formulario={formulario} mudar={mudar} />
      <CampoBooleano
        chave="publicado"
        rotulo="Publicar no portal"
        formulario={formulario}
        mudar={mudar}
      />
    </>
  );
}

// mostra um campo de texto ou número
function Campo({
  chave,
  rotulo,
  formulario,
  mudar,
  tipo = "text",
  obrigatorio = false,
  largo = false,
  textarea = false,
  dica,
}: {
  chave: string;
  rotulo: string;
  formulario: FormularioMapa;
  mudar: (chave: string, valor: ValorFormulario) => void;
  tipo?: string;
  obrigatorio?: boolean;
  largo?: boolean;
  textarea?: boolean;
  dica?: string;
}) {
  // escolhe o tamanho e o valor do campo
  const classe = largo ? "campo-largo" : undefined;
  const valor = formulario[chave] ?? "";
  const limite = tipo === "number" ? undefined : camposLocal[chave as keyof typeof camposLocal]?.[1];
  return (
    <label className={classe}>
      <span>{rotulo}</span>
      {textarea ? (
        <textarea
          rows={4}
          maxLength={limite}
          value={String(valor)}
          onChange={(evento) => mudar(chave, evento.target.value)}
          required={obrigatorio}
        />
      ) : (
        <input
          type={tipo}
          maxLength={limite}
          value={String(valor)}
          step={tipo === "number" ? "1" : undefined}
          onChange={(evento) =>
            mudar(chave, tipo === "number" ? Number(evento.target.value) : evento.target.value)
          }
          required={obrigatorio}
        />
      )}
      {dica && <small>{dica}</small>}
    </label>
  );
}

// mostra um campo com opções
function CampoSelecao({
  chave,
  rotulo,
  formulario,
  mudar,
  opcoes,
  obrigatorio = false,
}: {
  chave: string;
  rotulo: string;
  formulario: FormularioMapa;
  mudar: (chave: string, valor: ValorFormulario) => void;
  opcoes: Array<{ valor: string; nome: string }>;
  obrigatorio?: boolean;
}) {
  return (
    <label>
      <span>{rotulo}</span>
      <select
        value={String(formulario[chave] ?? "")}
        onChange={(evento) => mudar(chave, evento.target.value)}
        required={obrigatorio}
      >
        <option value="">Selecione</option>
        {opcoes.map((opcao) => (
          <option value={opcao.valor} key={opcao.valor}>
            {opcao.nome}
          </option>
        ))}
      </select>
    </label>
  );
}

// mostra um campo de verdadeiro ou falso
function CampoBooleano({
  chave,
  rotulo,
  formulario,
  mudar,
}: {
  chave: string;
  rotulo: string;
  formulario: FormularioMapa;
  mudar: (chave: string, valor: ValorFormulario) => void;
}) {
  return (
    <label className="campo-publicado">
      <CheckboxComAjuda
        checked={Boolean(formulario[chave])}
        onChange={(evento) => mudar(chave, evento.target.checked)}
        explicacao={descricaoCheckbox(chave)}
        aria-label={rotulo}
      />
      <span>{rotulo}</span>
    </label>
  );
}

// mostra o resumo de um local
function CartaoLocal({
  local,
  dados,
  editar,
  excluir,
}: {
  local: LocalMapa;
  dados: DadosMapa;
  editar: () => void;
  excluir: () => void;
}) {
  // encontra os usos ativos do local
  const usos = dados.ensalamentos.filter((item) => item.localId === local.id && item.ativo);
  // verifica se faltam dados principais
  const incompleto = !local.andar || !local.ala || !local.descricao || !local.instrucoes;
  return (
    <article>
      <Estado publicado={local.publicado} ativo={local.ativo} />
      <div>
        <h2>
          {local.numero ? `Sala ${local.numero} · ` : ""}
          {local.nome}
        </h2>
        <p>
          {[local.ala, local.andar, nomeCategoria(local.tipo, dados.categorias)]
            .filter(Boolean)
            .join(" · ") || "Localização não informada"}
        </p>
        <div className="avisos-registro-mapa">
          {incompleto && <span>Informações incompletas</span>}
          {!usos.length && <span>Sem usos cadastrados</span>}
        </div>
        <small>Atualizado em {formatarData(local.atualizadoEm)}</small>
      </div>
      <Acoes editar={editar} excluir={excluir} />
    </article>
  );
}

// mostra o estado de publicação
function Estado({ publicado, ativo }: { publicado: boolean; ativo: boolean }) {
  return (
    <span className={publicado && ativo ? "estado-publicado" : "estado-rascunho"}>
      {!ativo ? "Inativo" : publicado ? "Publicado" : "Rascunho"}
    </span>
  );
}

// mostra os botões de edição e exclusão
function Acoes({ editar, excluir }: { editar: () => void; excluir: () => void }) {
  return (
    <div className="acoes-item-painel">
      <button type="button" onClick={editar}>
        Editar
      </button>
      <button type="button" onClick={excluir}>
        Excluir
      </button>
    </div>
  );
}

// encontra o nome de uma categoria
function nomeCategoria(slug: string, categorias: CategoriaMapa[]) {
  return categorias.find((item) => item.slug === slug)?.nome ?? slug ?? "Tipo não informado";
}

// simplifica um texto para comparação
function normalizar(valor?: string) {
  return String(valor ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[º°ª]/g, "")
    .replace(/[^a-z0-9]+/g, "");
}

// ordena pela posição e pelo nome
function compararOrdemNome<T extends { ordem: number; nome: string }>(a: T, b: T) {
  return a.ordem - b.ordem || a.nome.localeCompare(b.nome, "pt-BR", { numeric: true });
}

// transforma a data para leitura
function formatarData(data?: string) {
  if (!data) return "agora";
  // trata datas do banco como horário universal
  const momento = new Date(data.replace(" ", "T") + (data.includes("Z") ? "" : "Z"));
  return Number.isNaN(momento.getTime())
    ? data
    : momento.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

// busca todos os dados administrativos do mapa
async function buscarDadosMapa(): Promise<DadosMapa> {
  // consulta também os rascunhos
  const resultado = await requisitar<Partial<DadosMapa>>("/api/mapa?todos=1", {
    cache: "no-store",
  });
  return {
    categorias: resultado.categorias ?? [],
    locais: resultado.locais ?? [],
    turmas: resultado.turmas ?? [],
    ensalamentos: resultado.ensalamentos ?? [],
  };
}
