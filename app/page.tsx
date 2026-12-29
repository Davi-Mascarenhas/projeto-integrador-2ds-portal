import "./estilos/noticias.css";
import ImagemPortal from "./componentes/ImagemPortal";
import type { Metadata } from "next";
import Link from "next/link";
import AgendaInicio from "./componentes/AgendaInicio";
import NoticiasInicio from "./componentes/NoticiasInicio";
import {
  lerDestaquesIniciais,
  lerSemInterromper,
  lerUltimoAno,
} from "./conteudo/consulta-publica";
import { listarProximosEventos } from "./eventos/banco/eventos";
import { carregarPublicacao, marcarLeitura } from "./eventos/pagina-publica";

// define os dados da tela inicial
export const metadata: Metadata = {
  title: "GECEP | Grêmio Estudantil do Colégio Estadual do Paraná",
  description:
    "Portal do GECEP com notícias, calendário, transparência, documentos e formas de participação estudantil.",
};

// reúne os atalhos principais da tela inicial
const atalhosPrincipais = [
  {
    icone: "▦",
    titulo: "Central de eventos",
    texto: "Atividades, interclasses, jogos, reuniões e atas.",
    destino: "/eventos",
  },
  {
    icone: "R$",
    titulo: "Portal da transparência",
    texto: "Entradas, despesas, relatórios e comprovantes.",
    destino: "/transparencia",
  },
  {
    icone: "✦",
    titulo: "Envie uma sugestão",
    texto: "Compartilhe demandas, propostas e ideias para o CEP.",
    destino: "/sugestoes",
  },
  {
    icone: "▤",
    titulo: "Notícias",
    texto: "Acompanhe ações, avisos e novidades do colégio e do grêmio.",
    destino: "/noticias",
  },
  {
    icone: "≡",
    titulo: "Documentos",
    texto: "Estatuto, atas, planos, relatórios e arquivos públicos.",
    destino: "/documentos",
  },
];

// reúne as áreas disponíveis no portal
const areasPortal = [
  {
    numero: "01",
    titulo: "O GECEP",
    texto: "História, objetivos, princípios e funcionamento da representação estudantil.",
    destino: "/o-gecep",
  },
  {
    numero: "02",
    titulo: "Gestão atual",
    texto: "Conheça a organização da diretoria e as responsabilidades de cada área.",
    destino: "/gestao",
  },
  {
    numero: "03",
    titulo: "CRT",
    texto: "Saiba como representantes de turma levam as demandas das salas ao grêmio.",
    destino: "/crt",
  },
  {
    numero: "04",
    titulo: "Projetos",
    texto: "Acompanhe iniciativas culturais, sociais, esportivas e educacionais.",
    destino: "/projetos",
  },
  {
    numero: "05",
    titulo: "Contato",
    texto: "Encontre os canais oficiais e saiba como conversar diretamente com o GECEP.",
    destino: "/contato",
  },
];

// lê o banco a cada visita para mostrar logo o que mudou no painel
export const dynamic = "force-dynamic";

