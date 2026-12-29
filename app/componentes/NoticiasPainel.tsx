"use client";

import { useEffect, useRef, useState } from "react";
import type { RegistroConteudo, NoticiaGecep } from "../conteudo/tipos";
import { anoDoPortal, destaqueValido } from "../conteudo/periodos";
import CheckboxComAjuda, { descricaoCheckbox } from "./CheckboxComAjuda";

// confirma o encerramento antecipado dos destaques
import { useResultadoPublicacao } from "./ResultadoPublicacao";
import { confirmarEncerramentoDestaque } from "./encerrar-destaque";
import AvisoErro, { AvisoLista, useErro } from "./AvisoErro";
import { foiCancelada, requisitar, textoDoErro } from "../lib/requisicao";

type Noticia = RegistroConteudo<"noticias">;

// separa os destaques do arquivo de notícias e confirma ações dentro do site
export default function NoticiasPainel({
  editar,
  atualizacao,
}: {
  editar: (item: RegistroConteudo) => void;
  atualizacao: number;
}) {
  const mostrarResultado = useResultadoPublicacao();
  const [visao, setVisao] = useState("destaques");
  const [ano, setAno] = useState(String(anoDoPortal()));
  const [busca, setBusca] = useState("");
  const [pagina, setPagina] = useState(1);
  const [itens, setItens] = useState<Noticia[]>([]);
  const [total, setTotal] = useState(0);
  const [erro, setErro] = useErro();
  const [erroLista, setErroLista] = useState("");
  const [carregando, setCarregando] = useState(true);
  const [revisao, setRevisao] = useState(0);
  const [acao, setAcao] = useState<{ item: Noticia; tipo: "excluir" | "arquivar" } | null>(null);
  const [salvando, setSalvando] = useState(false);
  const janela = useRef<HTMLDialogElement>(null);
  // consulta que trouxe a lista atual
  const consultaAtual = useRef("");
  useEffect(() => {
    const controle = new AbortController();
    const parametros = new URLSearchParams({
      tipo: "noticias",
      todos: "1",
      visao,
      ano,
      busca,
      pagina: String(pagina),
    });
    const consulta = parametros.toString();
    requisitar<{ itens: Noticia[]; total: number }>(`/api/conteudo?${consulta}`, {
      cache: "no-store",
      signal: controle.signal,
    })
      .then((dados) => {
        setItens(dados.itens);
        setTotal(dados.total);
        consultaAtual.current = consulta;
        setErroLista("");
      })
      .catch((falha) => {
        if (foiCancelada(falha)) return;
        // mantém a lista somente quando ela é da mesma consulta
        if (consultaAtual.current !== consulta) {
          setItens([]);
          setTotal(0);
        }
        setErroLista(textoDoErro(falha, "Não foi possível consultar as notícias."));
      })
      .finally(() => {
        if (!controle.signal.aborted) setCarregando(false);
      });
    return () => controle.abort();
  }, [visao, ano, busca, pagina, revisao, atualizacao]);
  useEffect(() => {
    if (acao) janela.current?.showModal();
  }, [acao]);
  function atualizar() {
    setCarregando(true);
    setRevisao((valor) => valor + 1);
  }
  function fechar() {
    if (salvando) return;
    janela.current?.close();
    setAcao(null);
    setErro("");
  }
  async function gravar(item: Noticia, dados: NoticiaGecep, publicado = item.publicado) {
    await requisitar("/api/conteudo", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: item.id, tipo: "noticias", dados, publicado }),
    });
  }
  async function confirmar() {
    if (!acao) return;
    setSalvando(true);
    setErro("");
    try {
      if (acao.tipo === "arquivar") {
        await requisitar("/api/conteudo", {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ id: acao.item.id, acao: "arquivar" }),
        });
      } else {
        await requisitar(`/api/conteudo?id=${acao.item.id}`, { method: "DELETE" });
      }
      janela.current?.close();
      setAcao(null);
      atualizar();
    } catch (falha) {
      setErro(textoDoErro(falha, "Não foi possível concluir."));
    } finally {
      setSalvando(false);
    }
  }
  return (
    <section className="noticias-painel">
      <div className="abas-documentos" role="group" aria-label="Consultar notícias">
        {[
          ["destaques", "Destaques"],
          ["ativas", "Ver notícias ativas"],
          ["rascunhos", "Rascunhos"],
          ["arquivadas", "Arquivadas"],
        ].map(([valor, nome]) => (
          <button
            type="button"
            key={valor}
            aria-pressed={visao === valor}
            onClick={() => {
              const anoAtual = String(anoDoPortal());
              setErro("");
              // a aba já aberta sem filtros não tem o que consultar
              if (visao === valor && ano === anoAtual && !busca && pagina === 1) return;
              setVisao(valor);
              setAno(anoAtual);
              setBusca("");
              setPagina(1);
              setCarregando(true);
            }}
          >
            {nome}
          </button>
        ))}
      </div>
      {visao === "destaques" ? (
        <p>
          Destaques em vigor neste ano. Desmarque a opção para retirar o destaque. As outras
          notícias ficam nas abas de consulta.
        </p>
      ) : (
        <div className="biblioteca-filtros">
          <label>
            Ano
            <input
              type="number"
              min="1900"
              max="2199"
              value={ano}
              onChange={(evento) => {
                setAno(evento.target.value);
                setPagina(1);
                setCarregando(true);
              }}
            />
          </label>
          <label>
            Pesquisar notícias
            <input
              type="search"
              value={busca}
              placeholder="Título ou resumo"
              onChange={(evento) => {
                setBusca(evento.target.value);
                setPagina(1);
                setCarregando(true);
              }}
            />
          </label>
        </div>
      )}
      {!acao && <AvisoErro texto={erro} />}
      <AvisoLista texto={erroLista} tentarNovamente={atualizar} ocupado={carregando} />
      {carregando ? (
        <p role="status">Carregando notícias…</p>
      ) : (
        <div className="lista-painel">
          {!itens.length && !erroLista && <p>Nenhuma notícia nesta seção.</p>}
          {itens.map((item) => (
            <article key={item.id}>
              <span className={item.publicado ? "estado-publicado" : "estado-rascunho"}>
                {item.publicado
                  ? "Publicada"
                  : item.jaPublicado || item.dados.jaPublicada
                    ? "Arquivada"
                    : "Rascunho"}
              </span>
              <div>
                <h2>{item.titulo}</h2>
                <p>{item.dados.data.split("-").reverse().join("/")}</p>
                {item.dados.destaque && (
                  <p>
                    {!destaqueValido(item.dados) && "Prazo encerrado · "}
                    {item.dados.destaqueAte
                      ? `Destaque até ${item.dados.destaqueAte.split("-").reverse().join("/")}`
                      : "Destaque sem prazo definido"}
                  </p>
                )}
                {visao === "destaques" && (
                  <label className="campo-publicado">
                    <CheckboxComAjuda
                      checked={Boolean(item.dados.destaque)}
                      aria-label={`Mostrar em destaque: ${item.titulo}`}
                      explicacao={descricaoCheckbox("destaque")}
                      disabled={salvando}
                      onChange={async () => {
                        if (
                          !(await confirmarEncerramentoDestaque(
                            item.dados.destaqueAte,
                            false,
                            item.titulo,
                          ))
                        )
                          return;
                        setSalvando(true);
                        setErro("");
                        try {
                          await gravar(item, { ...item.dados, destaque: false });
                          atualizar();
                          mostrarResultado({
                            titulo: "Destaque encerrado",
                            mensagem: `“${item.titulo}” continua disponível na página de notícias.`,
                          });
                        } catch (falha) {
                          setErro(textoDoErro(falha, "Não foi possível retirar o destaque."));
                        } finally {
                          setSalvando(false);
                        }
                      }}
                    />
                    <span>Mostrar em destaque</span>
                  </label>
                )}
              </div>
              <div className="acoes-item-painel">
                <button type="button" onClick={() => editar(item)} disabled={salvando}>
                  Editar
                </button>
                {item.publicado && (
                  <button
                    type="button"
                    onClick={() => {
                      setErro("");
                      setAcao({ item, tipo: "arquivar" });
                    }}
                  >
                    Arquivar
                  </button>
                )}
                {!item.publicado && !item.jaPublicado && !item.dados.jaPublicada && (
                  <button
                    type="button"
                    onClick={() => {
                      setErro("");
                      setAcao({ item, tipo: "excluir" });
                    }}
                  >
                    Excluir rascunho
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
      {total > 20 && (
        <nav className="paginacao-eventos" aria-label="Páginas de notícias">
          <button
            type="button"
            disabled={pagina <= 1}
            onClick={() => {
              setPagina(pagina - 1);
              setCarregando(true);
            }}
          >
            Anterior
          </button>
          <span>
            {pagina} de {Math.ceil(total / 20)}
          </span>
          <button
            type="button"
            disabled={pagina * 20 >= total}
            onClick={() => {
              setPagina(pagina + 1);
              setCarregando(true);
            }}
          >
            Próxima
          </button>
        </nav>
      )}
      <dialog
        className="dialogo-anonimato"
        ref={janela}
        aria-labelledby="titulo-acao-noticia"
        onCancel={(evento) => {
          evento.preventDefault();
          fechar();
        }}
      >
        <form
          onSubmit={(evento) => {
            evento.preventDefault();
            void confirmar();
          }}
        >
          <h2 id="titulo-acao-noticia">
            {acao?.tipo === "arquivar" ? "Arquivar notícia?" : "Excluir notícia?"}
          </h2>
          <p>{acao?.item.titulo}</p>
          <p>
            {acao?.tipo === "arquivar"
              ? "A notícia deixará de ser pública e continuará disponível na aba Arquivadas."
              : "Esta exclusão é permanente."}
          </p>
          {acao && <AvisoErro texto={erro} />}
          <div className="acoes-dialogo-anonimato">
            <button type="button" className="botao-secundario" onClick={fechar} disabled={salvando}>
              Cancelar
            </button>
            <button type="submit" className="botao-primario" disabled={salvando}>
              {salvando
                ? "Aguarde…"
                : acao?.tipo === "arquivar"
                  ? "Arquivar"
                  : "Confirmar exclusão"}
            </button>
          </div>
        </form>
      </dialog>
    </section>
  );
}
