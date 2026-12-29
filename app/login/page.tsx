import ImagemPortal from "../componentes/ImagemPortal";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import FormularioLogin from "../componentes/FormularioLogin";
import { primeiroParametro } from "../conteudo/noticias-publicas";
import { loginValido, normalizarLogin } from "../lib/regras-acesso";
import { caminhoSeguro } from "../lib/sessao";

// define os dados da página de entrada
export const metadata: Metadata = {
  title: "Entrar no painel | GECEP",
  robots: { index: false, follow: false },
  alternates: null,
  openGraph: null,
};

// recupera o login só quando há erro e o valor segue exatamente o formato aceito
async function lerLoginTentativa(erro: string) {
  if (!erro) return "";
  const bruto = (await cookies()).get("gecep_login_tentativa")?.value;
  if (!bruto) return "";
  try {
    const texto = normalizarLogin(decodeURIComponent(bruto));
    return loginValido(texto) ? texto : "";
  } catch {
    return "";
  }
}

// monta a página de entrada do painel
export default async function PaginaLogin({
  searchParams,
}: {
  searchParams: Promise<{
    erro?: string | string[];
    returnTo?: string | string[];
    geral?: string | string[];
  }>;
}) {
  // recebe os dados enviados pela url
  const parametros = await searchParams;
  const erro = primeiroParametro(parametros.erro);
  const geral = primeiroParametro(parametros.geral);
  const destinoRecebido = primeiroParametro(parametros.returnTo);
  // escolhe uma página segura para o retorno
  const retorno = caminhoSeguro(destinoRecebido || "/painel");
  const loginInicial = await lerLoginTentativa(erro);

  return (
    <main id="conteudo" className="pagina-login">
      {/* cartão de entrada do painel */}
      <section className="cartao-login">
        <ImagemPortal loading="eager" src="/logo-gecep.webp" alt="Logo do GECEP" />
        <span className="rotulo-secao">ÁREA RESTRITA</span>
        <h1>Entrar no painel</h1>
        <p>Informe a senha do seu cargo para acessar o painel.</p>
        {/* formulário de acesso */}
        <FormularioLogin
          retorno={retorno}
          erro={erro || undefined}
          geralInicial={geral === "1"}
          loginInicial={loginInicial}
        />
        <Link prefetch={false} href="/">Voltar ao portal</Link>
      </section>
    </main>
  );
}
