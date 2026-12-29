"use client";

// consulta o arquivo por ano e permite abrir um registro sem perder a busca
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { anoDoPortal } from "../conteudo/periodos";
import { textoDoErro } from "../lib/requisicao";
import AvisoErro, { AvisoLista, useErro } from "./AvisoErro";
import { confirmarNoPainel } from "./confirmacao-painel";

export type ItemArquivoAnual = {
  id: string | number;
  ano: number;
  titulo: string;
  descricao: string;
  observacao?: string;
  // só vem preenchido quando a pessoa pode mudar a consulta pública
  publico?: boolean;
};

export default function ArquivoAnual({
  titulo,
  itens,
  fechar,
  detalhar,
  alternarConsulta,
  avisoRetirada = "",
  erro = "",
  tentarNovamente,
}: {
  titulo: string;
  itens: ItemArquivoAnual[];
  fechar: () => void;
  detalhar?: (item: ItemArquivoAnual) => ReactNode;
  alternarConsulta?: (item: ItemArquivoAnual, visivel: boolean) => Promise<void>;
  avisoRetirada?: string;
  erro?: string;
  tentarNovamente?: () => void;
}) {
  const anos = [...new Set([anoDoPortal(), ...itens.map((item) => item.ano)])].sort(
    (a, b) => b - a,
  );
  const [ano, setAno] = useState(
    String(itens.length ? Math.max(...itens.map((item) => item.ano)) : anoDoPortal()),
  );
  const [busca, setBusca] = useState("");
  const [pagina, setPagina] = useState(1);
  const [selecionado, setSelecionado] = useState<ItemArquivoAnual | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [falha, setFalha] = useErro();
  const [aviso, setAviso] = useState("");
  const tituloId = useId();
  const janela = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialogo = janela.current;
    const origem = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialogo?.showModal();
    return () => {
      dialogo?.close();
      if (
        origem &&
        origem.isConnected &&
        origem.getClientRects().length > 0 &&
        !(origem as HTMLButtonElement).disabled
      ) {
        origem.focus({ preventScroll: true });
        return;
      }
      // se o botão de origem sumiu da tela, leva o foco ao título da seção
      const tituloSecao = document.querySelector<HTMLElement>(".conteudo-painel h1, main h1");
      if (tituloSecao) {
        if (!tituloSecao.hasAttribute("tabindex")) tituloSecao.tabIndex = -1;
        tituloSecao.focus({ preventScroll: true });
      }
    };
  }, []);
  useEffect(() => {
    if (!janela.current) return;
    janela.current.scrollTop = 0;
    janela.current.querySelector("h2")?.focus();
  }, [selecionado]);

  // muda só a consulta pública e deixa o registro guardado no arquivo
  async function mudarConsulta(item: ItemArquivoAnual) {
    if (ocupado || !alternarConsulta) return;
    const visivel = !item.publico;
    const confirmado = await confirmarNoPainel(
      visivel ? "Devolver à consulta pública?" : "Retirar da consulta pública?",
      visivel
        ? `“${item.titulo}” volta a aparecer para todos na consulta de ${item.ano}.`
        : [
            `“${item.titulo}” deixa de aparecer na consulta de ${item.ano}.`,
            avisoRetirada,
            "O registro continua no arquivo.",
          ]
            .filter(Boolean)
            .join(" "),
      visivel ? "Devolver" : "Retirar",
      "Cancelar",
    );
    if (!confirmado) return;
    setOcupado(true);
    setFalha("");
    setAviso("");
    try {
      await alternarConsulta(item, visivel);
      setAviso(
        visivel
          ? `“${item.titulo}” voltou à consulta pública.`
          : `“${item.titulo}” saiu da consulta pública.`,
      );
    } catch (motivo) {
      setFalha(textoDoErro(motivo, "Não foi possível mudar a consulta pública."));
    } finally {
      setOcupado(false);
    }
  }

  const limpar = (valor: string) =>
    valor
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
  const filtrados = itens.filter(
    (item) =>
      (ano === "todos" || item.ano === Number(ano)) &&
      limpar(`${item.titulo} ${item.descricao}`).includes(limpar(busca.trim())),
  );
  const paginas = Math.max(1, Math.ceil(filtrados.length / 20));

  return (
    <dialog
      ref={janela}
      className="dialogo-anonimato arquivo-anual"
      aria-labelledby={tituloId}
      onCancel={(evento) => {
        evento.preventDefault();
        fechar();
      }}
    >
      <h2 id={tituloId} tabIndex={-1}>
        {selecionado?.titulo || titulo}
      </h2>
      {selecionado && detalhar ? (
        <>
          <p>
            {selecionado.descricao} · {selecionado.ano}
          </p>
          {detalhar(selecionado)}
        </>
      ) : (
        <>
          <div className="form-servico">
            <label>
              Pesquisar no arquivo
              <input
                type="search"
                value={busca}
                onChange={(evento) => {
                  setBusca(evento.target.value);
                  setPagina(1);
                }}
                placeholder="Nome, turma, série ou turno"
              />
            </label>
            <label>
              Ano
              <select
                value={ano}
                onChange={(evento) => {
                  setAno(evento.target.value);
                  setPagina(1);
                }}
              >
                <option value="todos">Todos os anos</option>
                {anos.map((valor) => (
                  <option key={valor}>{valor}</option>
                ))}
              </select>
            </label>
          </div>
          {tentarNovamente && <AvisoLista texto={erro} tentarNovamente={tentarNovamente} />}
          <AvisoErro texto={falha} />
          <p role="status">{aviso}</p>
          {(!erro || Boolean(itens.length)) && (
            <p aria-live="polite">
              {filtrados.length}{" "}
              {filtrados.length === 1 ? "registro encontrado" : "registros encontrados"}
            </p>
          )}
          <div className="lista-arquivo-anual">
            {filtrados.slice((pagina - 1) * 20, pagina * 20).map((item) => (
              <article key={item.id}>
                {detalhar ? (
                  <button
                    type="button"
                    className="item-arquivo-acao"
                    onClick={() => setSelecionado(item)}
                  >
                    <span>
                      <small>{item.ano} · Arquivado</small>
                      <strong>{item.titulo}</strong>
                      <span>{item.descricao}</span>
                    </span>
                    <span className="indicacao-arquivo-acao">Ver histórico ›</span>
                  </button>
                ) : (
                  <>
                    <small>{item.ano} · Arquivado</small>
                    <h3>{item.titulo}</h3>
                    <p>{item.descricao}</p>
                  </>
                )}
                {item.observacao && <p>{item.observacao}</p>}
                {alternarConsulta && item.publico !== undefined && (
                  <div className="consulta-arquivo-anual">
                    <span>{item.publico ? "Na consulta pública" : "Fora da consulta pública"}</span>
                    <button
                      type="button"
                      className="botao-secundario"
                      aria-label={`${item.publico ? "Retirar" : "Devolver"} ${item.titulo} ${item.publico ? "da" : "à"} consulta pública`}
                      aria-disabled={ocupado}
                      onClick={() => void mudarConsulta(item)}
                    >
                      {ocupado
                        ? "Aguarde…"
                        : item.publico
                          ? "Retirar da consulta pública"
                          : "Devolver à consulta pública"}
                    </button>
                  </div>
                )}
              </article>
            ))}
          </div>
          {!filtrados.length && !erro && <p>Nenhum registro para esta busca e ano.</p>}
        </>
      )}
      <div className="acoes-dialogo-anonimato">
        {selecionado && (
          <button type="button" className="botao-secundario" onClick={() => setSelecionado(null)}>
            ‹ Voltar à lista
          </button>
        )}
        {!selecionado && paginas > 1 && (
          <>
            <button
              type="button"
              className="botao-secundario"
              disabled={pagina <= 1}
              onClick={() => setPagina(pagina - 1)}
            >
              Anterior
            </button>
            <span>
              {pagina} de {paginas}
            </span>
            <button
              type="button"
              className="botao-secundario"
              disabled={pagina >= paginas}
              onClick={() => setPagina(pagina + 1)}
            >
              Próxima
            </button>
          </>
        )}
        <button type="button" className="botao-primario" onClick={fechar}>
          Fechar arquivo
        </button>
      </div>
    </dialog>
  );
}
