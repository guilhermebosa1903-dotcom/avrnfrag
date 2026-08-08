# Averon Fragrances — Landing Page

Site estático (HTML/CSS/JS puro, sem build step) com scrollytelling cinematográfico:
Canvas 2D + GSAP ScrollTrigger, com o desenho de cada frame rodando em seu próprio
loop de `requestAnimationFrame`, desacoplado do evento de scroll.

## O travamento no scroll (diagnóstico e correção)

O scroll travava e "pulava" porque, na primeira vez que cada sprite sheet era
desenhada no `<canvas>`, o navegador precisava decodificar/rasterizar aquela
imagem grande *durante* o scroll — travando a thread principal por um instante
e depois "pulando" para o frame correto assim que terminava.

`HTMLImageElement.decode()` sozinho **não resolve isso**: ele decodifica a imagem
para o cache geral do navegador, mas o Canvas2D faz um upload de textura próprio
e separado na primeira vez que a imagem é usada em `drawImage()`.

A correção real: durante a tela de carregamento, cada sprite sheet agora é
desenhada uma vez (em um canvas de descarte, 4×4px, invisível) logo depois de
carregada — isso força esse trabalho pesado a acontecer *antes* do usuário poder
rolar a página. Medido com trace do Chrome DevTools: o tempo de decode/raster
durante o scroll caiu de ~2,4s (travando tudo) para ~10-40ms (imperceptível,
abaixo do limiar de "long task"), com zero travamentos mesmo num salto instantâneo
do topo ao fim da animação — testado tanto na versão leve (960×453) quanto na
versão em resolução nativa (1280×604, a que está neste pacote).

Como o travamento **não era causado pela resolução**, e sim pela falta desse
"aquecimento", foi possível voltar à resolução nativa do vídeo (1280×604) sem
reintroduzir o problema. Frames continuam em 100 (escolha deliberada: mais leve
que os 150 originais, mesma fluidez percebida no scroll).

## Estrutura

```
index.html
css/style.css            → fonte para editar
css/style.min.css        → é o que o index.html carrega (minificado)
js/main.js               → fonte para editar (scroll, canvas, coreografia, rAF)
js/main.min.js           → é o que o index.html carrega (minificado)
js/vendor/gsap.min.js         → GSAP (vendorizado localmente, sem depender de CDN)
js/vendor/ScrollTrigger.min.js
assets/sprites/sheet_0.webp … sheet_9.webp  → os 100 frames do vídeo, em resolução
                                                nativa (1280×604), empacotados em
                                                10 imagens-grade (10 frames cada,
                                                5 colunas × 2 linhas)
assets/partnership-bg.webp   → imagem estática de fundo da seção "Parceria"
```

**Total: 19 arquivos, ~3,1MB.** Cabe tranquilo tanto no `git` quanto no upload pelo
navegador do GitHub (limite de 100 arquivos).

Fontes (Italiana + Manrope) vêm do Google Fonts via `<link>` no `<head>` — precisa de internet no navegador do visitante, como qualquer site normal.

## Como funciona o hero

- A seção `#hero` tem `height: 380svh`; dentro dela, `.hero__stage` fica `position: sticky`
  e ocupa a tela inteira enquanto o usuário rola por essa distância.
- GSAP ScrollTrigger acompanha o progresso do scroll (0 a 1) e só atualiza uma variável
  em memória (`currentProgress`) — quem desenha no `<canvas>` é um loop próprio de
  `requestAnimationFrame`, sempre sincronizado com o refresh da tela.
- O progresso de scroll é mapeado para o frame certo em 6 fases (array `PHASES` em
  `js/main.js`), casando com o ritmo real da filmagem:

  | Scroll     | Fase                         | Frames    |
  |------------|-------------------------------|-----------|
  | 0–15%      | Frasco parado                 | 1–13      |
  | 15–40%     | Rotação diagonal suave         | 13–30     |
  | 40–65%     | Frasco começa a se fragmentar  | 30–50     |
  | 65–80%     | Explosão / separação           | 50–63     |
  | 80–92%     | Fragmentos saem do centro      | 63–83     |
  | 92–100%    | Logo AA surge                  | 83–100    |

- Se o visitante tiver "reduzir movimento" ativado no sistema, o site pula direto para
  o frame final (logo formado) sem forçar o scroll longo.
- Sem JavaScript, aparece um fallback simples com nome, descrição e link do WhatsApp.

## Deploy (GitHub + Vercel)

1. Suba esta pasta inteira para um repositório novo no GitHub.
2. No Vercel: **New Project → Import** o repositório. É HTML estático puro, não
   precisa configurar build command nem output directory.
3. Deploy. Pronto.

## Editar depois

- **Textos**: tudo em `index.html`, por seção (`#sobre`, `#diferenciais`, `#parceria`, `#contato`).
- **Número do WhatsApp**: busque por `5541998188680` em `index.html`.
- **Cores/tipografia**: variáveis no topo de `css/style.css`. Depois de editar, gere o
  `.min.css` de novo ou aponte o `<link>` do `index.html` direto para `style.css`.
- **Coreografia da animação**: ajuste o array `PHASES` no topo de `js/main.js`.
  Depois de editar, gere `main.min.js` de novo
  (`npx terser js/main.js -c -m -o js/main.min.js`) ou aponte o `<script>` direto
  para `main.js`.
- **Trocar o vídeo do hero**: extraia 100 novos frames com ffmpeg, em resolução
  nativa: `ffmpeg -i video.mp4 -vf "fps=10" -c:v libwebp -q:v 92 f%03d.webp`,
  depois remonte as sprite sheets (5 colunas × 2 linhas) com um script em Python/PIL —
  ou peça ajuda para remontar isso. **Importante:** se aumentar bastante a resolução
  ou o número de frames, vale re-testar o scroll num dispositivo real, já que o
  "aquecimento" do canvas ajuda muito mas o volume total de dados ainda importa.
