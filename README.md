# ✂️ Divisor de Vídeos

Ferramenta gratuita para dividir um vídeo em partes, direto no navegador — **sem enviar o vídeo para nenhum servidor**.

👉 **Usar agora:** https://arthurkaleb.github.io/divisor-de-videos/

## Como funciona

1. Arraste o vídeo para a página (ou clique para escolher).
2. Escolha como dividir:
   - **Por nº de partes** — "quero dividir em 5 partes";
   - **Por tamanho máximo** — "quero cada parte com menos de 500 MB" (o número de partes é calculado sozinho, e se alguma parte passar do limite ela é dividida de novo automaticamente);
   - **Por duração** — "quero partes de ~10 minutos".
3. Veja a prévia das partes (miniatura, tempos e tamanho estimado de cada uma).
4. Clique em **Dividir vídeo** e baixe **cada parte separadamente** ou **tudo junto em um ZIP**.

## Configurações

- **Limite de tamanho combinado**: mesmo dividindo por quantidade ou duração, dá para garantir que nenhuma parte passe de X MB (o número de partes aumenta se precisar).
- **Modo rápido (sem recodificar)**: qualidade original e corte em segundos; o corte cai no quadro-chave mais próximo do tempo pedido.
- **Modo preciso (recodificando)**: corte no tempo exato, com qualidade (alta/média/leve), resolução máxima (1080p/720p/480p) e teto de bitrate para caber no limite de tamanho.
- **Formato de saída**: manter o do vídeo, MP4, MKV ou WEBM.
- **Áudio**: manter ou remover.
- **Nome base das partes** personalizável (`nome_parte-01.mp4`, `nome_parte-02.mp4`…).
- **Trecho**: dividir só um pedaço do vídeo (começar/terminar em mm:ss).
- **Sobreposição entre partes**: repete alguns segundos entre uma parte e outra.
- As configurações ficam salvas no navegador para a próxima vez.
- Presets de tamanho prontos: 16 MB, 25 MB, 50 MB, 90 MB (pra mandar pra uma IA com limite de 100 MB por arquivo), 100 MB, 500 MB, 1 GB e 2 GB.

## Privacidade

Tudo roda na sua aba, com [ffmpeg.wasm](https://ffmpegwasm.netlify.app/). O vídeo nunca sai do seu aparelho — não há upload, conta nem servidor processando nada. Na primeira divisão, o navegador baixa o motor de corte (~30 MB) de um CDN público.

## Limitações honestas

- Vídeo acima de ~2 GB: o motor na aba é de 32 bits e não abre arquivo desse tamanho de uma vez, então a página fatia o arquivo em pedaços de bytes de 512 MB e o ffmpeg lê os pedaços emendados (protocolo `concat`) como o arquivo inteiro, sem copiar pra memória. Mesmo assim, use um computador, o modo rápido, partes de até ~500 MB e baixe uma por uma — cada parte pronta ocupa memória da aba.
- O ZIP de tudo junto duplica o tamanho em memória; acima de ~800 MB a página avisa e recomenda baixar parte por parte.
- No modo rápido, os tempos de corte podem variar um pouco (quadro-chave mais próximo). Para tempo exato, use o modo preciso.
- WEBM sempre recodifica e é lento. Para dividir rápido, prefira MP4 ou MKV.
- Formatos que o navegador não pré-visualiza (MKV, HEVC…) funcionam mesmo assim: as informações são lidas pelo próprio ffmpeg.

## Rodar localmente

É um site estático, sem build:

```bash
python3 -m http.server 8000
# abra http://localhost:8000
```

Estrutura: `index.html` (página), `estilo.css` (visual), `app.js` (toda a lógica) e
`ffmpeg.js` + `814.ffmpeg.js` (o `@ffmpeg/ffmpeg` 0.12.10, MIT, hospedado no próprio
repositório porque o navegador bloqueia o Worker dele vindo de CDN). O núcleo
`@ffmpeg/core` (~30 MB) é baixado de um CDN público na primeira divisão.
O site é publicado pelo GitHub Pages a partir da branch `main`.

## Licença

MIT — use, copie e melhore à vontade.
