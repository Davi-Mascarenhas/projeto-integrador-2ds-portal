"use client";

import { useEffect, useRef } from "react";
import { eventoSessao, ultimoPedido } from "../lib/requisicao";

// permite entrar de novo sem perder o que está preenchido no painel
export default function SessaoEncerrada() {
  const janela = useRef<HTMLDialogElement>(null);
  const anterior = useRef<HTMLElement | null>(null);
  const fechadoEm = useRef(0);

  useEffect(() => {
    // o botão usado perde o foco quando fica desativado durante o envio
    function lembrar(evento: FocusEvent) {
      const alvo = evento.target;
      if (alvo instanceof HTMLElement && !janela.current?.contains(alvo)) anterior.current = alvo;
    }
    function abrir(evento: Event) {
      // a resposta atrasada de um pedido antigo não reabre o aviso
      if ((evento as CustomEvent<number>).detail <= fechadoEm.current) return;
      if (janela.current && !janela.current.open) janela.current.showModal();
    }
    document.addEventListener("focusin", lembrar);
    window.addEventListener(eventoSessao, abrir);
    return () => {
      document.removeEventListener("focusin", lembrar);
      window.removeEventListener(eventoSessao, abrir);
    };
  }, []);

  function fechar() {
    fechadoEm.current = ultimoPedido();
    const alvo = anterior.current;
    if (alvo?.isConnected) alvo.focus();
    if (!alvo || document.activeElement !== alvo)
      document.querySelector<HTMLElement>("[data-aviso-erro]")?.focus();
  }

  return (
    <dialog
      ref={janela}
      className="dialogo-anonimato dialogo-sessao"
      aria-labelledby="titulo-sessao-encerrada"
      aria-describedby="texto-sessao-encerrada"
      onClose={fechar}
    >
      <h2 id="titulo-sessao-encerrada">Sua sessão terminou</h2>
      <p id="texto-sessao-encerrada">
        Entre novamente em outra aba e volte para esta página. O que você preencheu continua aqui.
        Depois, repita a ação.
      </p>
      <div className="acoes-dialogo-anonimato">
        <button type="button" className="botao-secundario" onClick={() => janela.current?.close()}>
          Fechar aviso
        </button>
        <a
          className="botao-primario"
          href="/login?returnTo=/painel"
          target="_blank"
          rel="noopener noreferrer"
        >
          Entrar em outra aba
        </a>
      </div>
    </dialog>
  );
}
