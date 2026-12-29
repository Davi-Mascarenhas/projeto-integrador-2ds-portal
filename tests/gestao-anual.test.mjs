// confere autorização de ano, virada da gestão e materiais da chapa em um banco descartável
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { pdfCompleto } from "./apoio/amostras.mjs";
import { abrirPortalMemoria } from "./apoio/portal-memoria.mjs";
import { ativarTitular, entrarNoTeste } from "./apoio/aprovacoes.mjs";
import { anoDoPortal } from "../app/conteudo/periodos.ts";

const membro = {
  nome: "Integrante fictício",
  cargoChave: "apoio",
  vaga: "apoio",
  fotoUrl: "/foto.jpg",
};
const chapa = {
  nome: "Chapa fictícia",
  resumo: "Propostas e participação estudantil",
  votos: 600,
  votosValidos: 1000,
};

test("o próximo ano exige senha geral e a autorização não pode ser copiada pelo formulário", async () => {
  const portal = await abrirPortalMemoria();
  const { chamar, senhaAdmin, sqlite } = portal;
  const ano = anoDoPortal();
  const publicar = async (dados, senhaProximaGestao, esperado = 201) =>
    (
      await (
        await chamar("/api/conteudo", {
          method: "POST",
          esperado,
          corpo: { tipo: "membros", publicado: true, dados, senhaProximaGestao },
        })
      ).json()
    ).item;
  try {
    for (const periodo of [ano - 1, ano + 2])
      await publicar({ ...membro, ano: periodo }, senhaAdmin, 400);
    await publicar(
      { ...membro, ano: ano + 1, anoGestaoAutorizado: ano + 1, agendado: true },
      undefined,
      403,
    );
    await publicar({ ...membro, ano: ano + 1 }, "senha.incorreta", 403);
    await chamar("/api/equipe/proximo-ano", { method: "POST", corpo: { senha: senhaAdmin } });
    const futuro = await publicar({ ...membro, ano: ano + 1 }, senhaAdmin);
    assert.equal(futuro.ano, ano + 1);
    assert.equal(futuro.agendado, true);
    assert.equal(futuro.arquivadoAno, false);
    assert.equal(futuro.dados.anoGestaoAutorizado, undefined);
    assert.equal(futuro.dados.senhaProximaGestao, undefined);
    const salvo = sqlite
      .prepare("SELECT dados_json FROM conteudos WHERE id = ?")
      .get(futuro.id).dados_json;
    assert.equal(JSON.parse(salvo).anoGestaoAutorizado, ano + 1);
    assert.equal(salvo.includes(senhaAdmin), false);
    const atuais = (await (await chamar("/api/conteudo?tipo=membros", { jar: new Map() })).json())
      .itens;
    assert.equal(
      atuais.some((item) => item.id === futuro.id),
      false,
    );
    const seguintes = (
      await (await chamar(`/api/conteudo?tipo=membros&ano=${ano + 1}`, { jar: new Map() })).json()
    ).itens;
    assert.ok(seguintes.some((item) => item.id === futuro.id));
    const presencas = (await (await chamar("/api/equipe-presencas")).json()).itens;
    assert.equal(
      presencas.some((item) => item.id === futuro.id),
      false,
    );
    await publicar({ ...futuro.dados, nome: "Cópia" }, undefined, 403);
    const editado = await chamar("/api/conteudo", {
      method: "PUT",
      corpo: {
        id: futuro.id,
        tipo: "membros",
        publicado: true,
        dados: { ...futuro.dados, biografia: "Texto atualizado" },
      },
    });
    assert.equal((await editado.json()).item.agendado, true);
    const voltar = await chamar("/api/conteudo", {
      method: "PUT",
      corpo: {
        id: futuro.id,
        tipo: "membros",
        publicado: true,
        dados: { ...futuro.dados, ano },
      },
    });
    assert.equal((await voltar.json()).item.agendado, false);
    await chamar("/api/conteudo", {
      method: "PUT",
      esperado: 403,
      corpo: {
        id: futuro.id,
        tipo: "membros",
        publicado: true,
        dados: { ...futuro.dados, ano: ano + 1 },
      },
    });
  } finally {
    await portal.fechar();
  }
});

