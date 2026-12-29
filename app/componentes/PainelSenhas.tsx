"use client";

// mantém a revisão e a senha de confirmação apenas enquanto a janela está aberta
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { cargosPainel, type CargoPainel } from "../lib/cargos";
import { useAvisoMudancas, confirmarSaida, type AoMudarEstadoSujo } from "./painel-eventos-comum";
import AprovacaoSenha from "./AprovacaoSenha";
import {
  ajudaLogin,
  ajudaSenha,
  padraoLogin,
  padraoSenha,
  cargosAprovadores,
  titularDaSenha,
  type PedidoSenha,
} from "../lib/regras-acesso";
import AvisoErro, { AvisoLista, useErro } from "./AvisoErro";
import { foiCancelada, requisitar, textoDoErro } from "../lib/requisicao";

type Acesso = {
  id: number;
  cargo: string;
  vaga: number;
  nome: string;
  login: string;
  loginAmbiente: number;
  provisoria: number;
  atualizadoEm: string;
};
type Historico = { autor: string; acao: string; cargo: string; criadoEm: string };
type ConsultaAcessos = { itens: Acesso[]; historico: Historico[]; acessoAtual: number };
type Operacao = {
  tipo: "POST" | "PUT" | "DELETE";
  cargo: CargoPainel;
  acesso?: Acesso;
  pedido?: PedidoSenha;
};
export default function PainelSenhas({
  aoMudarEstadoSujo,
  trocaGeral,
  abrirSenhas,
}: {
  trocaGeral: boolean;
  abrirSenhas: (secao: "troca" | "registro") => void;
  aoMudarEstadoSujo: AoMudarEstadoSujo;
}) {
  const navegador = useRouter();
  const [itens, setItens] = useState<Acesso[]>([]);
  const [historico, setHistorico] = useState<Historico[]>([]);
  const [acessoAtual, setAcessoAtual] = useState(0);
  const [busca, setBusca] = useState("");
  const [erro, setErro] = useErro();
  const [erroLista, setErroLista] = useState("");
  const [tentativa, setTentativa] = useState(0);
  const [carregado, setCarregado] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [operacao, setOperacao] = useState<Operacao | null>(null);
  const [etapa, setEtapa] = useState<"editar" | "revisar" | "resultado">("editar");
  const [nome, setNome] = useState("");
  const [login, setLogin] = useState("");
  const [senhaAtual, setSenhaAtual] = useState("");
  const [novaSenha, setNovaSenha] = useState("");
  const [repetirSenha, setRepetirSenha] = useState("");
  const [revisao, setRevisao] = useState(0);
  const [senhaGerada, setSenhaGerada] = useState("");
  const [sair, setSair] = useState(false);
  const [proprioAlterado, setProprioAlterado] = useState(false);
  const titulares = itens.filter((item) => titularDaSenha(item.cargo, item.vaga));
  const cadastrados = titulares.length === cargosAprovadores.length;
  const prontos = cadastrados && titulares.every((item) => !item.provisoria);
  const meuAcesso = itens.find((item) => item.id === acessoAtual);
  const cargoGeral = cargosPainel.find((cargo) => cargo.chave === "geral")!;
  const geral = operacao?.cargo.chave === "geral";
  const solicitar =
    operacao &&
    !operacao.pedido &&
    (geral ||
      Boolean(
        operacao.acesso &&
        titularDaSenha(operacao.cargo.chave, operacao.acesso.vaga) &&
        !operacao.acesso.provisoria,
      ));
  const trocarGeral = geral && operacao?.tipo === "PUT" && !solicitar;
  const janela = useRef<HTMLDialogElement>(null);
  const [mudou, setMudou] = useState(false);
  useAvisoMudancas(Boolean(mudou && operacao && etapa !== "resultado"), aoMudarEstadoSujo);
  async function carregar() {
    const dados = await requisitar<ConsultaAcessos>("/api/acessos", { cache: "no-store" });
    setItens(dados.itens);
    setHistorico(dados.historico);
    setAcessoAtual(dados.acessoAtual);
  }
  useEffect(() => {
    const controle = new AbortController();
    requisitar<ConsultaAcessos>("/api/acessos", { cache: "no-store", signal: controle.signal })
      .then((dados) => {
        setErroLista("");
        setCarregado(true);
        setItens(dados.itens);
        setHistorico(dados.historico);
        setAcessoAtual(dados.acessoAtual);
      })
      .catch((falha) => {
        if (!foiCancelada(falha))
          setErroLista(textoDoErro(falha, "Não foi possível consultar os acessos."));
      });
    return () => controle.abort();
  }, [tentativa]);
  useEffect(() => {
    if (operacao) janela.current?.showModal();
  }, [operacao]);
  function abrir(
    tipo: Operacao["tipo"],
    cargo: CargoPainel,
    acesso?: Acesso,
    pedido?: PedidoSenha,
  ) {
    setMudou(false);
    setErro("");
    setNome(pedido?.nome || acesso?.nome || "");
    setLogin(pedido?.login || acesso?.login || "");
    setSenhaAtual("");
    setNovaSenha("");
    setRepetirSenha("");
    setSenhaGerada("");
    setSair(false);
    setProprioAlterado(false);
    setEtapa("editar");
    setOperacao({ tipo, cargo, acesso, pedido });
  }
  function concluirPedido(pedido: PedidoSenha) {
    const cargo = cargosPainel.find((item) => item.chave === pedido.cargo);
    const acesso = itens.find((item) => item.id === pedido.alvoId);
    if (cargo && (pedido.metodo === "POST" || acesso)) abrir(pedido.metodo, cargo, acesso, pedido);
    else setErro("Atualize o painel antes de concluir a alteração.");
  }
  async function fechar() {
    if (ocupado) return;
    if (etapa !== "resultado" && !(await confirmarSaida(mudou))) return;
    setMudou(false);
    janela.current?.close();
    setOperacao(null);
    setSenhaAtual("");
    setNovaSenha("");
    setRepetirSenha("");
    setSenhaGerada("");
    // volta ao login se o acesso saiu ou confere a nova sessão no próprio painel
    if (sair) navegador.replace("/login");
    else if (proprioAlterado) navegador.refresh();
  }
  async function confirmar() {
    if (!operacao || ocupado) return;
    setOcupado(true);
    setErro("");
    try {
      const dados = await requisitar<{ senha?: string; sair?: boolean }>("/api/acessos", {
        method: operacao.tipo,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          id: operacao.acesso?.id,
          cargo: operacao.cargo.chave,
          nome,
          login,
          senhaAtual,
          solicitar: Boolean(solicitar),
          pedidoId: operacao.pedido?.id,
          novaSenha: solicitar ? undefined : novaSenha,
          repetirSenha: trocarGeral ? repetirSenha : undefined,
          confirmado: true,
        }),
      });
      setSenhaGerada(dados.senha || "");
      setSenhaAtual("");
      setNovaSenha("");
      setRepetirSenha("");
      setSair(Boolean(dados.sair));
      setRevisao((valor) => valor + 1);
      setProprioAlterado(
        !solicitar && operacao.tipo === "PUT" && operacao.acesso?.id === acessoAtual,
      );
      setEtapa("resultado");
      if (!dados.sair)
        await carregar().catch(() =>
          setErro("Operação salva. Atualize o painel para ver a lista."),
        );
    } catch (falha) {
      setErro(textoDoErro(falha, "Não foi possível alterar o acesso."));
      setEtapa("editar");
    } finally {
      setOcupado(false);
    }
  }
  return (
    <section className="painel-senhas">
      <header className="topo-painel">
        <div>
          <span className="rotulo-secao">ACESSO GERAL</span>
          <h1>{trocaGeral ? "Senha do administrador" : "Registro de senhas"}</h1>
          {trocaGeral ? (
            <p>
              O presidente, o vice-presidente e o primeiro-secretário precisam aprovar a troca. Você
              terá sete dias para reunir as aprovações e definir a nova senha.
            </p>
          ) : (
            <p>
              Até duas senhas por cargo e três para a administração geral. Cada alteração passa por
              revisão e confirmação da sua senha.
            </p>
          )}
        </div>
      </header>
      {!operacao && <AvisoErro texto={erro} />}
      <AvisoLista texto={erroLista} tentarNovamente={() => setTentativa((valor) => valor + 1)} />
      {trocaGeral ? (
        <AprovacaoSenha
          aoConcluir={concluirPedido}
          revisao={revisao}
          semPedido={
            meuAcesso && (
              <section className="pedido-senha">
                <span className="rotulo-secao">ACESSO GERAL · {meuAcesso.login}</span>
                <h2>Responsáveis pela aprovação</h2>
                <ul>
                  {cargosAprovadores.map((cargo) => {
                    const titular = titulares.find((item) => item.cargo === cargo);
                    return (
                      <li
                        key={cargo}
                        className={titular && !titular.provisoria ? "voto-aprovado" : ""}
                      >
                        <strong>{cargosPainel.find((item) => item.chave === cargo)?.nome}</strong>
                        <span>
                          {titular
                            ? titular.nome +
                              (titular.provisoria ? " · aguarda senha pessoal" : " · ativo")
                            : "Sem cadastro"}
                        </span>
                      </li>
                    );
                  })}
                </ul>
                <p>
                  {prontos
                    ? "Os três titulares estão ativos. Solicite a autorização para alterar sua senha."
                    : "Cadastre os titulares no Registro de senhas. Cada um deve definir sua senha pessoal no menu Senha do administrador. Só o primeiro acesso de cada cargo participa."}
                </p>
                <div className="acoes-pedido-senha">
                  <button
                    type="button"
                    className="botao-primario"
                    disabled={!prontos}
                    onClick={() => abrir("PUT", cargoGeral, meuAcesso)}
                  >
                    Solicitar troca de senha
                  </button>
                  <button
                    type="button"
                    className="botao-secundario"
                    onClick={() => abrirSenhas("registro")}
                  >
                    Ver registro de senhas
                  </button>
                  {!prontos && (
                    <button
                      type="button"
                      className="botao-secundario"
                      onClick={() => setTentativa((valor) => valor + 1)}
                    >
                      Atualizar
                    </button>
                  )}
                </div>
              </section>
            )
          }
        />
      ) : (
        <>
          <AprovacaoSenha aoAbrir={() => abrirSenhas("troca")} revisao={revisao} />
          {!carregado && !erroLista && <p role="status">Carregando registros…</p>}
          {carregado && (
            <>
              <label className="busca-cargos">
                Localizar cargo
                <input
                  type="search"
                  value={busca}
                  onChange={(evento) => setBusca(evento.target.value)}
                  placeholder="Ex.: esporte, tesoureiro ou secretário"
                />
              </label>
              <div className="grade-senhas">
                {cargosPainel
                  .filter((cargo) =>
                    `${cargo.nome} ${cargo.descricao}`
                      .toLocaleLowerCase("pt-BR")
                      .includes(busca.toLocaleLowerCase("pt-BR")),
                  )
                  .map((cargo) => {
                    const acessos = itens.filter((item) => item.cargo === cargo.chave);
                    const maximo = cargo.chave === "geral" ? 3 : 2;
                    return (
                      <article
                        key={cargo.chave}
                        className={cargo.chave === "geral" ? "cargo-geral" : ""}
                      >
                        <span className="rotulo-secao">
                          {cargo.artigo} · {acessos.length}/{maximo} senhas
                        </span>
                        <h2>{cargo.nome}</h2>
                        <p>{cargo.descricao}</p>
                        {cargo.chave === "geral" && (
                          <button
                            type="button"
                            className="pev-botao"
                            onClick={() => abrirSenhas("troca")}
                          >
                            Senha do administrador
                          </button>
                        )}
                        {cargosAprovadores.includes(cargo.chave) && (
                          <p>
                            O titular da primeira vaga define sua senha pessoal e participa da
                            aprovação da senha geral.
                          </p>
                        )}
                        {acessos.map((item) => (
                          <div className="senha-cadastrada" key={item.id}>
                            <strong>
                              {item.nome}
                              {item.id === acessoAtual ? " · seu acesso" : ""}
                            </strong>
                            <small>
                              Login: {item.login}
                              {item.loginAmbiente ? " · definido na configuração" : ""}
                            </small>
                            <small>
                              {titularDaSenha(item.cargo, item.vaga)
                                ? item.provisoria
                                  ? "Titular · aguarda senha pessoal"
                                  : "Titular · pode aprovar"
                                : `Senha ${item.vaga} · protegida, não pode ser consultada`}
                            </small>
                            <div>
                              {(item.cargo !== "geral" || item.id !== acessoAtual) && (
                                <button
                                  type="button"
                                  disabled={
                                    !prontos &&
                                    (item.cargo === "geral" ||
                                      (titularDaSenha(item.cargo, item.vaga) && !item.provisoria))
                                  }
                                  onClick={() => abrir("PUT", cargo, item)}
                                >
                                  {item.cargo === "geral"
                                    ? "Solicitar troca de senha"
                                    : item.provisoria
                                      ? "Reemitir senha provisória"
                                      : titularDaSenha(item.cargo, item.vaga)
                                        ? "Solicitar alteração do titular"
                                        : "Editar login e senha"}
                                </button>
                              )}
                              {!item.loginAmbiente && !titularDaSenha(item.cargo, item.vaga) && (
                                <button
                                  type="button"
                                  onClick={() => abrir("DELETE", cargo, item)}
                                  disabled={
                                    cargo.chave === "geral" && (!prontos || acessos.length === 1)
                                  }
                                >
                                  {cargo.chave === "geral"
                                    ? "Solicitar revogação"
                                    : "Revogar acesso"}
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                        <button
                          type="button"
                          className="pev-botao"
                          disabled={
                            acessos.length >= maximo || (cargo.chave === "geral" && !prontos)
                          }
                          onClick={() => abrir("POST", cargo)}
                        >
                          {cargo.chave === "geral" ? "Solicitar novo acesso geral" : "Criar senha"}
                        </button>
                      </article>
                    );
                  })}
              </div>
              <details className="historico-senhas">
                <summary>Últimas alterações de acesso</summary>
                {historico.length ? (
                  <ul>
                    {historico.map((item, indice) => (
                      <li key={indice}>
                        {item.autor} {item.acao} ·{" "}
                        {cargosPainel.find((cargo) => cargo.chave === item.cargo)?.nome} ·{" "}
                        {item.criadoEm}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>Nenhuma alteração registrada ainda.</p>
                )}
              </details>
            </>
          )}
        </>
      )}
      {operacao && (
        <dialog
          ref={janela}
          className="dialogo-anonimato dialogo-senhas"
          aria-labelledby="titulo-revisao-senha"
          onCancel={(evento) => {
            evento.preventDefault();
            fechar();
          }}
        >
          <h2 id="titulo-revisao-senha">
            {etapa === "resultado"
              ? solicitar
                ? "Solicitação enviada"
                : "Acesso atualizado"
              : solicitar
                ? etapa === "revisar"
                  ? "Revisar solicitação"
                  : "Solicitar autorização"
                : etapa === "revisar"
                  ? "Revisar alteração de acesso"
                  : operacao.tipo === "DELETE"
                    ? "Revogar acesso"
                    : operacao.tipo === "PUT"
                      ? "Trocar senha"
                      : "Criar senha"}
          </h2>
          <AvisoErro texto={erro} />
          {etapa === "editar" ? (
            <form
              onChangeCapture={() => setMudou(true)}
              onSubmit={(evento) => {
                evento.preventDefault();
                if (trocarGeral && repetirSenha !== novaSenha) {
                  setErro("As duas senhas não coincidem.");
                  return;
                }
                setErro("");
                setEtapa("revisar");
              }}
            >
              <p>
                <strong>{operacao.cargo.nome}</strong>
              </p>
              {solicitar ? (
                <p>
                  O pedido ficará disponível por sete dias. Você só poderá concluir a alteração
                  depois das três aprovações.
                </p>
              ) : (
                <p>{operacao.cargo.descricao}</p>
              )}
              {operacao.tipo !== "DELETE" && (
                <>
                  <label>
                    Identificação de quem vai usar
                    <input
                      readOnly={Boolean(operacao.pedido || trocaGeral)}
                      value={nome}
                      maxLength={100}
                      required
                      autoComplete="off"
                      onChange={(evento) => setNome(evento.target.value)}
                      placeholder="Ex.: nome do integrante"
                    />
                  </label>
                  <label>
                    Login
                    <input
                      value={login}
                      maxLength={60}
                      required
                      autoComplete="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      pattern={padraoLogin}
                      title={ajudaLogin}
                      readOnly={Boolean(
                        operacao.acesso?.loginAmbiente || operacao.pedido || trocaGeral,
                      )}
                      onChange={(evento) => setLogin(evento.target.value)}
                    />
                  </label>
                  <small>
                    {operacao.acesso?.loginAmbiente
                      ? "Este login é definido por ADMIN_LOGIN no arquivo de configuração do servidor."
                      : ajudaLogin}
                  </small>
                  {!solicitar && (
                    <>
                      <label>
                        {trocarGeral ? "Nova senha geral" : "Nova senha (opcional)"}
                        <input
                          type="password"
                          required={trocarGeral}
                          value={novaSenha}
                          minLength={12}
                          maxLength={200}
                          pattern={padraoSenha}
                          title={ajudaSenha}
                          autoComplete="new-password"
                          onChange={(evento) => setNovaSenha(evento.target.value)}
                        />
                      </label>
                      <small>
                        {ajudaSenha}{" "}
                        {!trocarGeral &&
                          "Deixe vazia para gerar uma senha automaticamente. Ela será mostrada uma única vez."}
                      </small>
                      {trocarGeral && (
                        <label>
                          Repita a nova senha geral
                          <input
                            type="password"
                            required
                            autoComplete="new-password"
                            value={repetirSenha}
                            maxLength={200}
                            onChange={(evento) => setRepetirSenha(evento.target.value)}
                          />
                        </label>
                      )}
                    </>
                  )}
                </>
              )}
              {operacao.tipo === "DELETE" && (
                <p>
                  O acesso de {operacao.acesso?.nome} será revogado e suas sessões serão encerradas.
                </p>
              )}
              <label>
                Confirme sua senha do acesso geral
                <input
                  type="password"
                  value={senhaAtual}
                  required
                  maxLength={200}
                  autoComplete="current-password"
                  onChange={(evento) => setSenhaAtual(evento.target.value)}
                />
              </label>
              <div className="acoes-dialogo-anonimato">
                <button type="button" className="botao-secundario" onClick={fechar}>
                  Cancelar
                </button>
                <button type="submit" className="botao-primario">
                  {solicitar ? "Revisar solicitação" : "Revisar alteração"}
                </button>
              </div>
            </form>
          ) : etapa === "revisar" ? (
            <>
              <p>
                {solicitar ? "Pedir autorização para " : "Confirmar que deseja "}
                {operacao.tipo === "DELETE"
                  ? "revogar o acesso de"
                  : operacao.tipo === "PUT"
                    ? "trocar a senha de"
                    : "criar acesso para"}{" "}
                <strong>{nome || operacao.acesso?.nome}</strong> no cargo{" "}
                <strong>{operacao.cargo.nome}</strong>?
              </p>
              {operacao.tipo !== "DELETE" && (
                <p>
                  Login: <strong>{login}</strong>
                </p>
              )}
              <p>
                {solicitar
                  ? "A senha atual continuará válida até a conclusão do pedido."
                  : operacao.tipo === "PUT"
                    ? "A senha anterior deixará de funcionar e as outras sessões deste acesso serão encerradas."
                    : operacao.tipo === "DELETE"
                      ? "Esta senha deixará de funcionar imediatamente."
                      : "A senha liberará apenas as áreas descritas para este cargo."}
              </p>
              <div className="acoes-dialogo-anonimato">
                <button
                  type="button"
                  className="botao-secundario"
                  disabled={ocupado}
                  onClick={() => setEtapa("editar")}
                >
                  Voltar à edição
                </button>
                <button
                  type="button"
                  className="botao-primario"
                  disabled={ocupado}
                  onClick={() => void confirmar()}
                >
                  {ocupado
                    ? "Aguarde..."
                    : solicitar
                      ? "Enviar solicitação"
                      : "Confirmar alteração"}
                </button>
              </div>
            </>
          ) : (
            <>
              <p>
                {solicitar
                  ? "Os três titulares receberão um aviso ao abrir o painel. Acompanhe as respostas em Senha do administrador."
                  : trocarGeral
                    ? "Senha geral alterada. As outras sessões deste acesso foram encerradas."
                    : senhaGerada
                      ? "Guarde e entregue esta senha à pessoa responsável. Ela não ficará disponível para consulta novamente."
                      : "A senha foi revogada e as sessões desse acesso foram encerradas."}
              </p>
              {senhaGerada && (
                <>
                  <p>
                    Login: <strong>{login}</strong>
                  </p>
                  <output className="senha-gerada" aria-label="Senha criada">
                    {senhaGerada}
                  </output>
                </>
              )}
              <div className="acoes-dialogo-anonimato">
                <button type="button" className="botao-primario" onClick={fechar}>
                  {senhaGerada ? "Guardei a senha, concluir" : "Concluir"}
                </button>
              </div>
            </>
          )}
        </dialog>
      )}
    </section>
  );
}
