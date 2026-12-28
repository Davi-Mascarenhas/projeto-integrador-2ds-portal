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
  const grande = () => Response.json({ erro: "Envio muito grande." }, { status: 413 });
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

// protege a navegação e evita guardar dados do painel no navegador
export function protegerResposta(resposta: Response, url: URL, politica = "") {
  const retorno = new Response(resposta.body, resposta);
  const cabecalhos = retorno.headers;
  cabecalhos.set("x-content-type-options", "nosniff");
  cabecalhos.set("x-frame-options", "SAMEORIGIN");
  cabecalhos.set("referrer-policy", "strict-origin-when-cross-origin");
  cabecalhos.set("permissions-policy", "camera=(), microphone=(), geolocation=()");
  if (url.protocol === "https:") cabecalhos.set("strict-transport-security", "max-age=31536000");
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