test("a senha de um presidente não substitui a senha geral e as tentativas têm limite", async () => {
  const portal = await abrirPortalMemoria();
  const { chamar, senhaAdmin } = portal;
  try {
    const senhaPresidente = "senha.presidente*2026";
    const provisoria = "senha.provisoria*2026";
    await chamar("/api/acessos", {
      method: "POST",
      esperado: 201,
      corpo: {
        cargo: "presidente",
        nome: "Presidente de teste",
        login: "presidente",
        novaSenha: provisoria,
        senhaAtual: senhaAdmin,
        confirmado: true,
      },
    });
    const titular = { login: "presidente", provisoria, senha: senhaPresidente };
    titular.sessaoProvisoria = await entrarNoTeste(chamar, titular.login, provisoria);
    await ativarTitular(chamar, titular);
    const { jar } = titular;
    await chamar("/api/equipe/proximo-ano", {
      method: "POST",
      esperado: 403,
      jar,
      corpo: { senha: senhaPresidente },
    });
    await chamar("/api/equipe/proximo-ano", { method: "POST", jar, corpo: { senha: senhaAdmin } });
    for (let tentativa = 0; tentativa < 5; tentativa++)
      await chamar("/api/equipe/proximo-ano", {
        method: "POST",
        esperado: 403,
        jar,
        corpo: { senha: "incorreta" },
      });
    await chamar("/api/equipe/proximo-ano", {
      method: "POST",
      esperado: 429,
      jar,
      corpo: { senha: senhaAdmin },
    });
    await chamar("/api/equipe/proximo-ano", {
      method: "POST",
      esperado: 401,
      jar: new Map(),
      corpo: { senha: senhaAdmin },
    });
  } finally {
    await portal.fechar();
  }
});

test("integrantes e chapa entram na gestão atual na virada e depois ficam no histórico", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-31T23:00:00Z") });
  const portal = await abrirPortalMemoria();
  const { chamar, senhaAdmin } = portal;
  try {
    const ids = [];
    for (const [tipo, dados] of [
      ["membros", membro],
      ["chapas", chapa],
    ]) {
      const resposta = await chamar("/api/conteudo", {
        method: "POST",
        esperado: 201,
        corpo: {
          tipo,
          publicado: true,
          dados: { ...dados, ano: 2027 },
          senhaProximaGestao: senhaAdmin,
        },
      });
      ids.push((await resposta.json()).item.id);
      assert.equal(
        (await (await chamar(`/api/conteudo?tipo=${tipo}`, { jar: new Map() })).json()).itens.some(
          (item) => ids.includes(item.id),
        ),
        false,
      );
    }
    t.mock.timers.setTime(new Date("2027-01-01T03:00:00Z").getTime());
    for (const tipo of ["membros", "chapas"]) {
      const atuais = (await (await chamar(`/api/conteudo?tipo=${tipo}`, { jar: new Map() })).json())
        .itens;
      const item = atuais.find((registro) => ids.includes(registro.id));
      assert.ok(item);
      assert.equal(item.agendado, false);
      assert.equal(item.arquivadoAno, false);
    }
    t.mock.timers.setTime(new Date("2028-01-01T03:00:00Z").getTime());
    for (const tipo of ["membros", "chapas"]) {
      assert.equal(
        (await (await chamar(`/api/conteudo?tipo=${tipo}`, { jar: new Map() })).json()).itens.some(
          (item) => ids.includes(item.id),
        ),
        false,
      );
      const arquivo = (
        await (await chamar(`/api/conteudo?tipo=${tipo}&ano=2027`, { jar: new Map() })).json()
      ).itens;
      assert.equal(arquivo.find((item) => ids.includes(item.id)).arquivadoAno, true);
    }
  } finally {
    await portal.fechar();
  }
});

