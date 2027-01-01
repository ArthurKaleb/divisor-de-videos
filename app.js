"use strict";
/* Divisor de Vídeos — roda 100% no navegador com ffmpeg.wasm.
   Nenhum arquivo é enviado para servidor: o vídeo é lido do aparelho,
   cortado na aba e devolvido como download. */

const MB = 1024 * 1024;
const MAX_PARTES = 200;

/* ---------- funções puras (testáveis fora do navegador) ---------- */

function fmtBytes(bytes) {
  if (!isFinite(bytes) || bytes < 0) return "?";
  if (bytes < 1024) return bytes + " B";
  const un = ["KB", "MB", "GB", "TB"];
  let v = bytes / 1024, i = 0;
  while (v >= 1024 && i < un.length - 1) { v /= 1024; i++; }
  return (v >= 100 ? v.toFixed(0) : v.toFixed(1)).replace(".", ",") + " " + un[i];
}

function fmtTempo(seg) {
  if (!isFinite(seg) || seg < 0) seg = 0;
  seg = Math.round(seg);
  const h = Math.floor(seg / 3600), m = Math.floor((seg % 3600) / 60), s = seg % 60;
  const mm = h > 0 ? String(m).padStart(2, "0") : String(m);
  return (h > 0 ? h + ":" : "") + mm + ":" + String(s).padStart(2, "0");
}

/* Aceita "90", "1:30" ou "1:02:03". Retorna segundos ou null. */
function parseTempo(texto) {
  if (texto == null) return null;
  texto = String(texto).trim();
  if (!texto) return null;
  if (/^\d+(\.\d+)?$/.test(texto)) return parseFloat(texto);
  const partes = texto.split(":").map((p) => p.trim());
  if (partes.length > 3 || partes.some((p) => !/^\d+(\.\d+)?$/.test(p))) return null;
  return partes.reduce((acc, p) => acc * 60 + parseFloat(p), 0);
}

function sanitizarNome(nome) {
  return (nome || "video")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/\.[a-z0-9]{2,5}$/i, "")
    .replace(/[^a-zA-Z0-9-_]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80) || "video";
}

/*
 * Calcula os trechos da divisão.
 * opcoes: { duracao, tamanhoBytes, modo: 'quantidade'|'tamanho'|'duracao',
 *           qtdPartes, tamanhoMaxMB, duracaoParteMin, limiteMB (0 = sem limite),
 *           trechoInicio, trechoFim, sobreposicao, fatorTamanho }
 * Retorna { segmentos: [{inicio, fim, duracao, tamanhoEstimado}], trecho, limiteBytes }
 */
function calcularPlano(op) {
  const inicio = Math.max(0, Math.min(op.trechoInicio || 0, op.duracao));
  let fim = op.trechoFim == null ? op.duracao : Math.min(op.trechoFim, op.duracao);
  if (fim <= inicio) fim = op.duracao;
  const trecho = Math.max(0.1, fim - inicio);
  const bytesPorSeg = op.duracao > 0 ? op.tamanhoBytes / op.duracao : 0;
  const fator = op.fatorTamanho || 1;

  let limiteBytes = 0;
  let n;
  if (op.modo === "tamanho") {
    limiteBytes = Math.max(1, op.tamanhoMaxMB || 500) * MB;
    // margem de 8%: corte em quadro-chave e variação de bitrate podem passar um pouco
    const segDur = (limiteBytes * 0.92) / Math.max(1, bytesPorSeg * fator);
    n = Math.ceil(trecho / Math.max(0.5, segDur));
  } else if (op.modo === "duracao") {
    n = Math.ceil(trecho / Math.max(1, (op.duracaoParteMin || 10) * 60));
    if (op.limiteMB > 0) limiteBytes = op.limiteMB * MB;
  } else {
    n = Math.max(1, Math.round(op.qtdPartes || 3));
    if (op.limiteMB > 0) limiteBytes = op.limiteMB * MB;
  }
  if (limiteBytes > 0 && op.modo !== "tamanho") {
    const necessarias = Math.ceil((bytesPorSeg * fator * trecho) / (limiteBytes * 0.92));
    n = Math.max(n, necessarias);
  }
  n = Math.max(1, Math.min(MAX_PARTES, n));

  const sobre = Math.max(0, Math.min(op.sobreposicao || 0, trecho / n));
  const segmentos = [];
  for (let i = 0; i < n; i++) {
    const ini = inicio + (trecho * i) / n;
    let f = inicio + (trecho * (i + 1)) / n;
    if (i < n - 1) f = Math.min(fim, f + sobre);
    segmentos.push({
      inicio: ini,
      fim: f,
      duracao: f - ini,
      tamanhoEstimado: bytesPorSeg * fator * (f - ini),
    });
  }
  return { segmentos, trecho, limiteBytes, inicioTrecho: inicio, fimTrecho: fim };
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { fmtBytes, fmtTempo, parseTempo, sanitizarNome, calcularPlano, MB };
}

/* ---------- interface ---------- */

