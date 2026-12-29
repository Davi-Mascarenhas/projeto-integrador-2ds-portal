// ativa os recursos do navegador
"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useLimiteNavegador } from "../lib/useLimiteNavegador";
import AvisoLimite from "./AvisoLimite";
import { ajudaLogin, padraoLogin, padraoSenha } from "../lib/regras-acesso";

// mantém o login desativado durante o bloqueio deste navegador
export default function FormularioLogin({
  retorno,
  erro,
  geralInicial = false,
  loginInicial = "",
}: {
  retorno: string;
  erro?: string;
  geralInicial?: boolean;
  loginInicial?: string;
}) {
  const { limite, liberarEm, carregando, erroConsulta, atualizar } = useLimiteNavegador("login");
  const [login, setLogin] = useState(loginInicial);
  const [geral, setGeral] = useState(geralInicial);
  const [enviando, setEnviando] = useState(false);
  const erroId = useId();
  const avisoErro = useRef<HTMLParagraphElement>(null);
  const desativado = carregando || Boolean(erroConsulta) || Boolean(limite?.bloqueado) || enviando;

  const mensagemErro =
    erro === "1" && !limite?.bloqueado
      ? "Login, senha ou modo de acesso incorreto. Para um acesso geral, marque Acesso geral."
      : erro === "aguarde" && !limite?.bloqueado
        ? "Houve muitas tentativas com este login. Aguarde um minuto e tente novamente."
        : erro === "configuracao"
          ? "O painel está temporariamente indisponível. Avise a administração do site."
          : "";
  const erroCampos = Boolean(mensagemErro && erro !== "configuracao");

  // leva o foco ao aviso quando o retorno do login informa um erro
  useEffect(() => {
    if (!mensagemErro) return;
    const quadro = requestAnimationFrame(() => {
      avisoErro.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(quadro);
  }, [mensagemErro]);

  return (
    <>
      {/* explica quando uma nova tentativa será permitida */}
      <AvisoLimite limite={limite} liberarEm={liberarEm} />
      {/* a região de aviso já existe antes do envio */}
      <div role="alert" aria-atomic="true">
        {erroConsulta && (
          <p className="erro-login">
            {erroConsulta}{" "}
            <button
              type="button"
              onClick={() => {
                void atualizar();
              }}
            >
              Tentar novamente
            </button>
          </p>
        )}
        {mensagemErro && (
          <p id={erroId} ref={avisoErro} tabIndex={-1} className="erro-login">
            {mensagemErro}
          </p>
        )}
      </div>
      {/* envia a senha apenas quando o navegador está liberado */}
      <form
        action="/api/login"
        method="post"
        onSubmit={(evento) => {
          if (desativado) evento.preventDefault();
          else setEnviando(true);
        }}
      >
        <input type="hidden" name="returnTo" value={retorno} />
        <label>
          <span>Login</span>
          <input
            type="text"
            name="login"
            value={login}
            onChange={(evento) => setLogin(evento.target.value)}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={60}
            pattern={padraoLogin}
            title={ajudaLogin}
            aria-describedby={mensagemErro ? erroId : undefined}
            aria-invalid={erroCampos || undefined}
            required
            disabled={desativado && !enviando}
          />
        </label>
        <label>
          <span>Senha de acesso</span>
          <input
            type="password"
            name="senha"
            autoComplete="current-password"
            maxLength={200}
            pattern={padraoSenha}
            title="A senha não pode conter espaços nem underline (_)."
            aria-describedby={mensagemErro ? erroId : undefined}
            aria-invalid={erroCampos || undefined}
            required
            disabled={desativado && !enviando}
          />
        </label>
        <label className="entrada-acesso-geral">
          <input
            type="checkbox"
            name="geral"
            value="1"
            checked={geral}
            onChange={(evento) => setGeral(evento.target.checked)}
            aria-label="Acesso geral"
            aria-describedby={mensagemErro ? erroId : undefined}
            disabled={desativado && !enviando}
          />
          <span>Acesso geral</span>
        </label>
        <button type="submit" disabled={desativado}>
          {enviando ? "Entrando..." : carregando ? "Aguarde..." : "Entrar"}
        </button>
      </form>
    </>
  );
}