test("a chapa guarda materiais, impede resultados inválidos e preserva o histórico publicado", async () => {
  const portal = await abrirPortalMemoria();
  const { chamar } = portal;
  async function enviar(nome, tipo, conteudo) {
    const arquivo = new FormData();
    arquivo.append("arquivo", new File([conteudo], nome, { type: tipo }));
    return (
      await (await chamar("/api/arquivos", { method: "POST", arquivo, esperado: 201 })).json()
    ).url;
  }
  const criar = async (dados, publicado = true, esperado = 201) =>
    (
      await (
        await chamar("/api/conteudo", {
          method: "POST",
          esperado,
          corpo: { tipo: "chapas", dados, publicado },
        })
      ).json()
    ).item;
  try {
    const png = await readFile("public/logo-gecep.png");
    const logoUrl = await enviar("logo-chapa.png", "image/png", png);
    const planoAcaoUrl = await enviar("plano-acao.pdf", "application/pdf", pdfCompleto());
    const fotoUrl = await enviar("foto-chapa.png", "image/png", png);
    assert.equal(
      (await (await chamar("/api/arquivos")).json()).itens.filter((item) =>
        [logoUrl, planoAcaoUrl, fotoUrl].includes(item.url),
      ).length,
      3,
    );
    await chamar(fotoUrl, { jar: new Map(), esperado: 401 });
    const dados = {
      ...chapa,
      logoUrl,
      planoAcaoUrl,
      fotos: [{ url: fotoUrl, descricao: "Foto fictícia da eleição" }],
      links: [{ titulo: "Resultado", url: "https://example.org/eleicao" }],
    };
    const item = await criar(dados);
    for (const url of [logoUrl, planoAcaoUrl, fotoUrl]) await chamar(url, { jar: new Map() });
    await criar(dados, true, 400);
    const rascunho = await criar(dados, false);
    await chamar(`/api/conteudo?id=${rascunho.id}`, { method: "DELETE" });
    await criar({ ...chapa, votos: 10.5 }, false, 400);
    await criar({ ...chapa, votos: 1001 }, false, 400);
    await criar(
      { ...chapa, links: [{ titulo: "Inválido", url: "javascript:alert(1)" }] },
      false,
      400,
    );
    await criar(
      { ...chapa, fotos: Array(7).fill({ url: fotoUrl, descricao: "Foto" }) },
      false,
      400,
    );
    await chamar(`/api/conteudo?id=${item.id}`, { method: "DELETE", esperado: 409 });
    await chamar("/api/conteudo", { method: "PUT", corpo: { id: item.id, acao: "arquivar" } });
    const publicos = (await (await chamar("/api/conteudo?tipo=chapas", { jar: new Map() })).json())
      .itens;
    assert.equal(
      publicos.some((registro) => registro.id === item.id),
      false,
    );
    await chamar(fotoUrl, { method: "DELETE", esperado: 409 });
    await chamar(planoAcaoUrl, { method: "DELETE", esperado: 409 });
    await chamar(`/api/conteudo?id=${item.id}`, { method: "DELETE", esperado: 409 });
    const arquivo = (await (await chamar("/api/conteudo?tipo=chapas&todos=1")).json()).itens.find(
      (registro) => registro.id === item.id,
    );
    assert.deepEqual(arquivo.dados.fotos, dados.fotos);
    assert.deepEqual(arquivo.dados.links, dados.links);
  } finally {
    await portal.fechar();
  }
});

test("a preparação acompanha os próximos anos sem depender de 2027", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2028-11-29T15:00:00Z") });
  const portal = await abrirPortalMemoria();
  try {
    const resposta = await portal.chamar("/api/conteudo", {
      method: "POST",
      esperado: 201,
      corpo: {
        tipo: "membros",
        dados: { ...membro, ano: 2029 },
        publicado: true,
        senhaProximaGestao: portal.senhaAdmin,
      },
    });
    const futuro = (await resposta.json()).item;
    assert.equal(futuro.agendado, true);
    assert.equal(futuro.ano, 2029);
    await portal.chamar("/api/conteudo", {
      method: "POST",
      esperado: 400,
      corpo: {
        tipo: "membros",
        dados: { ...membro, ano: 2027 },
        publicado: true,
        senhaProximaGestao: portal.senhaAdmin,
      },
    });
    await portal.chamar("/api/conteudo", {
      method: "POST",
      esperado: 400,
      corpo: {
        tipo: "membros",
        dados: { ...membro, ano: 2030 },
        publicado: true,
        senhaProximaGestao: portal.senhaAdmin,
      },
    });
  } finally {
    await portal.fechar();
  }
});
