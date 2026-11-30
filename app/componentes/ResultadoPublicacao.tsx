"use client";

import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";

type Resultado = {
  titulo: string;
  mensagem: string;
  tipo?: "publicado" | "atualizado" | "rascunho";
};
const Contexto = createContext<((resultado: Resultado | string) => void) | null>(null);

// mantém o aviso aberto mesmo depois que o formulário volta para a lista
export function AvisosPublicacao({ children }: { children: ReactNode }) {
  const [resultado, mostrar] = useState<Resultado | string | null>(null);
  return (
    <Contexto.Provider value={mostrar}>
      {children}
      {resultado && (
        <JanelaResultado
          resultado={
            typeof resultado === "string"
              ? {
                  titulo: "Publicação confirmada",
                  mensagem: `“${resultado}” está publicado no portal.`,
                }
              : resultado
          }
          fechar={() => mostrar(null)}
        />
      )}
    </Contexto.Provider>
  );
}

export function useResultadoPublicacao() {
  const mostrar = useContext(Contexto);
  if (!mostrar) throw new Error("O aviso de publicação precisa estar dentro do painel.");
  return mostrar;
}

// usa a mesma janela do interclasse e volta o foco para a área aberta
function JanelaResultado({ resultado, fechar }: { resultado: Resultado; fechar: () => void }) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const titulo = useId();
  const descricao = useId();
  useEffect(() => {
    const elemento = dialogo.current!;
    elemento.showModal();
    return () => elemento.close();
  }, []);

  function continuar() {
    dialogo.current?.close();
    fechar();
    const destino = document.querySelector<HTMLElement>(".conteudo-painel h1, .conteudo-painel h2");
    if (destino) {
      destino.tabIndex = -1;
      destino.focus();
    }
  }

  return (
    <dialog
      ref={dialogo}
      className={`ic-modal ic-confirmacao${resultado.tipo === "rascunho" ? " ic-confirmacao-rascunho" : ""}`}
      aria-labelledby={titulo}
      aria-describedby={descricao}
      onCancel={(evento) => {
        evento.preventDefault();
        continuar();
      }}
    >
      <span className="ic-confirmacao-icone" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none">
          <path
            d="m6 12 4 4 8-8"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
      <h2 id={titulo}>{resultado.titulo}</h2>
      <p id={descricao}>{resultado.mensagem}</p>
      <button
        type="button"
        className="pev-botao ic-confirmacao-botao"
        onClick={continuar}
        autoFocus
      >
        OK, continuar
      </button>
    </dialog>
  );
}
