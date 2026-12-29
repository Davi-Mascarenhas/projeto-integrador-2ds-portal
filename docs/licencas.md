# Licenças, mídias e overrides

Este documento reúne a licença do código do portal, a origem e a situação de autorização das mídias incluídas no repositório, o motivo de cada `override` no `package.json` e o inventário completo de pacotes gerado a partir do `package-lock.json`.

## Licença do portal

O código do Portal do GECEP usa a licença **MIT**, conforme o arquivo [LICENSE](../LICENSE) (`Copyright (c) 2026 GECEP`) e o campo `"license": "MIT"` no `package.json`.

Essa licença vale para o código-fonte do projeto. Ela **não concede direitos** sobre o brasão do colégio, o logotipo do grêmio ou fotografias de terceiros.

## Origem das mídias e autorizações pendentes

Antes de abrir o portal ao público, a gestão e a direção do colégio precisam registrar a autorização de uso dos itens marcados como pendentes abaixo (ou substituí-los por arquivos com permissão confirmada).

| Arquivo(s) em `public/` | Origem | Situação de autorização |
|---|---|---|
| `brasao-cep-v1.png` | Copiado de `https://web.celepar.pr.gov.br/drupal/images/seed/logo-cep-105x105.png` (brasão institucional do Colégio Estadual do Paraná, hospedado pela Celepar/SEED-PR) para ser servido pelo próprio portal | **Precisa de autorização** formal da direção ou comunicação do CEP para uso da marca institucional no site publicado |
| `logo-gecep.png`, `logo-gecep.webp`, `logo-gecep-v1.webp`, `logo-gecep-cabecalho-v1.webp`, `logo-gecep-rodape-v1.webp`, `logo-gecep-com-texto.png`, `logo-gecep-com-texto.webp`, `logo-gecep-com-texto-v1.webp`, `icone-gecep-32-v1.png`, `icone-gecep-180-v1.png`, `favicon.svg` | Identidade visual do GECEP e derivações em tamanhos otimizados para cabeçalho, rodapé e ícones | **Precisa de aprovação registrada** da gestão do GECEP confirmando a autoria e a autorização de uso da arte oficial no portal |
| `noticias/patricia-ressurreicao.jpg` e versões `-480-v1.webp`, `-960-v1.webp`, `-1400-v1.webp` | Galeria da notícia oficial do CEP de 28/10/2026 (`https://www.cep.pr.gov.br/Noticia/Palestra-com-Patricia-Ressurreicao-promove-integracao-entre-audiovisual-e-teatro`) | **Precisa de autorização** do CEP/fotógrafo e verificação de direito de imagem antes da publicação oficial (ou troca por foto própria autorizada) |
| `noticias/visita-gamescola.jpg` e versões `-480-v1.webp`, `-960-v1.webp`, `-1400-v1.webp` | Galeria da notícia oficial do CEP de 07/07/2026 (`https://www.cep.pr.gov.br/Noticia/Estudantes-do-curso-Tecnico-em-Desenvolvimento-de-Sistemas-realizam-visita-tecnica`) | **Precisa de autorização** do CEP/fotógrafo e verificação de direito de imagem de estudantes e servidores antes da publicação oficial (ou troca por foto própria autorizada) |
| `noticias/copa-cep-2026.jpg` e versões `-480-v1.webp`, `-960-v1.webp`, `-1400-v1.webp` | Galeria da notícia oficial do CEP de 09/06/2026 (`https://www.cep.pr.gov.br/Noticia/Colegio-Estadual-do-Parana-da-inicio-Copa-CEP-2026-com-evento-cultural-e-espirito-de`) | **Precisa de autorização** do CEP/fotógrafo e verificação de direito de imagem da comunidade escolar antes da publicação oficial (ou troca por foto própria autorizada) |

Os documentos institucionais iniciais (Estatuto do GECEP e Regimento Escolar do CEP) não ficam salvos no repositório: o portal redireciona para os PDFs publicados em `www.cep.pr.gov.br` até que a gestão envie novas versões pelo painel.

## Overrides no `package.json`

O campo `overrides` força versões corrigidas de dependências transitivas que outros pacotes ainda prendem em versões antigas. Revise esses dois itens sempre que atualizar `vinext` ou `drizzle-kit`.

| Override | Motivo | Como saber que pode sair |
|---|---|---|
| `"satori": { "fflate": "0.7.5" }` | `vinext@1.4.9` puxa `@vercel/og@1.0.3` → `satori@0.33.5`, que trava exatamente `fflate@0.7.3` (versão com vulnerabilidade corrigida na `0.7.5`). | Quando atualizar `vinext` (ou `@vercel/og` / `satori`), remova o override, rode `npm install`, confira `npm ls fflate --all` para ver se nenhuma entrada ficou abaixo de `0.7.5` (ou se `satori` saiu da árvore) e confirme que `npm audit --audit-level=high` continua zerado. |
| `"@esbuild-kit/core-utils": { "esbuild": "0.28.2" }` | `drizzle-kit@0.31.11` ainda puxa `@esbuild-kit/esm-loader@2.6.5` → `@esbuild-kit/core-utils@3.3.2`, que pede `esbuild ~0.18.20` (linha antiga com falha de segurança). O override sobe esse uso para `0.28.2`, igual ao `vite` e ao `wrangler`. O próprio `drizzle-kit` mantém um `esbuild@0.25.12` separado, já acima das versões afetadas. | Quando atualizar `drizzle-kit`, confira `npm ls @esbuild-kit/core-utils esbuild --all`. Se `@esbuild-kit/core-utils` sair da árvore (o pacote já foi incorporado ao `tsx`) ou passar a exigir `esbuild >= 0.25.0`, remova o override, rode `npm install` e confirme com `npm audit --audit-level=high` e `npm run verificar`. |

## Observações sobre licenças das dependências

- Os pacotes com licença **LGPL-3.0-or-later** (`@img/sharp-libvips-*` e variantes nativas de `@img/sharp-*`) são binários opcionais de plataforma usados apenas em ferramentas locais/opcionais do ecossistema Next/sharp; eles não entram no código JavaScript enviado ao Cloudflare Worker nem ao navegador.
- Os pacotes com licença **MPL-2.0** (`@vercel/og`, `satori`, `@resvg/resvg-wasm`, `lightningcss`, `axe-core`) pertencem às dependências de desenvolvimento e empacotamento. A MPL-2.0 permite uso conjunto com código MIT desde que alterações nos arquivos dos próprios pacotes MPL sejam mantidas sob MPL-2.0.
- O pacote `caniuse-lite` usa **CC-BY-4.0** e `tslib` usa **0BSD**.
- Nenhuma incompatibilidade com a licença MIT do portal foi identificada na árvore atual; caso novas dependências sejam redistribuídas diretamente ao navegador no futuro, reavalie a obrigação de aviso correspondente.

## Inventário de pacotes do `package-lock.json`

A lista abaixo é gerada automaticamente a partir do `package-lock.json` para produzir o mesmo resultado em qualquer sistema operacional.

- Para atualizar após mudar dependências: `node scripts/listar-licencas.mjs`
- Para conferir se está em dia: `node scripts/listar-licencas.mjs --conferir`

<!-- inicio-lista-licencas -->

Total de pacotes únicos no `package-lock.json`: **707**.

### Resumo por licença

| Licença | Pacotes |
|---|---:|
| MIT | 556 |
| Apache-2.0 | 61 |
| LGPL-3.0-or-later | 20 |
| MPL-2.0 | 17 |
| ISC | 15 |
| BSD-2-Clause | 10 |
| Apache-2.0 AND LGPL-3.0-or-later | 6 |
| BSD-3-Clause | 6 |
| MIT OR Apache-2.0 | 5 |
| BlueOak-1.0.0 | 3 |
| 0BSD | 2 |
| Apache-2.0 AND LGPL-3.0-or-later AND MIT | 2 |
| CC0-1.0 | 2 |
| CC-BY-4.0 | 1 |
| Python-2.0 | 1 |

### Lista completa de pacotes

