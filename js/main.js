(() => {
  "use strict";

  /* ---------- helpers ---------- */
  const clamp = (v, min = 0, max = 1) => Math.min(max, Math.max(min, v));
  const mapRange = (v, inMin, inMax, outMin, outMax) => {
    const t = clamp((v - inMin) / (inMax - inMin));
    return outMin + t * (outMax - outMin);
  };
  const prefersReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  document.getElementById("year").textContent = new Date().getFullYear();

  /* ---------- frame sequence config ----------
     100 frames at native resolution (1280x604) packed into 10 grid sprite
     sheets (10 per sheet). The old jank was never really about resolution —
     old sprite sheets were large enough that the FIRST time each one was
     drawn, the browser had to decode it synchronously on the main thread —
     that's what caused the freeze-then-jump stutter while scrolling fast.
     Fix has two parts: (1) explicitly decode() every sheet during preload,
     off the scroll path entirely, and (2) shrink the sheets so that decode
     work is cheap even if it ever happens on demand (e.g. after a resize). */
  const FRAME_COUNT = 100;
  const SHEET_COLS = 5;
  const SHEET_ROWS = 2;
  const FRAMES_PER_SHEET = SHEET_COLS * SHEET_ROWS; // 10
  const SHEET_COUNT = Math.ceil(FRAME_COUNT / FRAMES_PER_SHEET); // 10
  const FRAME_W = 1280;
  const FRAME_H = 604;
  const SHEET_PATH = (i) => `assets/sprites/sheet_${i}.webp`;
  const sheets = [];

  const loaderEl = document.getElementById("loader");
  const loaderFill = document.getElementById("loaderFill");
  const loaderPct = document.getElementById("loaderPct");

  function preloadSheets() {
    let settled = 0;
    const bump = () => {
      settled++;
      const pct = Math.round((settled / SHEET_COUNT) * 100);
      loaderFill.style.width = pct + "%";
      loaderPct.textContent = pct + "%";
    };
    // Scratch canvas used purely to force the browser to fully rasterize /
    // upload each sprite sheet through the SAME pipeline drawImage() uses,
    // during the loading screen instead of on first scroll. HTMLImageElement
    // .decode() alone does not cover this — Canvas2D can still do its own
    // decode/texture-upload work the first time an image is drawn, which is
    // what caused the freeze-then-jump stutter while scrolling fast.
    const warm = document.createElement("canvas");
    warm.width = 4;
    warm.height = 4;
    const warmCtx = warm.getContext("2d");

    const jobs = [];
    for (let i = 0; i < SHEET_COUNT; i++) {
      const img = new Image();
      sheets[i] = img;
      const job = new Promise((resolve) => {
        img.onload = () => {
          const afterDecode = () => {
            // Draw every frame slot in this sheet once, at a throwaway size,
            // so the GPU/raster work happens now — not mid-scroll.
            try {
              for (let slot = 0; slot < FRAMES_PER_SHEET; slot++) {
                const sx = (slot % SHEET_COLS) * FRAME_W;
                const sy = Math.floor(slot / SHEET_COLS) * FRAME_H;
                warmCtx.drawImage(img, sx, sy, FRAME_W, FRAME_H, 0, 0, 4, 4);
              }
            } catch (e) {}
            resolve();
          };
          if (typeof img.decode === "function") {
            img.decode().then(afterDecode, afterDecode);
          } else {
            afterDecode();
          }
        };
        img.onerror = resolve;
      });
      img.src = SHEET_PATH(i);
      jobs.push(job.then(bump));
    }
    return Promise.all(jobs);
  }

  /* ---------- scroll-progress → frame choreography ----------
     Maps the 0–1 scroll progress to a frame index in six named phases,
     each phase pulling from the matching stretch of real footage:
       0–15%   frasco parado         → frames 1–13
       15–40%  rotação diagonal      → frames 13–30
       40–65%  começa a fragmentar   → frames 30–50
       65–80%  explosão / separação  → frames 50–63
       80–92%  fragmentos saem       → frames 63–83
       92–100% logo AA surge         → frames 83–100        */
  const PHASES = [
    { p0: 0.00, p1: 0.15, f0: 1,  f1: 13 },
    { p0: 0.15, p1: 0.40, f0: 13, f1: 30 },
    { p0: 0.40, p1: 0.65, f0: 30, f1: 50 },
    { p0: 0.65, p1: 0.80, f0: 50, f1: 63 },
    { p0: 0.80, p1: 0.92, f0: 63, f1: 83 },
    { p0: 0.92, p1: 1.00, f0: 83, f1: 100 },
  ];
  function progressToFrame(p) {
    p = clamp(p);
    for (const seg of PHASES) {
      if (p <= seg.p1) {
        const local = seg.p1 === seg.p0 ? 0 : (p - seg.p0) / (seg.p1 - seg.p0);
        return Math.round(seg.f0 + local * (seg.f1 - seg.f0));
      }
    }
    return FRAME_COUNT;
  }

  /* ---------- canvas cover-draw ---------- */
  const canvas = document.getElementById("heroCanvas");
  const ctx = canvas.getContext("2d");
  let stageW = 0, stageH = 0, dpr = Math.min(window.devicePixelRatio || 1, 2);

  function resizeCanvas() {
    const stage = document.querySelector(".hero__stage");
    stageW = stage.clientWidth;
    stageH = stage.clientHeight;
    canvas.width = stageW * dpr;
    canvas.height = stageH * dpr;
    canvas.style.width = stageW + "px";
    canvas.style.height = stageH + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
  }

  let lastFrameIndex = -1;

  // Cover-fill: product fills the frame edge-to-edge. Frame index is
  // 1-based (matches the phase math above); each logical frame lives at a
  // fixed slot inside one of the sprite sheets, so drawing it means
  // blitting that sub-rectangle at full native resolution.
  function drawFrame(index) {
    const i = Math.max(1, Math.min(FRAME_COUNT, index || 1));
    if (i === lastFrameIndex) return;

    const zeroBased = i - 1;
    const sheetIndex = Math.floor(zeroBased / FRAMES_PER_SHEET);
    const sheetImg = sheets[sheetIndex];
    if (!sheetImg || !sheetImg.complete || !sheetImg.naturalWidth) return;
    lastFrameIndex = i;

    const slot = zeroBased % FRAMES_PER_SHEET;
    const sx = (slot % SHEET_COLS) * FRAME_W;
    const sy = Math.floor(slot / SHEET_COLS) * FRAME_H;

    const scale = Math.max(stageW / FRAME_W, stageH / FRAME_H);
    const dw = FRAME_W * scale, dh = FRAME_H * scale;
    const dx = (stageW - dw) / 2, dy = (stageH - dh) / 2;
    ctx.clearRect(0, 0, stageW, stageH);
    ctx.drawImage(sheetImg, sx, sy, FRAME_W, FRAME_H, dx, dy, dw, dh);
  }

  /* ---------- hero text scenes ---------- */
  const heroIntro = document.getElementById("heroIntro");
  const heroReveal = document.getElementById("heroReveal");
  const scrollCue = document.getElementById("scrollCue");

  function updateHeroText(p) {
    const introIn = mapRange(p, 0.0, 0.015, 0, 1);
    const introOut = mapRange(p, 0.15, 0.24, 1, 0);
    const introOpacity = Math.min(introIn, introOut);
    heroIntro.style.opacity = introOpacity;
    heroIntro.style.transform = `translateY(${(1 - introOpacity) * 14}px)`;

    const revealOpacity = mapRange(p, 0.8, 0.9, 0, 1);
    heroReveal.style.opacity = revealOpacity;
    heroReveal.style.transform = `translateY(${-50 + (1 - revealOpacity) * 3}%)`;

    scrollCue.style.opacity = mapRange(p, 0, 0.05, 1, 0);
  }

  /* ---------- init ---------- */
  let currentProgress = 0;

  function renderLoop() {
    drawFrame(progressToFrame(currentProgress));
    updateHeroText(currentProgress);
    requestAnimationFrame(renderLoop);
  }

  async function init() {
    resizeCanvas();
    drawFrame(1); // draw poster-ish first frame ASAP if cached

    await preloadSheets();
    drawFrame(1);
    updateHeroText(0);

    loaderEl.classList.add("is-hidden");
    document.body.style.overflow = "";

    gsap.registerPlugin(ScrollTrigger);

    if (!prefersReduced) {
      ScrollTrigger.create({
        trigger: "#hero",
        start: "top top",
        end: "bottom bottom",
        scrub: 0.4,
        onUpdate: (self) => {
          currentProgress = self.progress;
        },
      });
      // Canvas redraws run on their own requestAnimationFrame loop, decoupled
      // from scroll-event cadence, for the smoothest possible scrub.
      requestAnimationFrame(renderLoop);
    } else {
      // Reduced motion: show final frame, static reveal text, no long pin.
      document.getElementById("hero").classList.add("is-static");
      drawFrame(FRAME_COUNT);
      heroIntro.style.display = "none";
      heroReveal.style.opacity = 1;
      heroReveal.style.transform = "translateY(-50%)";
      scrollCue.style.display = "none";
    }

    /* header state */
    const header = document.getElementById("siteHeader");
    ScrollTrigger.create({
      trigger: "#hero",
      start: "top top-=60",
      onEnter: () => header.classList.add("is-scrolled"),
      onLeaveBack: () => header.classList.remove("is-scrolled"),
    });

    /* reveal-up sections */
    document.querySelectorAll(".reveal-up").forEach((el) => {
      if (prefersReduced) {
        el.classList.add("is-visible");
        return;
      }
      ScrollTrigger.create({
        trigger: el,
        start: "top 84%",
        onEnter: () => el.classList.add("is-visible"),
      });
    });

    /* diff grid subtle stagger already handled by nth-child transition-delay via reveal-up class on parent items */
    document.querySelectorAll(".diff-item").forEach((el, i) => {
      el.classList.add("reveal-up");
      if (prefersReduced) {
        el.classList.add("is-visible");
      } else {
        el.style.transitionDelay = (i % 3) * 0.08 + "s";
        ScrollTrigger.create({
          trigger: el,
          start: "top 90%",
          onEnter: () => el.classList.add("is-visible"),
        });
      }
    });

    /* partnership faint background image */
    const bgTarget = document.querySelector(".section__bg");
    if (bgTarget) bgTarget.style.backgroundImage = `url(assets/partnership-bg.webp)`;

    ScrollTrigger.refresh();
  }

  window.addEventListener("resize", () => {
    resizeCanvas();
    lastFrameIndex = -1; // force redraw at new canvas size
    drawFrame(progressToFrame(currentProgress));
  });

  document.body.style.overflow = "hidden";
  init();
})();