if (typeof document !== "undefined") {
  const $ = (id) => document.getElementById(id);
  const els = {
    dropzone: $("dropzone"), inputArquivo: $("input-arquivo"),
    infoArquivo: $("info-arquivo"), preview: $("preview-original"),
    nomeArquivo: $("nome-arquivo"), detalhesArquivo: $("detalhes-arquivo"),
    btnTrocar: $("btn-trocar"), avisoArquivo: $("aviso-arquivo"),
    qtd: $("qtd-partes"), qtdRange: $("qtd-partes-range"),
    limiteAtivo: $("limite-ativo"), limiteMB: $("limite-mb"),
    limiteAtivoDur: $("limite-ativo-dur"), limiteMBDur: $("limite-mb-dur"),
    tamanhoMB: $("tamanho-mb"), duracaoMin: $("duracao-min"),
    formato: $("formato"), qualidade: $("qualidade"), resolucao: $("resolucao"),
    audio: $("audio"), nomeBase: $("nome-base"), exemploNome: $("exemplo-nome"),
    trechoInicio: $("trecho-inicio"), trechoFim: $("trecho-fim"),
    sobreposicao: $("sobreposicao"),
    resumoPlano: $("resumo-plano"), avisoPlano: $("aviso-plano"),
    gradePrevia: $("grade-previa"),
    areaProgresso: $("area-progresso"), barra: $("barra-preenchimento"),
    textoProgresso: $("texto-progresso"),
    btnDividir: $("btn-dividir"), btnCancelar: $("btn-cancelar"),
    status: $("status"), log: $("log"),
    secaoResultado: $("secao-resultado"), resumoResultado: $("resumo-resultado"),
    gradeResultado: $("grade-resultado"), btnZip: $("btn-zip"),
    avisoZip: $("aviso-zip"), areaProgressoZip: $("area-progresso-zip"),
    barraZip: $("barra-zip"), textoZip: $("texto-zip"),
  };

  const estado = {
    arquivo: null, urlOriginal: null, duracao: 0, largura: 0, altura: 0,
    modo: "quantidade", plano: null, resultados: [],
    processando: false, cancelado: false,
    ffmpeg: null, ffmpegCarregado: false, montado: null,
    progressoParte: 0, tokenMiniaturas: 0,
  };

  /* ----- configurações salvas ----- */
  const CHAVE_PREFS = "divisor-videos-prefs";
  function salvarPrefs() {
    try {
      localStorage.setItem(CHAVE_PREFS, JSON.stringify({
        modo: estado.modo,
        qtd: els.qtd.value, tamanhoMB: els.tamanhoMB.value,
        duracaoMin: els.duracaoMin.value,
        limiteAtivo: els.limiteAtivo.checked, limiteMB: els.limiteMB.value,
        corte: document.querySelector('input[name="corte"]:checked').value,
        formato: els.formato.value, qualidade: els.qualidade.value,
        resolucao: els.resolucao.value, audio: els.audio.value,
      }));
    } catch (e) { /* sem localStorage, sem problema */ }
  }
  function carregarPrefs() {
    try {
      const p = JSON.parse(localStorage.getItem(CHAVE_PREFS) || "null");
      if (!p) return;
      if (p.qtd) { els.qtd.value = p.qtd; els.qtdRange.value = Math.min(50, p.qtd); }
      if (p.tamanhoMB) els.tamanhoMB.value = p.tamanhoMB;
      if (p.duracaoMin) els.duracaoMin.value = p.duracaoMin;
      els.limiteAtivo.checked = !!p.limiteAtivo;
      if (p.limiteMB) els.limiteMB.value = p.limiteMB;
      if (p.corte) {
        const r = document.querySelector(`input[name="corte"][value="${p.corte}"]`);
        if (r) r.checked = true;
      }
      if (p.formato) els.formato.value = p.formato;
      if (p.qualidade) els.qualidade.value = p.qualidade;
      if (p.resolucao) els.resolucao.value = p.resolucao;
      if (p.audio) els.audio.value = p.audio;
      if (p.modo) trocarModo(p.modo);
    } catch (e) { /* ignora */ }
  }

  function log(msg) {
    els.log.textContent = (els.log.textContent + msg + "\n").slice(-12000);
    els.log.scrollTop = els.log.scrollHeight;
  }
  function definirStatus(msg, tipo) {
    els.status.textContent = msg || "";
    els.status.className = "status" + (tipo ? " " + tipo : "");
  }

  /* ----- leitura das configurações ----- */
  function corteEscolhido() {
    return document.querySelector('input[name="corte"]:checked').value;
  }
  function fatorTamanho() {
    if (corteEscolhido() !== "preciso") return 1;
    return { alta: 1, media: 0.65, leve: 0.4 }[els.qualidade.value] || 1;
  }
  function limiteAtualMB() {
    if (estado.modo === "tamanho") return parseFloat(els.tamanhoMB.value) || 0;
    if (estado.modo === "quantidade" && els.limiteAtivo.checked) return parseFloat(els.limiteMB.value) || 0;
    if (estado.modo === "duracao" && els.limiteAtivoDur.checked) return parseFloat(els.limiteMBDur.value) || 0;
    return 0;
  }
  function extensaoSaida() {
    if (els.formato.value !== "manter") return els.formato.value;
    const ext = (estado.arquivo.name.split(".").pop() || "").toLowerCase();
    return ["mp4", "mkv", "webm", "mov", "m4v"].includes(ext) ? ext : "mp4";
  }
  function nomeBase() {
    return sanitizarNome(els.nomeBase.value || (estado.arquivo ? estado.arquivo.name : "video"));
  }
  function nomeParte(i, total) {
    const casas = Math.max(2, String(total).length);
    return `${nomeBase()}_parte-${String(i + 1).padStart(casas, "0")}.${extensaoSaida()}`;
  }

  function opcoesPlano() {
    return {
      duracao: estado.duracao,
      tamanhoBytes: estado.arquivo ? estado.arquivo.size : 0,
      modo: estado.modo,
      qtdPartes: parseInt(els.qtd.value, 10) || 3,
      tamanhoMaxMB: parseFloat(els.tamanhoMB.value) || 500,
      duracaoParteMin: parseFloat(els.duracaoMin.value) || 10,
      limiteMB: estado.modo === "tamanho" ? 0 : limiteAtualMB(),
      trechoInicio: parseTempo(els.trechoInicio.value),
      trechoFim: parseTempo(els.trechoFim.value),
      sobreposicao: parseFloat(els.sobreposicao.value) || 0,
      fatorTamanho: fatorTamanho(),
    };
  }

  /* ----- prévia do plano ----- */
  let timerMiniaturas = null;
  function atualizarPlano() {
    salvarPrefs();
    els.exemploNome.textContent = "Ex.: " + nomeParte(0, 3);
    document.querySelectorAll("#chips-tamanho button").forEach((b) =>
      b.classList.toggle("ativo", parseFloat(b.dataset.mb) === parseFloat(els.tamanhoMB.value)));
    const preciso = corteEscolhido() === "preciso" || els.formato.value === "webm";
    els.qualidade.disabled = !preciso;
    els.resolucao.disabled = !preciso;

    if (!estado.arquivo || !estado.duracao) {
      els.resumoPlano.textContent = "Escolha um vídeo para ver a divisão.";
      els.gradePrevia.innerHTML = "";
      els.btnDividir.disabled = true;
      return;
    }
    const plano = calcularPlano(opcoesPlano());
    estado.plano = plano;
    const segs = plano.segmentos;
    const maior = Math.max(...segs.map((s) => s.tamanhoEstimado));
    els.resumoPlano.innerHTML =
      `<strong>${segs.length} ${segs.length === 1 ? "parte" : "partes"}</strong> · ` +
      `cada uma com ~${fmtTempo(segs[0].duracao)} e ~${fmtBytes(segs[0].tamanhoEstimado)}` +
      (plano.limiteBytes ? ` · limite de ${fmtBytes(plano.limiteBytes)} por parte` : "");

    const avisos = [];
    if (segs.length === 1) avisos.push("Do jeito que está, sai 1 parte só — diminua o tamanho/duração ou aumente o nº de partes.");
    if (plano.limiteBytes && maior > plano.limiteBytes)
      avisos.push("Alguma parte pode passar do limite na estimativa; se passar de verdade, ela é dividida de novo automaticamente.");
    if (maior > 900 * MB)
      avisos.push("Alguma parte vai passar de ~900 MB e pode estourar a memória da aba ao ficar pronta. Aumente o nº de partes ou use o limite de tamanho (ex.: 500 MB).");
    if (els.formato.value === "webm")
      avisos.push("WEBM recodifica sempre e é o formato mais lento aqui. Para dividir rápido, prefira MP4 ou MKV.");
    els.avisoPlano.hidden = !avisos.length;
    els.avisoPlano.textContent = avisos.join(" ");

    els.gradePrevia.innerHTML = segs.map((s, i) => `
      <article class="parte">
        <div class="miniatura" data-miniatura="${i}">${i + 1}</div>
        <div class="corpo">
          <span class="titulo">Parte ${i + 1}</span>
          <span class="meta">${fmtTempo(s.inicio)} → ${fmtTempo(s.fim)} · ${fmtTempo(s.duracao)}</span>
          <span class="meta">~${fmtBytes(s.tamanhoEstimado)}</span>
        </div>
      </article>`).join("");
    els.btnDividir.disabled = estado.processando;

    clearTimeout(timerMiniaturas);
    timerMiniaturas = setTimeout(() => gerarMiniaturas(segs), 350);
  }

  async function gerarMiniaturas(segs) {
    const token = ++estado.tokenMiniaturas;
    if (!estado.urlOriginal || segs.length > 60) return;
    const video = document.createElement("video");
    video.muted = true; video.playsInline = true; video.preload = "auto";
    video.src = estado.urlOriginal;
    const pronto = new Promise((res) => {
      video.onloadeddata = () => res(true);
      video.onerror = () => res(false);
      setTimeout(() => res(false), 4000);
    });
    if (!(await pronto)) return;
    const canvas = document.createElement("canvas");
    canvas.width = 384; canvas.height = 216;
    const ctx = canvas.getContext("2d");
    for (let i = 0; i < segs.length; i++) {
      if (token !== estado.tokenMiniaturas) return;
      const alvo = Math.min(estado.duracao - 0.1, segs[i].inicio + Math.min(1, segs[i].duracao / 2));
      const ok = await new Promise((res) => {
        const t = setTimeout(() => res(false), 2500);
        video.onseeked = () => { clearTimeout(t); res(true); };
        try { video.currentTime = Math.max(0, alvo); } catch (e) { clearTimeout(t); res(false); }
      });
      if (!ok || token !== estado.tokenMiniaturas) continue;
      try {
        const vw = video.videoWidth, vh = video.videoHeight;
        if (!vw || !vh) continue;
        const escala = Math.max(canvas.width / vw, canvas.height / vh);
        const w = vw * escala, h = vh * escala;
        ctx.drawImage(video, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
        const caixa = els.gradePrevia.querySelector(`[data-miniatura="${i}"]`);
        if (caixa) caixa.innerHTML = `<img alt="" src="${canvas.toDataURL("image/jpeg", 0.72)}">`;
      } catch (e) { /* miniatura é enfeite: se falhar, segue sem */ }
    }
    video.removeAttribute("src");
  }

  /* ----- escolha do arquivo ----- */
  async function selecionarArquivo(arquivo) {
    if (!arquivo) return;
    limparResultados();
    estado.arquivo = arquivo;
    if (estado.urlOriginal) URL.revokeObjectURL(estado.urlOriginal);
    estado.urlOriginal = URL.createObjectURL(arquivo);
    estado.duracao = 0; estado.largura = 0; estado.altura = 0;
    els.nomeBase.value = sanitizarNome(arquivo.name);
    els.dropzone.hidden = true;
    els.infoArquivo.hidden = false;
    els.nomeArquivo.textContent = arquivo.name;
    els.detalhesArquivo.textContent = `${fmtBytes(arquivo.size)} · lendo informações…`;
    els.preview.src = estado.urlOriginal;
    definirStatus("");

    const avisos = [];
    if (arquivo.size > 2 * 1024 * MB)
      avisos.push("Vídeo acima de 2 GB: ele vai ser lido em pedaços emendados, sem copiar pra memória. Mesmo assim, use um computador, o modo rápido, partes de até ~500 MB e baixe uma por uma (sem ZIP) — cada parte pronta ocupa memória da aba.");
    else if (arquivo.size > 900 * MB)
      avisos.push("Vídeo grande: prefira um computador e baixe as partes uma por uma; o ZIP de tudo junto consome muita memória.");
    els.avisoArquivo.hidden = !avisos.length;
    els.avisoArquivo.textContent = avisos.join(" ");

    const meta = await lerMetadados(estado.urlOriginal);
    if (meta && meta.duracao > 0) {
      estado.duracao = meta.duracao; estado.largura = meta.largura; estado.altura = meta.altura;
    } else {
      // MKV/HEVC e afins: o navegador não lê, mas o ffmpeg lê.
      els.detalhesArquivo.textContent = `${fmtBytes(arquivo.size)} · o navegador não pré-visualiza este formato; lendo com o ffmpeg…`;
      try {
        const info = await sondarComFfmpeg(arquivo);
        estado.duracao = info.duracao; estado.largura = info.largura; estado.altura = info.altura;
      } catch (e) {
        definirStatus("Não consegui ler este vídeo. Confira se o arquivo não está corrompido e tente de novo.", "erro");
        log("Erro ao sondar: " + (e && e.message || e));
      }
    }
    if (estado.duracao > 0) {
      const res = estado.largura ? ` · ${estado.largura}×${estado.altura}` : "";
      els.detalhesArquivo.textContent =
        `${fmtBytes(arquivo.size)} · ${fmtTempo(estado.duracao)} de duração${res} · ` +
        `~${fmtBytes(arquivo.size / estado.duracao)}/s`;
    }
    atualizarPlano();
  }

  function lerMetadados(url) {
    return new Promise((resolve) => {
      const v = document.createElement("video");
      v.muted = true; v.preload = "metadata"; v.src = url;
      const fim = (valor) => { v.removeAttribute("src"); resolve(valor); };
      const timer = setTimeout(() => fim(null), 6000);
      v.onerror = () => { clearTimeout(timer); fim(null); };
      v.onloadedmetadata = () => {
        if (isFinite(v.duration) && v.duration > 0) {
          clearTimeout(timer);
          fim({ duracao: v.duration, largura: v.videoWidth, altura: v.videoHeight });
        } else {
          // WEBM gravado sem duração no cabeçalho: pula pro fim pra forçar o cálculo
          v.ontimeupdate = () => {
            if (isFinite(v.duration) && v.duration > 0) {
              clearTimeout(timer);
              fim({ duracao: v.duration, largura: v.videoWidth, altura: v.videoHeight });
            }
          };
          try { v.currentTime = 1e7; } catch (e) { clearTimeout(timer); fim(null); }
        }
      };
    });
  }

  /* ----- ffmpeg ----- */
  async function garantirFfmpeg() {
    if (estado.ffmpegCarregado && estado.ffmpeg) return estado.ffmpeg;
    if (typeof FFmpegWASM === "undefined" || typeof FFmpegUtil === "undefined")
      throw new Error("Não consegui baixar o motor de corte (ffmpeg.wasm). Confira a internet e recarregue a página.");
    definirStatus("Baixando o motor de corte (só na primeira vez, ~30 MB)…");
    const ffmpeg = new FFmpegWASM.FFmpeg();
    ffmpeg.on("log", ({ message }) => {
      log(message);
      if (estado.sondando) estado.sondando.push(message);
    });
    ffmpeg.on("progress", ({ progress }) => {
      if (isFinite(progress)) estado.progressoParte = Math.max(0, Math.min(1, progress));
      atualizarBarra();
    });
    const base = "https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.6/dist/umd";
    await ffmpeg.load({
      coreURL: await FFmpegUtil.toBlobURL(`${base}/ffmpeg-core.js`, "text/javascript"),
      wasmURL: await FFmpegUtil.toBlobURL(`${base}/ffmpeg-core.wasm`, "application/wasm"),
    });
    estado.ffmpeg = ffmpeg;
    estado.ffmpegCarregado = true;
    estado.montado = null;
    return ffmpeg;
  }

  function tamanhoPedaco() {
    // ?pedacoKB=300 força pedaços pequenos (usado nos testes automatizados)
    try {
      const kb = parseInt(new URLSearchParams(location.search).get("pedacoKB"), 10);
      if (kb >= 64) return kb * 1024;
    } catch (e) { /* sem URLSearchParams, segue o padrão */ }
    return 512 * MB;
  }
  function opcoesEntrada(entrada) {
    return entrada.startsWith("concat:") ? ["-protocol_whitelist", "concat,file"] : [];
  }

  /* Monta o arquivo original sem copiar pra memória (WORKERFS).
     Se não der, copia do jeito comum. Retorna o caminho de entrada. */
  async function prepararEntrada(ffmpeg, arquivo) {
    if (estado.montado && estado.montado.arquivo === arquivo) return estado.montado.caminho;
    if (estado.montado) {
      if (estado.montado.ponto) {
        try { await ffmpeg.unmount(estado.montado.ponto); } catch (e) { /* já desmontado */ }
        try { await ffmpeg.deleteDir(estado.montado.ponto); } catch (e) { /* pasta já foi */ }
      }
      estado.montado = null;
    }
    // Ponto de montagem único a cada vez: reusar o mesmo nome faz o mount
    // falhar com "FS error" porque a pasta virtual continua existindo.
    const ponto = "/entrada-" + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36);
    try {
      // O sistema de arquivos do ffmpeg.wasm (32 bits) não abre arquivo
      // acima de ~2 GB. Para vídeo grande, fatiamos o arquivo em pedaços
      // de bytes e o ffmpeg lê os pedaços emendados (protocolo concat)
      // como se fosse o arquivo inteiro — sem copiar nada pra memória.
      const pedacoBytes = tamanhoPedaco();
      const ext = (arquivo.name.split(".").pop() || "mp4").toLowerCase();
      // nome simples e seguro dentro da pasta virtual (sem espaços/emoji)
      let arquivos = [new File([arquivo], "entrada." + ext)];
      if (arquivo.size > pedacoBytes) {
        arquivos = [];
        for (let ini = 0, i = 0; ini < arquivo.size; ini += pedacoBytes, i++) {
          const fatia = arquivo.slice(ini, Math.min(arquivo.size, ini + pedacoBytes));
          arquivos.push(new File([fatia], "pedaco-" + i + ".bin"));
        }
        log(`Vídeo de ${fmtBytes(arquivo.size)}: lendo em ${arquivos.length} pedaços emendados.`);
      }
      // O mount do ffmpeg.wasm NÃO cria a pasta: sem createDir antes,
      // ele falha com "FS error" sempre.
      await ffmpeg.createDir(ponto);
      await ffmpeg.mount("WORKERFS", { files: arquivos }, ponto);
      const caminho = arquivos.length > 1
        ? "concat:" + arquivos.map((a) => ponto + "/" + a.name).join("|")
        : ponto + "/" + arquivos[0].name;
      estado.montado = { arquivo, caminho, ponto };
      return caminho;
    } catch (e) {
      log("WORKERFS indisponível, copiando o arquivo para a memória: " + (e && e.message || e));
      const ext = (arquivo.name.split(".").pop() || "mp4").toLowerCase();
      const caminho = "entrada." + ext;
      let dados;
      try {
        dados = new Uint8Array(await arquivo.arrayBuffer());
      } catch (e2) {
        try {
          dados = await FFmpegUtil.fetchFile(arquivo);
        } catch (e3) {
          throw new Error(
            "não consegui ler o arquivo do aparelho. Isso acontece quando o vídeo é muito grande " +
            "para a memória da aba ou quando o arquivo foi movido/apagado depois de selecionado. " +
            "Selecione o vídeo de novo e, se ele tiver mais de ~2 GB, tente num computador.");
        }
      }
      await ffmpeg.writeFile(caminho, dados);
      estado.montado = { arquivo, caminho, copiado: true };
      return caminho;
    }
  }

  async function sondarComFfmpeg(arquivo) {
    const ffmpeg = await garantirFfmpeg();
    const entrada = await prepararEntrada(ffmpeg, arquivo);
    estado.sondando = [];
    await ffmpeg.exec([...opcoesEntrada(entrada), "-i", entrada]); // sem saída: só imprime as informações no log
    const texto = estado.sondando.join("\n");
    estado.sondando = null;
    const mDur = texto.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
    const mRes = texto.match(/Video:.*?\b(\d{2,5})x(\d{2,5})\b/);
    if (!mDur) throw new Error("duração não encontrada");
    return {
      duracao: (+mDur[1]) * 3600 + (+mDur[2]) * 60 + parseFloat(mDur[3]),
      largura: mRes ? +mRes[1] : 0,
      altura: mRes ? +mRes[2] : 0,
    };
  }

  function montarArgumentos(seg, entrada, saida, forcarPreciso) {
    const ext = saida.split(".").pop();
    const preciso = forcarPreciso || corteEscolhido() === "preciso" || ext === "webm";
    const semAudio = els.audio.value === "remover";
    const args = [...opcoesEntrada(entrada),
      "-ss", seg.inicio.toFixed(3), "-i", entrada, "-t", seg.duracao.toFixed(3)];

    if (!preciso) {
      args.push("-map", "0:v:0");
      if (!semAudio) args.push("-map", "0:a?");
      args.push("-c", "copy", "-avoid_negative_ts", "make_zero");
    } else {
      const limiteMB = limiteAtualMB();
      let tetoKbps = 0;
      if (limiteMB > 0) {
        // teto de bitrate pra parte caber no limite mesmo recodificando
        tetoKbps = Math.floor((limiteMB * MB * 0.9 * 8) / seg.duracao / 1000) - (semAudio ? 0 : 160);
      }
      if (els.resolucao.value !== "manter") {
        const lado = { "1080": 1920, "720": 1280, "480": 854 }[els.resolucao.value];
        args.push("-vf",
          `scale=w='if(gt(iw,ih),min(${lado},iw),-2)':h='if(gt(iw,ih),-2,min(${lado},ih))'`);
      }
      if (ext === "webm") {
        const crf = { alta: 26, media: 32, leve: 38 }[els.qualidade.value];
        args.push("-c:v", "libvpx-vp9", "-b:v", "0", "-crf", String(crf),
          "-deadline", "good", "-cpu-used", "4", "-row-mt", "1");
        if (tetoKbps > 100) args.push("-maxrate", tetoKbps + "k", "-bufsize", tetoKbps * 2 + "k");
        if (semAudio) args.push("-an");
        else args.push("-c:a", "libopus", "-b:a", "128k");
      } else {
        const crf = { alta: 18, media: 23, leve: 28 }[els.qualidade.value];
        args.push("-c:v", "libx264", "-preset", "veryfast", "-crf", String(crf),
          "-pix_fmt", "yuv420p");
        if (tetoKbps > 100) args.push("-maxrate", tetoKbps + "k", "-bufsize", tetoKbps * 2 + "k");
        if (semAudio) args.push("-an");
        else args.push("-c:a", "aac", "-b:a", "160k");
        if (ext === "mp4" || ext === "mov" || ext === "m4v")
          args.push("-movflags", "+faststart");
      }
    }
    args.push("-y", saida);
    return args;
  }

  /* ----- processamento ----- */
  let feitoSegundos = 0, totalSegundos = 1, parteAtualTexto = "";
  function atualizarBarra() {
    const fracao = Math.min(1, (feitoSegundos + estado.progressoParte * (estado.duracaoParteAtual || 0)) / totalSegundos);
    els.barra.style.width = (fracao * 100).toFixed(1) + "%";
    els.textoProgresso.textContent =
      `${parteAtualTexto} · ${Math.round(fracao * 100)}% do total`;
  }

  async function processarSegmento(ffmpeg, entrada, seg, indice, total, profundidade) {
    if (estado.cancelado) throw new Error("cancelado");
    const ext = extensaoSaida();
    const saida = `parte-${indice}-${profundidade}-${Math.round(seg.inicio * 1000)}.${ext}`;
    parteAtualTexto = `Cortando a parte ${indice + 1} de ${total} (${fmtTempo(seg.inicio)} → ${fmtTempo(seg.fim)})`;
    estado.duracaoParteAtual = seg.duracao;
    estado.progressoParte = 0;
    atualizarBarra();

    let codigo = await ffmpeg.exec(montarArgumentos(seg, entrada, saida, false));
    let dados = null;
    if (codigo === 0) {
      try { dados = await ffmpeg.readFile(saida); } catch (e) { dados = null; }
    }
    if ((!dados || !dados.length) && corteEscolhido() === "rapido" && ext !== "webm") {
      // cópia direta falhou (codec incompatível com o formato): recodifica esta parte
      log(`Parte ${indice + 1}: cópia direta falhou, recodificando…`);
      parteAtualTexto = `Parte ${indice + 1} de ${total}: recodificando (o formato não aceitou cópia direta)`;
      estado.progressoParte = 0; atualizarBarra();
      codigo = await ffmpeg.exec(montarArgumentos(seg, entrada, saida, true));
      if (codigo === 0) {
        try { dados = await ffmpeg.readFile(saida); } catch (e) { dados = null; }
      }
    }
    try { await ffmpeg.deleteFile(saida); } catch (e) { /* já apagado */ }
    if (estado.cancelado) throw new Error("cancelado");
    if (!dados || !dados.length)
      throw new Error(`não consegui cortar a parte ${indice + 1}. Veja os detalhes técnicos (log).`);

    const limiteBytes = limiteAtualMB() * MB;
    if (limiteBytes > 0 && dados.length > limiteBytes && seg.duracao > 4 && profundidade < 6) {
      // passou do limite: divide esta parte em duas e processa cada metade
      log(`Parte ${indice + 1} ficou com ${fmtBytes(dados.length)}, acima de ${fmtBytes(limiteBytes)}: dividindo em duas.`);
      definirStatus(`Uma parte passou de ${fmtBytes(limiteBytes)} e está sendo dividida de novo…`);
      const meio = seg.inicio + seg.duracao / 2;
      const a = await processarSegmento(ffmpeg, entrada,
        { inicio: seg.inicio, fim: meio, duracao: meio - seg.inicio }, indice, total, profundidade + 1);
      const b = await processarSegmento(ffmpeg, entrada,
        { inicio: meio, fim: seg.fim, duracao: seg.fim - meio }, indice, total, profundidade + 1);
      return [...a, ...b];
    }

    feitoSegundos += seg.duracao;
    estado.progressoParte = 0;
    atualizarBarra();
    const tipos = { mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", mkv: "video/x-matroska", webm: "video/webm" };
    return [{
      blob: new Blob([dados.buffer], { type: tipos[ext] || "video/mp4" }),
      inicio: seg.inicio, fim: seg.fim, duracao: seg.duracao,
    }];
  }

  async function dividir() {
    if (!estado.arquivo || !estado.plano || estado.processando) return;
    limparResultados();
    estado.processando = true;
    estado.cancelado = false;
    els.btnDividir.disabled = true;
    els.btnCancelar.hidden = false;
    els.areaProgresso.hidden = false;
    feitoSegundos = 0;
    totalSegundos = Math.max(0.1, estado.plano.segmentos.reduce((a, s) => a + s.duracao, 0));
    parteAtualTexto = "Preparando…";
    estado.progressoParte = 0; estado.duracaoParteAtual = 0;
    atualizarBarra();
    definirStatus("");

    try {
      const ffmpeg = await garantirFfmpeg();
      const entrada = await prepararEntrada(ffmpeg, estado.arquivo);
      const segs = estado.plano.segmentos;
      const resultados = [];
      for (let i = 0; i < segs.length; i++) {
        const partes = await processarSegmento(ffmpeg, entrada, segs[i], i, segs.length, 0);
        resultados.push(...partes);
        mostrarResultados(resultados, false);
      }
      mostrarResultados(resultados, true);
      definirStatus(`Pronto! ${resultados.length} ${resultados.length === 1 ? "parte gerada" : "partes geradas"}. Baixe uma por uma ou tudo em ZIP.`, "ok");
      els.secaoResultado.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (e) {
      if (estado.cancelado || (e && e.message === "cancelado")) {
        definirStatus("Divisão cancelada. As partes já prontas continuam aí embaixo.", "erro");
        if (estado.resultados.length) mostrarResultados(estado.resultados, true);
      } else {
        definirStatus("Deu erro: " + (e && e.message || e), "erro");
        log("Erro: " + (e && e.stack || e));
      }
    } finally {
      estado.processando = false;
      els.btnCancelar.hidden = true;
      els.btnDividir.disabled = false;
      els.areaProgresso.hidden = true;
    }
  }

  function limparResultados() {
    estado.resultados.forEach((r) => { if (r.url) URL.revokeObjectURL(r.url); });
    estado.resultados = [];
    els.secaoResultado.hidden = true;
    els.gradeResultado.innerHTML = "";
  }

  function mostrarResultados(resultados, final) {
    estado.resultados = resultados;
    const total = resultados.length;
    const soma = resultados.reduce((a, r) => a + r.blob.size, 0);
    const limiteBytes = limiteAtualMB() * MB;
    els.secaoResultado.hidden = false;
    els.resumoResultado.innerHTML =
      `<strong>${total} ${total === 1 ? "parte" : "partes"}</strong> · ${fmtBytes(soma)} no total` +
      (final ? "" : " · ainda cortando…");
    els.avisoZip.hidden = soma <= 800 * MB;
    if (soma > 800 * MB)
      els.avisoZip.textContent = "O ZIP de tudo junto passa de 800 MB e pode travar a aba. Baixar parte por parte é mais seguro aqui.";
    els.btnZip.disabled = !final;

    els.gradeResultado.innerHTML = "";
    resultados.forEach((r, i) => {
      if (!r.url) r.url = URL.createObjectURL(r.blob);
      r.nome = nomeParte(i, total);
      const acima = limiteBytes > 0 && r.blob.size > limiteBytes;
      const card = document.createElement("article");
      card.className = "parte";
      card.innerHTML = `
        <video controls preload="metadata" playsinline src="${r.url}"></video>
        <div class="corpo">
          <span class="titulo">Parte ${i + 1}</span>
          <span class="meta">${fmtTempo(r.inicio)} → ${fmtTempo(r.fim)} · ${fmtTempo(r.duracao)}</span>
          <span class="tamanho${acima ? " acima" : ""}">${fmtBytes(r.blob.size)}${acima ? " (acima do limite)" : ""}</span>
          <a class="btn" href="${r.url}" download="${r.nome}">⬇ Baixar parte ${i + 1}</a>
        </div>`;
      els.gradeResultado.appendChild(card);
    });
  }

  async function baixarZip() {
    if (!estado.resultados.length || typeof JSZip === "undefined") return;
    const soma = estado.resultados.reduce((a, r) => a + r.blob.size, 0);
    if (soma > 800 * MB &&
        !confirm(`O ZIP vai ter ${fmtBytes(soma)} e pode travar a aba. Quer tentar mesmo assim?`))
      return;
    els.btnZip.disabled = true;
    els.areaProgressoZip.hidden = false;
    try {
      const zip = new JSZip();
      estado.resultados.forEach((r) => zip.file(r.nome, r.blob));
      const lista = estado.resultados.map((r, i) =>
        `Parte ${i + 1}: ${r.nome} · ${fmtTempo(r.inicio)} → ${fmtTempo(r.fim)} · ${fmtBytes(r.blob.size)}`
      ).join("\n");
      zip.file("lista-das-partes.txt",
        `Vídeo original: ${estado.arquivo.name}\nDividido em ${estado.resultados.length} partes\n\n${lista}\n`);
      const blob = await zip.generateAsync(
        { type: "blob", compression: "STORE" },
        (meta) => {
          els.barraZip.style.width = meta.percent.toFixed(1) + "%";
          els.textoZip.textContent = `Montando o ZIP… ${Math.round(meta.percent)}%`;
        });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = nomeBase() + "_partes.zip";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      els.textoZip.textContent = `ZIP pronto: ${fmtBytes(blob.size)}.`;
    } catch (e) {
      els.textoZip.textContent = "Não consegui montar o ZIP (provavelmente memória). Baixe as partes uma por uma.";
      log("Erro no ZIP: " + (e && e.message || e));
    } finally {
      els.btnZip.disabled = false;
      setTimeout(() => { els.areaProgressoZip.hidden = true; }, 4000);
    }
  }

  /* ----- eventos ----- */
  function trocarModo(modo) {
    estado.modo = modo;
    document.querySelectorAll(".aba").forEach((a) =>
      a.classList.toggle("ativa", a.dataset.modo === modo));
    ["quantidade", "tamanho", "duracao"].forEach((m) =>
      $("painel-" + m).hidden = m !== modo);
    atualizarPlano();
  }
  document.querySelectorAll(".aba").forEach((a) =>
    a.addEventListener("click", () => trocarModo(a.dataset.modo)));
  document.querySelectorAll("#chips-tamanho button").forEach((b) =>
    b.addEventListener("click", () => { els.tamanhoMB.value = b.dataset.mb; atualizarPlano(); }));

  els.dropzone.addEventListener("click", () => els.inputArquivo.click());
  els.dropzone.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); els.inputArquivo.click(); }
  });
  els.btnTrocar.addEventListener("click", () => els.inputArquivo.click());
  els.inputArquivo.addEventListener("change", () => {
    selecionarArquivo(els.inputArquivo.files[0]);
    els.inputArquivo.value = "";
  });
  ["dragenter", "dragover"].forEach((ev) =>
    els.dropzone.addEventListener(ev, (e) => { e.preventDefault(); els.dropzone.classList.add("arrastando"); }));
  ["dragleave", "drop"].forEach((ev) =>
    els.dropzone.addEventListener(ev, (e) => { e.preventDefault(); els.dropzone.classList.remove("arrastando"); }));
  els.dropzone.addEventListener("drop", (e) => {
    const arquivo = e.dataTransfer.files && e.dataTransfer.files[0];
    if (arquivo) selecionarArquivo(arquivo);
  });
  document.addEventListener("dragover", (e) => e.preventDefault());
  document.addEventListener("drop", (e) => e.preventDefault());

  els.qtdRange.addEventListener("input", () => { els.qtd.value = els.qtdRange.value; atualizarPlano(); });
  els.qtd.addEventListener("input", () => {
    els.qtdRange.value = Math.min(50, Math.max(2, parseInt(els.qtd.value, 10) || 2));
    atualizarPlano();
  });
  [els.limiteAtivo, els.limiteMB, els.limiteAtivoDur, els.limiteMBDur,
   els.tamanhoMB, els.duracaoMin, els.formato, els.qualidade, els.resolucao,
   els.audio, els.nomeBase, els.trechoInicio, els.trechoFim, els.sobreposicao]
    .forEach((el) => el.addEventListener("input", atualizarPlano));
  document.querySelectorAll('input[name="corte"]').forEach((r) =>
    r.addEventListener("change", atualizarPlano));

  els.btnDividir.addEventListener("click", dividir);
  els.btnCancelar.addEventListener("click", () => {
    estado.cancelado = true;
    definirStatus("Cancelando…");
    if (estado.ffmpeg) {
      try { estado.ffmpeg.terminate(); } catch (e) { /* já parado */ }
      estado.ffmpeg = null;
      estado.ffmpegCarregado = false;
      estado.montado = null;
    }
  });
  els.btnZip.addEventListener("click", baixarZip);

  carregarPrefs();
  atualizarPlano();
}
