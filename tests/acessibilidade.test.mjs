import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { tiposDia } from "../app/servicos/tipos.ts";
import { abrirPortalMemoria } from "./apoio/portal-memoria.mjs";
import { comRelogio } from "./apoio/relogio.mjs";

function ler(caminho) {
  return readFileSync(new URL(`../${caminho}`, import.meta.url), "utf8");
}

function listarTsx(pasta = "app") {
  const raiz = new URL(`../${pasta}`, import.meta.url);
  const saida = [];
  for (const entrada of readdirSync(raiz)) {
    const relativo = path.posix.join(pasta, entrada);
    const completo = new URL(`../${relativo}`, import.meta.url);
    if (statSync(completo).isDirectory()) saida.push(...listarTsx(relativo));
    else if (entrada.endsWith(".tsx")) saida.push(relativo);
  }
  return saida.sort();
}

test("calendário de julho de 2026 mostra abreviação em todo tipo de dia e na legenda, e nome começa por 1 de", async (t) => {
  await comRelogio("2026-07-15T12:00:00-03:00", async () => {
    const portal = await abrirPortalMemoria();
    t.after(() => portal.fechar());
    const html = await (
      await portal.chamar("/calendario", { jar: new Map(), esperado: 200 })
    ).text();

    // abreviações visíveis para julho de 2026 (letivo, recesso, planejamento, sem_aula)
    assert.match(html, />rec\.</, "julho de 2026 deve mostrar abreviação rec.");
    assert.match(html, />plan\.</, "julho de 2026 deve mostrar abreviação plan.");
    assert.match(html, />sem</, "julho de 2026 deve mostrar abreviação sem");

    // legenda traz todos os tipos e suas abreviações (inclusive cons. e férias)
    const legenda = html.match(/<div class="legenda-escolar">[\s\S]*?<\/div>/)?.[0] ?? "";
    assert.ok(legenda, "legenda do calendário deve estar presente");
    for (const nome of Object.values(tiposDia)) {
      assert.ok(legenda.includes(nome), `legenda deve conter ${nome}`);
    }
    for (const abrev of ["aula", "feriado", "rec.", "plan.", "cons.", "férias", "sem"]) {
      assert.ok(legenda.includes(abrev), `legenda deve conter abreviação ${abrev}`);
    }

    // nome acessível começa pelo número visível sem zero à esquerda e informa o tipo
    assert.match(
      html,
      /<span>1<\/span><span class="somente-leitor"> de julho de 2026, Dia letivo, com aulas<\/span>/,
      "dia 1 deve começar por '1 de ' sem zero à esquerda",
    );
    assert.match(
      html,
      /<span>11<\/span><span class="somente-leitor"> de julho de 2026, Recesso escolar<\/span>/,
      "dia 11 deve informar Recesso escolar",
    );
    assert.match(
      html,
      /<span>23<\/span><span class="somente-leitor"> de julho de 2026, Estudo e planejamento<\/span>/,
      "dia 23 deve informar Estudo e planejamento",
    );

    // região de anúncio da troca de mês presente no componente
    const mes = html.match(/<div class="mes-escolar">[\s\S]*?<div class="semana-escolar">/)?.[0] ?? "";
    assert.match(
      mes,
      /aria-live="polite"/,
      "GradeMesEscolar deve possuir região aria-live para anunciar troca de mês",
    );
  });
});

test("menu do painel expõe exatamente um aria-current='page'", async (t) => {
  const portal = await abrirPortalMemoria();
  t.after(() => portal.fechar());
  const html = await (await portal.chamar("/painel", { esperado: 200 })).text();
  const nav = html.match(/<nav aria-label="Seções do painel">[\s\S]*?<\/nav>/)?.[0] ?? "";
  assert.ok(nav, "menu lateral do painel deve estar presente");
  const atuais = nav.match(/aria-current="page"/g) ?? [];
  assert.equal(
    atuais.length,
    1,
    `menu do painel deve ter exatamente um aria-current="page", achou ${atuais.length}`,
  );
});

