import { origemValida } from "../app/lib/autorizacao";

// libera apenas os scripts do site e os que o servidor preparou para esta página
export function politicaDaPagina() {
  const codigo = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(18))));
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${codigo}'`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    "frame-src 'self' https://www.cep.pr.gov.br",
    "frame-ancestors 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; ");
}

// evita receber um arquivo inteiro no lugar de uma senha ou mensagem
export async function conferirEnvio(request: Request, caminho: string) {
  if (!origemValida(request)) return Response.json({ erro: "Origem inválida." }, { status: 403 });

  const limite =
    caminho === "/api/login"
      ? 16 * 1024
      : caminho === "/api/mensagens"
        ? 64 * 1024
        : 11 * 1024 * 1024;
  const erro =
    caminho === "/api/arquivos" ? "O arquivo deve ter no máximo 10 MB." : "Envio muito grande.";
  const grande = () => Response.json({ erro }, { status: 413 });
  const tamanho = request.headers.get("content-length");
  if (tamanho !== null && Number(tamanho) > limite) return grande();
  if (!request.body) return request;

  // conta os bytes também quando o navegador não informa o tamanho
  const leitor = request.body.getReader();
  const partes: Uint8Array<ArrayBuffer>[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await leitor.read();
    if (done) break;
    total += value.byteLength;
    if (total > limite) {
      void leitor.cancel();
      return grande();
    }
    partes.push(value.slice());
  }
  return new Request(request, { body: new Blob(partes) });
}

// envia a saída por um formulário que também funciona sem javascript
export const botaoSair = `<form method="post" action="/api/logout">
        <button style="padding: 0.75rem 1.5rem; font: inherit; cursor: pointer">Sair do painel</button>
      </form>`;

// monta os avisos que não dependem do banco nem das páginas do portal
export function paginaDeAviso(
  request: Request,
  titulo: string,
  conteudo: string,
  opcoes: { status: number; headers?: Record<string, string> },
  aba = titulo,
) {
  return new Response(
    request.method === "HEAD"
      ? null
      : `<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${aba} | GECEP</title>
  </head>
  <body style="margin: 0; padding: 3rem 1.5rem; font: 1.125rem/1.6 system-ui, sans-serif; text-align: center">
    <main>
      <h1>${titulo}</h1>
      ${conteudo}
    </main>
  </body>
</html>`,
    {
      ...opcoes,
      headers: {
        "cache-control": "private, no-store",
        "content-type": "text/html; charset=utf-8",
        ...opcoes.headers,
      },
    },
  );
}

// protege a navegação e evita guardar dados do painel no navegador
export function protegerResposta(resposta: Response, url: URL, politica = "") {
  const retorno = new Response(resposta.body, resposta);
  const cabecalhos = retorno.headers;
  cabecalhos.set("x-content-type-options", "nosniff");
  cabecalhos.set("x-frame-options", "SAMEORIGIN");
  cabecalhos.set("referrer-policy", "strict-origin-when-cross-origin");
  cabecalhos.set("permissions-policy", "camera=(), microphone=(), geolocation=()");
  if (url.protocol === "https:") cabecalhos.set("strict-transport-security", "max-age=31536000");
  if (/^\/(login|painel)([./]|$)/.test(url.pathname))
    cabecalhos.set("x-robots-tag", "noindex, nofollow");
  if (politica && cabecalhos.get("content-type")?.startsWith("text/html"))
    cabecalhos.set("content-security-policy", politica);
  if (
    politica ||
    /^\/(login|painel|api\/(login|logout|mensagens|acessos|senha-geral|cargos|historico-acessos))([./]|$)/.test(
      url.pathname,
    ) ||
    (url.pathname.startsWith("/api/") && !cabecalhos.has("cache-control"))
  )
    cabecalhos.set("cache-control", "private, no-store");
  return retorno;
}
