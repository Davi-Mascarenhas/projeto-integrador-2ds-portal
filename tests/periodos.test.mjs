import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import * as periodos from "../app/conteudo/periodos.ts";
import {
  destaqueValido,
  anoDoPortal,
  anoInicial,
  anosDisponiveis,
  pertenceAoAno,
} from "../app/conteudo/periodos.ts";
import { abrirPortalMemoria } from "./apoio/portal-memoria.mjs";
import { pdfCompleto } from "./apoio/amostras.mjs";
import { comRelogio } from "./apoio/relogio.mjs";

// confere a navegação quando o ano muda e o histórico continua disponível
test("permite preparar 2027 e voltar aos anos que já têm publicações", () => {
  assert.deepEqual(
    anosDisponiveis(["2024-01-01", "2026-12-31"], "2027", 2027),
    [2028, 2027, 2026, 2024],
  );
  assert.equal(anoInicial("2027"), "2027");
  assert.equal(anoInicial("todos"), "todos");
  assert.equal(anoInicial("errado"), String(anoDoPortal()));
  assert.equal(pertenceAoAno("2026-12-31", "2027"), false);
  assert.equal(pertenceAoAno("2027-01-01", "2027"), true);
  assert.equal(pertenceAoAno("2026-12-31", "todos"), true);
});

// mantém o ano do paraná mesmo quando o servidor já passou da meia noite em utc
test("o ano atual acompanha o horário do colégio na virada do ano", () => {
  assert.equal(anoDoPortal(new Date("2027-01-01T01:00:00Z")), 2026);
  assert.equal(anoDoPortal(new Date("2027-01-01T03:00:00Z")), 2027);
});

// encerra o destaque apenas depois do último dia escolhido
test("o destaque vence no fim do dia escolhido no paraná", () => {
  const noticia = { destaque: true, destaqueAte: "2026-11-02" };
  assert.equal(destaqueValido(noticia, new Date("2026-11-03T02:59:59Z")), true);
  assert.equal(destaqueValido(noticia, new Date("2026-11-03T03:00:00Z")), false);
  assert.equal(
    destaqueValido({ ...noticia, destaque: false }, new Date("2026-11-02T15:00:00Z")),
    false,
  );
});

// o mesmo instante utc precisa mostrar o mesmo dia e hora do paraná em qualquer fuso
test("formatarInstante converte utc do banco para o horário do paraná e data simples mantém o dia civil", () => {
  assert.equal(typeof periodos.formatarInstante, "function");
  assert.equal(typeof periodos.formatarDataSimples, "function");
  assert.equal(typeof periodos.formatarDataDoInstante, "function");
  assert.equal(typeof periodos.dataDoInstante, "function");

  assert.equal(periodos.formatarInstante("2027-01-01 01:15:00"), "31/12/2026, 22:15");
  assert.equal(periodos.formatarInstante("2027-01-01T01:15:00Z"), "31/12/2026, 22:15");
  assert.equal(periodos.formatarInstante("2027-01-01 03:00:00"), "01/01/2027, 00:00");
  assert.equal(periodos.formatarInstante(""), "");

  assert.equal(periodos.formatarDataDoInstante("2027-01-01 01:15:00"), "31/12/2026");
  assert.equal(periodos.formatarDataDoInstante("2027-01-01 03:00:00"), "01/01/2027");
  assert.equal(periodos.dataDoInstante("2027-01-01 01:15:00"), "2026-12-31");
  assert.equal(periodos.dataDoInstante("2027-01-01 03:00:00"), "2027-01-01");

  // datas escolhidas no calendário não têm horário nem fuso
  assert.equal(periodos.formatarDataSimples("2026-12-31"), "31/12/2026");
  assert.equal(periodos.formatarDataSimples("2027-01-01"), "01/01/2027");
  assert.equal(periodos.formatarDataSimples(""), "");
});

// confere que mapa, painéis e documentos oficiais não cortam nem formatam utc sem fuso do paraná
test("telas do mapa, mensagens, painel geral e documentos usam formatarInstante para horários utc", async () => {
  for (const arquivo of [
    "app/componentes/MapaColegioInterativo.tsx",
    "app/componentes/PainelMapaColegio.tsx",
    "app/componentes/PainelMensagens.tsx",
    "app/componentes/PainelAdministrativo.tsx",
    "app/componentes/PainelDocumentos.tsx",
  ]) {
    const fonte = await readFile(arquivo, "utf8");
    assert.match(fonte, /formatar(?:DataDo)?Instante/, arquivo);
    assert.doesNotMatch(fonte, /toLocaleString\("pt-BR",\s*\{\s*dateStyle:/, arquivo);
    assert.doesNotMatch(fonte, /arquivadoEm\.slice\(0,\s*10\)/, arquivo);
  }
  const rotaDocumentos = await readFile("app/api/documentos-oficiais/route.ts", "utf8");
  assert.doesNotMatch(rotaDocumentos, /date\('now'\)/i);
});

// trocar documento oficial entre 21h e meia-noite de 31/12 grava a data do paraná
test("documentos oficiais gravam dataDocumento no dia do paraná na virada do ano", async (t) => {
  await comRelogio("2027-01-01T01:15:00Z", async () => {
    const portal = await abrirPortalMemoria();
    t.after(() => portal.fechar());
    const arquivo = new FormData();
    arquivo.append(
      "arquivo",
      new File([pdfCompleto()], "estatuto-virada.pdf", { type: "application/pdf" }),
    );
    const enviado = await (
      await portal.chamar("/api/arquivos", { method: "POST", arquivo, esperado: 201 })
    ).json();

    await portal.chamar("/api/documentos-oficiais", {
      method: "PUT",
      corpo: { chave: "estatuto", arquivoUrl: enviado.url, versao: "Virada 2026" },
    });

    const salvo = portal.sqlite
      .prepare(
        "SELECT json_extract(dados_json, '$.dataDocumento') AS data FROM conteudos WHERE tipo = 'documentos' AND json_extract(dados_json, '$.documentoOficial') = 'estatuto'",
      )
      .get();
    assert.equal(salvo.data, "2026-12-31");
  });
});
