import type { Metadata } from "next";
import EstruturaPortal from "./componentes/EstruturaPortal";
import "./globals.css";
import "./eventos.css";
import "./painel-eventos.css";
import "./interclasses.css";
// mantém o estilo dos serviços junto da identidade visual do portal
import "./servicos.css";
import { obterModulos } from "./servicos/banco";
import { modulosPadrao } from "./servicos/tipos";
import { obterAmbiente } from "../worker/ambiente";
import {
  enderecoPortal,
  IMAGEM_PREVIA_DIMENSOES,
  IMAGEM_PREVIA_PADRAO,
} from "./lib/endereco-portal";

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
    console.error("Não foi possível ler as páginas ativas.", erro);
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

// monta a estrutura usada em todas as páginas
export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR">
      <body>
        {/* envolve a página com o cabeçalho e o rodapé */}
        <EstruturaPortal modulosIniciais={await lerModulos()}>{children}</EstruturaPortal>
      </body>
    </html>
  );
}
