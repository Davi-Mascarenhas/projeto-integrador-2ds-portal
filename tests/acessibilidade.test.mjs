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

test("botão do jogo na chave usa o texto visível com situação, placar, vencedor, data e Abrir detalhes oculto", () => {
  const fonte = ler("app/componentes/ChaveInterativa.tsx");
  const blocoBotao = fonte.slice(fonte.indexOf('className="ic-abrir-jogo"'));
  assert.doesNotMatch(
    blocoBotao.slice(0, 350),
    /aria-label=/,
    "botão .ic-abrir-jogo não deve substituir o conteúdo com aria-label",
  );
  assert.match(
    blocoBotao.slice(0, 350),
    /somente-leitor[^>]*>[^<]*Abrir detalhes/,
    "botão .ic-abrir-jogo deve incluir 'Abrir detalhes' em texto oculto",
  );
  // vencedor deve ser anunciado em texto oculto
  assert.match(
    fonte,
    /somente-leitor[^>]*>[^<]*(Vencedor|Classificado)/,
    "ChaveInterativa deve expor o vencedor em texto oculto",
  );
});

test("editor de chaves garante altura mínima de 24 px nas linhas clicáveis sem alterar a chave pública", () => {
  const fonte = ler("app/componentes/ChaveInterativa.tsx");
  assert.match(
    fonte,
    /trocar\s*\?[^;]*24/,
    "ChaveInterativa deve impor zoom mínimo no modo editor (trocar) para manter linha >= 24 px",
  );
});

test("ArquivoAnual e PeriodoGestao devolvem o foco a quem abriu ou ao título da seção", () => {
  for (const arquivo of [
    "app/componentes/ArquivoAnual.tsx",
    "app/componentes/PeriodoGestao.tsx",
  ]) {
    const fonte = ler(arquivo);
    assert.match(
      fonte,
      /useLayoutEffect/,
      `${arquivo} deve gerenciar abertura/fechamento em useLayoutEffect`,
    );
    assert.match(fonte, /\.focus\(/, `${arquivo} deve devolver o foco ao fechar`);
    assert.match(
      fonte,
      /isConnected/,
      `${arquivo} deve conferir se o botão de origem ainda está na tela`,
    );
    assert.match(fonte, /h1/, `${arquivo} deve levar o foco ao título da seção se a origem sumiu`);
  }
});

test("CheckboxComAjuda permite alcançar a dica com o ponteiro e EstruturaPortal fecha submenu com Esc", () => {
  const ajuda = ler("app/componentes/CheckboxComAjuda.tsx");
  assert.match(ajuda, /role="tooltip"/);
  const trechoTooltip = ajuda.slice(ajuda.indexOf("createPortal("));
  assert.match(
    trechoTooltip,
    /on(Mouse|Pointer)Enter/,
    "o elemento tooltip deve manter-se aberto quando o ponteiro passa sobre ele",
  );

  const estrutura = ler("app/componentes/EstruturaPortal.tsx");
  assert.match(
    estrutura,
    /useEffect\([\s\S]*?submenuAberto[\s\S]*?Escape/,
    "EstruturaPortal deve escutar Escape no documento enquanto houver submenu aberto",
  );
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

test("formulário de participação tem autocomplete='name', regiões de aviso fixas e não envia nome quando anônimo", async (t) => {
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

  const fonte = ler("app/componentes/FormularioParticipacao.tsx");
  assert.match(fonte, /nome:\s*anonimo\s*\?\s*""\s*:/, "envio anônimo nunca deve enviar o nome");
  assert.match(fonte, /\.focus\(/, "foco deve ir para a confirmação após o envio");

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

test("estrutura de títulos e marcos: Notícias sem pulo para h3, Calendário do painel com h1, atalhos em marco e A+ preservado", async (t) => {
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

  // lista de jogos do interclasse não usa h3 sem h2
  const interclasses = ler("app/componentes/InterclassesPublicos.tsx");
  const blocoLista = interclasses.slice(
    interclasses.indexOf("function ListaPartidas("),
    interclasses.indexOf("function TabelaClassificacao("),
  );
  assert.doesNotMatch(blocoLista, /<h3>/, "ListaPartidas não deve pular de h1 para h3");

  // lista de notícias mantém cartões em h2 e leva o foco de "Ver mais notícias" para h2 a
  const listaNoticias = ler("app/componentes/ListaNoticias.tsx");
  assert.match(listaNoticias, /nivelTitulo="h2"/, "ListaNoticias deve renderizar cartões com nivelTitulo='h2'");
  assert.match(
    listaNoticias,
    /querySelectorAll<HTMLElement>\("h2 a"\)/,
    "ListaNoticias deve focar h2 a ao carregar mais notícias",
  );

  // abas Calendário escolar e Mensagens do painel têm h1
  const calPainel = ler("app/componentes/PainelCalendarioEscolar.tsx");
  assert.match(
    calPainel,
    /<h1[^>]*>Calendário escolar<\/h1>/,
    "PainelCalendarioEscolar deve ter h1",
  );
  const msgPainel = ler("app/componentes/PainelMensagens.tsx");
  assert.match(msgPainel, /<h1>Mensagens recebidas<\/h1>/, "PainelMensagens deve ter h1");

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

test("painel mantém região de alerta fixa para falhas de arquivar/excluir após troca de seção e limpa erros ao trocar", async (t) => {
  const portal = await abrirPortalMemoria();
  t.after(() => portal.fechar());
  const html = await (await portal.chamar("/painel", { esperado: 200 })).text();
  const conteudo = html.slice(html.indexOf('class="conteudo-painel"'));
  assert.match(
    conteudo,
    /^class="conteudo-painel"><div role="alert" aria-atomic="true">/,
    "região de alerta para falhas atrasadas de arquivar/excluir deve existir no topo de .conteudo-painel",
  );

  const fonte = ler("app/componentes/PainelAdministrativo.tsx");
  const corpoTroca = fonte.match(/async function prepararTroca\(\)[\s\S]*?\n  \}/)?.[0] ?? "";
  assert.match(corpoTroca, /setErro\(""\)/, "prepararTroca deve limpar erro antigo em toda troca de seção");
  assert.doesNotMatch(
    corpoTroca,
    /setErroLista\(""\)/,
    "prepararTroca não deve limpar erroLista para preservar falhas de carregamento ao trocar abas de Documentos",
  );
  assert.match(corpoTroca, /setAvisoAcao\(null\)/, "prepararTroca deve limpar avisoAcao na próxima troca de seção");
  const corpoTrocarTipo = fonte.match(/async function trocarTipo\([\s\S]*?\n  \}/)?.[0] ?? "";
  assert.match(corpoTrocarTipo, /setErroLista\(""\)/, "trocarTipo deve limpar erroLista ao trocar de tipo");
  assert.match(fonte, /Não foi possível excluir “\$\{item\.titulo\}”/, "falha atrasada de exclusão deve citar o título do item");
  assert.match(fonte, /Não foi possível arquivar “\$\{item\.titulo\}”/, "falha atrasada de arquivamento deve citar o título do item");
});
