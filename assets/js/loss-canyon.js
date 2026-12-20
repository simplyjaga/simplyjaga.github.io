(() => {
  const root = document.getElementById("loss-canyon");
  if (!root) return;

  // L(w1, w2) = w1^2 / k^2 + w2^2 ; g = (2 w1 / k^2, 2 w2)
  const DOMAIN = { x: 10, y: 5 }; // w1 in [-10,10], w2 in [-5,5]
  const LEVELS = [0.5, 2, 5, 9, 14, 22, 32, 45];
  const MAX_STEPS = 400;
  const START = { x: -9, y: 2.5 };
  const ACCENT = "#315f75";
  const PATH = "#b5502f";

  let k = 5, eta = 0.85;
  let w = { ...START }, path = [w], timer = null;

  const loss = (p) => (p.x / k) ** 2 + p.y ** 2;
  const status = () => {
    const l = loss(w);
    if (l < 1e-3) return "converged";
    if (l > 1e4 || Math.abs(w.x) > 5 * DOMAIN.x || Math.abs(w.y) > 5 * DOMAIN.y)
      return "diverged";
    return "";
  };

  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };

  // --- controls ---
  const controls = el("div", "viz-controls");
  const kFmt = (v) => (v === 1 ? "1\u00d7 (normalized)" : `${v}\u00d7`);

  const mode = el("fieldset", "viz-mode");
  const mkMode = (text, kv, checked) => {
    const lab = el("label", "viz-option");
    const input = el("input");
    input.type = "radio";
    input.name = "loss-canyon-mode";
    input.checked = checked;
    input.addEventListener("change", () => setPreset(kv));
    lab.append(input, el("span", null, text));
    mode.append(lab);
    return input;
  };
  const modeUn = mkMode("Unnormalized (5\u00d7)", 5, true);
  const modeNorm = mkMode("Normalized (1\u00d7)", 1, false);
  controls.append(mode);

  const sliders = el("div", "viz-sliders");
  const mkSlider = (label, min, max, step, val, fmt, oninput) => {
    const lab = el("label", "viz-control");
    lab.append(el("span", "viz-label", label));
    const input = el("input");
    input.type = "range";
    Object.assign(input, { min, max, step, value: val });
    const out = el("span", "viz-value", fmt(val));
    input.addEventListener("input", () => {
      oninput(+input.value);
      out.textContent = fmt(+input.value);
      resetPath();
      draw();
    });
    lab.append(input, out);
    sliders.append(lab);
    return { input, out };
  };
  const kSlider = mkSlider("Scale mismatch x\u2082/x\u2081", 1, 10, 0.5, k,
    kFmt, (v) => {
      k = v;
      modeUn.checked = v === 5;
      modeNorm.checked = v === 1;
    });
  mkSlider("Learning rate \u03b7", 0.05, 1.05, 0.05, eta,
    (v) => v.toFixed(2), (v) => { eta = v; });
  controls.append(sliders);

  const bar = el("div", "viz-bar");
  const playback = el("div", "viz-playback");
  const mkBtn = (text, fn) => {
    const b = el("button", "viz-btn", text);
    b.type = "button";
    b.addEventListener("click", fn);
    playback.append(b);
    return b;
  };
  const runBtn = mkBtn("Run", toggleRun);
  mkBtn("Step", () => { stopRun(); step(); draw(); });
  mkBtn("Reset", () => { stopRun(); resetPath(); draw(); });
  const readout = el("p", "viz-readout");
  bar.append(playback, readout);
  controls.append(bar);
  root.append(controls);

  // --- canvases ---
  const main = el("canvas", "viz-main");
  const slices = el("div", "viz-slices");
  const sliceW = mkSlice("Loss along w\u2081");
  const sliceH = mkSlice("Loss along w\u2082");
  slices.append(sliceW.fig, sliceH.fig);
  const caption = el("p", "viz-caption",
    "Each ring is one loss level, seen from above. With mismatched scales the " +
    "rings stretch into a canyon: the w\u2082 walls are steep, the w\u2081 floor " +
    "is nearly flat (compare the two slices). One shared \u03b7 that\u2019s big " +
    "enough to crawl along w\u2081 makes w\u2082 bounce wall to wall; push \u03b7 " +
    "past 1.0 and it diverges. Slide the mismatch to 1\u00d7 and the same \u03b7 " +
    "heads straight for the minimum.");
  root.append(main, slices, caption);

  function mkSlice(title) {
    const fig = el("figure", "viz-slice");
    const cap = el("figcaption", "viz-slice-title", title);
    const cv = el("canvas");
    fig.append(cap, cv);
    return { fig, cv };
  }

  // --- sizing / coords ---
  const fit = (cv, cssW, cssH) => {
    const dpr = window.devicePixelRatio || 1;
    cv.style.width = cssW + "px";
    cv.style.height = cssH + "px";
    cv.width = Math.round(cssW * dpr);
    cv.height = Math.round(cssH * dpr);
    const ctx = cv.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return ctx;
  };
  let M = {}; // main canvas metrics
  const toPx = (p) => ({ x: M.ox + p.x * M.s, y: M.oy - p.y * M.s });
  const toW = (px, py) => ({ x: (px - M.ox) / M.s, y: (M.oy - py) / M.s });

  function layout() {
    const cs = getComputedStyle(root);
    const wpx = root.clientWidth - parseFloat(cs.paddingLeft)
                - parseFloat(cs.paddingRight);
    const mw = Math.min(wpx, 720), mh = mw / 2;
    M = { ctx: fit(main, mw, mh), w: mw, h: mh,
          s: mw / (2 * DOMAIN.x), ox: mw / 2, oy: mh / 2 };
    const sw = slices.clientWidth;
    const gap = parseFloat(getComputedStyle(slices).columnGap) || 16;
    const each = (sw - gap) / 2;
    const sh = Math.max(each * 0.62, 110);
    sliceW.ctx = fit(sliceW.cv, each, sh);
    sliceW.w = each; sliceW.h = sh;
    sliceH.ctx = fit(sliceH.cv, each, sh);
    sliceH.w = each; sliceH.h = sh;
    draw();
  }

  // --- simulation ---
  function resetPath() { w = { ...path[0] }; path = [w]; }
  function setPreset(kv) {
    stopRun();
    k = kv;
    kSlider.input.value = kv;
    kSlider.out.textContent = kFmt(kv);
    modeUn.checked = kv === 5;
    modeNorm.checked = kv === 1;
    w = { ...START };
    path = [w];
    draw();
  }
  function step() {
    w = { x: w.x * (1 - (2 * eta) / (k * k)),
          y: w.y * (1 - 2 * eta) };
    path.push(w);
    if (status() || path.length > MAX_STEPS) stopRun();
  }
  function toggleRun() {
    if (timer) { stopRun(); return; }
    if (status() || path.length > MAX_STEPS) { resetPath(); }
    runBtn.textContent = "Pause";
    timer = setInterval(() => { step(); draw(); }, 100);
  }
  function stopRun() {
    if (timer) clearInterval(timer);
    timer = null;
    runBtn.textContent = "Run";
  }

  // --- drawing ---
  function draw() {
    drawMain();
    drawSlice(sliceW, "w1");
    drawSlice(sliceH, "w2");
    const st = status();
    readout.textContent =
      `Step ${path.length - 1} \u00b7 loss ${loss(w).toFixed(3)}` +
      (st ? ` \u00b7 ${st}` : path.length - 1 >= MAX_STEPS ? " \u00b7 max steps" : "");
  }

  function drawMain() {
    const ctx = M.ctx;
    ctx.clearRect(0, 0, M.w, M.h);
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, M.w, M.h); ctx.clip();

    // level sets, outermost (lightest) first
    for (let i = LEVELS.length - 1; i >= 0; i--) {
      const c = LEVELS[i];
      const t = i / (LEVELS.length - 1);
      ctx.beginPath();
      ctx.ellipse(M.ox, M.oy, k * Math.sqrt(c) * M.s,
                  Math.sqrt(c) * M.s, 0, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(49, 95, 117, ${0.07 + 0.22 * (1 - t)})`;
      ctx.fill();
      ctx.strokeStyle = "rgba(49, 95, 117, 0.35)";
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // axes
    ctx.strokeStyle = "#d8d5cf"; ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, M.oy); ctx.lineTo(M.w, M.oy);
    ctx.moveTo(M.ox, 0); ctx.lineTo(M.ox, M.h);
    ctx.stroke();
    ctx.fillStyle = "#77746f";
    ctx.font = "12px Georgia, serif";
    ctx.textAlign = "right";
    ctx.fillText("w\u2081 (bedrooms weight)", M.w - 6, M.oy + 18);
    ctx.textAlign = "left";
    ctx.save();
    ctx.translate(M.ox + 12, 14);
    ctx.fillText("w\u2082 (square-feet weight)", 0, 0);
    ctx.restore();

    // minimum
    const o = toPx({ x: 0, y: 0 });
    ctx.strokeStyle = ACCENT; ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(o.x - 5, o.y - 5); ctx.lineTo(o.x + 5, o.y + 5);
    ctx.moveTo(o.x + 5, o.y - 5); ctx.lineTo(o.x - 5, o.y + 5);
    ctx.stroke();

    // path
    ctx.strokeStyle = PATH; ctx.lineWidth = 1.5;
    ctx.beginPath();
    path.forEach((p, i) => {
      const q = toPx(p);
      i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y);
    });
    ctx.stroke();
    path.forEach((p, i) => {
      const q = toPx(p);
      ctx.beginPath();
      ctx.arc(q.x, q.y, i === 0 ? 4 : i === path.length - 1 ? 4.5 : 2, 0, Math.PI * 2);
      ctx.fillStyle = i === 0 ? "#fcfcfb" : PATH;
      ctx.fill();
      if (i === 0) { ctx.strokeStyle = PATH; ctx.stroke(); }
      if (i === path.length - 1) {
        ctx.strokeStyle = "#fcfcfb"; ctx.lineWidth = 1.5; ctx.stroke();
        ctx.lineWidth = 1.5;
      }
    });
    ctx.restore();
  }

  // Each slice is drawn relative to its own minimum, so the other weight's
  // constant contribution never pushes the curve off-chart. Curvature (what
  // we compare) is unchanged, and v in [-10, 10] with k >= 1 keeps it <= 100.
  const SLICE_YMAX = DOMAIN.x ** 2;
  function drawSlice(s, axis) {
    const ctx = s.ctx, W = s.w, H = s.h;
    const px = (v) => ((v + DOMAIN.x) / (2 * DOMAIN.x)) * W;
    const py = (l) => H - 14 - (Math.min(l, SLICE_YMAX) / SLICE_YMAX) * (H - 26);
    ctx.clearRect(0, 0, W, H);
    ctx.strokeStyle = "#d8d5cf"; ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, py(0)); ctx.lineTo(W, py(0));
    ctx.moveTo(px(0), 0); ctx.lineTo(px(0), H);
    ctx.stroke();

    const f = axis === "w1" ? (v) => (v / k) ** 2 : (v) => v ** 2;
    const cur = axis === "w1" ? w.x : w.y;
    ctx.strokeStyle = ACCENT; ctx.lineWidth = 1.8;
    ctx.beginPath();
    let pen = false;
    for (let i = 0; i <= 200; i++) {
      const v = -DOMAIN.x + (i / 200) * 2 * DOMAIN.x;
      const l = f(v);
      if (l > SLICE_YMAX) { pen = false; continue; }
      const X = px(v), Y = py(l);
      pen ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y);
      pen = true;
    }
    ctx.stroke();
    const cl = f(cur);
    if (cl <= SLICE_YMAX) {
      ctx.beginPath();
      ctx.arc(px(cur), py(cl), 4.5, 0, Math.PI * 2);
      ctx.fillStyle = PATH; ctx.fill();
      ctx.strokeStyle = "#fcfcfb"; ctx.lineWidth = 1.5; ctx.stroke();
    }
  }

  main.addEventListener("pointerdown", (e) => {
    const r = main.getBoundingClientRect();
    w = toW(e.clientX - r.left, e.clientY - r.top);
    w.x = Math.max(-DOMAIN.x, Math.min(DOMAIN.x, w.x));
    w.y = Math.max(-DOMAIN.y, Math.min(DOMAIN.y, w.y));
    stopRun();
    path = [w];
    draw();
  });

  new ResizeObserver(layout).observe(root);
  layout();
})();
