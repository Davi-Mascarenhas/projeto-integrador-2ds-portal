"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { anoDoPortal } from "../conteudo/periodos";
import AvisoErro, { useErro } from "./AvisoErro";
import { requisitar, textoDoErro } from "../lib/requisicao";

// mantém o ano atual como padrão e pede a senha geral para preparar o próximo
export default function PeriodoGestao({
  ano,
  alterar,
}: {
  ano: number;
  alterar: (ano: number, senha: string) => void;
}) {
  const atual = anoDoPortal();
  const [aberto, setAberto] = useState(false);
  return (
    <div className="campo-largo periodo-gestao">
      <span>Ano da gestão</span>
      <strong>{ano}</strong>
      {ano >= atual && (
        <details>
          <summary>Preparar próxima gestão</summary>
          <button
            type="button"
            className="pev-botao"
            onClick={() => (ano === atual + 1 ? alterar(atual, "") : setAberto(true))}
          >
            {ano === atual + 1
              ? `Usar a gestão de ${atual}`
              : `Publicar para a gestão de ${atual + 1}`}
          </button>
          <p>A publicação ficará no ano escolhido. A página da gestão abre sempre no ano atual.</p>
        </details>
      )}
      {aberto &&
        createPortal(
          <ConfirmarAno
            ano={atual + 1}
            fechar={() => setAberto(false)}
            confirmar={(senha) => {
              alterar(atual + 1, senha);
              setAberto(false);
            }}
          />,
          document.body,
        )}
    </div>
  );
}

// mantém a senha só durante o cadastro e nunca a grava nos dados da publicação
function ConfirmarAno({
  ano,
  confirmar,
  fechar,
}: {
  ano: number;
  confirmar: (senha: string) => void;
  fechar: () => void;
}) {
  const janela = useRef<HTMLDialogElement>(null);
  const titulo = useId();
  const [senha, setSenha] = useState("");
  const [erro, setErro] = useErro();
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => {
    const elemento = janela.current!;
    elemento.showModal();
    return () => elemento.close();
  }, []);
  async function autorizar() {
    setOcupado(true);
    setErro("");
    try {
      const dados = await requisitar<{ ano: number }>("/api/equipe/proximo-ano", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ senha }),
      });
      if (dados.ano === ano) confirmar(senha);
      else setErro("O ano mudou. Feche e abra o cadastro novamente.");
    } catch (falha) {
      setErro(textoDoErro(falha, "Não foi possível confirmar."));
    } finally {
      setOcupado(false);
    }
  }
  return (
    <dialog
      ref={janela}
      className="dialogo-anonimato"
      aria-labelledby={titulo}
      onCancel={(evento) => {
        evento.preventDefault();
        if (!ocupado) fechar();
      }}
    >
      <form
        onSubmit={(evento) => {
          evento.preventDefault();
          evento.stopPropagation();
          void autorizar();
        }}
      >
        <h2 id={titulo}>Preparar gestão de {ano}</h2>
        <p>
          Confirme com uma senha de Administração geral. O cadastro ficará publicado em {ano} e
          poderá ser consultado ao selecionar esse ano no portal.
        </p>
        <label className="campo-senha-gestao">
          Senha da Administração geral
          <input
            type="password"
            autoComplete="current-password"
            value={senha}
            required
            maxLength={200}
            onChange={(evento) => setSenha(evento.target.value)}
            autoFocus
            disabled={ocupado}
          />
        </label>
        <AvisoErro texto={erro} />
        <div className="acoes-dialogo-anonimato">
          <button type="button" className="botao-secundario" onClick={fechar} disabled={ocupado}>
            Cancelar
          </button>
          <button type="submit" className="botao-primario" disabled={ocupado}>
            {ocupado ? "Conferindo…" : "Autorizar próxima gestão"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
