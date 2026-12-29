"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useLimiteNavegador } from "../lib/useLimiteNavegador";
import type { EstadoLimite } from "../lib/limites-tipos";
import AvisoLimite from "./AvisoLimite";
import AvisoErro, { useErro } from "./AvisoErro";
import { identificadorLocal } from "./identificador-local";
import { ErroRequisicao, requisitar, textoDoErro } from "../lib/requisicao";

// guarda os tipos de contato disponíveis
const tiposContato = [
  { valor: "whatsapp", nome: "WhatsApp" },
  { valor: "telefone", nome: "Telefone" },
  { valor: "email", nome: "E-mail" },
  { valor: "instagram", nome: "Instagram" },
  { valor: "outro", nome: "Outro" },
] as const;

// campos de texto observados para o aviso de saída, sem guardar nada no navegador
const camposTextoParticipacao = ["nome", "turma", "titulo", "mensagem", "contato"] as const;

function formularioTemTexto(formulario: HTMLFormElement | null, semIdentidade = false) {
  if (!formulario) return false;
  const campos = semIdentidade ? (["titulo", "mensagem"] as const) : camposTextoParticipacao;
  for (const nome of campos) {
    const campo = formulario.elements.namedItem(nome);
    if (
      (campo instanceof HTMLInputElement || campo instanceof HTMLTextAreaElement) &&
      campo.value.trim().length > 0
    ) {
      return true;
    }
  }
  return false;
}

// gera uma chave aleatória por envio apenas na memória da aba
function novaChaveEnvio() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

