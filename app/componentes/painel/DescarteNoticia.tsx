"use client";

import { useEffect, useRef } from "react";

// confirma o descarte sem usar uma janela do navegador
export default function DescarteNoticia({
  aberto,
  continuar,
  descartar,
}: {
  aberto: boolean;
  continuar: () => void;
  descartar: () => void;
}) {
  const janela = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (aberto) janela.current?.showModal();
  }, [aberto]);
  return (
    <dialog
      ref={janela}
      className="dialogo-anonimato"
      aria-labelledby="titulo-cancelar-noticia"
      onCancel={continuar}
    >
      <h2 id="titulo-cancelar-noticia">Descartar alterações?</h2>
      <p>As alterações não salvas desta notícia serão perdidas.</p>
      <div className="acoes-dialogo-anonimato">
        <button
          type="button"
          className="botao-secundario"
          onClick={() => {
            janela.current?.close();
            continuar();
          }}
        >
          Continuar editando
        </button>
        <button
          type="button"
          className="botao-primario"
          onClick={() => {
            janela.current?.close();
            descartar();
          }}
        >
          Descartar alterações
        </button>
      </div>
    </dialog>
  );
}
