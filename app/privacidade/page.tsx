import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import CabecalhoPagina from "../componentes/CabecalhoPagina";
import { informacoesPrivacidade } from "../conteudo/privacidade";

// define os dados da página de privacidade
export const metadata: Metadata = {
  title: "Privacidade | GECEP",
  description: "Veja o que o portal do GECEP guarda, para que usa e quem pode ler.",
};

// separa cada assunto em um quadro com uma ideia por linha
function Assunto({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section>
      <div className="cabecalho-secao cabecalho-com-margem">
        <h2>{titulo}</h2>
      </div>
      <div className="lista-simples">{children}</div>
    </section>
  );
}

// explica só o que o portal faz e precisa mudar junto com ele
export default function PaginaPrivacidade() {
  const { responsavel, contato } = informacoesPrivacidade;

  return (
    <main id="conteudo">
      {/* cabeçalho da página */}
      <CabecalhoPagina
        titulo="Privacidade"
        resumo="Veja o que o portal guarda, para que usa e quem pode ler."
      />
      <article className="limite pagina-conteudo noticia-completa">
        {/* o aviso mais importante vem antes dos detalhes */}
        <p className="aviso-anonimato">
          <strong>Caso urgente ou de risco:</strong> não espere uma resposta pelo portal. Ninguém
          recebe um aviso na hora em que a mensagem chega. Fale direto com um adulto de confiança no
          colégio, como alguém da direção, da equipe pedagógica ou um professor.
        </p>

        <Assunto titulo="O que você envia no formulário">
          <p>Nome e turma, a não ser que você escolha não se identificar.</p>
          <p>Tipo de participação, título e mensagem.</p>
          <p>Um contato, só se você quiser: WhatsApp, telefone, e-mail, Instagram ou outro.</p>
          <p>
            O portal também guarda a data e a hora do envio e a etapa da mensagem: nova, em análise,
            respondida ou arquivada.
          </p>
          <p>
            A gestão do GECEP usa esses dados para ler e analisar a mensagem. Se você deixou um
            contato, ela pode usá-lo para responder. O assunto também pode ser levado ao setor do
            colégio que cuida dele.
          </p>
        </Assunto>

        <Assunto titulo="Se você não se identificar">
          <p>
            Nome, turma e contato não são enviados nem guardados. Por isso, a gestão não tem como
            responder. O tipo, o título, a mensagem, a data e a hora continuam guardados.
          </p>
          <p>
            O próprio texto pode mostrar quem você é. Evite nomes, turma, apelidos e detalhes que só
            você saberia contar.
          </p>
          <p>Se você mostrar o protocolo a alguém, essa pessoa saberá que a mensagem é sua.</p>
        </Assunto>

        <Assunto titulo="Quem pode ler as mensagens">
          <p>
            As mensagens não aparecem nas páginas públicas. Elas ficam no painel da gestão, que pede
            login e senha.
          </p>
          <p>
            Podem ler a administração geral do portal, a presidência, a vice-presidência e a
            diretoria de comunicação. A administração geral pode dar esse acesso a outros cargos.
          </p>
          <p>
            Quem cuida do banco de dados e das cópias de segurança também pode ter acesso às
            mensagens.
          </p>
        </Assunto>

        <Assunto titulo="Por quanto tempo ficam guardadas">
          <p>
            As mensagens são arquivadas e não são apagadas. O painel não tem opção para apagar uma
            mensagem. As próximas gestões também poderão ler o que foi enviado.
          </p>
        </Assunto>

        <Assunto titulo="Para que serve o protocolo">
          <p>
            O protocolo é o número da sua mensagem. Para falar sobre ela, informe esse número à
            gestão. O site não tem consulta de protocolo.
          </p>
        </Assunto>

        <Assunto titulo="Cookies e limites de envio">
          <p>
            Cookie é um pequeno registro que fica no seu navegador. O portal cria três e não usa
            cookies de propaganda nem de contagem de visitas.
          </p>
          <p>
            <strong>gecep_navegador</strong> guarda um código sorteado, sem o seu nome. Ele serve
            para contar envios e tentativas de entrada no painel. Vale por um ano e é renovado
            quando você abre o formulário ou a tela de login.
          </p>
          <p>
            <strong>gecep_sessao</strong> só existe para quem entra no painel da gestão. Vale por
            até oito horas.
          </p>
          <p>
            <strong>gecep_login_tentativa</strong> só aparece quando a entrada no painel não é
            aceita. Ele guarda o login digitado, sem a senha, para preencher o campo de novo. Vale
            por 60 segundos.
          </p>
          <p>
            Cada navegador pode enviar até três mensagens por hora. O portal também conta os envios
            e as tentativas de entrada feitos pela mesma rede de internet. Para isso, troca o
            endereço da rede por um código que muda todo dia. O endereço não é salvo no banco de
            dados.
          </p>
          <p>
            Esses contadores não guardam seu nome, sua mensagem nem o protocolo. Depois que vencem,
            ficam guardados por pelo menos mais um dia e são apagados na limpeza diária do portal.
          </p>
        </Assunto>

        <Assunto titulo="Gestão, representantes e reuniões">
          <p>
            <strong>Gestão:</strong> a página da equipe mostra nome completo, nome de exibição e
            cargo. Também pode mostrar turma, turno, foto, apresentação e contatos, quando
            cadastrados.
          </p>
          <p>
            <strong>Representantes de turma:</strong> o público vê o nome de exibição ou o primeiro
            nome com a inicial do sobrenome. Também vê turma, turno, função, período do mandato e
            observações públicas. O nome completo fica no painel. Os contatos só aparecem quando a
            gestão libera.
          </p>
          <p>
            <strong>Presenças em reuniões:</strong> o público só vê as que a gestão publica. Elas
            mostram o nome na forma curta, a turma, o turno, a função e a situação, como presente ou
            ausente. Membros da gestão aparecem com nome e cargo.
          </p>
          <p>
            Notícias, atas, fotos e documentos publicados também podem citar ou mostrar pessoas. Os
            registros da gestão, dos representantes e das reuniões que já foram publicados continuam
            arquivados e podem ser consultados por ano, a não ser que a gestão os retire do ar.
          </p>
        </Assunto>

        <Assunto titulo="Quem usa o painel">
          <p>
            Cada conta guarda nome, cargo, login e uma versão protegida da senha. O histórico do
            painel registra quem entrou, o cargo, o horário e as alterações feitas. Ele anota quando
            a etapa de uma mensagem muda, mas não copia o texto dela. Só a administração geral pode
            ver esse histórico.
          </p>
        </Assunto>

        <Assunto titulo="Onde os dados ficam">
          <p>
            O portal fica hospedado na Cloudflare, uma empresa de serviços de internet. O banco de
            dados e os arquivos enviados pela gestão ficam lá. Como em qualquer site, a hospedagem
            recebe dados técnicos do acesso, como o endereço de internet do aparelho.
          </p>
          <p>
            Algumas partes das páginas podem vir de outros sites, como o PDF do Estatuto hospedado
            no site do colégio ou imagens incluídas pela gestão por endereço externo. Esses sites
            também recebem dados técnicos do acesso. Ao abrir um link para fora, como o do
            Instagram, valem as regras do outro site.
          </p>
        </Assunto>

        <Assunto titulo="Correções e dúvidas">
          {responsavel && <p>Responsável pelos dados: {responsavel}</p>}
          {contato && <p>Contato: {contato}</p>}
          <p>
            Procure a gestão do GECEP para tirar dúvidas, pedir a correção de um dado seu ou pedir
            que algo sobre você saia do ar.
          </p>
          <p>
            O texto de uma mensagem enviada não pode ser alterado no painel. Para corrigir, envie
            outra mensagem e cite o protocolo da primeira.
          </p>
          <p>
            <Link prefetch={false} className="link-seta" href="/contato">
              Ver os canais da gestão ›
            </Link>
          </p>
        </Assunto>
      </article>
    </main>
  );
}