| Pacote | Versão | Licença | Uso |
|---|---|---|---|
| `@alloc/quick-lru` | 5.3.0 | MIT | desenvolvimento |
| `@axe-core/playwright` | 4.14.1 | MPL-2.0 | desenvolvimento |
| `@babel/code-frame` | 7.29.20 | MIT | desenvolvimento |
| `@babel/compat-data` | 7.29.17 | MIT | desenvolvimento |
| `@babel/core` | 7.29.20 | MIT | desenvolvimento |
| `@babel/generator` | 7.29.20 | MIT | desenvolvimento |
| `@babel/helper-compilation-targets` | 7.29.17 | MIT | desenvolvimento |
| `@babel/helper-globals` | 7.29.17 | MIT | desenvolvimento |
| `@babel/helper-module-imports` | 7.29.17 | MIT | desenvolvimento |
| `@babel/helper-module-transforms` | 7.29.20 | MIT | desenvolvimento |
| `@babel/helper-string-parser` | 7.29.20 | MIT | desenvolvimento |
| `@babel/helper-validator-identifier` | 7.29.20 | MIT | desenvolvimento |
| `@babel/helper-validator-option` | 7.29.17 | MIT | desenvolvimento |
| `@babel/helpers` | 7.29.20 | MIT | desenvolvimento |
| `@babel/parser` | 7.29.20 | MIT | desenvolvimento |
| `@babel/template` | 7.29.17 | MIT | desenvolvimento |
| `@babel/traverse` | 7.29.20 | MIT | desenvolvimento |
| `@babel/types` | 7.29.20 | MIT | desenvolvimento |
| `@cloudflare/kv-asset-handler` | 0.5.1 | MIT OR Apache-2.0 | desenvolvimento |
| `@cloudflare/unenv-preset` | 2.16.2 | MIT OR Apache-2.0 | desenvolvimento |
| `@cloudflare/vite-plugin` | 1.72.3 | MIT | desenvolvimento |
| `@cloudflare/workerd-darwin-64` | 1.20261210.1 | Apache-2.0 | desenvolvimento (opcional) |
| `@cloudflare/workerd-darwin-arm64` | 1.20261210.1 | Apache-2.0 | desenvolvimento (opcional) |
| `@cloudflare/workerd-linux-64` | 1.20261210.1 | Apache-2.0 | desenvolvimento (opcional) |
| `@cloudflare/workerd-linux-arm64` | 1.20261210.1 | Apache-2.0 | desenvolvimento (opcional) |
| `@cloudflare/workerd-windows-64` | 1.20261210.1 | Apache-2.0 | desenvolvimento (opcional) |
| `@cloudflare/workers-types` | 5.20261210.1 | MIT OR Apache-2.0 | produção |
| `@cloudflare/workers-utils` | 0.66.0 | MIT OR Apache-2.0 | desenvolvimento |
| `@cspotcode/source-map-support` | 0.8.1 | MIT | desenvolvimento |
| `@drizzle-team/brocli` | 0.10.2 | Apache-2.0 | desenvolvimento |
| `@emnapi/core` | 1.11.3 | MIT | desenvolvimento (opcional) |
| `@emnapi/runtime` | 1.11.3 | MIT | produção (opcional) |
| `@emnapi/wasi-threads` | 1.2.3 | MIT | desenvolvimento (opcional) |
| `@esbuild-kit/core-utils` | 3.3.2 | MIT | desenvolvimento |
| `@esbuild-kit/esm-loader` | 2.6.5 | MIT | desenvolvimento |
| `@esbuild/aix-ppc64` | 0.25.12 | MIT | desenvolvimento (opcional) |
| `@esbuild/aix-ppc64` | 0.28.2 | MIT | desenvolvimento (opcional) |
| `@esbuild/android-arm` | 0.25.12 | MIT | desenvolvimento (opcional) |
| `@esbuild/android-arm` | 0.28.2 | MIT | desenvolvimento (opcional) |
| `@esbuild/android-arm64` | 0.25.12 | MIT | desenvolvimento (opcional) |
| `@esbuild/android-arm64` | 0.28.2 | MIT | desenvolvimento (opcional) |
| `@esbuild/android-x64` | 0.25.12 | MIT | desenvolvimento (opcional) |
| `@esbuild/android-x64` | 0.28.2 | MIT | desenvolvimento (opcional) |
| `@esbuild/darwin-arm64` | 0.25.12 | MIT | desenvolvimento (opcional) |
| `@esbuild/darwin-arm64` | 0.28.2 | MIT | desenvolvimento (opcional) |
| `@esbuild/darwin-x64` | 0.25.12 | MIT | desenvolvimento (opcional) |
| `@esbuild/darwin-x64` | 0.28.2 | MIT | desenvolvimento (opcional) |
| `@esbuild/freebsd-arm64` | 0.25.12 | MIT | desenvolvimento (opcional) |
| `@esbuild/freebsd-arm64` | 0.28.2 | MIT | desenvolvimento (opcional) |
| `@esbuild/freebsd-x64` | 0.25.12 | MIT | desenvolvimento (opcional) |
| `@esbuild/freebsd-x64` | 0.28.2 | MIT | desenvolvimento (opcional) |
| `@esbuild/linux-arm` | 0.25.12 | MIT | desenvolvimento (opcional) |
| `@esbuild/linux-arm` | 0.28.2 | MIT | desenvolvimento (opcional) |
| `@esbuild/linux-arm64` | 0.25.12 | MIT | desenvolvimento (opcional) |
| `@esbuild/linux-arm64` | 0.28.2 | MIT | desenvolvimento (opcional) |
| `@esbuild/linux-ia32` | 0.25.12 | MIT | desenvolvimento (opcional) |
| `@esbuild/linux-ia32` | 0.28.2 | MIT | desenvolvimento (opcional) |
| `@esbuild/linux-loong64` | 0.25.12 | MIT | desenvolvimento (opcional) |
| `@esbuild/linux-loong64` | 0.28.2 | MIT | desenvolvimento (opcional) |
| `@esbuild/linux-mips64el` | 0.25.12 | MIT | desenvolvimento (opcional) |
| `@esbuild/linux-mips64el` | 0.28.2 | MIT | desenvolvimento (opcional) |
| `@esbuild/linux-ppc64` | 0.25.12 | MIT | desenvolvimento (opcional) |
| `@esbuild/linux-ppc64` | 0.28.2 | MIT | desenvolvimento (opcional) |
| `@esbuild/linux-riscv64` | 0.25.12 | MIT | desenvolvimento (opcional) |
| `@esbuild/linux-riscv64` | 0.28.2 | MIT | desenvolvimento (opcional) |
| `@esbuild/linux-s390x` | 0.25.12 | MIT | desenvolvimento (opcional) |
| `@esbuild/linux-s390x` | 0.28.2 | MIT | desenvolvimento (opcional) |
| `@esbuild/linux-x64` | 0.25.12 | MIT | desenvolvimento (opcional) |
| `@esbuild/linux-x64` | 0.28.2 | MIT | desenvolvimento (opcional) |
| `@esbuild/netbsd-arm64` | 0.25.12 | MIT | desenvolvimento (opcional) |
| `@esbuild/netbsd-arm64` | 0.28.2 | MIT | desenvolvimento (opcional) |
| `@esbuild/netbsd-x64` | 0.25.12 | MIT | desenvolvimento (opcional) |
| `@esbuild/netbsd-x64` | 0.28.2 | MIT | desenvolvimento (opcional) |
| `@esbuild/openbsd-arm64` | 0.25.12 | MIT | desenvolvimento (opcional) |
| `@esbuild/openbsd-arm64` | 0.28.2 | MIT | desenvolvimento (opcional) |
| `@esbuild/openbsd-x64` | 0.25.12 | MIT | desenvolvimento (opcional) |
| `@esbuild/openbsd-x64` | 0.28.2 | MIT | desenvolvimento (opcional) |
| `@esbuild/openharmony-arm64` | 0.25.12 | MIT | desenvolvimento (opcional) |
| `@esbuild/openharmony-arm64` | 0.28.2 | MIT | desenvolvimento (opcional) |
| `@esbuild/sunos-x64` | 0.25.12 | MIT | desenvolvimento (opcional) |
| `@esbuild/sunos-x64` | 0.28.2 | MIT | desenvolvimento (opcional) |
| `@esbuild/win32-arm64` | 0.25.12 | MIT | desenvolvimento (opcional) |
| `@esbuild/win32-arm64` | 0.28.2 | MIT | desenvolvimento (opcional) |
| `@esbuild/win32-ia32` | 0.25.12 | MIT | desenvolvimento (opcional) |
| `@esbuild/win32-ia32` | 0.28.2 | MIT | desenvolvimento (opcional) |
| `@esbuild/win32-x64` | 0.25.12 | MIT | desenvolvimento (opcional) |
| `@esbuild/win32-x64` | 0.28.2 | MIT | desenvolvimento (opcional) |
| `@eslint-community/eslint-utils` | 4.10.1 | MIT | desenvolvimento |
| `@eslint-community/eslint-utils` | 4.9.1 | MIT | desenvolvimento |
| `@eslint-community/regexpp` | 4.12.4 | MIT | desenvolvimento |
| `@eslint/config-array` | 0.21.2 | Apache-2.0 | desenvolvimento |
| `@eslint/config-helpers` | 0.4.2 | Apache-2.0 | desenvolvimento |
| `@eslint/core` | 0.17.0 | Apache-2.0 | desenvolvimento |
| `@eslint/eslintrc` | 3.3.7 | MIT | desenvolvimento |
| `@eslint/js` | 9.39.4 | MIT | desenvolvimento |
| `@eslint/object-schema` | 2.1.7 | Apache-2.0 | desenvolvimento |
| `@eslint/plugin-kit` | 0.4.1 | Apache-2.0 | desenvolvimento |
| `@humanfs/core` | 0.19.2 | Apache-2.0 | desenvolvimento |
| `@humanfs/node` | 0.16.8 | Apache-2.0 | desenvolvimento |
| `@humanfs/types` | 0.15.0 | Apache-2.0 | desenvolvimento |
| `@humanwhocodes/module-importer` | 1.0.1 | Apache-2.0 | desenvolvimento |
| `@humanwhocodes/retry` | 0.4.3 | Apache-2.0 | desenvolvimento |
| `@img/colour` | 1.1.0 | MIT | produção |
| `@img/sharp-darwin-arm64` | 0.35.5 | Apache-2.0 | desenvolvimento (opcional) |
| `@img/sharp-darwin-arm64` | 0.35.6 | Apache-2.0 | produção (opcional) |
| `@img/sharp-darwin-x64` | 0.35.5 | Apache-2.0 | desenvolvimento (opcional) |
| `@img/sharp-darwin-x64` | 0.35.6 | Apache-2.0 | produção (opcional) |
| `@img/sharp-freebsd-wasm32` | 0.35.5 | Apache-2.0 | desenvolvimento (opcional) |
| `@img/sharp-freebsd-wasm32` | 0.35.6 | Apache-2.0 | produção (opcional) |
| `@img/sharp-libvips-darwin-arm64` | 1.3.4 | LGPL-3.0-or-later | desenvolvimento (opcional) |
| `@img/sharp-libvips-darwin-arm64` | 1.3.5 | LGPL-3.0-or-later | produção (opcional) |
| `@img/sharp-libvips-darwin-x64` | 1.3.4 | LGPL-3.0-or-later | desenvolvimento (opcional) |
| `@img/sharp-libvips-darwin-x64` | 1.3.5 | LGPL-3.0-or-later | produção (opcional) |
| `@img/sharp-libvips-linux-arm` | 1.3.4 | LGPL-3.0-or-later | desenvolvimento (opcional) |
| `@img/sharp-libvips-linux-arm` | 1.3.5 | LGPL-3.0-or-later | produção (opcional) |
| `@img/sharp-libvips-linux-arm64` | 1.3.4 | LGPL-3.0-or-later | desenvolvimento (opcional) |
| `@img/sharp-libvips-linux-arm64` | 1.3.5 | LGPL-3.0-or-later | produção (opcional) |
| `@img/sharp-libvips-linux-ppc64` | 1.3.4 | LGPL-3.0-or-later | desenvolvimento (opcional) |
| `@img/sharp-libvips-linux-ppc64` | 1.3.5 | LGPL-3.0-or-later | produção (opcional) |
| `@img/sharp-libvips-linux-riscv64` | 1.3.4 | LGPL-3.0-or-later | desenvolvimento (opcional) |
| `@img/sharp-libvips-linux-riscv64` | 1.3.5 | LGPL-3.0-or-later | produção (opcional) |
| `@img/sharp-libvips-linux-s390x` | 1.3.4 | LGPL-3.0-or-later | desenvolvimento (opcional) |
| `@img/sharp-libvips-linux-s390x` | 1.3.5 | LGPL-3.0-or-later | produção (opcional) |
| `@img/sharp-libvips-linux-x64` | 1.3.4 | LGPL-3.0-or-later | desenvolvimento (opcional) |
| `@img/sharp-libvips-linux-x64` | 1.3.5 | LGPL-3.0-or-later | produção (opcional) |
| `@img/sharp-libvips-linuxmusl-arm64` | 1.3.4 | LGPL-3.0-or-later | desenvolvimento (opcional) |
| `@img/sharp-libvips-linuxmusl-arm64` | 1.3.5 | LGPL-3.0-or-later | produção (opcional) |
| `@img/sharp-libvips-linuxmusl-x64` | 1.3.4 | LGPL-3.0-or-later | desenvolvimento (opcional) |
| `@img/sharp-libvips-linuxmusl-x64` | 1.3.5 | LGPL-3.0-or-later | produção (opcional) |
| `@img/sharp-linux-arm` | 0.35.5 | Apache-2.0 | desenvolvimento (opcional) |
| `@img/sharp-linux-arm` | 0.35.6 | Apache-2.0 | produção (opcional) |
| `@img/sharp-linux-arm64` | 0.35.5 | Apache-2.0 | desenvolvimento (opcional) |
| `@img/sharp-linux-arm64` | 0.35.6 | Apache-2.0 | produção (opcional) |
| `@img/sharp-linux-ppc64` | 0.35.5 | Apache-2.0 | desenvolvimento (opcional) |
| `@img/sharp-linux-ppc64` | 0.35.6 | Apache-2.0 | produção (opcional) |
| `@img/sharp-linux-riscv64` | 0.35.5 | Apache-2.0 | desenvolvimento (opcional) |
| `@img/sharp-linux-riscv64` | 0.35.6 | Apache-2.0 | produção (opcional) |
| `@img/sharp-linux-s390x` | 0.35.5 | Apache-2.0 | desenvolvimento (opcional) |
| `@img/sharp-linux-s390x` | 0.35.6 | Apache-2.0 | produção (opcional) |
| `@img/sharp-linux-x64` | 0.35.5 | Apache-2.0 | desenvolvimento (opcional) |
| `@img/sharp-linux-x64` | 0.35.6 | Apache-2.0 | produção (opcional) |
| `@img/sharp-linuxmusl-arm64` | 0.35.5 | Apache-2.0 | desenvolvimento (opcional) |
| `@img/sharp-linuxmusl-arm64` | 0.35.6 | Apache-2.0 | produção (opcional) |
| `@img/sharp-linuxmusl-x64` | 0.35.5 | Apache-2.0 | desenvolvimento (opcional) |
| `@img/sharp-linuxmusl-x64` | 0.35.6 | Apache-2.0 | produção (opcional) |
| `@img/sharp-wasm32` | 0.35.5 | Apache-2.0 AND LGPL-3.0-or-later AND MIT | desenvolvimento (opcional) |
| `@img/sharp-wasm32` | 0.35.6 | Apache-2.0 AND LGPL-3.0-or-later AND MIT | produção (opcional) |
| `@img/sharp-webcontainers-wasm32` | 0.35.5 | Apache-2.0 | desenvolvimento (opcional) |
| `@img/sharp-webcontainers-wasm32` | 0.35.6 | Apache-2.0 | produção (opcional) |
| `@img/sharp-win32-arm64` | 0.35.5 | Apache-2.0 AND LGPL-3.0-or-later | desenvolvimento (opcional) |
| `@img/sharp-win32-arm64` | 0.35.6 | Apache-2.0 AND LGPL-3.0-or-later | produção (opcional) |
| `@img/sharp-win32-ia32` | 0.35.5 | Apache-2.0 AND LGPL-3.0-or-later | desenvolvimento (opcional) |
| `@img/sharp-win32-ia32` | 0.35.6 | Apache-2.0 AND LGPL-3.0-or-later | produção (opcional) |
| `@img/sharp-win32-x64` | 0.35.5 | Apache-2.0 AND LGPL-3.0-or-later | desenvolvimento (opcional) |
| `@img/sharp-win32-x64` | 0.35.6 | Apache-2.0 AND LGPL-3.0-or-later | produção (opcional) |
| `@isaacs/nonrecursive-glob-match` | 1.1.9 | BlueOak-1.0.0 | desenvolvimento |
| `@jridgewell/gen-mapping` | 0.3.13 | MIT | desenvolvimento |
| `@jridgewell/remapping` | 2.3.5 | MIT | desenvolvimento |
| `@jridgewell/resolve-uri` | 3.1.3 | MIT | desenvolvimento |
| `@jridgewell/source-map` | 0.3.11 | MIT | desenvolvimento |
| `@jridgewell/sourcemap-codec` | 1.6.0 | MIT | desenvolvimento |
| `@jridgewell/trace-mapping` | 0.3.31 | MIT | desenvolvimento |
| `@jridgewell/trace-mapping` | 0.3.9 | MIT | desenvolvimento |
| `@napi-rs/wasm-runtime` | 1.2.2 | MIT | desenvolvimento (opcional) |
| `@next/env` | 16.5.3 | MIT | produção |
| `@next/eslint-plugin-next` | 16.5.3 | MIT | desenvolvimento |
| `@next/safe-image-optimization` | 0.0.5 | MIT | produção |
| `@next/safe-image-optimization-darwin-arm64` | 0.0.5 | MIT | produção (opcional) |
| `@next/safe-image-optimization-darwin-x64` | 0.0.5 | MIT | produção (opcional) |
| `@next/safe-image-optimization-freebsd-wasm` | 0.0.5 | MIT | produção (opcional) |
| `@next/safe-image-optimization-linux-arm64-gnu` | 0.0.5 | MIT | produção (opcional) |
| `@next/safe-image-optimization-linux-arm64-musl` | 0.0.5 | MIT | produção (opcional) |
| `@next/safe-image-optimization-linux-riscv64-gnu` | 0.0.5 | MIT | produção (opcional) |
| `@next/safe-image-optimization-linux-x64-gnu` | 0.0.5 | MIT | produção (opcional) |
| `@next/safe-image-optimization-linux-x64-musl` | 0.0.5 | MIT | produção (opcional) |
| `@next/safe-image-optimization-webcontainers-wasm` | 0.0.5 | MIT | produção (opcional) |
| `@next/safe-image-optimization-win32-arm64-msvc` | 0.0.5 | MIT | produção (opcional) |
| `@next/safe-image-optimization-win32-x64-msvc` | 0.0.5 | MIT | produção (opcional) |
| `@next/swc-darwin-arm64` | 16.5.3 | MIT | produção (opcional) |
| `@next/swc-darwin-x64` | 16.5.3 | MIT | produção (opcional) |
| `@next/swc-linux-arm64-gnu` | 16.5.3 | MIT | produção (opcional) |
| `@next/swc-linux-arm64-musl` | 16.5.3 | MIT | produção (opcional) |
| `@next/swc-linux-x64-gnu` | 16.5.3 | MIT | produção (opcional) |
| `@next/swc-linux-x64-musl` | 16.5.3 | MIT | produção (opcional) |
| `@next/swc-win32-arm64-msvc` | 16.5.3 | MIT | produção (opcional) |
| `@next/swc-win32-x64-msvc` | 16.5.3 | MIT | produção (opcional) |
| `@nodelib/fs.scandir` | 2.1.5 | MIT | desenvolvimento |
| `@nodelib/fs.stat` | 2.0.5 | MIT | desenvolvimento |
| `@nodelib/fs.walk` | 1.2.8 | MIT | desenvolvimento |
| `@nolyfill/is-core-module` | 1.0.39 | MIT | desenvolvimento |
| `@oxc-project/types` | 0.163.0 | MIT | desenvolvimento |
| `@playwright/test` | 1.66.1 | Apache-2.0 | produção |
| `@poppinss/colors` | 4.1.6 | MIT | desenvolvimento |
| `@poppinss/dumper` | 0.6.5 | MIT | desenvolvimento |
| `@poppinss/exception` | 1.2.3 | MIT | desenvolvimento |
| `@resvg/resvg-wasm` | 2.4.1 | MPL-2.0 | desenvolvimento |
| `@rolldown/binding-android-arm-eabi` | 1.5.1 | MIT | desenvolvimento (opcional) |
| `@rolldown/binding-android-arm64` | 1.5.1 | MIT | desenvolvimento (opcional) |
| `@rolldown/binding-darwin-arm64` | 1.5.1 | MIT | desenvolvimento (opcional) |
| `@rolldown/binding-darwin-x64` | 1.5.1 | MIT | desenvolvimento (opcional) |
| `@rolldown/binding-freebsd-x64` | 1.5.1 | MIT | desenvolvimento (opcional) |
| `@rolldown/binding-linux-arm-gnueabihf` | 1.5.1 | MIT | desenvolvimento (opcional) |
| `@rolldown/binding-linux-arm64-gnu` | 1.5.1 | MIT | desenvolvimento (opcional) |
| `@rolldown/binding-linux-arm64-musl` | 1.5.1 | MIT | desenvolvimento (opcional) |
| `@rolldown/binding-linux-ppc64-gnu` | 1.5.1 | MIT | desenvolvimento (opcional) |
| `@rolldown/binding-linux-s390x-gnu` | 1.5.1 | MIT | desenvolvimento (opcional) |
| `@rolldown/binding-linux-x64-gnu` | 1.5.1 | MIT | desenvolvimento (opcional) |
| `@rolldown/binding-linux-x64-musl` | 1.5.1 | MIT | desenvolvimento (opcional) |
| `@rolldown/binding-openharmony-arm64` | 1.5.1 | MIT | desenvolvimento (opcional) |
| `@rolldown/binding-wasm32-wasi` | 1.5.1 | MIT | desenvolvimento (opcional) |
| `@rolldown/binding-win32-arm64-msvc` | 1.5.1 | MIT | desenvolvimento (opcional) |
| `@rolldown/binding-win32-x64-msvc` | 1.5.1 | MIT | desenvolvimento (opcional) |
| `@rolldown/pluginutils` | 1.1.2 | MIT | desenvolvimento |
| `@rtsao/scc` | 1.1.0 | MIT | desenvolvimento |
| `@shuding/opentype.js` | 1.4.0-beta.0 | MIT | desenvolvimento |
| `@sindresorhus/is` | 7.2.0 | MIT | desenvolvimento |
| `@speed-highlight/core` | 1.2.24 | CC0-1.0 | desenvolvimento |
| `@swc/helpers` | 0.5.24 | Apache-2.0 | produção |
| `@tailwindcss/node` | 4.3.5 | MIT | desenvolvimento |
| `@tailwindcss/oxide` | 4.3.5 | MIT | desenvolvimento |
| `@tailwindcss/oxide-android-arm64` | 4.3.5 | MIT | desenvolvimento (opcional) |
| `@tailwindcss/oxide-darwin-arm64` | 4.3.5 | MIT | desenvolvimento (opcional) |
| `@tailwindcss/oxide-darwin-x64` | 4.3.5 | MIT | desenvolvimento (opcional) |
| `@tailwindcss/oxide-freebsd-x64` | 4.3.5 | MIT | desenvolvimento (opcional) |
| `@tailwindcss/oxide-linux-arm-gnueabihf` | 4.3.5 | MIT | desenvolvimento (opcional) |
| `@tailwindcss/oxide-linux-arm64-gnu` | 4.3.5 | MIT | desenvolvimento (opcional) |
| `@tailwindcss/oxide-linux-arm64-musl` | 4.3.5 | MIT | desenvolvimento (opcional) |
| `@tailwindcss/oxide-linux-x64-gnu` | 4.3.5 | MIT | desenvolvimento (opcional) |
| `@tailwindcss/oxide-linux-x64-musl` | 4.3.5 | MIT | desenvolvimento (opcional) |
| `@tailwindcss/oxide-wasm32-wasi` | 4.3.5 | MIT | desenvolvimento (opcional) |
| `@tailwindcss/oxide-win32-arm64-msvc` | 4.3.5 | MIT | desenvolvimento (opcional) |
| `@tailwindcss/oxide-win32-x64-msvc` | 4.3.5 | MIT | desenvolvimento (opcional) |
| `@tailwindcss/postcss` | 4.3.5 | MIT | desenvolvimento |
| `@tybys/wasm-util` | 0.10.3 | MIT | desenvolvimento (opcional) |
| `@types/estree` | 1.0.11 | MIT | desenvolvimento |
| `@types/json-schema` | 7.0.15 | MIT | desenvolvimento |
| `@types/json5` | 0.0.29 | MIT | desenvolvimento |
| `@types/node` | 18.19.130 | MIT | desenvolvimento |
| `@types/node` | 22.20.8 | MIT | desenvolvimento |
| `@types/node-fetch` | 2.6.13 | MIT | desenvolvimento |
| `@types/react` | 19.3.4 | MIT | desenvolvimento |
| `@types/react-dom` | 19.3.0 | MIT | desenvolvimento |
| `@types/ws` | 8.5.10 | MIT | desenvolvimento |
| `@types/yargs` | 17.0.24 | MIT | desenvolvimento |
| `@types/yargs-parser` | 21.0.3 | MIT | desenvolvimento |
| `@typescript-eslint/eslint-plugin` | 8.76.0 | MIT | desenvolvimento |
| `@typescript-eslint/parser` | 8.76.0 | MIT | desenvolvimento |
| `@typescript-eslint/project-service` | 8.76.0 | MIT | desenvolvimento |
| `@typescript-eslint/scope-manager` | 8.76.0 | MIT | desenvolvimento |
| `@typescript-eslint/tsconfig-utils` | 8.76.0 | MIT | desenvolvimento |
| `@typescript-eslint/type-utils` | 8.76.0 | MIT | desenvolvimento |
| `@typescript-eslint/types` | 8.76.0 | MIT | desenvolvimento |
| `@typescript-eslint/typescript-estree` | 8.76.0 | MIT | desenvolvimento |
| `@typescript-eslint/utils` | 8.76.0 | MIT | desenvolvimento |
| `@typescript-eslint/visitor-keys` | 8.76.0 | MIT | desenvolvimento |
| `@unpic/core` | 1.0.3 | MIT | desenvolvimento |
| `@unpic/react` | 1.0.2 | MIT | desenvolvimento |
| `@unrs/resolver-binding-android-arm-eabi` | 1.13.0 | MIT | desenvolvimento (opcional) |
| `@unrs/resolver-binding-android-arm64` | 1.13.0 | MIT | desenvolvimento (opcional) |
| `@unrs/resolver-binding-darwin-arm64` | 1.13.0 | MIT | desenvolvimento (opcional) |
| `@unrs/resolver-binding-darwin-x64` | 1.13.0 | MIT | desenvolvimento (opcional) |
| `@unrs/resolver-binding-freebsd-x64` | 1.13.0 | MIT | desenvolvimento (opcional) |
| `@unrs/resolver-binding-linux-arm-gnueabihf` | 1.13.0 | MIT | desenvolvimento (opcional) |
| `@unrs/resolver-binding-linux-arm-musleabihf` | 1.13.0 | MIT | desenvolvimento (opcional) |
| `@unrs/resolver-binding-linux-arm64-gnu` | 1.13.0 | MIT | desenvolvimento (opcional) |
| `@unrs/resolver-binding-linux-arm64-musl` | 1.13.0 | MIT | desenvolvimento (opcional) |
| `@unrs/resolver-binding-linux-loong64-gnu` | 1.13.0 | MIT | desenvolvimento (opcional) |
| `@unrs/resolver-binding-linux-loong64-musl` | 1.13.0 | MIT | desenvolvimento (opcional) |
| `@unrs/resolver-binding-linux-ppc64-gnu` | 1.13.0 | MIT | desenvolvimento (opcional) |
| `@unrs/resolver-binding-linux-riscv64-gnu` | 1.13.0 | MIT | desenvolvimento (opcional) |
| `@unrs/resolver-binding-linux-riscv64-musl` | 1.13.0 | MIT | desenvolvimento (opcional) |
| `@unrs/resolver-binding-linux-s390x-gnu` | 1.13.0 | MIT | desenvolvimento (opcional) |
| `@unrs/resolver-binding-linux-x64-gnu` | 1.13.0 | MIT | desenvolvimento (opcional) |
| `@unrs/resolver-binding-linux-x64-musl` | 1.13.0 | MIT | desenvolvimento (opcional) |
| `@unrs/resolver-binding-openharmony-arm64` | 1.13.0 | MIT | desenvolvimento (opcional) |
| `@unrs/resolver-binding-win32-arm64-msvc` | 1.13.0 | MIT | desenvolvimento (opcional) |
| `@unrs/resolver-binding-win32-ia32-msvc` | 1.13.0 | MIT | desenvolvimento (opcional) |
| `@unrs/resolver-binding-win32-x64-msvc` | 1.13.0 | MIT | desenvolvimento (opcional) |
| `@vercel/og` | 1.0.3 | MPL-2.0 | desenvolvimento |
| `@vinext/types` | 1.0.2 | MIT | desenvolvimento |
| `@vitejs/plugin-react` | 6.3.1 | MIT | desenvolvimento |
| `@vitejs/plugin-rsc` | 0.5.41 | MIT | desenvolvimento |
| `@webassemblyjs/ast` | 1.14.1 | MIT | desenvolvimento |
| `@webassemblyjs/floating-point-hex-parser` | 1.13.2 | MIT | desenvolvimento |
| `@webassemblyjs/helper-api-error` | 1.13.2 | MIT | desenvolvimento |
| `@webassemblyjs/helper-buffer` | 1.14.1 | MIT | desenvolvimento |
| `@webassemblyjs/helper-numbers` | 1.13.2 | MIT | desenvolvimento |
| `@webassemblyjs/helper-wasm-bytecode` | 1.13.2 | MIT | desenvolvimento |
| `@webassemblyjs/helper-wasm-section` | 1.14.1 | MIT | desenvolvimento |
| `@webassemblyjs/ieee754` | 1.13.2 | MIT | desenvolvimento |
| `@webassemblyjs/leb128` | 1.13.2 | Apache-2.0 | desenvolvimento |
| `@webassemblyjs/utf8` | 1.13.2 | MIT | desenvolvimento |
| `@webassemblyjs/wasm-edit` | 1.14.1 | MIT | desenvolvimento |
| `@webassemblyjs/wasm-gen` | 1.14.1 | MIT | desenvolvimento |
| `@webassemblyjs/wasm-opt` | 1.14.1 | MIT | desenvolvimento |
| `@webassemblyjs/wasm-parser` | 1.14.1 | MIT | desenvolvimento |
| `@webassemblyjs/wast-printer` | 1.14.1 | MIT | desenvolvimento |
| `@xtuc/ieee754` | 1.2.0 | BSD-3-Clause | desenvolvimento |
| `@xtuc/long` | 4.2.2 | Apache-2.0 | desenvolvimento |
| `abort-controller` | 3.0.0 | MIT | desenvolvimento |
| `acorn` | 8.19.2 | MIT | desenvolvimento |
| `acorn-jsx` | 5.3.2 | MIT | desenvolvimento |
| `acorn-loose` | 8.5.2 | MIT | desenvolvimento |
| `agentkeepalive` | 4.6.0 | MIT | desenvolvimento |
| `ajv` | 6.15.0 | MIT | desenvolvimento |
| `ajv` | 8.20.0 | MIT | desenvolvimento |
| `ajv-formats` | 3.0.1 | MIT | desenvolvimento |
| `ajv-keywords` | 5.1.0 | MIT | desenvolvimento |
| `ansi-styles` | 4.3.0 | MIT | desenvolvimento |
| `argparse` | 2.0.1 | Python-2.0 | desenvolvimento |
| `aria-query` | 5.3.2 | Apache-2.0 | desenvolvimento |
| `array-buffer-byte-length` | 1.0.2 | MIT | desenvolvimento |
| `array-includes` | 3.2.1 | MIT | desenvolvimento |
| `array.prototype.findlast` | 1.2.5 | MIT | desenvolvimento |
| `array.prototype.findlastindex` | 1.2.6 | MIT | desenvolvimento |
| `array.prototype.flat` | 1.3.3 | MIT | desenvolvimento |
| `array.prototype.flatmap` | 1.3.3 | MIT | desenvolvimento |
| `array.prototype.tosorted` | 1.1.4 | MIT | desenvolvimento |
| `arraybuffer.prototype.slice` | 1.0.4 | MIT | desenvolvimento |
| `ast-types-flow` | 0.0.8 | MIT | desenvolvimento |
| `async-function` | 1.0.0 | MIT | desenvolvimento |
| `asynckit` | 0.4.0 | MIT | desenvolvimento |
| `available-typed-arrays` | 1.0.7 | MIT | desenvolvimento |
| `axe-core` | 4.14.1 | MPL-2.0 | desenvolvimento |
| `axobject-query` | 4.1.0 | Apache-2.0 | desenvolvimento |
| `balanced-match` | 1.0.2 | MIT | desenvolvimento |
| `balanced-match` | 4.0.4 | MIT | desenvolvimento |
| `base64-js` | 0.0.8 | MIT | desenvolvimento |
| `baseline-browser-mapping` | 2.11.45 | Apache-2.0 | produção |
| `brace-expansion` | 1.1.22 | MIT | desenvolvimento |
| `brace-expansion` | 5.1.6 | MIT | desenvolvimento |
| `braces` | 3.0.3 | MIT | desenvolvimento |
| `browserslist` | 4.29.6 | MIT | desenvolvimento |
| `buffer-from` | 1.1.2 | MIT | desenvolvimento |
| `call-bind` | 1.0.9 | MIT | desenvolvimento |
| `call-bind-apply-helpers` | 1.0.2 | MIT | desenvolvimento |
| `call-bound` | 1.0.4 | MIT | desenvolvimento |
| `callsites` | 3.1.0 | MIT | desenvolvimento |
| `camelize` | 1.0.1 | MIT | desenvolvimento |
| `caniuse-lite` | 1.0.30001835 | CC-BY-4.0 | produção |
| `chalk` | 4.1.2 | MIT | desenvolvimento |
| `chalk` | 5.3.0 | MIT | desenvolvimento |
| `chrome-trace-event` | 1.0.4 | MIT | desenvolvimento |
| `client-only` | 0.0.1 | MIT | produção |
| `cloudflare` | 5.2.0 | Apache-2.0 | desenvolvimento |
| `color-convert` | 2.0.1 | MIT | desenvolvimento |
| `color-name` | 1.1.4 | MIT | desenvolvimento |
| `combined-stream` | 1.0.8 | MIT | desenvolvimento |
| `commander` | 2.20.3 | MIT | desenvolvimento |
| `concat-map` | 0.0.1 | MIT | desenvolvimento |
| `convert-source-map` | 2.0.0 | MIT | desenvolvimento |
| `cookie` | 1.1.1 | MIT | desenvolvimento |
| `cross-spawn` | 7.1.2 | MIT | desenvolvimento |
| `css-background-parser` | 0.1.0 | MIT | desenvolvimento |
| `css-box-shadow` | 1.0.0-3 | MIT | desenvolvimento |
| `css-color-keywords` | 1.0.0 | ISC | desenvolvimento |
| `css-gradient-parser` | 0.0.17 | MIT | desenvolvimento |
| `css-to-react-native` | 3.2.0 | MIT | desenvolvimento |
| `csstype` | 3.2.4 | MIT | desenvolvimento |
| `damerau-levenshtein` | 1.0.8 | BSD-2-Clause | desenvolvimento |
| `data-view-buffer` | 1.0.2 | MIT | desenvolvimento |
| `data-view-byte-length` | 1.0.2 | MIT | desenvolvimento |
| `data-view-byte-offset` | 1.0.1 | MIT | desenvolvimento |
| `debug` | 3.2.7 | MIT | desenvolvimento |
| `debug` | 4.4.3 | MIT | desenvolvimento |
| `deep-is` | 0.1.4 | MIT | desenvolvimento |
| `define-data-property` | 1.1.4 | MIT | desenvolvimento |
| `define-properties` | 1.2.1 | MIT | desenvolvimento |
| `delayed-stream` | 1.0.0 | MIT | desenvolvimento |
| `detect-libc` | 2.1.2 | Apache-2.0 | produção |
| `devtools-protocol` | 0.0.1182435 | BSD-3-Clause | desenvolvimento |
| `doctrine` | 2.1.0 | Apache-2.0 | desenvolvimento |
| `dotenv` | 16.3.1 | BSD-2-Clause | desenvolvimento |
| `drizzle-kit` | 0.31.11 | MIT | desenvolvimento |
| `drizzle-orm` | 0.45.4 | Apache-2.0 | produção |
| `dunder-proto` | 1.0.1 | MIT | desenvolvimento |
| `electron-to-chromium` | 1.5.513 | ISC | desenvolvimento |
| `emoji-regex` | 9.2.2 | MIT | desenvolvimento |
| `emoji-regex-xs` | 2.0.1 | MIT | desenvolvimento |
| `enhanced-resolve` | 5.27.3 | MIT | desenvolvimento |
| `error-stack-parser-es` | 1.0.5 | MIT | desenvolvimento |
| `es-abstract` | 1.24.2 | MIT | desenvolvimento |
| `es-abstract-get` | 1.0.0 | MIT | desenvolvimento |
| `es-define-property` | 1.0.1 | MIT | desenvolvimento |
| `es-errors` | 1.3.0 | MIT | desenvolvimento |
| `es-iterator-helpers` | 1.4.0 | MIT | desenvolvimento |
| `es-module-lexer` | 1.7.0 | MIT | desenvolvimento |
| `es-module-lexer` | 3.0.6 | MIT | desenvolvimento |
| `es-object-atoms` | 1.1.2 | MIT | desenvolvimento |
| `es-set-tostringtag` | 2.1.0 | MIT | desenvolvimento |
| `es-shim-unscopables` | 1.1.0 | MIT | desenvolvimento |
| `es-to-primitive` | 1.3.4 | MIT | desenvolvimento |
| `esbuild` | 0.25.12 | MIT | desenvolvimento |
| `esbuild` | 0.28.2 | MIT | desenvolvimento |
| `escalade` | 3.2.0 | MIT | desenvolvimento |
| `escape-html` | 1.0.3 | MIT | desenvolvimento |
| `escape-string-regexp` | 4.0.0 | MIT | desenvolvimento |
| `eslint` | 9.39.4 | MIT | desenvolvimento |
| `eslint-config-next` | 16.5.3 | MIT | desenvolvimento |
| `eslint-import-resolver-node` | 0.3.10 | MIT | desenvolvimento |
| `eslint-import-resolver-typescript` | 3.10.1 | ISC | desenvolvimento |
| `eslint-module-utils` | 2.14.0 | MIT | desenvolvimento |
| `eslint-plugin-import` | 2.32.0 | MIT | desenvolvimento |
| `eslint-plugin-jsx-a11y` | 6.10.2 | MIT | desenvolvimento |
| `eslint-plugin-react` | 7.37.5 | MIT | desenvolvimento |
| `eslint-plugin-react-hooks` | 7.1.1 | MIT | desenvolvimento |
| `eslint-scope` | 8.4.0 | BSD-2-Clause | desenvolvimento |
| `eslint-visitor-keys` | 3.4.3 | Apache-2.0 | desenvolvimento |
| `eslint-visitor-keys` | 4.2.1 | Apache-2.0 | desenvolvimento |
| `eslint-visitor-keys` | 5.0.1 | Apache-2.0 | desenvolvimento |
| `espree` | 10.4.0 | BSD-2-Clause | desenvolvimento |
| `esquery` | 1.7.0 | BSD-3-Clause | desenvolvimento |
| `esrecurse` | 4.3.0 | BSD-2-Clause | desenvolvimento |
| `estraverse` | 5.3.0 | BSD-2-Clause | desenvolvimento |
| `estree-walker` | 3.0.3 | MIT | desenvolvimento |
| `esutils` | 2.0.3 | BSD-2-Clause | desenvolvimento |
| `event-target-shim` | 5.0.1 | MIT | desenvolvimento |
| `events` | 3.3.0 | MIT | desenvolvimento |
| `fast-deep-equal` | 3.1.3 | MIT | desenvolvimento |
| `fast-glob` | 3.3.1 | MIT | desenvolvimento |
| `fast-glob` | 3.3.3 | MIT | desenvolvimento |
| `fast-json-stable-stringify` | 2.1.0 | MIT | desenvolvimento |
| `fast-levenshtein` | 2.0.6 | MIT | desenvolvimento |
| `fast-uri` | 3.1.9 | BSD-3-Clause | desenvolvimento |
| `fastq` | 1.20.5 | ISC | desenvolvimento |
| `fdir` | 6.5.0 | MIT | desenvolvimento |
| `fflate` | 0.7.5 | MIT | desenvolvimento |
| `file-entry-cache` | 8.0.0 | MIT | desenvolvimento |
| `fill-range` | 7.1.1 | MIT | desenvolvimento |
| `find-up` | 5.0.0 | MIT | desenvolvimento |
| `flat-cache` | 4.0.1 | MIT | desenvolvimento |
| `flatted` | 3.6.1 | ISC | desenvolvimento |
| `for-each` | 0.3.5 | MIT | desenvolvimento |
| `form-data` | 4.0.7 | MIT | desenvolvimento |
| `form-data-encoder` | 1.7.2 | MIT | desenvolvimento |
| `formdata-node` | 4.4.1 | MIT | desenvolvimento |
| `fsevents` | 2.3.3 | MIT | desenvolvimento (opcional) |
| `function-bind` | 1.1.2 | MIT | desenvolvimento |
| `function.prototype.name` | 1.2.0 | MIT | desenvolvimento |
| `functions-have-names` | 1.2.3 | MIT | desenvolvimento |
| `generator-function` | 2.0.1 | MIT | desenvolvimento |
| `gensync` | 1.0.0-beta.2 | MIT | desenvolvimento |
| `get-intrinsic` | 1.3.0 | MIT | desenvolvimento |
| `get-proto` | 1.0.1 | MIT | desenvolvimento |
| `get-symbol-description` | 1.1.0 | MIT | desenvolvimento |
| `get-tsconfig` | 4.14.8 | MIT | desenvolvimento |
| `glob-parent` | 5.1.2 | ISC | desenvolvimento |
| `glob-parent` | 6.0.2 | ISC | desenvolvimento |
| `globals` | 14.0.0 | MIT | desenvolvimento |
| `globals` | 16.4.0 | MIT | desenvolvimento |
| `globalthis` | 1.0.4 | MIT | desenvolvimento |
| `gopd` | 1.2.0 | MIT | desenvolvimento |
| `graceful-fs` | 4.2.12 | BlueOak-1.0.0 | desenvolvimento |
| `harfbuzzjs` | 0.10.0 | MIT | desenvolvimento |
| `has-bigints` | 1.1.0 | MIT | desenvolvimento |
| `has-flag` | 4.0.0 | MIT | desenvolvimento |
| `has-property-descriptors` | 1.0.2 | MIT | desenvolvimento |
| `has-proto` | 1.2.0 | MIT | desenvolvimento |
| `has-symbols` | 1.1.0 | MIT | desenvolvimento |
| `has-tostringtag` | 1.0.2 | MIT | desenvolvimento |
| `hasown` | 2.0.4 | MIT | desenvolvimento |
| `hermes-estree` | 0.25.1 | MIT | desenvolvimento |
| `hermes-parser` | 0.25.1 | MIT | desenvolvimento |
| `hex-rgb` | 4.3.0 | MIT | desenvolvimento |
| `humanize-ms` | 1.2.1 | MIT | desenvolvimento |
| `ignore` | 5.3.2 | MIT | desenvolvimento |
| `ignore` | 7.0.18 | MIT | desenvolvimento |
| `import-fresh` | 3.3.1 | MIT | desenvolvimento |
| `imurmurhash` | 0.1.4 | MIT | desenvolvimento |
| `internal-slot` | 1.1.0 | MIT | desenvolvimento |
| `ipaddr.js` | 2.5.0 | MIT | desenvolvimento |
| `is-array-buffer` | 3.0.5 | MIT | desenvolvimento |
| `is-async-function` | 2.1.1 | MIT | desenvolvimento |
| `is-bigint` | 1.1.0 | MIT | desenvolvimento |
| `is-boolean-object` | 1.2.2 | MIT | desenvolvimento |
| `is-bun-module` | 2.0.0 | MIT | desenvolvimento |
| `is-callable` | 1.2.7 | MIT | desenvolvimento |
| `is-core-module` | 2.19.0 | MIT | desenvolvimento |
| `is-data-view` | 1.0.3 | MIT | desenvolvimento |
| `is-date-object` | 1.1.0 | MIT | desenvolvimento |
| `is-document.all` | 1.0.0 | MIT | desenvolvimento |
| `is-extglob` | 2.1.1 | MIT | desenvolvimento |
| `is-finalizationregistry` | 1.1.1 | MIT | desenvolvimento |
| `is-generator-function` | 1.1.2 | MIT | desenvolvimento |
| `is-glob` | 4.0.3 | MIT | desenvolvimento |
| `is-map` | 2.0.3 | MIT | desenvolvimento |
| `is-negative-zero` | 2.0.3 | MIT | desenvolvimento |
| `is-number` | 7.0.0 | MIT | desenvolvimento |
| `is-number-object` | 1.1.1 | MIT | desenvolvimento |
| `is-regex` | 1.2.1 | MIT | desenvolvimento |
| `is-set` | 2.0.3 | MIT | desenvolvimento |
| `is-shared-array-buffer` | 1.0.4 | MIT | desenvolvimento |
| `is-string` | 1.1.1 | MIT | desenvolvimento |
| `is-symbol` | 1.1.1 | MIT | desenvolvimento |
| `is-typed-array` | 1.1.15 | MIT | desenvolvimento |
| `is-weakmap` | 2.0.2 | MIT | desenvolvimento |
| `is-weakref` | 1.1.1 | MIT | desenvolvimento |
| `is-weakset` | 2.0.4 | MIT | desenvolvimento |
| `isarray` | 2.0.5 | MIT | desenvolvimento |
| `isexe` | 2.0.0 | ISC | desenvolvimento |
| `iterator.prototype` | 1.1.5 | MIT | desenvolvimento |
| `jest-worker` | 27.5.1 | MIT | desenvolvimento |
| `jiti` | 2.7.0 | MIT | desenvolvimento |
| `js-tokens` | 10.0.3 | MIT | desenvolvimento |
| `js-tokens` | 4.0.0 | MIT | desenvolvimento |
| `js-yaml` | 4.3.3 | MIT | desenvolvimento |
| `jsesc` | 3.1.0 | MIT | desenvolvimento |
| `json-buffer` | 3.0.1 | MIT | desenvolvimento |
| `json-schema-traverse` | 0.4.1 | MIT | desenvolvimento |
| `json-schema-traverse` | 1.0.0 | MIT | desenvolvimento |
| `json-stable-stringify-without-jsonify` | 1.0.1 | MIT | desenvolvimento |
| `json5` | 1.0.2 | MIT | desenvolvimento |
| `json5` | 2.2.3 | MIT | desenvolvimento |
| `jsx-ast-utils` | 3.3.5 | MIT | desenvolvimento |
| `keyv` | 4.5.4 | MIT | desenvolvimento |
| `kleur` | 4.1.5 | MIT | desenvolvimento |
| `language-subtag-registry` | 0.3.23 | CC0-1.0 | desenvolvimento |
| `language-tags` | 1.0.9 | MIT | desenvolvimento |
| `levn` | 0.4.1 | MIT | desenvolvimento |
| `lightningcss` | 1.33.0 | MPL-2.0 | desenvolvimento |
| `lightningcss-android-arm64` | 1.33.0 | MPL-2.0 | desenvolvimento (opcional) |
| `lightningcss-darwin-arm64` | 1.33.0 | MPL-2.0 | desenvolvimento (opcional) |
| `lightningcss-darwin-x64` | 1.33.0 | MPL-2.0 | desenvolvimento (opcional) |
| `lightningcss-freebsd-x64` | 1.33.0 | MPL-2.0 | desenvolvimento (opcional) |
| `lightningcss-linux-arm-gnueabihf` | 1.33.0 | MPL-2.0 | desenvolvimento (opcional) |
| `lightningcss-linux-arm64-gnu` | 1.33.0 | MPL-2.0 | desenvolvimento (opcional) |
| `lightningcss-linux-arm64-musl` | 1.33.0 | MPL-2.0 | desenvolvimento (opcional) |
| `lightningcss-linux-x64-gnu` | 1.33.0 | MPL-2.0 | desenvolvimento (opcional) |
| `lightningcss-linux-x64-musl` | 1.33.0 | MPL-2.0 | desenvolvimento (opcional) |
| `lightningcss-win32-arm64-msvc` | 1.33.0 | MPL-2.0 | desenvolvimento (opcional) |
| `lightningcss-win32-x64-msvc` | 1.33.0 | MPL-2.0 | desenvolvimento (opcional) |
| `linebreak` | 1.1.0 | MIT | desenvolvimento |
| `locate-path` | 6.0.0 | MIT | desenvolvimento |
| `lodash.merge` | 4.6.2 | MIT | desenvolvimento |
| `loose-envify` | 1.4.0 | MIT | desenvolvimento |
| `lru-cache` | 5.1.1 | ISC | desenvolvimento |
| `magic-string` | 0.30.21 | MIT | desenvolvimento |
| `magic-string` | 1.5.1 | MIT | desenvolvimento |
| `math-intrinsics` | 1.1.0 | MIT | desenvolvimento |
| `merge-stream` | 2.0.0 | MIT | desenvolvimento |
| `merge2` | 1.4.1 | MIT | desenvolvimento |
| `micromatch` | 4.0.8 | MIT | desenvolvimento |
| `mime-db` | 1.52.0 | MIT | desenvolvimento |
| `mime-db` | 1.54.0 | MIT | desenvolvimento |
| `mime-types` | 2.1.35 | MIT | desenvolvimento |
| `miniflare` | 5.20261210.1 | MIT | desenvolvimento |
| `minimatch` | 11.0.18 | BlueOak-1.0.0 | desenvolvimento |
| `minimatch` | 3.1.5 | ISC | desenvolvimento |
| `minimist` | 1.2.8 | MIT | desenvolvimento |
| `minimizer-webpack-plugin` | 5.16.2 | MIT | desenvolvimento |
| `ms` | 2.1.3 | MIT | desenvolvimento |
| `nanoid` | 3.3.20 | MIT | produção |
| `napi-postinstall` | 0.3.8 | MIT | desenvolvimento |
| `napi-windows-process-start-time` | 0.1.0 | MIT | desenvolvimento (opcional) |
| `natural-compare` | 1.4.0 | MIT | desenvolvimento |
| `neo-async` | 2.6.2 | MIT | desenvolvimento |
| `next` | 16.5.3 | MIT | produção |
| `node-domexception` | 1.0.0 | MIT | desenvolvimento |
| `node-exports-info` | 1.6.2 | MIT | desenvolvimento |
| `node-fetch` | 2.7.0 | MIT | desenvolvimento |
| `node-releases` | 2.0.70 | MIT | desenvolvimento |
| `object-assign` | 4.1.1 | MIT | desenvolvimento |
| `object-inspect` | 1.14.0 | MIT | desenvolvimento |
| `object-keys` | 1.1.1 | MIT | desenvolvimento |
| `object.assign` | 4.1.7 | MIT | desenvolvimento |
| `object.entries` | 1.1.9 | MIT | desenvolvimento |
| `object.fromentries` | 2.0.8 | MIT | desenvolvimento |
| `object.groupby` | 1.0.3 | MIT | desenvolvimento |
| `object.values` | 1.2.1 | MIT | desenvolvimento |
| `obug` | 3.0.0 | MIT | desenvolvimento |
| `optionator` | 0.9.4 | MIT | desenvolvimento |
| `own-keys` | 1.0.2 | MIT | desenvolvimento |
| `p-limit` | 3.1.0 | MIT | desenvolvimento |
| `p-locate` | 5.0.0 | MIT | desenvolvimento |
| `pako` | 0.2.9 | MIT | desenvolvimento |
| `parent-module` | 1.0.1 | MIT | desenvolvimento |
| `parse-css-color` | 0.2.1 | MIT | desenvolvimento |
| `path-exists` | 4.0.0 | MIT | desenvolvimento |
| `path-key` | 3.1.1 | MIT | desenvolvimento |
| `path-parse` | 1.0.7 | MIT | desenvolvimento |
| `path-to-regexp` | 6.3.0 | MIT | desenvolvimento |
| `pathe` | 2.0.3 | MIT | desenvolvimento |
| `picocolors` | 1.1.1 | ISC | produção |
| `picomatch` | 2.3.2 | MIT | desenvolvimento |
| `picomatch` | 4.0.7 | MIT | desenvolvimento |
| `playwright` | 1.66.1 | Apache-2.0 | produção |
| `playwright-core` | 1.66.1 | Apache-2.0 | produção |
| `possible-typed-array-names` | 1.1.0 | MIT | desenvolvimento |
| `postcss` | 8.5.23 | MIT | produção |
| `postcss` | 8.5.35 | MIT | desenvolvimento |
| `postcss-value-parser` | 4.2.0 | MIT | desenvolvimento |
| `prelude-ls` | 1.2.1 | MIT | desenvolvimento |
| `prop-types` | 15.8.1 | MIT | desenvolvimento |
| `punycode` | 2.3.1 | MIT | desenvolvimento |
| `queue-microtask` | 1.2.3 | MIT | desenvolvimento |
| `react` | 19.3.1 | MIT | produção |
| `react-dom` | 19.3.1 | MIT | produção |
| `react-is` | 16.13.1 | MIT | desenvolvimento |
| `react-server-dom-webpack` | 19.3.1 | MIT | desenvolvimento |
| `reflect.getprototypeof` | 1.0.10 | MIT | desenvolvimento |
| `regexp.prototype.flags` | 1.5.4 | MIT | desenvolvimento |
| `require-from-string` | 2.0.2 | MIT | desenvolvimento |
| `resolve` | 2.0.0-next.7 | MIT | desenvolvimento |
| `resolve-from` | 4.0.0 | MIT | desenvolvimento |
| `resolve-pkg-maps` | 1.0.0 | MIT | desenvolvimento |
| `reusify` | 1.1.0 | MIT | desenvolvimento |
| `rolldown` | 1.5.1 | MIT | desenvolvimento |
| `run-parallel` | 1.2.0 | MIT | desenvolvimento |
| `safe-array-concat` | 1.1.4 | MIT | desenvolvimento |
| `safe-push-apply` | 1.0.0 | MIT | desenvolvimento |
| `safe-regex-test` | 1.1.0 | MIT | desenvolvimento |
| `satori` | 0.33.5 | MPL-2.0 | desenvolvimento |
| `scheduler` | 0.28.0 | MIT | produção |
| `schema-utils` | 4.8.7 | MIT | desenvolvimento |
| `semver` | 6.3.2 | ISC | desenvolvimento |
| `semver` | 7.8.6 | ISC | produção |
| `set-function-length` | 1.2.2 | MIT | desenvolvimento |
| `set-function-name` | 2.0.2 | MIT | desenvolvimento |
| `set-proto` | 1.0.0 | MIT | desenvolvimento |
| `sharp` | 0.35.5 | Apache-2.0 | desenvolvimento |
| `sharp` | 0.35.6 | Apache-2.0 | produção (opcional) |
| `shebang-command` | 2.0.0 | MIT | desenvolvimento |
| `shebang-regex` | 3.0.0 | MIT | desenvolvimento |
| `side-channel` | 1.1.1 | MIT | desenvolvimento |
| `side-channel-list` | 1.0.1 | MIT | desenvolvimento |
| `side-channel-map` | 1.0.1 | MIT | desenvolvimento |
| `side-channel-weakmap` | 1.0.2 | MIT | desenvolvimento |
| `source-map` | 0.6.1 | BSD-3-Clause | desenvolvimento |
| `source-map-js` | 1.3.0 | BSD-3-Clause | produção |
| `source-map-support` | 0.5.21 | MIT | desenvolvimento |
| `srvx` | 1.0.10 | MIT | desenvolvimento |
| `stable-hash` | 0.0.5 | MIT | desenvolvimento |
| `stop-iteration-iterator` | 1.1.0 | MIT | desenvolvimento |
| `string.prototype.codepointat` | 0.2.1 | MIT | desenvolvimento |
| `string.prototype.includes` | 2.0.1 | MIT | desenvolvimento |
| `string.prototype.matchall` | 4.1.0 | MIT | desenvolvimento |
| `string.prototype.repeat` | 1.0.0 | MIT | desenvolvimento |
| `string.prototype.trim` | 1.2.11 | MIT | desenvolvimento |
| `string.prototype.trimend` | 1.0.10 | MIT | desenvolvimento |
| `string.prototype.trimstart` | 1.0.8 | MIT | desenvolvimento |
| `strip-bom` | 3.0.0 | MIT | desenvolvimento |
| `strip-json-comments` | 3.1.1 | MIT | desenvolvimento |
| `strip-literal` | 4.0.0 | MIT | desenvolvimento |
| `styled-jsx` | 5.1.6 | MIT | produção |
| `supports-color` | 10.2.2 | MIT | desenvolvimento |
| `supports-color` | 7.2.0 | MIT | desenvolvimento |
| `supports-color` | 8.1.1 | MIT | desenvolvimento |
| `supports-preserve-symlinks-flag` | 1.0.0 | MIT | desenvolvimento |
| `tailwindcss` | 4.3.5 | MIT | desenvolvimento |
| `tapable` | 2.3.6 | MIT | desenvolvimento |
| `terser` | 5.51.4 | BSD-2-Clause | desenvolvimento |
| `tiny-inflate` | 1.0.3 | MIT | desenvolvimento |
| `tinyglobby` | 0.2.17 | MIT | desenvolvimento |
| `to-regex-range` | 5.0.1 | MIT | desenvolvimento |
| `tr46` | 0.0.3 | MIT | desenvolvimento |
| `ts-api-utils` | 2.5.0 | MIT | desenvolvimento |
| `tsconfig-paths` | 3.15.0 | MIT | desenvolvimento |
| `tslib` | 2.8.1 | 0BSD | desenvolvimento (opcional) |
| `tslib` | 2.9.1 | 0BSD | produção (opcional) |
| `tsx` | 4.23.16 | MIT | desenvolvimento |
| `turbo-stream` | 3.2.1 | MIT | desenvolvimento |
| `type-check` | 0.4.0 | MIT | desenvolvimento |
| `typed-array-buffer` | 1.0.3 | MIT | desenvolvimento |
| `typed-array-byte-length` | 1.0.3 | MIT | desenvolvimento |
| `typed-array-byte-offset` | 1.0.5 | MIT | desenvolvimento |
| `typed-array-length` | 1.0.8 | MIT | desenvolvimento |
| `typescript` | 5.9.3 | Apache-2.0 | desenvolvimento |
| `typescript-eslint` | 8.76.0 | MIT | desenvolvimento |
| `unbox-primitive` | 1.1.0 | MIT | desenvolvimento |
| `undici` | 8.13.1 | MIT | desenvolvimento |
| `undici-types` | 5.26.5 | MIT | desenvolvimento |
| `undici-types` | 6.21.0 | MIT | desenvolvimento |
| `unenv` | 2.0.0-rc.24 | MIT | desenvolvimento |
| `unicode-trie` | 2.0.0 | MIT | desenvolvimento |
| `unpic` | 4.2.2 | MIT | desenvolvimento |
| `unrs-resolver` | 1.13.0 | MIT | desenvolvimento |
| `update-browserslist-db` | 1.4.0 | MIT | desenvolvimento |
| `uri-js` | 4.4.1 | BSD-2-Clause | desenvolvimento |
| `vinext` | 1.4.9 | MIT | desenvolvimento |
| `vite` | 8.4.4 | MIT | desenvolvimento |
| `vite-plugin-commonjs` | 0.10.4 | MIT | desenvolvimento |
| `vite-plugin-dynamic-import` | 1.6.0 | MIT | desenvolvimento |
| `vitefu` | 1.1.4 | MIT | desenvolvimento |
| `watchpack` | 2.8.1 | MIT | desenvolvimento |
| `web-streams-polyfill` | 4.0.0-beta.3 | MIT | desenvolvimento |
| `web-vitals` | 4.2.4 | Apache-2.0 | desenvolvimento |
| `webidl-conversions` | 3.0.1 | BSD-2-Clause | desenvolvimento |
| `webpack` | 5.114.0 | MIT | desenvolvimento |
| `webpack-sources` | 3.8.0 | MIT | desenvolvimento |
| `whatwg-url` | 5.0.0 | MIT | desenvolvimento |
| `which` | 2.0.2 | ISC | desenvolvimento |
| `which-boxed-primitive` | 1.1.1 | MIT | desenvolvimento |
| `which-builtin-type` | 1.2.1 | MIT | desenvolvimento |
| `which-collection` | 1.0.2 | MIT | desenvolvimento |
| `which-typed-array` | 1.1.24 | MIT | desenvolvimento |
| `word-wrap` | 1.2.5 | MIT | desenvolvimento |
| `workerd` | 1.20261210.1 | Apache-2.0 | desenvolvimento |
| `wrangler` | 4.175.0 | MIT OR Apache-2.0 | desenvolvimento |
| `ws` | 8.23.1 | MIT | desenvolvimento |
| `yallist` | 3.1.1 | ISC | desenvolvimento |
| `yocto-queue` | 0.1.0 | MIT | desenvolvimento |
| `yoga-layout` | 3.2.1 | MIT | desenvolvimento |
| `youch` | 4.1.0-beta.10 | MIT | desenvolvimento |
| `youch-core` | 0.3.3 | MIT | desenvolvimento |
| `zod` | 4.6.6 | MIT | desenvolvimento |
| `zod` | 4.6.7 | MIT | desenvolvimento |
| `zod-validation-error` | 4.0.2 | MIT | desenvolvimento |

<!-- fim-lista-licencas -->