// mostra o formulário de participação
export default function FormularioParticipacao() {
  const navegador = useRouter();
  const navegadorRef = useRef(navegador);
  useEffect(() => {
    navegadorRef.current = navegador;
  }, [navegador]);
  // guarda o protocolo recebido
  const [protocolo, setProtocolo] = useState("");
  // guarda a mensagem de erro
  const [erro, setErro] = useErro();
  // controla o envio do formulário
  const [enviando, setEnviando] = useState(false);
  // guarda o tipo de contato
  const [tipoContato, setTipoContato] = useState("");
  // guarda o contato digitado
  const [contato, setContato] = useState("");
  // guarda a escolha de anonimato e a confirmação antes de ativá-la
  const [anonimo, setAnonimo] = useState(false);
  const [confirmandoAnonimato, setConfirmandoAnonimato] = useState(false);
  // liga a proteção de saída apenas enquanto houver texto digitado
  const [temTexto, setTemTexto] = useState(false);
  const [confirmandoSaida, setConfirmandoSaida] = useState(false);
  const formularioRef = useRef<HTMLFormElement>(null);
  const dialogo = useRef<HTMLDialogElement>(null);
  const dialogoSaida = useRef<HTMLDialogElement>(null);
  const origemSaida = useRef<HTMLElement | null>(null);
  const resolverSaidaRef = useRef<((sair: boolean) => void) | null>(null);
  const confirmacao = useRef<HTMLParagraphElement>(null);
  // mantém a mesma chave ao repetir após falha e gera outra quando o texto muda
  const envioPendente = useRef<{ chave: string; assinatura: string } | null>(null);
  function limparChaveEnvio() {
    envioPendente.current = null;
  }
  // leva o foco para a confirmação com protocolo assim que o envio conclui
  useEffect(() => {
    if (!protocolo) return;
    const quadro = requestAnimationFrame(() => {
      confirmacao.current?.focus({ preventScroll: true });
      confirmacao.current?.scrollIntoView({ block: "center" });
    });
    return () => cancelAnimationFrame(quadro);
  }, [protocolo]);
  // consulta o limite mesmo depois de recarregar a página
  const { limite, liberarEm, carregando, erroConsulta, atualizar, receberLimite } =
    useLimiteNavegador("mensagens");
  const envioDesativado =
    enviando || carregando || Boolean(erroConsulta) || Boolean(limite?.bloqueado);

  // usa o diálogo do navegador para manter o foco dentro do aviso
  useEffect(() => {
    if (confirmandoAnonimato) dialogo.current?.showModal();
    else dialogo.current?.close();
  }, [confirmandoAnonimato]);

  // controla o aviso de saída ao tentar deixar o formulário com texto digitado
  useEffect(() => {
    if (confirmandoSaida) dialogoSaida.current?.showModal();
    else dialogoSaida.current?.close();
  }, [confirmandoSaida]);

  function pedirConfirmacaoSaida(origem: HTMLElement | null) {
    origemSaida.current = origem;
    setConfirmandoSaida(true);
    return new Promise<boolean>((resolver) => {
      resolverSaidaRef.current?.(false);
      resolverSaidaRef.current = resolver;
    });
  }

  function responderSaida(confirmado: boolean) {
    const resolver = resolverSaidaRef.current;
    resolverSaidaRef.current = null;
    setConfirmandoSaida(false);
    const origem = origemSaida.current;
    origemSaida.current = null;
    if (!confirmado && origem?.isConnected) origem.focus();
    resolver?.(confirmado);
  }

  // protege saída, recarga, links internos, busca do topo e voltar só enquanto houver texto
  useEffect(() => {
    if (!temTexto) return;
    const endereco = window.location.href;
    const marca = identificadorLocal();
    let saindo = false;
    let removendo = false;
    const estadoGuardado = { ...(window.history.state || {}), protecaoParticipacaoGecep: marca };
    try {
      window.history.pushState(estadoGuardado, "", endereco);
    } catch {
      // sem suporte à marca no histórico, links, busca do topo e beforeunload continuam ativos
    }

    // retira a marca do histórico sem disparar navegação nem deixar passo sobrando
    function removerProtecao(continuar?: () => void) {
      if (removendo) {
        continuar?.();
        return;
      }
      removendo = true;
      saindo = true;
      window.removeEventListener("beforeunload", aoSairDaPagina);
      window.removeEventListener("submit", protegerBuscaTopo, true);
      document.removeEventListener("click", protegerLink, true);
      window.removeEventListener("popstate", protegerVolta, true);
      if (
        window.history.state?.protecaoParticipacaoGecep === marca &&
        window.location.href === endereco
      ) {
        window.addEventListener(
          "popstate",
          (evento) => {
            evento.stopImmediatePropagation();
            continuar?.();
          },
          { capture: true, once: true },
        );
        window.history.back();
      } else {
        continuar?.();
      }
    }

    function aoSairDaPagina(evento: BeforeUnloadEvent) {
      if (saindo) return;
      evento.preventDefault();
      evento.returnValue = "";
    }

    async function protegerLink(evento: MouseEvent) {
      if (
        saindo ||
        evento.defaultPrevented ||
        evento.button !== 0 ||
        evento.metaKey ||
        evento.ctrlKey ||
        evento.shiftKey ||
        evento.altKey
      ) {
        return;
      }
      const alvo = evento.target instanceof Element ? evento.target.closest("a[href]") : null;
      if (!(alvo instanceof HTMLAnchorElement)) return;
      if ((alvo.target && alvo.target !== "_self") || alvo.hasAttribute("download")) return;
      let destino: URL;
      try {
        destino = new URL(alvo.href, window.location.href);
      } catch {
        return;
      }
      // links para fora seguem o aviso do navegador; âncoras da mesma página não perdem o texto
      if (destino.origin !== window.location.origin) return;
      if (
        destino.pathname === window.location.pathname &&
        destino.search === window.location.search
      ) {
        return;
      }
      evento.preventDefault();
      evento.stopImmediatePropagation();
      if (!(await pedirConfirmacaoSaida(alvo))) return;
      removerProtecao(() =>
        navegadorRef.current.push(`${destino.pathname}${destino.search}${destino.hash}`),
      );
    }

    async function protegerBuscaTopo(evento: SubmitEvent) {
      const formulario = evento.target;
      if (saindo || !(formulario instanceof HTMLFormElement) || !formulario.matches("form.caixa-busca"))
        return;
      evento.preventDefault();
      evento.stopImmediatePropagation();
      const campo = formulario.querySelector<HTMLInputElement>("#busca-site");
      const termo = (campo?.value ?? "").trim();
      const destino = termo ? `/noticias?busca=${encodeURIComponent(termo)}` : "/noticias";
      const origem = document.activeElement instanceof HTMLElement ? document.activeElement : campo;
      if (!(await pedirConfirmacaoSaida(origem))) return;
      removerProtecao(() => navegadorRef.current.push(destino));
    }

    async function protegerVolta(evento: PopStateEvent) {
      if (saindo) return;
      evento.stopImmediatePropagation();
      try {
        window.history.pushState(estadoGuardado, "", endereco);
      } catch {
        // segue com o aviso mesmo se o navegador limitar a gravação no histórico
      }
      const origem = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      if (!(await pedirConfirmacaoSaida(origem))) return;
      saindo = true;
      window.removeEventListener("beforeunload", aoSairDaPagina);
      window.removeEventListener("submit", protegerBuscaTopo, true);
      document.removeEventListener("click", protegerLink, true);
      window.removeEventListener("popstate", protegerVolta, true);
      window.history.go(removendo ? -1 : -2);
    }

    window.addEventListener("beforeunload", aoSairDaPagina);
    window.addEventListener("submit", protegerBuscaTopo, true);
    document.addEventListener("click", protegerLink, true);
    window.addEventListener("popstate", protegerVolta, true);
    return () => {
      window.removeEventListener("beforeunload", aoSairDaPagina);
      window.removeEventListener("submit", protegerBuscaTopo, true);
      document.removeEventListener("click", protegerLink, true);
      window.removeEventListener("popstate", protegerVolta, true);
      if (resolverSaidaRef.current) {
        const resolver = resolverSaidaRef.current;
        resolverSaidaRef.current = null;
        resolver(false);
      }
      if (!saindo) removerProtecao();
    };
  }, [temTexto]);

  // envia a mensagem para o banco do portal
  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (envioDesativado) return;
    setEnviando(true);
    setErro("");
    setProtocolo("");

    // lê os campos do formulário
    const formulario = evento.currentTarget;
    const dados = new FormData(formulario);
    const corpoMensagem = {
      nome: anonimo ? "" : String(dados.get("nome") ?? ""),
      turma: anonimo ? "" : String(dados.get("turma") ?? ""),
      assunto: String(dados.get("assunto") ?? ""),
      titulo: String(dados.get("titulo") ?? ""),
      mensagem: String(dados.get("mensagem") ?? ""),
      tipoContato: anonimo ? "" : String(dados.get("tipoContato") ?? ""),
      contato: anonimo ? "" : String(dados.get("contato") ?? ""),
      anonimo,
    };
    const assinatura = JSON.stringify(corpoMensagem);
    if (!envioPendente.current || envioPendente.current.assinatura !== assinatura) {
      envioPendente.current = { chave: novaChaveEnvio(), assinatura };
    }
    const chaveEnvio = envioPendente.current.chave;

    try {
      // envia os campos para a área administrativa
      const resultado = await requisitar<{ protocolo?: string; limite?: EstadoLimite }>(
        "/api/mensagens",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            ...corpoMensagem,
            chaveEnvio,
            site: dados.get("site"),
          }),
        },
      );
      if (resultado.limite) receberLimite(resultado.limite);
      limparChaveEnvio();
      setProtocolo(resultado.protocolo ?? "Mensagem recebida");
      formulario.reset();
      setTipoContato("");
      setContato("");
      setAnonimo(false);
      setTemTexto(false);
    } catch (falha) {
      const recebido = falha instanceof ErroRequisicao ? falha : null;
      if (recebido?.status === 409) limparChaveEnvio();
      const novoLimite = (recebido?.dados as { limite?: EstadoLimite } | null)?.limite;
      if (novoLimite) receberLimite(novoLimite);
      // sem uma resposta do portal não há como saber se a mensagem chegou
      setErro(
        recebido?.codigo === "rede" || recebido?.codigo === "resposta"
          ? "Não foi possível confirmar se sua mensagem chegou. O texto continua aqui. Confira sua conexão e tente novamente."
          : textoDoErro(falha, "Não foi possível enviar agora."),
      );
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form
      ref={formularioRef}
      className="formulario-participacao"
      onSubmit={enviar}
      onInput={() => {
        setTemTexto(formularioTemTexto(formularioRef.current, anonimo));
      }}
    >
      {/* mostra o limite de envios sem apagar o texto que já foi escrito */}
      <AvisoLimite limite={limite} liberarEm={liberarEm} />
      {erroConsulta && (
        <p className="erro-formulario" role="alert">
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
      {/* identificação do estudante */}
      <div className={`duas-colunas-formulario ${anonimo ? "campos-identidade-desativados" : ""}`}>
        <label>
          Nome
          <input
            type="text"
            name="nome"
            autoComplete="name"
            placeholder="Como podemos chamar você?"
            required={!anonimo}
            disabled={anonimo}
            maxLength={100}
          />
        </label>
        <label>
          Turma
          <input
            type="text"
            name="turma"
            placeholder="Ex.: 2º DS tarde"
            required={!anonimo}
            disabled={anonimo}
            maxLength={60}
          />
        </label>
      </div>
      {/* assunto da participação */}
      <label>
        Tipo de participação
        <select name="assunto" defaultValue="" required>
          <option value="" disabled>
            Escolha uma opção
          </option>
          <option>Sugestão</option>
          <option>Demanda da turma</option>
          <option>Proposta de projeto</option>
          <option>Dúvida</option>
          <option>Relato ou denúncia</option>
          <option>Outro</option>
        </select>
      </label>
      {/* título da mensagem */}
      <label>
        Título da mensagem
        <input
          type="text"
          name="titulo"
          placeholder="Resuma o assunto em uma frase"
          required
          maxLength={160}
        />
      </label>
      {/* texto da mensagem */}
      <label>
        Mensagem
        <textarea
          name="mensagem"
          rows={7}
          placeholder="Explique sua ideia ou demanda com os detalhes importantes"
          required
          minLength={10}
          maxLength={5000}
        />
      </label>
      {/* dados opcionais para contato */}
      <div className={`duas-colunas-formulario ${anonimo ? "campos-identidade-desativados" : ""}`}>
        <label>
          Tipo de contato (opcional)
          <select
            name="tipoContato"
            value={tipoContato}
            disabled={anonimo}
            onChange={(evento) => {
              setTipoContato(evento.target.value);
              setContato("");
              // limpa o campo de contato antes de recalcular se ainda resta texto digitado
              const campoContato = formularioRef.current?.elements.namedItem("contato");
              if (campoContato instanceof HTMLInputElement) campoContato.value = "";
              setTemTexto(formularioTemTexto(formularioRef.current, anonimo));
            }}
          >
            <option value="">Não informar</option>
            {tiposContato.map((tipo) => (
              <option value={tipo.valor} key={tipo.valor}>
                {tipo.nome}
              </option>
            ))}
          </select>
        </label>
        <label>
          Meio de contato (opcional)
          <input
            type={tipoContato === "email" ? "email" : "text"}
            name="contato"
            value={contato}
            onChange={(evento) => {
              const valor = formatarContato(evento.target.value, tipoContato);
              setContato(valor);
              setTemTexto(valor.trim().length > 0 || formularioTemTexto(formularioRef.current, anonimo));
            }}
            placeholder={placeholderContato(tipoContato)}
            inputMode={
              tipoContato === "whatsapp" || tipoContato === "telefone"
                ? "tel"
                : tipoContato === "email"
                  ? "email"
                  : "text"
            }
            autoComplete={
              tipoContato === "email"
                ? "email"
                : tipoContato === "whatsapp" || tipoContato === "telefone"
                  ? "tel"
                  : "off"
            }
            maxLength={tipoContato === "whatsapp" || tipoContato === "telefone" ? 15 : 200}
            disabled={anonimo || !tipoContato}
            required={!anonimo && Boolean(tipoContato)}
          />
        </label>
      </div>
      {/* opção de identidade preservada */}
      <label className="opcao-anonima">
        <input
          type="checkbox"
          name="anonimo"
          checked={anonimo}
          onChange={(evento) => {
            if (evento.target.checked) setConfirmandoAnonimato(true);
            else {
              setAnonimo(false);
              setTemTexto(formularioTemTexto(formularioRef.current, false));
            }
          }}
          aria-describedby={anonimo ? "aviso-identidade-preservada" : undefined}
        />
        Quero que minha identidade seja preservada quando esta mensagem for analisada
      </label>
      {anonimo && (
        <p id="aviso-identidade-preservada" className="aviso-anonimato" role="status">
          Sua participação será enviada sem nome, turma ou contato. Não poderemos enviar uma
          resposta. Evite incluir dados pessoais no título e na mensagem.
        </p>
      )}
      {/* pede confirmação antes de retirar a identificação e o contato */}
      <dialog
        ref={dialogo}
        className="dialogo-anonimato"
        aria-labelledby="titulo-anonimato"
        aria-describedby="descricao-anonimato"
        onCancel={(evento) => {
          evento.preventDefault();
          setConfirmandoAnonimato(false);
        }}
      >
        <span className="rotulo-secao">SUA PRIVACIDADE</span>
        <h2 id="titulo-anonimato">Enviar sem se identificar?</h2>
        <p id="descricao-anonimato">
          Ao preservar sua identidade, sua participação será enviada sem nome, turma ou informações
          de contato. Não teremos como enviar uma resposta, mas sua sugestão será levada em
          consideração pelo GECEP.
        </p>
        <p>Deseja continuar sem se identificar?</p>
        <div className="acoes-dialogo-anonimato">
          <button
            type="button"
            className="botao-secundario"
            onClick={() => setConfirmandoAnonimato(false)}
          >
            Voltar e me identificar
          </button>
          <button
            type="button"
            className="botao-primario"
            onClick={() => {
              setAnonimo(true);
              setConfirmandoAnonimato(false);
              setTemTexto(formularioTemTexto(formularioRef.current, true));
            }}
          >
            Sim, preservar minha identidade
          </button>
        </div>
      </dialog>
      {/* pede confirmação antes de sair com texto não enviado */}
      <dialog
        ref={dialogoSaida}
        className="dialogo-anonimato"
        aria-labelledby="titulo-saida-formulario"
        aria-describedby="descricao-saida-formulario"
        onCancel={(evento) => {
          evento.preventDefault();
          responderSaida(false);
        }}
      >
        <span className="rotulo-secao">MENSAGEM NÃO ENVIADA</span>
        <h2 id="titulo-saida-formulario">Sair sem enviar a participação?</h2>
        <p id="descricao-saida-formulario">
          Você digitou texto neste formulário e ele ainda não foi enviado. Se sair agora, o conteúdo
          será perdido.
        </p>
        <div className="acoes-dialogo-anonimato">
          <button type="button" className="botao-secundario" onClick={() => responderSaida(false)}>
            Continuar no formulário
          </button>
          <button type="button" className="botao-primario" onClick={() => responderSaida(true)}>
            Sair sem enviar
          </button>
        </div>
      </dialog>
      {/* campo escondido contra envios automáticos */}
      <label className="campo-armadilha" aria-hidden="true">
        Não preencha este campo
        <input type="text" name="site" tabIndex={-1} autoComplete="off" />
      </label>
      {/* abre em outra aba para não perder o que já foi escrito */}
      <p className="aviso-anonimato">
        As mensagens ficam arquivadas e não são apagadas. Em caso urgente ou de risco, fale direto
        com um adulto de confiança no colégio.{" "}
        <a className="link-seta" href="/privacidade" target="_blank" rel="noreferrer">
          Leia sobre privacidade (abre em outra aba)
        </a>
      </p>
      {/* botão de envio */}
      <button type="submit" disabled={envioDesativado}>
        {enviando ? "Enviando..." : carregando ? "Aguarde..." : "Enviar participação"}
      </button>
      {/* regiões de aviso já existem na página antes do envio */}
      <div role="status" aria-live="polite" aria-atomic="true">
        {protocolo && (
          <p ref={confirmacao} tabIndex={-1} className="confirmacao-formulario">
            Mensagem enviada. Guarde o protocolo <strong>{protocolo}</strong>. Para falar sobre esta
            mensagem, informe esse número à gestão do GECEP. O site não tem consulta de protocolo.
            Se você não se identificou, quem receber o protocolo saberá que a mensagem é sua.
          </p>
        )}
      </div>
      <div role="alert" aria-atomic="true">
        <AvisoErro texto={erro} classe="erro-formulario" papel={false} />
      </div>
    </form>
  );
}

// escolhe o exemplo do campo de contato
function placeholderContato(tipo: string) {
  if (tipo === "whatsapp" || tipo === "telefone") return "(41) 99999-9999";
  if (tipo === "email") return "nome@exemplo.com";
  if (tipo === "instagram") return "@usuario";
  if (tipo === "outro") return "Informe como entrar em contato";
  return "Escolha o tipo de contato primeiro";
}

// formata o contato conforme o tipo
function formatarContato(valor: string, tipo: string) {
  if (tipo === "whatsapp" || tipo === "telefone") return formatarTelefone(valor);
  if (tipo === "instagram") {
    // limpa e limita o nome do instagram
    const usuario = valor.replace(/\s/g, "").replace(/^@+/, "").slice(0, 30);
    return usuario ? `@${usuario}` : "";
  }
  return valor;
}

// formata um número de telefone
function formatarTelefone(valor: string) {
  // mantém apenas onze números
  const numeros = valor.replace(/\D/g, "").slice(0, 11);
  if (!numeros) return "";
  if (numeros.length <= 2) return `(${numeros}`;

  // separa o código de área
  const ddd = numeros.slice(0, 2);
  const numero = numeros.slice(2);
  if (numero.length <= 4) return `(${ddd}) ${numero}`;
  if (numeros.length <= 10) return `(${ddd}) ${numero.slice(0, 4)}-${numero.slice(4)}`;
  return `(${ddd}) ${numero.slice(0, 5)}-${numero.slice(5)}`;
}