test("formulário de participação tem autocomplete='name', regiões de aviso fixas e o servidor não guarda nome quando anônimo", async (t) => {
  const portal = await abrirPortalMemoria();
  t.after(() => portal.fechar());
  const visitante = new Map();
  const html = await (
    await portal.chamar("/sugestoes", { jar: visitante, esperado: 200 })
  ).text();
  assert.match(
    html,
    /<input[^>]*name="nome"[^>]*autocomplete="name"|<input[^>]*autocomplete="name"[^>]*name="nome"/i,
    "campo Nome deve expor autocomplete='name'",
  );

  const form = html.match(/<form class="formulario-participacao"[\s\S]*?<\/form>/)?.[0] ?? "";
  assert.ok(form, "formulário de participação deve estar presente");
  assert.match(form, /role="status"/, "região de status deve existir no formulário antes do envio");
  assert.match(form, /role="alert"/, "região de alerta deve existir no formulário antes do envio");

  // mesmo se o corpo incluir nome junto com anonimo=true, o servidor descarta o nome
  const resposta = await portal.chamar("/api/mensagens", {
    method: "POST",
    jar: visitante,
    esperado: 201,
    corpo: {
      nome: "Nome Preenchido Sozinho",
      turma: "2DS",
      assunto: "Sugestão",
      titulo: "Relato anônimo de verificação",
      mensagem: "Conteúdo anônimo para confirmar que o nome não é guardado.",
      tipoContato: "email",
      contato: "aluno@exemplo.com",
      anonimo: true,
    },
  });
  const criado = await resposta.json();
  assert.ok(criado.protocolo);
  const lista = await (await portal.chamar("/api/mensagens?status=todas", { esperado: 200 })).json();
  const salva = (lista.mensagens ?? lista.itens ?? []).find((m) => m.protocolo === criado.protocolo);
  assert.ok(salva, "mensagem anônima deve existir no painel");
  assert.equal(salva.anonimo, true);
  assert.equal(salva.nome, "");
  assert.equal(salva.turma, "");
  assert.equal(salva.contato, "");
});

test("formulário de login tem região de aviso fixa, foco no erro, aria-describedby e aria-invalid, e nunca devolve a senha", async (t) => {
  const portal = await abrirPortalMemoria();
  t.after(() => portal.fechar());
  const visitante = new Map();

  const semErro = await (await portal.chamar("/login", { jar: visitante, esperado: 200 })).text();
  assert.match(semErro, /role="alert"/, "/login deve conter a região de aviso antes do envio");

  const comErro = await (
    await portal.chamar("/login?erro=1", { jar: visitante, esperado: 200 })
  ).text();
  const idErro = comErro
    .match(
      /<p[^>]*id="([^"]+)"[^>]*class="erro-login"|<p[^>]*class="erro-login"[^>]*id="([^"]+)"/,
    )
    ?.slice(1)
    .find(Boolean);
  assert.ok(idErro, "mensagem de erro de login deve ter um id");
  assert.match(comErro, /tabindex="-1"/i, "mensagem de erro de login deve poder receber foco");
  assert.ok(
    comErro.includes(`aria-describedby="${idErro}"`),
    "campos de login devem referenciar o erro por aria-describedby",
  );
  assert.match(
    comErro,
    /aria-invalid="true"/,
    "campos devem expor aria-invalid='true' em erro de login",
  );

  // erro real de POST /api/login nunca retorna a senha na URL nem no HTML
  const senhaSecreta = "SenhaErradaSuperSecreta99!";
  const postErro = await portal.chamar("/api/login", {
    method: "POST",
    jar: visitante,
    esperado: 303,
    formulario: {
      login: "naoexiste",
      senha: senhaSecreta,
      returnTo: "/painel",
    },
  });
  const destino = postErro.headers.get("location") ?? "";
  assert.equal(destino.includes(senhaSecreta), false, "senha nunca pode ir na URL");
  const destinoUrl = new URL(destino, "http://localhost");
  const paginaErro = await (
    await portal.chamar(`${destinoUrl.pathname}${destinoUrl.search}`, {
      jar: visitante,
      esperado: 200,
    })
  ).text();
  assert.equal(paginaErro.includes(senhaSecreta), false, "senha nunca pode voltar no HTML");
});

test("nenhum elemento sem papel (div, span, p, b, i, strong, small) usa aria-label em app/", () => {
  const proibidos = [];
  const padrao = /<(div|span|p|b|i|strong|small)\b([^>]*?)>/gs;
  for (const arquivo of listarTsx("app")) {
    const fonte = ler(arquivo);
    let m;
    while ((m = padrao.exec(fonte))) {
      if (/\baria-label\s*=/.test(m[2]) && !/\brole\s*=/.test(m[2])) {
        const linha = fonte.slice(0, m.index).split("\n").length;
        proibidos.push(`${arquivo}:${linha} <${m[1]}>`);
      }
    }
  }
  assert.deepEqual(proibidos, [], `elementos sem papel com aria-label:\n${proibidos.join("\n")}`);
});

