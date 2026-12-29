"use client";

import ImagemPortal from "./ImagemPortal";
import Link from "next/link";
import { FormEvent, ReactNode, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { usePathname, useRouter } from "next/navigation";
// recebe do servidor quais páginas podem aparecer na navegação
import type { ModulosPortal } from "../servicos/tipos";

// define um item do menu
type ItemMenu = {
  nome: string;
  destino: string;
  subitens?: Array<{ nome: string; destino: string }>;
};

// guarda os links do menu principal
const itensMenu: ItemMenu[] = [
  { nome: "Início", destino: "/" },
  { nome: "Notícias", destino: "/noticias" },
  {
    nome: "O GECEP",
    destino: "/o-gecep",
    subitens: [
      { nome: "Quem somos", destino: "/o-gecep" },
      { nome: "Gestão atual", destino: "/gestao" },
      { nome: "História do grêmio", destino: "/o-gecep#historia" },
      { nome: "Estatuto", destino: "/estatuto" },
    ],
  },
  {
    nome: "Representação",
    destino: "/crt",
    subitens: [
      { nome: "Conselho de Representação de Turma", destino: "/crt" },
      { nome: "Representantes", destino: "/representantes" },
      { nome: "Como funciona a representação", destino: "/crt#representantes" },
      { nome: "Assembleias", destino: "/crt#assembleias" },
    ],
  },
  { nome: "Calendário", destino: "/calendario" },
  {
    nome: "Eventos",
    destino: "/eventos",
    subitens: [
      { nome: "Visão geral", destino: "/eventos" },
      { nome: "Eventos internos", destino: "/eventos/internos" },
      { nome: "Interclasses", destino: "/eventos/interclasses" },
      { nome: "Reuniões e atas", destino: "/eventos/reunioes" },
      { nome: "Projetos", destino: "/projetos" },
    ],
  },
  { nome: "Transparência", destino: "/transparencia" },
  {
    nome: "Participe",
    destino: "/sugestoes",
    subitens: [
      { nome: "Enviar sugestão", destino: "/sugestoes" },
      { nome: "Propor um projeto", destino: "/sugestoes#projeto" },
      { nome: "Fale conosco", destino: "/contato" },
    ],
  },
  { nome: "Documentos", destino: "/documentos" },
  {
    nome: "Mais",
    destino: "/mapa-do-colegio",
    subitens: [
      { nome: "Mapa do Colégio", destino: "/mapa-do-colegio" },
      { nome: "Cantina", destino: "/cantina" },
    ],
  },
];

// chave usada no navegador para guardar o tamanho maior do texto
const chaveTextoMaior = "gecep_texto_maior";
let textoMaiorMemoria = false;
const ouvintesTextoMaior = new Set<() => void>();

function lerTextoMaior() {
  try {
    return window.localStorage.getItem(chaveTextoMaior) === "1";
  } catch {
    return textoMaiorMemoria;
  }
}

function inscreverTextoMaior(ouvinte: () => void) {
  ouvintesTextoMaior.add(ouvinte);
  const aoMudar = (evento: StorageEvent) => {
    if (evento.key === chaveTextoMaior || evento.key === null) ouvinte();
  };
  window.addEventListener("storage", aoMudar);
  return () => {
    ouvintesTextoMaior.delete(ouvinte);
    window.removeEventListener("storage", aoMudar);
  };
}

function alterarTextoMaior(ativo: boolean) {
  textoMaiorMemoria = ativo;
  document.documentElement.classList.toggle("texto-maior", ativo);
  try {
    if (ativo) window.localStorage.setItem(chaveTextoMaior, "1");
    else window.localStorage.removeItem(chaveTextoMaior);
  } catch {
    // se o armazenamento estiver bloqueado, funciona só nesta sessão da página
  }
  for (const ouvinte of ouvintesTextoMaior) ouvinte();
}

// cria o identificador de um submenu
function idDoSubmenu(nome: string) {
  // limpa acentos e caracteres especiais
  return `submenu-${nome
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")}`;
}

// monta a estrutura comum do portal
export default function EstruturaPortal({
  children,
  modulosIniciais,
}: {
  children: ReactNode;
  modulosIniciais: ModulosPortal;
}) {
  const [modulos, setModulos] = useState(modulosIniciais);
  const menuVisivel = itensMenu
    .filter((item) => item.destino !== "/calendario" || modulos.calendario)
    .map((item) =>
      item.nome === "Mais"
        ? {
            ...item,
            subitens: item.subitens?.filter(
              (subitem) => subitem.destino !== "/cantina" || modulos.cantina,
            ),
          }
        : item,
    );
  // reflete as chaves salvas no painel sem precisar sair da sessão
  useEffect(() => {
    const controle = new AbortController();
    const atualizar = () => {
      fetch("/api/modulos", { signal: controle.signal, cache: "no-store" })
        .then(async (resposta) => {
          if (resposta.ok) setModulos((await resposta.json()).modulos);
        })
        .catch(() => {});
    };
    window.addEventListener("gecep-modulos-atualizados", atualizar);
    return () => {
      controle.abort();
      window.removeEventListener("gecep-modulos-atualizados", atualizar);
    };
  }, []);
  // lê a página atual
  const caminhoAtual = usePathname();
  // prepara a navegação entre páginas
  const navegador = useRouter();
  // controla o menu principal
  const [menuAberto, setMenuAberto] = useState(false);
  // controla o submenu aberto
  const [submenuAberto, setSubmenuAberto] = useState<string | null>(null);
  // controla o tamanho do texto sem divergir do html vindo do servidor nem oscilar a classe inicial
  const textoMaior = useSyncExternalStore(inscreverTextoMaior, lerTextoMaior, () => false);
  useEffect(() => {
    const ativo = lerTextoMaior();
    if (document.documentElement.classList.contains("texto-maior") !== ativo) {
      document.documentElement.classList.toggle("texto-maior", ativo);
    }
  }, [textoMaior]);
  // guarda o texto da busca
  const [busca, setBusca] = useState("");
  // permite devolver o foco ao botão ao fechar o menu móvel com escape
  const botaoMenuCelular = useRef<HTMLButtonElement>(null);

  // fecha submenu (inclusive aberto só pelo ponteiro) ou menu móvel com escape
  useEffect(() => {
    if (!menuAberto && !submenuAberto) return;
    function fecharComEscape(evento: KeyboardEvent) {
      if (evento.key !== "Escape") return;
      evento.preventDefault();
      if (submenuAberto) {
        const item = document.querySelector<HTMLLIElement>(".item-menu.submenu-aberto");
        const focoDentro = item?.contains(document.activeElement);
        setSubmenuAberto(null);
        if (focoDentro) {
          item?.querySelector<HTMLButtonElement>(".botao-submenu")?.focus();
        }
        return;
      }
      setMenuAberto(false);
      botaoMenuCelular.current?.focus();
    }
    document.addEventListener("keydown", fecharComEscape);
    return () => document.removeEventListener("keydown", fecharComEscape);
  }, [menuAberto, submenuAberto]);

  // limpa os menus ao mudar entre a navegação de celular e a de computador
  useEffect(() => {
    const telaCelular = window.matchMedia("(max-width: 780px)");
    function limparMenus() {
      setMenuAberto(false);
      setSubmenuAberto(null);
    }
    telaCelular.addEventListener("change", limparMenus);
    return () => telaCelular.removeEventListener("change", limparMenus);
  }, []);

  // envia a busca para a página de notícias
  function enviarBusca(evento: FormEvent<HTMLFormElement>) {
    if (evento.defaultPrevented) return;
    evento.preventDefault();
    const texto = busca.trim();
    if (caminhoAtual === "/noticias") {
      window.dispatchEvent(new CustomEvent("gecep-busca-noticias", { detail: { busca: texto } }));
    } else {
      navegador.push(texto ? `/noticias?busca=${encodeURIComponent(texto)}` : "/noticias");
    }
    fecharMenu();
  }

  // fecha todos os menus
  function fecharMenu() {
    setMenuAberto(false);
    setSubmenuAberto(null);
  }

  // abre ou fecha o menu principal
  function alternarMenuPrincipal() {
    const abrir = !menuAberto;
    setMenuAberto(abrir);
    if (!abrir) setSubmenuAberto(null);
  }

  // aplica as opções de acessibilidade
  return (
    <div id="topo" className={textoMaior ? "texto-maior" : ""}>
      {/* link para pular o cabeçalho */}
      <a className="pular-conteudo" href="#conteudo">
        Ir para o conteúdo
      </a>

      {/* barra de cima */}
      <div className="barra-governo">
        <div className="barra-governo-conteudo" aria-hidden="true" />
        {/* botões de acessibilidade */}
        <div className="atalhos-acessibilidade" role="region" aria-label="Opções de acessibilidade">
          <button
            type="button"
            onClick={() => alterarTextoMaior(true)}
            aria-pressed={textoMaior}
            title="Aumentar o texto"
          >
            <span aria-hidden="true">A+</span>
            <span className="somente-leitor">Aumentar o texto</span>
          </button>
          <button
            type="button"
            onClick={() => alterarTextoMaior(false)}
            aria-pressed={!textoMaior}
            title="Diminuir o texto para o tamanho normal"
          >
            <span aria-hidden="true">A</span>
            <span className="somente-leitor">Diminuir o texto para o tamanho normal</span>
          </button>
        </div>
      </div>

      {/* logos e busca */}
      <header className="cabecalho-principal">
        <div className="limite cabecalho-conteudo">
          {/* botão do menu no celular */}
          <button
            ref={botaoMenuCelular}
            className="botao-menu-celular"
            type="button"
            onClick={alternarMenuPrincipal}
            aria-expanded={menuAberto}
            aria-controls="menu-principal"
          >
            <span aria-hidden="true">{menuAberto ? "×" : "☰"}</span>
            <span className="somente-leitor">{menuAberto ? "Fechar menu" : "Abrir menu"}</span>
          </button>

          {/* abre os links do menu só ao clicar para poupar dados em cada página */}
          <Link
            prefetch={false}
            className="marca-colegio"
            href="/"
            onClick={fecharMenu}
            aria-label="Página inicial do GECEP"
          >
            <ImagemPortal
              loading="eager"
              src="/brasao-cep-v1.png"
              alt="Brasão do Colégio Estadual do Paraná"
            />
          </Link>

          <div className="divisor-marcas" aria-hidden="true" />

          {/* marca do grêmio */}
          <Link
            prefetch={false}
            className="marca-gecep"
            href="/"
            onClick={fecharMenu}
            aria-label="GECEP — página inicial"
          >
            <ImagemPortal
              loading="eager"
              src="/logo-gecep-cabecalho-v1.webp"
              alt="GECEP — Grêmio Estudantil do Colégio Estadual do Paraná"
            />
          </Link>

          {/* busca nas notícias */}
          <form className="caixa-busca" role="search" onSubmit={enviarBusca}>
            <label className="somente-leitor" htmlFor="busca-site">
              Buscar nas notícias
            </label>
            <input
              id="busca-site"
              type="search"
              value={busca}
              onChange={(evento) => setBusca(evento.target.value)}
              placeholder="Buscar nas notícias"
            />
            <button type="submit" aria-label="Buscar">
              ⌕
            </button>
          </form>
        </div>
      </header>

      {/* menu azul */}
      <nav
        id="menu-principal"
        className={`menu-principal ${menuAberto ? "menu-aberto" : ""}`}
        aria-label="Navegação principal"
        onKeyDown={(evento) => {
          if (evento.key === "Escape") {
            evento.preventDefault();
            fecharMenu();
            if (menuAberto) botaoMenuCelular.current?.focus();
          }
        }}
      >
        <ul className="limite lista-menu">
          {/* links e submenus da navegação */}
          {menuVisivel.map((item) => {
            /* reúne todos os caminhos ligados ao item */
            const destinosRelacionados = [
              item.destino,
              ...(item.subitens?.map((subitem) => subitem.destino.split("#")[0]) ?? []),
            ];
            /* verifica se o item representa a página atual */
            const ativo =
              item.destino === "/"
                ? caminhoAtual === "/"
                : destinosRelacionados.some(
                    (destino) => caminhoAtual === destino || caminhoAtual.startsWith(`${destino}/`),
                  );

            /* mostra os estados visuais do item */
            /* responde ao uso do mouse e do teclado */
            return (
              <li
                className={`item-menu ${item.subitens ? "item-menu-tem-submenu" : ""} ${submenuAberto === item.nome ? "submenu-aberto" : ""} ${ativo ? "item-menu-ativo" : ""}`}
                onPointerEnter={(evento) => {
                  // abre ao passar o mouse apenas no menu de computador
                  if (
                    evento.pointerType === "mouse" &&
                    window.matchMedia("(min-width: 781px)").matches
                  ) {
                    setSubmenuAberto(item.subitens ? item.nome : null);
                  }
                }}
                onPointerLeave={(evento) => {
                  if (
                    evento.pointerType === "mouse" &&
                    !evento.currentTarget.contains(document.activeElement)
                  ) {
                    setSubmenuAberto((atual) => (atual === item.nome ? null : atual));
                  }
                }}
                onBlur={(evento) => {
                  if (!evento.currentTarget.contains(evento.relatedTarget as Node | null)) {
                    setSubmenuAberto((atual) => (atual === item.nome ? null : atual));
                  }
                }}
                onKeyDown={(evento) => {
                  if (item.subitens && evento.key === "Escape") {
                    evento.preventDefault();
                    evento.stopPropagation();
                    setSubmenuAberto(null);
                    evento.currentTarget
                      .querySelector<HTMLButtonElement>(".botao-submenu")
                      ?.focus();
                  }
                }}
                key={item.nome}
              >
                <Link
                  prefetch={false}
                  href={item.destino}
                  onClick={fecharMenu}
                  onFocus={() => {
                    // no celular a abertura fica apenas no botão da seta
                    if (item.subitens && window.matchMedia("(min-width: 781px)").matches) {
                      setSubmenuAberto(item.nome);
                    }
                  }}
                  aria-current={!item.subitens && ativo ? "page" : undefined}
                >
                  {item.nome}
                </Link>
                {/* botão e links do submenu */}
                {item.subitens && (
                  <>
                    <button
                      className="botao-submenu"
                      type="button"
                      aria-haspopup="true"
                      aria-expanded={submenuAberto === item.nome}
                      aria-controls={idDoSubmenu(item.nome)}
                      aria-label={`${submenuAberto === item.nome ? "Fechar" : "Abrir"} submenu ${item.nome}`}
                      onClick={() =>
                        setSubmenuAberto((atual) => (atual === item.nome ? null : item.nome))
                      }
                    >
                      <span aria-hidden="true">▾</span>
                    </button>
                    <ul className="submenu" id={idDoSubmenu(item.nome)}>
                      {item.subitens.map((subitem) => {
                        const destinoSemAncora = subitem.destino.split("#")[0];
                        const paginaAtual =
                          !subitem.destino.includes("#") &&
                          (destinoSemAncora === item.destino
                            ? caminhoAtual === destinoSemAncora
                            : caminhoAtual === destinoSemAncora ||
                              caminhoAtual.startsWith(`${destinoSemAncora}/`));
                        return (
                          <li key={subitem.nome}>
                            <Link
                              prefetch={false}
                              href={subitem.destino}
                              onClick={fecharMenu}
                              aria-current={paginaAtual ? "page" : undefined}
                            >
                              {subitem.nome}
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      </nav>

      {/* conteúdo específico da página */}
      {children}

      {/* rodapé do portal */}
      <footer className="rodape">
        <div className="limite rodape-conteudo">
          {/* identificação do grêmio */}
          <div className="marcas-rodape">
            <ImagemPortal src="/logo-gecep-rodape-v1.webp" alt="Símbolo do GECEP" />
            <div>
              <strong>GECEP</strong>
              <span>Grêmio Estudantil do Colégio Estadual do Paraná</span>
            </div>
          </div>
          {/* endereço do colégio */}
          <div className="endereco-rodape">
            <strong>Colégio Estadual do Paraná — CEP</strong>
            <span>Av. João Gualberto, 250 — Alto da Glória</span>
            <span>80030-000 — Curitiba — PR</span>
            <a href="https://www.cep.pr.gov.br/" target="_blank" rel="noreferrer">
              Site oficial do colégio ↗
            </a>
          </div>
          {/* links de participação */}
          <div className="redes-rodape">
            <strong>Acompanhe e participe</strong>
            <a href="https://www.instagram.com/gecep_oficial/" target="_blank" rel="noreferrer">
              Instagram · @gecep_oficial
            </a>
            <Link prefetch={false} href="/sugestoes">Envie uma sugestão</Link>
            <Link prefetch={false} href="/contato">Fale com o GECEP</Link>
            <Link prefetch={false} href="/privacidade">Privacidade</Link>
            <Link prefetch={false} href="/painel">Painel da gestão</Link>
          </div>
        </div>
        <div className="rodape-final">
          <div className="limite">
            <span>Portal do Grêmio Estudantil do Colégio Estadual do Paraná</span>
            <span>Informação, participação e transparência</span>
          </div>
        </div>
      </footer>

      {/* botão de cima */}
      <div role="region" aria-label="Atalho para voltar ao topo">
        <a className="botao-voltar-topo" href="#topo" aria-label="Voltar ao início da página">
          ↑
        </a>
      </div>
    </div>
  );
}
