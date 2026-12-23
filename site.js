/* ============================================================================
   ROTWIN | Музыкальный проект – сценарий страницы
   - запуск движка vibe.js
   - плеер: play/pause, перемотка, время, скачивание
   - «пульс песни»: визуализатор на Web Audio API (с мягким откатом)
   - подсветка активного раздела в шапке
   ========================================================================== */
(function () {
  "use strict";

  var doc = document;
  var page = doc.getElementById("page");
  var RM = window.matchMedia("(prefers-reduced-motion: reduce)");

  /* ------------------------------------------------------------ движок -- */
  if (window.Vibe && page) {
    window.Vibe.mount(page);
  }

  /* ---------------------------------------------------- шапка: активный -- */
  var navLinks = Array.prototype.slice.call(doc.querySelectorAll(".tabs a[data-nav]"));
  var navSections = navLinks
    .map(function (link) { return { link: link, el: doc.getElementById(link.getAttribute("data-nav")) }; })
    .filter(function (item) { return item.el; });

  function updateNav() {
    if (!navSections.length) return;
    var mid = window.innerHeight * 0.45;
    var current = null;
    for (var i = 0; i < navSections.length; i++) {
      var r = navSections[i].el.getBoundingClientRect();
      if (r.top <= mid && r.bottom >= mid) { current = navSections[i]; break; }
    }
    navSections.forEach(function (item) {
      var on = item === current;
      item.link.classList.toggle("is-active", on);
      if (on) item.link.setAttribute("aria-current", "location");
      else item.link.removeAttribute("aria-current");
    });
  }

  var navTick = false;
  function onScrollNav() {
    if (navTick) return;
    navTick = true;
    window.requestAnimationFrame(function () { navTick = false; updateNav(); });
  }
  window.addEventListener("scroll", onScrollNav, { passive: true });
  window.addEventListener("resize", onScrollNav);
  updateNav();

  /* -------------------------------------------------------------- плеер -- */
  var audio = doc.getElementById("track");
  var player = doc.getElementById("player");
  if (!audio || !player) return;

  var playBtn = doc.getElementById("play");
  var seek = doc.getElementById("seek");
  var timeNow = doc.getElementById("time-now");
  var timeTotal = doc.getElementById("time-total");
  var statusEl = doc.getElementById("player-status");
  var cover = doc.querySelector(".song__cover");
  var wave = doc.getElementById("wave");
  var ctaButtons = Array.prototype.slice.call(doc.querySelectorAll("[data-play-cta]"));
  var FALLBACK_DURATION = 309;

  var playing = false;
  var graphTried = false;
  var audioCtx = null;
  var analyser = null;
  var freq = null;

  function fmt(sec) {
    if (!isFinite(sec) || sec < 0) sec = 0;
    var total = Math.floor(sec + 0.0001);
    var m = Math.floor(total / 60);
    var s = total % 60;
    return m + ":" + (s < 10 ? "0" : "") + s;
  }

  function announce(text) {
    if (statusEl) statusEl.textContent = text;
  }

  function duration() {
    return isFinite(audio.duration) && audio.duration > 0 ? audio.duration : FALLBACK_DURATION;
  }

  function syncTime() {
    var d = duration();
    var cur = Math.min(audio.currentTime || 0, d);
    if (seek) {
      seek.max = String(d);
      seek.value = String(cur);
      seek.style.setProperty("--seek", ((cur / d) * 100).toFixed(2) + "%");
      seek.setAttribute("aria-valuetext", fmt(cur) + " из " + fmt(d));
    }
    if (timeNow) timeNow.textContent = fmt(cur);
    if (timeTotal) timeTotal.textContent = fmt(d);
  }

  function setPlayingUI(on) {
    playing = on;
    player.classList.toggle("is-playing", on);
    if (cover) cover.classList.toggle("is-playing", on);
    if (playBtn) {
      playBtn.setAttribute(
        "aria-label",
        on ? "Поставить песню «Наши дети — наши крылья» на паузу"
           : "Включить песню «Наши дети — наши крылья»"
      );
      playBtn.setAttribute("aria-pressed", on ? "true" : "false");
    }
  }

  audio.addEventListener("loadedmetadata", syncTime);
  audio.addEventListener("durationchange", syncTime);
  audio.addEventListener("timeupdate", syncTime);
  audio.addEventListener("play", function () {
    setPlayingUI(true);
    announce("Воспроизведение: «Наши дети — наши крылья».");
    startWave();
  });
  audio.addEventListener("playing", function () {
    if (audioCtx && audioCtx.state === "suspended") audioCtx.resume().catch(function () {});
  });
  audio.addEventListener("pause", function () {
    if (audio.ended) return;
    setPlayingUI(false);
    announce("Пауза.");
    stopWave();
  });
  audio.addEventListener("ended", function () {
    setPlayingUI(false);
    if (seek) { seek.value = "0"; seek.style.setProperty("--seek", "0%"); }
    if (timeNow) timeNow.textContent = "0:00";
    announce("Песня завершена. Можно включить ещё раз.");
    stopWave();
  });
  audio.addEventListener("error", function () {
    setPlayingUI(false);
    announce("Не удалось загрузить запись. Проверьте соединение и попробуйте ещё раз.");
    stopWave();
  });

  function ensureGraph() {
    if (graphTried) return;
    graphTried = true;
    var Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    try {
      audioCtx = new Ctx();
      var source = audioCtx.createMediaElementSource(audio);
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.82;
      analyser.minDecibels = -86;
      analyser.maxDecibels = -16;
      freq = new Uint8Array(analyser.frequencyBinCount);
      source.connect(analyser);
      analyser.connect(audioCtx.destination);
    } catch (err) {
      // Без Web Audio плеер продолжает работать как обычный <audio>.
      audioCtx = null;
      analyser = null;
      freq = null;
    }
  }

  function requestPlay() {
    ensureGraph();
    if (audioCtx && audioCtx.state === "suspended") audioCtx.resume().catch(function () {});
    // Если песня уже доиграла, начинаем с начала.
    if (audio.ended || (audio.currentTime > 0 && audio.currentTime >= duration() - 0.05)) {
      try { audio.currentTime = 0; } catch (err) {}
    }
    var p = audio.play();
    if (p && typeof p.catch === "function") {
      p.catch(function () {
        setPlayingUI(false);
        announce("Не удалось включить запись. Нажмите кнопку ещё раз или скачайте MP3.");
        stopWave();
      });
    }
  }

  function togglePlay() {
    if (audio.paused) requestPlay();
    else audio.pause();
  }

  if (playBtn) {
    playBtn.addEventListener("click", togglePlay);
  }

  if (seek) {
    seek.addEventListener("input", function () {
      var v = parseFloat(seek.value);
      if (isFinite(v)) {
        try { audio.currentTime = v; } catch (err) {}
      }
      syncTime();
    });
    seek.addEventListener("change", syncTime);
  }

  /* Главная кнопка сайта: «Слушать песню» – к плееру и сразу включить. */
  ctaButtons.forEach(function (btn) {
    btn.addEventListener("click", function (e) {
      e.preventDefault();
      // Ведём к самому плееру: на телефоне так видны и название, и все кнопки.
      if (player) {
        player.scrollIntoView({
          behavior: RM.matches ? "instant" : "smooth",
          block: "center"
        });
      }
      try { window.history.replaceState(null, "", "#song"); } catch (err) {}
      if (audio.paused) requestPlay();
      else announce("Песня уже играет.");
    });
  });

  /* --------------------------------------------------- «пульс песни» -- */
  var HALF = 30;                 // лучей от центра к краям (всего 61)
  var BARS = HALF * 2 + 1;
  var level = new Float32Array(BARS);
  var target = new Float32Array(BARS);
  var waveCtx = null;
  var waveW = 0;
  var waveH = 0;
  var waveRaf = 0;
  var waveVisible = true;

  if (wave && wave.getContext) {
    try { waveCtx = wave.getContext("2d"); } catch (err) { waveCtx = null; }
  }

  function resizeWave() {
    if (!wave || !waveCtx) return;
    var rect = wave.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    waveW = rect.width;
    waveH = rect.height;
    wave.width = Math.round(waveW * dpr);
    wave.height = Math.round(waveH * dpr);
    waveCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!playing || !analyser || RM.matches) drawRest();
  }

  function roundBar(x, y, w, h, r) {
    var rr = Math.min(r, w / 2, h / 2);
    waveCtx.beginPath();
    waveCtx.moveTo(x + rr, y);
    waveCtx.lineTo(x + w - rr, y);
    waveCtx.quadraticCurveTo(x + w, y, x + w, y + rr);
    waveCtx.lineTo(x + w, y + h - rr);
    waveCtx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    waveCtx.lineTo(x + rr, y + h);
    waveCtx.quadraticCurveTo(x, y + h, x, y + h - rr);
    waveCtx.lineTo(x, y + rr);
    waveCtx.quadraticCurveTo(x, y, x + rr, y);
    waveCtx.closePath();
  }

  function paintBars(levels, active) {
    if (!waveCtx || !waveW || !waveH) return;
    var c = waveCtx;
    var cy = waveH / 2;
    var spacing = waveW / BARS;
    var bw = Math.max(2, Math.min(4.2, spacing * 0.36));
    var maxHalf = Math.max(4, cy - 3.5);
    var gap = 1.6;

    c.clearRect(0, 0, waveW, waveH);

    // Тихая осевая линия – «дыхание» плеера в паузе.
    c.fillStyle = active ? "rgba(246, 236, 224, 0.10)" : "rgba(246, 236, 224, 0.14)";
    c.fillRect(0, Math.round(cy) - 0.5, waveW, 1);

    for (var i = 0; i < BARS; i++) {
      var x = (i + 0.5) * spacing - bw / 2;
      var lv = levels[i];
      var half = active ? (1.2 + lv * (maxHalf - gap - 1.2)) : (1.2 + lv * (maxHalf * 0.22));
      var alpha = active ? (0.42 + 0.56 * Math.min(1, lv * 1.25)) : (0.26 + 0.22 * lv);
      var edge = Math.abs(i - HALF) / HALF;
      alpha *= 1 - edge * 0.25;
      c.fillStyle = "rgba(232, 196, 138, " + alpha.toFixed(3) + ")";
      // Верхний и нижний луч симметрично расходятся от центра.
      roundBar(x, cy - gap - half, bw, half, bw / 2);
      c.fill();
      roundBar(x, cy + gap, bw, half, bw / 2);
      c.fill();
    }
  }

  function fillTargetFromAnalyser() {
    if (!analyser || !freq) return;
    analyser.getByteFrequencyData(freq);
    var bins = freq.length;
    var top = Math.floor(bins * 0.72);
    for (var k = 0; k <= HALF; k++) {
      var t = k / HALF;                          // 0 – низкие, 1 – высокие
      var pos = 1 + Math.pow(t, 1.65) * (top - 1);
      var i0 = Math.floor(pos);
      var i1 = Math.min(top, i0 + 1);
      var frac = pos - i0;
      var v = (freq[i0] * (1 - frac) + freq[i1] * frac) / 255;
      // Высокие частоты в спектре тише – слегка выравниваем, чтобы край не «умирал».
      var shaped = Math.pow(Math.min(1, v * (0.92 + 0.55 * t)), 1.12);
      target[HALF - k] = shaped;
      target[HALF + k] = shaped;
    }
  }

  function drawRest() {
    if (!waveCtx || !waveW) return;
    for (var i = 0; i < BARS; i++) {
      var t = Math.abs(i - HALF) / HALF;
      level[i] = 0.06 + 0.26 * Math.pow(1 - t, 1.6);
    }
    paintBars(level, false);
  }

  function drawActive() {
    if (!waveCtx || !waveW) return;
    fillTargetFromAnalyser();
    for (var i = 0; i < BARS; i++) {
      var t = target[i];
      // Быстро вверх, мягко вниз – «пульс» не дёргается.
      level[i] += (t - level[i]) * (t > level[i] ? 0.55 : 0.14);
    }
    paintBars(level, true);
  }

  function waveLoop() {
    waveRaf = 0;
    if (!playing || !analyser || RM.matches) return;
    if (waveVisible) drawActive();
    waveRaf = window.requestAnimationFrame(waveLoop);
  }

  function startWave() {
    if (!waveCtx) return;
    if (!analyser || RM.matches) { stopWave(); drawRest(); return; }
    if (!waveRaf) {
      for (var i = 0; i < BARS; i++) level[i] = 0;
      waveRaf = window.requestAnimationFrame(waveLoop);
    }
  }

  function stopWave() {
    if (waveRaf) { window.cancelAnimationFrame(waveRaf); waveRaf = 0; }
    drawRest();
  }

  if (wave && waveCtx) {
    resizeWave();
    if ("IntersectionObserver" in window) {
      var waveIO = new IntersectionObserver(function (entries) {
        waveVisible = !!(entries[0] && entries[0].isIntersecting);
      }, { threshold: 0.02 });
      waveIO.observe(wave);
    }
    window.addEventListener("resize", function () {
      window.clearTimeout(resizeWave._t);
      resizeWave._t = window.setTimeout(resizeWave, 100);
    });
    if (typeof RM.addEventListener === "function") {
      RM.addEventListener("change", function () {
        if (RM.matches) stoppingMotion();
        else if (playing) startWave();
      });
    }
  }

  function stoppingMotion() {
    if (waveRaf) { window.cancelAnimationFrame(waveRaf); waveRaf = 0; }
    drawRest();
  }

  // Стартовая отрисовка после загрузки шрифтов и метаданных.
  syncTime();
  if (doc.fonts && doc.fonts.ready) doc.fonts.ready.then(function () { resizeWave(); });
  window.addEventListener("load", function () { resizeWave(); syncTime(); });
})();