test("tabelas roláveis usam contêiner com foco, papel e nome quando há rolagem", () => {
  for (const arquivo of [
    "app/componentes/TransparenciaInterativa.tsx",
    "app/componentes/ArquivoMovimentos.tsx",
    "app/componentes/RepresentantesPublicos.tsx",
    "app/componentes/ReunioesPublicas.tsx",
    "app/componentes/InterclassesPublicos.tsx",
  ]) {
    const fonte = ler(arquivo);
    assert.doesNotMatch(
      fonte,
      /<div[^>]*className="tabela-responsiva"(?![^>]*role=)/,
      `${arquivo} não deve deixar div.tabela-responsiva sem suporte de rolagem acessível`,
    );
  }
});

test("estrutura de títulos e marcos: Notícias sem pulo para h3, atalhos em marco e A+ preservado", async (t) => {
  const portal = await abrirPortalMemoria();
  t.after(() => portal.fechar());
  const visitante = new Map();

  // /noticias não pula de h1 para h3 nos cartões
  const htmlNoticias = await (
    await portal.chamar("/noticias", { jar: visitante, esperado: 200 })
  ).text();
  assert.match(htmlNoticias, /<h1[^>]*>Notícias<\/h1>/);
  assert.doesNotMatch(
    htmlNoticias,
    /<div class="corpo-noticia">[\s\S]*?<h3\b/,
    "/noticias não deve usar h3 direto sem h2 nos cartões",
  );

  // página inicial mantém h3 nos cartões abaixo de h2 "Notícias em destaque"
  const htmlInicio = await (await portal.chamar("/", { jar: visitante, esperado: 200 })).text();
  assert.match(htmlInicio, /<h2>Notícias em destaque<\/h2>/);

  // atalhos A+ e voltar ao topo estão dentro de áreas identificadas
  assert.match(
    htmlInicio,
    /class="atalhos-acessibilidade"[^>]*role="region"|role="region"[^>]*class="atalhos-acessibilidade"/,
    "atalhos A+ devem estar em uma área identificada (role='region')",
  );
  assert.match(
    htmlInicio,
    /<(?:nav|aside|div[^>]*role="region")[^>]*aria-label="[^"]*"[^>]*>\s*<a class="botao-voltar-topo"/,
    "link voltar ao topo deve estar dentro de uma área identificada",
  );

  // A+ continua aumentando exatamente 12,5%
  const baseCss = ler("app/estilos/base.css");
  assert.match(
    baseCss,
    /html:has\(#topo\.texto-maior\)\s*\{\s*font-size:\s*112\.5%;\s*--fator-texto:\s*1\.125;/,
  );
});

test("senha provisória mostra aviso que leva à ativação e não oferece botões recusados nas seções", async (t) => {
  const portal = await abrirPortalMemoria();
  t.after(() => portal.fechar());

  // cria conta titular provisória (presidente)
  const senhaProvisoria = "SenhaProvisoriaTeste99!";
  await portal.chamar("/api/acessos", {
    method: "POST",
    esperado: 201,
    corpo: {
      cargo: "presidente",
      nome: "Presidente Provisório",
      login: "presprov",
      novaSenha: senhaProvisoria,
      senhaAtual: portal.senhaAdmin,
      confirmado: true,
    },
  });

  // entra com a conta provisória
  const jarProv = new Map();
  const resLogin = await portal.chamar("/api/login", {
    method: "POST",
    jar: jarProv,
    esperado: 303,
    formulario: {
      login: "presprov",
      senha: senhaProvisoria,
      returnTo: "/painel",
    },
  });
  assert.match(resLogin.headers.get("location") ?? "", /\/painel/);

  const html = await (await portal.chamar("/painel", { jar: jarProv, esperado: 200 })).text();
  assert.match(html, /Conclua o primeiro acesso para continuar\./);
  assert.match(html, /Definir senha pessoal|Concluir primeiro acesso/i);
  assert.doesNotMatch(html, /\+ Novo |\+ Nova |Publicar no calendário/);

  const nav = html.match(/<nav aria-label="Seções do painel">[\s\S]*?<\/nav>/)?.[0] ?? "";
  const atuais = nav.match(/aria-current="page"/g) ?? [];
  assert.equal(atuais.length, 1, "menu com senha provisória deve ter exatamente um aria-current='page'");
});

test("painel mantém região de alerta fixa para falhas de arquivar/excluir após troca de seção", async (t) => {
  const portal = await abrirPortalMemoria();
  t.after(() => portal.fechar());
  const html = await (await portal.chamar("/painel", { esperado: 200 })).text();
  const conteudo = html.slice(html.indexOf('class="conteudo-painel"'));
  assert.match(
    conteudo,
    /^class="conteudo-painel"><div role="alert" aria-atomic="true">/,
    "região de alerta para falhas atrasadas de arquivar/excluir deve existir no topo de .conteudo-painel",
  );
});
