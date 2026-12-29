import type { Metadata } from "next";
import { headers } from "next/headers";
import EstruturaPortal from "./componentes/EstruturaPortal";
import "./estilos/base.css";
import { obterModulos } from "./servicos/banco";
import { modulosPadrao } from "./servicos/tipos";
import { obterAmbiente } from "../worker/ambiente";
import {
  enderecoPortal,
  IMAGEM_PREVIA_DIMENSOES,
  IMAGEM_PREVIA_PADRAO,
} from "./lib/endereco-portal";
import { ehIndisponibilidadeServico } from "./lib/erros-api";
import { gerarCodigoOcorrencia, registrar, tipoDoErro } from "./lib/registro";

// define os dados principais do portal e ativa canônico e prévia quando há domínio oficial
export function generateMetadata(): Metadata {
  const base = enderecoPortal();
  const dados: Metadata = {
    title: "GECEP | Grêmio Estudantil do Colégio Estadual do Paraná",
    description:
      "Portal do Grêmio Estudantil do Colégio Estadual do Paraná: notícias, eventos, documentos e transparência.",
    icons: {
      icon: [{ url: "/icone-gecep-32-v1.png", sizes: "32x32", type: "image/png" }],
      apple: [{ url: "/icone-gecep-180-v1.png", sizes: "180x180", type: "image/png" }],
    },
  };
  if (base) {
    dados.metadataBase = base;
    dados.alternates = { canonical: "./" };
    dados.openGraph = {
      type: "website",
      locale: "pt_BR",
      siteName: "GECEP",
      url: "./",
      images: [{ url: IMAGEM_PREVIA_PADRAO, ...IMAGEM_PREVIA_DIMENSOES }],
    };
  }
  return dados;
}

// uma falha no banco não impede a página de abrir e mostrar o próprio aviso
async function lerModulos() {
  if (!obterAmbiente().DB) return modulosPadrao;
  try {
    return await obterModulos();
  } catch (erro) {
    const indisponivel = ehIndisponibilidadeServico(erro);
    registrar(indisponivel ? "servico_indisponivel" : "falha_interna", {
      rota: "/layout",
      status: indisponivel ? 503 : 500,
      id: gerarCodigoOcorrencia(),
      tipoErro: tipoDoErro(erro),
      ponto: "layout_modulos",
    });
    // sem a configuração os módulos que a gestão pode desligar ficam fora do menu
    return {
      ...modulosPadrao,
      calendario: false,
      cantina: false,
      merenda: false,
      apmf: false,
      gecep: false,
      robotica: false,
    };
  }
}

// aplica o tamanho maior antes da primeira pintura sem depender de hidratação
const scriptTextoMaior =
  'try{if(localStorage.getItem("gecep_texto_maior")==="1")document.documentElement.classList.add("texto-maior")}catch{}';

// reaproveita o código nonce já gerado pelo servidor para a política de segurança
async function lerNonce() {
  try {
    const politica = (await headers()).get("content-security-policy") ?? "";
    return politica.match(/'nonce-([^']+)'/)?.[1];
  } catch {
    return undefined;
  }
}

// monta a estrutura usada em todas as páginas
export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const [modulos, nonce] = await Promise.all([lerModulos(), lerNonce()]);
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <head>
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: scriptTextoMaior }} />
      </head>
      <body>
        {/* envolve a página com o cabeçalho e o rodapé */}
        <EstruturaPortal modulosIniciais={modulos}>{children}</EstruturaPortal>
      </body>
    </html>
  );
}
