"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { obterCargo } from "../lib/cargos";
import { ajudaSenha, padraoSenha, type PedidoSenha } from "../lib/regras-acesso";
import { corpoJson } from "./painel-eventos-comum";
import "./aprovacao-senha.css";
import AvisoErro, { AvisoLista, useErro } from "./AvisoErro";
import { requisitar, textoDoErro } from "../lib/requisicao";

type Acao = "aprovar" | "recusar" | "cancelar" | "ativar";
const titulos = {
  aprovar: "Aprovar solicitação",
  recusar: "Recusar solicitação",
  cancelar: "Cancelar solicitação",
  ativar: "Definir senha pessoal",
};

// descreve a mesma operação na notificação e na janela de confirmação
function descricao(pedido: PedidoSenha) {
  if (pedido.metodo === "PUT" && pedido.cargo === "geral" && pedido.autor === pedido.nome)
    return `${pedido.autor} solicitou a troca da própria senha de acesso geral (${pedido.login}).`;
  const cargo = obterCargo(pedido.cargo)?.nome;
  const acao =
    pedido.metodo === "DELETE"
      ? "revogar o acesso de"
      : pedido.metodo === "POST"
        ? "criar um acesso para"
        : "trocar a senha de";
  return `${pedido.autor} solicitou ${acao} ${pedido.nome} (${pedido.login}) · ${cargo}.`;
}

// cada resposta usa o pedido que a pessoa abriu mesmo se chegar outro durante a revisão
function ConfirmarDecisao({
  acao,
  pedido,
  aoFechar,
}: {
  acao: Acao;
  pedido?: PedidoSenha;
  aoFechar: (mensagem?: string) => void;
}) {
  const janela = useRef<HTMLDialogElement>(null);
  const [erro, setErro] = useErro();
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => {
    janela.current?.showModal();
  }, []);

  async function confirmar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (ocupado) return;
    const formulario = new FormData(evento.currentTarget);
    setOcupado(true);
    setErro("");
    try {
      await requisitar("/api/senha-geral", {
        method: "POST",
        ...corpoJson({
          ...Object.fromEntries(formulario),
          acao,
          pedidoId: pedido?.id,
          confirmado: true,
        }),
      });
      if (acao === "ativar") {
        // sai por um formulário como o botão do painel
        const saida = document.createElement("form");
        saida.method = "post";
        saida.action = "/api/logout";
        document.body.append(saida);
        saida.submit();
        return;
      }
      aoFechar(
        acao === "aprovar"
          ? "Sua aprovação foi registrada."
          : acao === "recusar"
            ? "Você recusou o pedido. A senha continua igual."
            : "Solicitação cancelada. Nenhum acesso foi alterado.",
      );
    } catch (falha) {
      setErro(textoDoErro(falha, "Tente novamente."));
      setOcupado(false);
    }
  }

  return (
    <dialog
      ref={janela}
      className="dialogo-anonimato dialogo-senhas"
      aria-labelledby="titulo-decisao"
      onCancel={(evento) => {
        evento.preventDefault();
        if (!ocupado) aoFechar();
      }}
    >
      <h2 id="titulo-decisao">{titulos[acao]}</h2>
      {pedido && <p>{descricao(pedido)}</p>}
      <p>
        {acao === "ativar"
          ? "Escolha uma senha que só você conheça. Depois, entre novamente com ela."
          : acao === "aprovar"
            ? "A alteração só será liberada com as três aprovações. Sua decisão é definitiva para este pedido."
            : "O pedido será encerrado. Para tentar novamente, a administração precisará fazer outra solicitação."}
      </p>
      <form onSubmit={confirmar}>
        <label>
          {acao === "ativar" ? "Senha provisória" : "Confirme sua senha"}
          <input
            type="password"
            name="senhaAtual"
            autoComplete="current-password"
            required
            maxLength={200}
          />
        </label>
        {acao === "ativar" && (
          <>
            <label>
              Nova senha pessoal
              <input
                type="password"
                autoComplete="new-password"
                name="novaSenha"
                required
                minLength={12}
                maxLength={200}
                pattern={padraoSenha}
                title={ajudaSenha}
              />
            </label>
            <small>{ajudaSenha}</small>
            <label>
              Repita a nova senha
              <input
                type="password"
                autoComplete="new-password"
                name="repetirSenha"
                required
                minLength={12}
                maxLength={200}
              />
            </label>
          </>
        )}
        <AvisoErro texto={erro} />
        <div className="acoes-dialogo-anonimato">
          <button
            className="botao-secundario"
            type="button"
            disabled={ocupado}
            onClick={() => aoFechar()}
          >
            Voltar
          </button>
          <button className="botao-primario" type="submit" disabled={ocupado}>
            {ocupado ? "Aguarde..." : titulos[acao]}
          </button>
        </div>
      </form>
    </dialog>
  );
}