// monta a tela inicial
export default async function Home() {
  const [noticias, eventos] = await Promise.all([
    lerDestaquesIniciais(),
    lerSemInterromper(() => carregarPublicacao(() => listarProximosEventos())),
  ]);
  const ultimoAno = await lerUltimoAno({ noticias });

  return (
    <main id="conteudo">
      {/* apresentação */}
      <section className="inicio-apresentacao">
        <div className="limite inicio-conteudo">
          <div className="inicio-texto">
            <span className="rotulo-secao">GRÊMIO ESTUDANTIL</span>
            <h1>A voz dos estudantes do Colégio Estadual do Paraná</h1>
            <p>
              Um portal para acompanhar decisões, projetos, eventos e recursos, participar da vida
              do colégio e manter o diálogo entre estudantes e representação.
            </p>
            <div className="botoes-inicio">
              <Link prefetch={false} className="botao-primario" href="/o-gecep">
                Conheça o GECEP
              </Link>
              <Link prefetch={false} className="botao-secundario" href="/sugestoes">
                Envie uma ideia
              </Link>
            </div>
          </div>

          <div className="inicio-marca" aria-hidden="true">
            <span className="orbita orbita-um" />
            <span className="orbita orbita-dois" />
            <ImagemPortal loading="eager" src="/logo-gecep.webp" alt="" />
            <small>Desde 1951</small>
          </div>
        </div>
      </section>

      {/* atalhos mais importantes */}
      <section className="secao-servicos" aria-labelledby="titulo-servicos">
        <div className="faixa-titulo">
          <div className="limite">
            <h2 id="titulo-servicos">Serviços para estudantes!</h2>
          </div>
        </div>
        <div className="limite grade-servicos">
          {/* cria um cartão para cada atalho */}
          {atalhosPrincipais.map((atalho) => (
            <Link
              prefetch={false}
              className="cartao-servico"
              href={atalho.destino}
              key={atalho.titulo}
            >
              <span className="icone-servico" aria-hidden="true">
                {atalho.icone}
              </span>
              <span>
                <strong>{atalho.titulo}</strong>
                <small>{atalho.texto}</small>
              </span>
              <span className="seta-servico" aria-hidden="true">
                ›
              </span>
            </Link>
          ))}
        </div>
      </section>

      {/* resumo do grêmio */}
      <section className="limite secao-introducao">
        <div className="introducao-titulo">
          <span className="rotulo-secao">SOBRE O GRÊMIO</span>
          <h2>Representação estudantil com autonomia, diálogo e participação</h2>
        </div>
        <div className="introducao-texto">
          <p>
            O GECEP é a instância de representação do corpo discente do Colégio Estadual do Paraná.
            Fundado em 1951, reúne estudantes para defender interesses coletivos, fortalecer a
            participação e construir projetos para a comunidade escolar.
          </p>
          <Link prefetch={false} href="/o-gecep">Conheça nossa história e funcionamento ›</Link>
        </div>
      </section>

      {/* caminhos do portal */}
      <section className="secao-cinza">
        <div className="limite">
          <div className="cabecalho-secao cabecalho-centralizado">
            <div>
              <span className="rotulo-secao">EXPLORE O PORTAL</span>
              <h2>Encontre rapidamente o que procura</h2>
              <p>Cada assunto agora possui sua própria página, com espaço para crescer.</p>
            </div>
          </div>
          <div className="grade-areas-portal">
            {/* cria um cartão para cada área */}
            {areasPortal.map((area) => (
              <Link prefetch={false} href={area.destino} className="cartao-area" key={area.titulo}>
                <span aria-hidden="true">{area.numero}</span>
                <h3>{area.titulo}</h3>
                <p>{area.texto}</p>
                <b>Entrar nesta área ›</b>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* notícias em destaque */}
      <NoticiasInicio iniciais={noticias} ultimoAno={ultimoAno} />

      {/* agenda resumida */}
      <AgendaInicio iniciais={marcarLeitura(eventos)} />

      {/* convite final */}
      <section className="limite convite-participacao">
        <ImagemPortal
          src="/logo-gecep-com-texto.webp"
          alt="GECEP — Grêmio Estudantil do Colégio Estadual do Paraná"
        />
        <div>
          <span className="rotulo-secao">SUA VOZ IMPORTA</span>
          <h2>O GECEP é feito com a participação dos estudantes</h2>
          <p>
            Envie uma demanda da turma, proponha um projeto ou compartilhe uma sugestão para o
            colégio.
          </p>
        </div>
        <Link prefetch={false} className="botao-primario" href="/sugestoes">
          Quero participar
        </Link>
      </section>

      {/* links rápidos do final da tela */}
      <section className="acesso-rapido" aria-labelledby="titulo-acesso-rapido">
        <div className="limite">
          <h2 id="titulo-acesso-rapido">Acesso Rápido</h2>
          <div className="links-acesso-rapido">
            <Link prefetch={false} href="/estatuto">§ Estatuto do GECEP</Link>
            <Link prefetch={false} href="/transparencia">ⓘ Transparência</Link>
            <Link prefetch={false} href="/crt">◎ Representação de turma</Link>
            <Link prefetch={false} href="/contato">✉ Fale com o GECEP</Link>
          </div>
        </div>
      </section>
    </main>
  );
}