// os titulares só veem a própria decisão e o andamento do pedido
export function PainelDoTitular({ provisoria }: { provisoria: boolean }) {
  const [ativar, setAtivar] = useState(false);
  return (
    <section>
      <header className="topo-painel">
        <div>
          <span className="rotulo-secao">SEGURANÇA</span>
          <h1>Senha do administrador</h1>
          <p>
            A troca exige o aceite do presidente, do vice-presidente e do primeiro-secretário. Cada
            um confirma o pedido com sua própria senha.
          </p>
        </div>
      </header>
      {provisoria ? (
        <section className="pedido-senha">
          <h2>Ative sua participação</h2>
          <p>
            Substitua a senha provisória por uma senha pessoal para que só você possa confirmar sua
            decisão.
          </p>
          <button type="button" className="botao-primario" onClick={() => setAtivar(true)}>
            Definir senha pessoal
          </button>
          {ativar && <ConfirmarDecisao acao="ativar" aoFechar={() => setAtivar(false)} />}
        </section>
      ) : (
        <AprovacaoSenha
          semPedido={
            <p className="pedido-senha">
              Não há solicitações em aberto. Você receberá um aviso aqui no painel quando houver um
              novo pedido.
            </p>
          }
        />
      )}
    </section>
  );
}

// atualiza o aviso ao entrar, ao voltar à aba e enquanto o painel está aberto
export default function AprovacaoSenha({
  aoConcluir,
  aoAbrir,
  revisao = 0,
  provisoria = false,
  semPedido,
}: {
  aoConcluir?: (pedido: PedidoSenha) => void;
  aoAbrir?: () => void;
  revisao?: number;
  provisoria?: boolean;
  semPedido?: ReactNode;
}) {
  const [pedido, setPedido] = useState<PedidoSenha | null>();
  const [decisao, setDecisao] = useState<{ acao: Acao; pedido: PedidoSenha } | null>(null);
  const [aviso, setAviso] = useState("");
  const [anterior, setAnterior] = useState("");
  const [erro, setErro] = useState("");
  const [leitura, setLeitura] = useState(0);
  useEffect(() => {
    if (provisoria) return;
    let controle: AbortController | undefined;
    async function atualizar(silenciosa: boolean) {
      if (document.hidden) return;
      controle?.abort();
      const solicitacao = new AbortController();
      controle = solicitacao;
      try {
        const dados = await requisitar<{ pedido: PedidoSenha | null; anterior: string }>(
          "/api/senha-geral",
          {
            cache: "no-store",
            signal: solicitacao.signal,
            silenciosa,
          },
        );
        if (!solicitacao.signal.aborted) {
          setPedido(dados.pedido);
          setAnterior(dados.anterior);
          if (dados.pedido && !dados.pedido.votos.some((voto) => voto.meu && voto.aprovado))
            setAviso("");
          setErro("");
        }
      } catch {
        if (!solicitacao.signal.aborted) setErro("Não foi possível atualizar as aprovações.");
      }
    }
    // só a primeira leitura pode avisar que a sessão terminou
    const repetir = () => void atualizar(true);
    void atualizar(false);
    const intervalo = window.setInterval(repetir, 45000);
    document.addEventListener("visibilitychange", repetir);
    window.addEventListener("focus", repetir);
    return () => {
      controle?.abort();
      window.clearInterval(intervalo);
      document.removeEventListener("visibilitychange", repetir);
      window.removeEventListener("focus", repetir);
    };
  }, [revisao, leitura, provisoria]);

  if (provisoria)
    return (
      <div className="pedido-senha">
        <strong>Ative sua participação na troca da senha do administrador</strong>
        <p>Escolha sua senha pessoal para poder responder às solicitações.</p>
        <button type="button" className="botao-primario" onClick={aoAbrir}>
          Ver detalhes
        </button>
      </div>
    );
  const aprovacoes = pedido?.votos.filter((voto) => voto.aprovado).length ?? 0;
  const meuVoto = pedido?.votos.find((voto) => voto.meu);
  return (
    <>
      <AvisoLista texto={erro} tentarNovamente={() => setLeitura((valor) => valor + 1)} />
      {aviso && (
        <p role="status" className="aviso-decisao">
          {aviso}
        </p>
      )}
      {pedido === null && anterior && aoConcluir && !erro && <p role="status">{anterior}</p>}
      {pedido === null && !erro && semPedido}
      {pedido && (
        <section className="pedido-senha" aria-label="Solicitação de acesso" aria-live="polite">
          <span className="rotulo-secao">SEGURANÇA DO PAINEL</span>
          <h2>
            {aprovacoes === 3
              ? "Alteração autorizada"
              : pedido.metodo === "PUT"
                ? "Troca de senha"
                : "Solicitação de acesso"}{" "}
            · {aprovacoes} de 3
          </h2>
          <p>{descricao(pedido)}</p>
          {!aoAbrir && (
            <>
              <ul>
                {pedido.votos.map((voto) => (
                  <li key={voto.cargo} className={voto.aprovado ? "voto-aprovado" : ""}>
                    <strong>
                      {obterCargo(voto.cargo)?.nome}
                      {voto.meu ? " · você" : ""}
                    </strong>
                    <span>{voto.aprovado ? "Aprovado" : "Aguardando"}</span>
                  </li>
                ))}
              </ul>
              <p>
                Prazo até{" "}
                {new Date(pedido.expiraEm * 1000).toLocaleString("pt-BR", {
                  timeZone: "America/Sao_Paulo",
                  dateStyle: "short",
                  timeStyle: "short",
                })}
                .{" "}
                {aprovacoes === 3
                  ? "Quem fez o pedido já pode concluir a alteração em Senha do administrador."
                  : "Cada titular pode responder em seu próprio horário."}
              </p>
            </>
          )}
          <div className="acoes-pedido-senha">
            {aoAbrir ? (
              <button className="botao-primario" onClick={aoAbrir}>
                Ver solicitação
              </button>
            ) : meuVoto && !meuVoto.aprovado ? (
              <>
                <button
                  className="botao-primario"
                  type="button"
                  onClick={() => setDecisao({ acao: "aprovar", pedido })}
                >
                  Aprovar
                </button>
                <button
                  className="botao-secundario"
                  type="button"
                  onClick={() => setDecisao({ acao: "recusar", pedido })}
                >
                  Recusar
                </button>
              </>
            ) : (
              pedido.meuPedido && (
                <>
                  {aprovacoes === 3 && aoConcluir && (
                    <button
                      className="botao-primario"
                      type="button"
                      onClick={() => aoConcluir(pedido)}
                    >
                      {pedido.metodo === "PUT" ? "Definir nova senha" : "Concluir alteração"}
                    </button>
                  )}
                  <button
                    type="button"
                    className="botao-secundario"
                    onClick={() => setDecisao({ acao: "cancelar", pedido })}
                  >
                    Cancelar solicitação
                  </button>
                </>
              )
            )}
          </div>
        </section>
      )}
      {decisao && (
        <ConfirmarDecisao
          {...decisao}
          aoFechar={(mensagem) => {
            setDecisao(null);
            if (mensagem) {
              setAviso(mensagem);
              setPedido(null);
              setLeitura((valor) => valor + 1);
            }
          }}
        />
      )}
    </>
  );
}
