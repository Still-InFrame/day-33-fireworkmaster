"use client";

import { useCallback, useEffect, useRef, useState } from "react";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type BurstType = "standard" | "willow" | "crackle";
type Phase = "start" | "playing" | "over";

interface Color {
  r: number;
  g: number;
  b: number;
  key: string;
}

interface Rocket {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: Color;
  burst: BurstType;
  trailAcc: number;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  drag: number;
  gravityFactor: number;
  rgb: string;
  twinkle: boolean;
}

interface Glow {
  x: number;
  y: number;
  r: number;
  life: number;
  maxLife: number;
  rgb: string; // "r,g,b"
}

interface FloatText {
  x: number;
  y: number;
  text: string;
  life: number;
  maxLife: number;
  color: string;
  size: number;
}

interface Star {
  x: number;
  y: number;
  r: number;
  phase: number;
  speed: number;
  baseAlpha: number;
}

interface GameState {
  dims: { W: number; H: number; dpr: number };
  rocket: Rocket | null;
  particles: Particle[];
  glows: Glow[];
  floats: FloatText[];
  stars: Star[];
  score: number;
  high: number;
  multiplier: number;
  comboColor: string | null;
  comboStreak: number;
  timeLeft: number;
  lastShownSecond: number;
  phase: Phase;
  flash: number;
  ambientTimer: number;
  finaleTimer: number;
  pointer: { x: number; y: number };
  paused: boolean;
  needResync: boolean;
  reduce: boolean;
  t: number;
  lastTs: number;
}

interface Hud {
  score: number;
  high: number;
  multiplier: number;
  timeLeft: number;
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const TAU = Math.PI * 2;
const ROUND_SECONDS = 60;
const GRAVITY = 340; // px/s^2
const PERFECT_VY = 95; // |vy| under this at manual detonation = PERFECT
const MAX_PARTICLES = 1400;
const MULT_CAP = 8;
const COMBO_250 = 5; // color-variety combo that fires the USA 250 bonus
const HS_KEY = "fireworks_master_highscore";

const BURST_RADIUS: Record<BurstType, number> = {
  standard: 190,
  willow: 160,
  crackle: 210,
};

const PALETTE: Color[] = [
  { r: 255, g: 60, b: 60, key: "red" },
  { r: 255, g: 190, b: 60, key: "gold" },
  { r: 70, g: 140, b: 255, key: "blue" },
  { r: 80, g: 255, b: 130, key: "green" },
  { r: 200, g: 90, b: 255, key: "purple" },
  { r: 255, g: 255, b: 255, key: "white" },
];

const BURSTS: BurstType[] = ["standard", "willow", "crackle"];

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T,>(arr: T[]): T => arr[(Math.random() * arr.length) | 0];

function jrgb(c: Color): string {
  const r = clamp(c.r + rand(-15, 45), 0, 255) | 0;
  const g = clamp(c.g + rand(-15, 45), 0, 255) | 0;
  const b = clamp(c.b + rand(-15, 45), 0, 255) | 0;
  return `rgb(${r},${g},${b})`;
}

function createInitialState(): GameState {
  return {
    dims: { W: 0, H: 0, dpr: 1 },
    rocket: null,
    particles: [],
    glows: [],
    floats: [],
    stars: [],
    score: 0,
    high: 0,
    multiplier: 1,
    comboColor: null,
    comboStreak: 0,
    timeLeft: ROUND_SECONDS,
    lastShownSecond: ROUND_SECONDS,
    phase: "start",
    flash: 0,
    ambientTimer: 0.6,
    finaleTimer: 999,
    pointer: { x: 0, y: 0 },
    paused: false,
    needResync: false,
    reduce: false,
    t: 0,
    lastTs: 0,
  };
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function FireworksGame() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stateRef = useRef<GameState | null>(null);
  const apiRef = useRef<{ start: () => void } | null>(null);
  const mutedRef = useRef(false);

  const [phase, setPhase] = useState<Phase>("start");
  const [hud, setHud] = useState<Hud>({
    score: 0,
    high: 0,
    multiplier: 1,
    timeLeft: ROUND_SECONDS,
  });
  const [muted, setMuted] = useState(false);
  const [isNewHigh, setIsNewHigh] = useState(false);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    if (!stateRef.current) stateRef.current = createInitialState();
    const st = stateRef.current;

    // --- audio (raw WebAudio, created on the Launch gesture) ---------------
    let audioCtx: AudioContext | null = null;
    let master: GainNode | null = null;
    let noiseBuffer: AudioBuffer | null = null;

    function ensureAudio() {
      if (audioCtx) {
        if (audioCtx.state === "suspended") void audioCtx.resume();
        return;
      }
      try {
        const AC =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext })
            .webkitAudioContext;
        audioCtx = new AC();
        master = audioCtx.createGain();
        master.gain.value = 0.5;
        master.connect(audioCtx.destination);
        const len = Math.floor(audioCtx.sampleRate * 0.5);
        noiseBuffer = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
        const data = noiseBuffer.getChannelData(0);
        for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      } catch {
        audioCtx = null;
      }
    }

    function playWhoosh() {
      if (mutedRef.current || !audioCtx || !master || !noiseBuffer) return;
      const t = audioCtx.currentTime;
      const src = audioCtx.createBufferSource();
      src.buffer = noiseBuffer;
      const bp = audioCtx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.setValueAtTime(380, t);
      bp.frequency.linearRampToValueAtTime(1300, t + 0.25);
      bp.Q.value = 0.7;
      const g = audioCtx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.1, t + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.34);
      src.connect(bp).connect(g).connect(master);
      src.start(t);
      src.stop(t + 0.4);
    }

    function playPop() {
      if (mutedRef.current || !audioCtx || !master || !noiseBuffer) return;
      const t = audioCtx.currentTime;
      const o = audioCtx.createOscillator();
      o.type = "triangle";
      o.frequency.setValueAtTime(220, t);
      o.frequency.exponentialRampToValueAtTime(65, t + 0.18);
      const g = audioCtx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.2, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.26);
      o.connect(g).connect(master);
      o.start(t);
      o.stop(t + 0.3);
      const src = audioCtx.createBufferSource();
      src.buffer = noiseBuffer;
      const hp = audioCtx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = 1000;
      const g2 = audioCtx.createGain();
      g2.gain.setValueAtTime(0.14, t);
      g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
      src.connect(hp).connect(g2).connect(master);
      src.start(t);
      src.stop(t + 0.1);
    }

    function playCrackle() {
      if (mutedRef.current || !audioCtx || !master || !noiseBuffer) return;
      const t0 = audioCtx.currentTime;
      for (let i = 0; i < 10; i++) {
        const t = t0 + Math.random() * 0.4;
        const src = audioCtx.createBufferSource();
        src.buffer = noiseBuffer;
        const bp = audioCtx.createBiquadFilter();
        bp.type = "bandpass";
        bp.frequency.value = rand(2000, 5500);
        bp.Q.value = 2;
        const g = audioCtx.createGain();
        g.gain.setValueAtTime(0.05, t);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
        src.connect(bp).connect(g).connect(master);
        src.start(t);
        src.stop(t + 0.06);
      }
    }

    // --- misc helpers ------------------------------------------------------
    function vibrate(pattern: number | number[]) {
      if (typeof navigator !== "undefined" && "vibrate" in navigator) {
        try {
          navigator.vibrate(pattern);
        } catch {
          /* ignore */
        }
      }
    }

    function makeStars(W: number, H: number): Star[] {
      const count = clamp(Math.round((W * H) / 9000), 60, 280);
      const stars: Star[] = [];
      for (let i = 0; i < count; i++) {
        stars.push({
          x: Math.random() * W,
          y: Math.random() * H * 0.92,
          r: rand(0.4, 1.5),
          phase: rand(0, TAU),
          speed: rand(0.4, 2),
          baseAlpha: rand(0.2, 0.8),
        });
      }
      return stars;
    }

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const W = window.innerWidth;
      const H = window.innerHeight;
      canvas!.width = Math.floor(W * dpr);
      canvas!.height = Math.floor(H * dpr);
      canvas!.style.width = W + "px";
      canvas!.style.height = H + "px";
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
      st.dims = { W, H, dpr };
      st.stars = makeStars(W, H);
      if (st.pointer.x === 0 && st.pointer.y === 0) {
        st.pointer = { x: W / 2, y: H * 0.35 };
      }
    }

    // --- HUD sync (diff to avoid per-frame re-renders) ---------------------
    function syncHud() {
      const s = Math.round(st.score);
      const m = st.multiplier;
      const tl = clamp(Math.ceil(st.timeLeft), 0, ROUND_SECONDS);
      const h = st.high;
      setHud((prev) =>
        prev.score === s &&
        prev.multiplier === m &&
        prev.timeLeft === tl &&
        prev.high === h
          ? prev
          : { score: s, multiplier: m, timeLeft: tl, high: h },
      );
    }

    function setPhaseBoth(p: Phase) {
      st.phase = p;
      setPhase(p);
    }

    // --- spawning ----------------------------------------------------------
    function pushFloat(
      x: number,
      y: number,
      text: string,
      color: string,
      size = 20,
    ) {
      st.floats.push({ x, y, text, life: 1.2, maxLife: 1.2, color, size });
    }

    function enforceCap(incoming: number) {
      const over = st.particles.length + incoming - MAX_PARTICLES;
      if (over > 0) st.particles.splice(0, over);
    }

    function spawnBurst(x: number, y: number, color: Color, type: BurstType) {
      const reduce = st.reduce;
      let count: number;
      if (type === "standard") count = reduce ? 60 : 90;
      else if (type === "willow") count = reduce ? 48 : 70;
      else count = reduce ? 70 : 120;
      enforceCap(count);

      for (let i = 0; i < count; i++) {
        const ang = Math.random() * TAU;
        let sp: number, life: number, size: number, drag: number, gf: number;
        let twinkle = false;
        if (type === "standard") {
          sp = 60 + Math.sqrt(Math.random()) * 230;
          life = rand(0.9, 1.7);
          size = rand(1.6, 2.8);
          drag = 1.6;
          gf = 1;
        } else if (type === "willow") {
          sp = 40 + Math.sqrt(Math.random()) * 140;
          life = rand(1.6, 2.6);
          size = rand(1.4, 2.2);
          drag = 0.9;
          gf = 1.7;
        } else {
          sp = 30 + Math.random() * 300;
          life = rand(0.4, 0.9);
          size = rand(1, 1.8);
          drag = 2.2;
          gf = 0.85;
          twinkle = true;
        }
        st.particles.push({
          x,
          y,
          vx: Math.cos(ang) * sp,
          vy: Math.sin(ang) * sp,
          life,
          maxLife: life,
          size,
          drag,
          gravityFactor: gf,
          rgb: jrgb(color),
          twinkle,
        });
      }

      st.glows.push({
        x,
        y,
        r: BURST_RADIUS[type] * 0.55,
        life: 0.5,
        maxLife: 0.5,
        rgb: `${color.r},${color.g},${color.b}`,
      });
    }

    function spawn250() {
      const off = document.createElement("canvas");
      const fw = 300;
      const fh = 150;
      off.width = fw;
      off.height = fh;
      const octx = off.getContext("2d");
      if (!octx) return;
      octx.fillStyle = "#fff";
      octx.font = "900 120px system-ui, sans-serif";
      octx.textAlign = "center";
      octx.textBaseline = "middle";
      octx.fillText("250", fw / 2, fh / 2 + 4);
      const img = octx.getImageData(0, 0, fw, fh).data;

      const { W, H } = st.dims;
      const scale = Math.min((W * 0.62) / fw, (H * 0.34) / fh);
      const cx = W / 2;
      const cy = H * 0.3;
      const step = 5;

      const targets: { x: number; y: number }[] = [];
      for (let y = 0; y < fh; y += step) {
        for (let x = 0; x < fw; x += step) {
          if (img[(y * fw + x) * 4 + 3] > 128) {
            targets.push({
              x: cx + (x - fw / 2) * scale,
              y: cy + (y - fh / 2) * scale,
            });
          }
        }
      }

      enforceCap(targets.length);
      // Three vertical color bands across the glyphs: red / white / blue.
      let minX = Infinity;
      let maxX = -Infinity;
      for (const p of targets) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
      }
      const span = maxX - minX || 1;
      for (const p of targets) {
        const f = (p.x - minX) / span;
        const c: Color =
          f < 0.34
            ? { r: 220, g: 40, b: 40, key: "red" }
            : f < 0.66
              ? { r: 255, g: 255, b: 255, key: "white" }
              : { r: 40, g: 90, b: 230, key: "blue" };
        const life = rand(1.5, 2.1);
        st.particles.push({
          x: p.x,
          y: p.y,
          vx: rand(-14, 14),
          vy: rand(-14, 14),
          life,
          maxLife: life,
          size: rand(1.8, 2.6),
          drag: 1,
          gravityFactor: 0.15, // hang in the sky so the "250" reads before it falls
          rgb: `rgb(${c.r},${c.g},${c.b})`,
          twinkle: false,
        });
      }
    }

    function trigger250() {
      const bonus = 500 * st.multiplier;
      st.score += bonus;
      spawn250();
      pushFloat(st.dims.W / 2, st.dims.H * 0.52, `USA 250!  +${bonus}`, "#ffffff", 42);
      st.flash = Math.max(st.flash, st.reduce ? 0.12 : 0.5);
      vibrate([20, 10, 20, 10, 40]);
      playPop();
      playCrackle();
      syncHud();
    }

    // --- launch / detonate -------------------------------------------------
    function launchVel(tx: number, ty: number) {
      const ox = st.dims.W / 2;
      const oy = st.dims.H + 6;
      const dx = tx - ox;
      const dy = ty - oy;
      const dist = Math.hypot(dx, dy) || 1;
      const speed = clamp(320 + dist * 0.55, 380, 820);
      const vx = (dx / dist) * speed;
      let vy = (dy / dist) * speed;
      if (vy > -180) vy = -180; // always climb
      return { ox, oy, vx, vy };
    }

    function launch(tx: number, ty: number) {
      const { ox, oy, vx, vy } = launchVel(tx, ty);
      st.rocket = {
        x: ox,
        y: oy,
        vx,
        vy,
        color: pick(PALETTE),
        burst: pick(BURSTS),
        trailAcc: 0,
      };
      playWhoosh();
    }

    function detonate(r: Rocket, manual: boolean) {
      const perfect = manual && Math.abs(r.vy) < PERFECT_VY;
      spawnBurst(r.x, r.y, r.color, r.burst);

      // score: approximate sky coverage, boosted by how high it burst
      const nominalR = BURST_RADIUS[r.burst];
      const altFactor = clamp(1 - r.y / st.dims.H, 0.15, 1);
      const area = Math.PI * nominalR * nominalR * (0.55 + 0.7 * altFactor);
      const frac = Math.min(1, area / (st.dims.W * st.dims.H));
      const pts = Math.max(10, Math.round(frac * 900));

      // combo: variety builds it, repeating a color breaks it
      if (r.color.key === st.comboColor) st.comboStreak = 1;
      else st.comboStreak += 1;
      st.comboColor = r.color.key;
      st.multiplier = Math.min(MULT_CAP, st.comboStreak);

      let gained = pts * st.multiplier;
      if (perfect) gained += 50;
      st.score += gained;

      pushFloat(
        r.x,
        r.y - 12,
        (perfect ? "PERFECT " : "") + "+" + gained,
        perfect ? "#ffd24a" : "#eaf1ff",
        perfect ? 26 : 20,
      );

      // max (not sum) so rapid bursts don't compound into a white-out
      st.flash = Math.max(st.flash, (st.reduce ? 0.04 : 0.12) * (perfect ? 1.5 : 1));
      vibrate(perfect ? [12, 6, 12] : 12);
      playPop();
      if (r.burst === "crackle") playCrackle();

      if (st.comboStreak === COMBO_250) trigger250();
      syncHud();
    }

    // --- ambient / finale --------------------------------------------------
    function spawnAmbient(finale: boolean) {
      const { W, H } = st.dims;
      const x = rand(W * 0.15, W * 0.85);
      const y = rand(H * 0.12, H * (finale ? 0.55 : 0.45));
      spawnBurst(x, y, pick(PALETTE), pick(BURSTS));
      if (!mutedRef.current) playPop();
    }

    function endRound() {
      const finalScore = Math.round(st.score);
      let newHigh = false;
      if (finalScore > st.high) {
        st.high = finalScore;
        newHigh = true;
        try {
          localStorage.setItem(HS_KEY, String(finalScore));
        } catch {
          /* ignore */
        }
      }
      setIsNewHigh(newHigh);
      st.rocket = null;
      st.finaleTimer = 0;
      st.ambientTimer = 0;
      st.flash = st.reduce ? 0.1 : 0.5;
      setPhaseBoth("over");
      syncHud();
    }

    function startGame() {
      ensureAudio();
      st.score = 0;
      st.multiplier = 1;
      st.comboColor = null;
      st.comboStreak = 0;
      st.timeLeft = ROUND_SECONDS;
      st.lastShownSecond = ROUND_SECONDS;
      st.rocket = null;
      st.particles.length = 0;
      st.glows.length = 0;
      st.floats.length = 0;
      st.flash = 0;
      st.finaleTimer = 999;
      st.ambientTimer = 999;
      setIsNewHigh(false);
      setPhaseBoth("playing");
      syncHud();
    }
    apiRef.current = { start: startGame };

    // --- update ------------------------------------------------------------
    function update(dt: number) {
      st.t += dt;

      if (st.phase === "playing") {
        st.timeLeft -= dt;
        const sec = clamp(Math.ceil(st.timeLeft), 0, ROUND_SECONDS);
        if (sec !== st.lastShownSecond) {
          st.lastShownSecond = sec;
          syncHud();
        }
        if (st.timeLeft <= 0) {
          st.timeLeft = 0;
          endRound();
        }

        const r = st.rocket;
        if (r) {
          r.vy += GRAVITY * dt;
          r.x += r.vx * dt;
          r.y += r.vy * dt;
          r.trailAcc += dt;
          if (r.trailAcc > 0.016) {
            r.trailAcc = 0;
            enforceCap(1);
            st.particles.push({
              x: r.x + rand(-1.5, 1.5),
              y: r.y + rand(-1.5, 1.5),
              vx: rand(-8, 8),
              vy: rand(-4, 20),
              life: 0.5,
              maxLife: 0.5,
              size: rand(1, 1.8),
              drag: 2,
              gravityFactor: 0.5,
              rgb: jrgb(r.color),
              twinkle: true,
            });
          }
          if (r.vy >= 0 || r.y < 4) {
            detonate(r, false); // auto: reached apex, no PERFECT bonus
            st.rocket = null;
          }
        }
      } else {
        // ambient fireworks behind the start / over screens
        st.ambientTimer -= dt;
        if (st.ambientTimer <= 0) {
          const finale = st.phase === "over" && st.finaleTimer < 2.6;
          spawnAmbient(finale);
          st.ambientTimer = finale ? rand(0.12, 0.3) : rand(1.1, 2.2);
        }
        if (st.phase === "over") st.finaleTimer += dt;
      }

      // particles
      const ps = st.particles;
      for (let i = ps.length - 1; i >= 0; i--) {
        const p = ps[i];
        p.vx -= p.vx * p.drag * dt;
        p.vy -= p.vy * p.drag * dt;
        p.vy += GRAVITY * p.gravityFactor * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.life -= dt;
        if (p.life <= 0) ps.splice(i, 1);
      }

      // glows
      for (let i = st.glows.length - 1; i >= 0; i--) {
        st.glows[i].life -= dt;
        if (st.glows[i].life <= 0) st.glows.splice(i, 1);
      }

      // floats
      for (let i = st.floats.length - 1; i >= 0; i--) {
        const f = st.floats[i];
        f.y -= 26 * dt;
        f.life -= dt;
        if (f.life <= 0) st.floats.splice(i, 1);
      }

      if (st.flash > 0) st.flash = Math.max(0, st.flash - dt * 2);
    }

    // --- draw --------------------------------------------------------------
    function drawStars() {
      ctx!.globalCompositeOperation = "source-over";
      ctx!.fillStyle = "#dfe7ff";
      for (const s of st.stars) {
        const a = s.baseAlpha * (0.55 + 0.45 * Math.sin(st.t * s.speed + s.phase));
        ctx!.globalAlpha = clamp(a, 0, 1);
        ctx!.beginPath();
        ctx!.arc(s.x, s.y, s.r, 0, TAU);
        ctx!.fill();
      }
      ctx!.globalAlpha = 1;
    }

    function drawTrajectory() {
      const { ox, oy, vx, vy } = launchVel(st.pointer.x, st.pointer.y);
      let x = ox;
      let y = oy;
      let cvy = vy;
      const dt = 0.03;
      ctx!.fillStyle = "rgba(255,255,255,0.3)";
      let apexX = ox;
      let apexY = oy;
      for (let i = 0; i < 70; i++) {
        cvy += GRAVITY * dt;
        x += vx * dt;
        y += cvy * dt;
        if (i % 2 === 0) {
          ctx!.beginPath();
          ctx!.arc(x, y, 1.4, 0, TAU);
          ctx!.fill();
        }
        if (cvy >= 0) {
          apexX = x;
          apexY = y;
          break;
        }
        if (y < 0) break;
      }
      ctx!.strokeStyle = "rgba(255,255,255,0.5)";
      ctx!.lineWidth = 1.5;
      ctx!.beginPath();
      ctx!.arc(apexX, apexY, 10, 0, TAU);
      ctx!.stroke();
    }

    function drawScene() {
      const { W, H } = st.dims;
      if (W === 0) return;

      // 1. sky gradient re-painted at low alpha -> fades old trails but keeps
      //    a real gradient background (glowing-trail effect for free)
      const g = ctx!.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, "#0a0e27");
      g.addColorStop(1, "#05070f");
      ctx!.globalCompositeOperation = "source-over";
      ctx!.globalAlpha = 0.22;
      ctx!.fillStyle = g;
      ctx!.fillRect(0, 0, W, H);
      ctx!.globalAlpha = 1;

      // 2. stars (redrawn each frame so the fade doesn't erase them)
      drawStars();

      // 3. additive glow layer
      ctx!.globalCompositeOperation = "lighter";

      for (const gl of st.glows) {
        const lr = clamp(gl.life / gl.maxLife, 0, 1);
        const grad = ctx!.createRadialGradient(gl.x, gl.y, 0, gl.x, gl.y, gl.r);
        grad.addColorStop(0, `rgba(${gl.rgb},${0.45 * lr})`);
        grad.addColorStop(1, `rgba(${gl.rgb},0)`);
        ctx!.fillStyle = grad;
        ctx!.beginPath();
        ctx!.arc(gl.x, gl.y, gl.r, 0, TAU);
        ctx!.fill();
      }

      for (const p of st.particles) {
        const lr = p.life / p.maxLife;
        if (lr <= 0) continue;
        let a = clamp(lr, 0, 1);
        if (p.twinkle) a *= 0.4 + 0.6 * Math.random();
        ctx!.globalAlpha = a;
        ctx!.fillStyle = p.rgb;
        ctx!.beginPath();
        ctx!.arc(p.x, p.y, p.size, 0, TAU);
        ctx!.fill();
      }
      ctx!.globalAlpha = 1;

      // rocket (bright core + colored glow)
      const r = st.rocket;
      if (r) {
        const grad = ctx!.createRadialGradient(r.x, r.y, 0, r.x, r.y, 14);
        grad.addColorStop(0, `rgba(${r.color.r},${r.color.g},${r.color.b},0.8)`);
        grad.addColorStop(1, `rgba(${r.color.r},${r.color.g},${r.color.b},0)`);
        ctx!.fillStyle = grad;
        ctx!.beginPath();
        ctx!.arc(r.x, r.y, 14, 0, TAU);
        ctx!.fill();
        ctx!.fillStyle = "rgba(255,255,255,0.95)";
        ctx!.beginPath();
        ctx!.arc(r.x, r.y, 2.4, 0, TAU);
        ctx!.fill();
      }

      ctx!.globalCompositeOperation = "source-over";

      // 4. trajectory preview (only when aiming, source-over so it stays subtle)
      if (st.phase === "playing" && !st.rocket) drawTrajectory();

      // 5. floating score texts
      ctx!.textAlign = "center";
      ctx!.textBaseline = "middle";
      for (const f of st.floats) {
        ctx!.globalAlpha = clamp(f.life / f.maxLife, 0, 1);
        ctx!.fillStyle = f.color;
        ctx!.font = `700 ${f.size}px system-ui, sans-serif`;
        ctx!.fillText(f.text, f.x, f.y);
      }
      ctx!.globalAlpha = 1;

      // 6. screen flash on big bursts
      if (st.flash > 0.001) {
        ctx!.fillStyle = `rgba(255,248,230,${st.flash * 0.45})`;
        ctx!.fillRect(0, 0, W, H);
      }
    }

    // --- main loop ---------------------------------------------------------
    let raf = 0;
    function frame(ts: number) {
      raf = requestAnimationFrame(frame);
      if (st.needResync) {
        st.lastTs = ts;
        st.needResync = false;
        drawScene();
        return;
      }
      let dt = (ts - st.lastTs) / 1000;
      st.lastTs = ts;
      if (!isFinite(dt) || dt <= 0) dt = 1 / 60;
      dt = Math.min(dt, 1 / 20); // clamp big gaps (tab switch) to avoid blowups
      if (!st.paused) update(dt);
      drawScene();
    }

    // --- input -------------------------------------------------------------
    function updatePointer(e: PointerEvent) {
      const rect = canvas!.getBoundingClientRect();
      st.pointer = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    }

    function onPointerDown(e: PointerEvent) {
      if (st.phase !== "playing") return;
      updatePointer(e);
      if (st.rocket) {
        detonate(st.rocket, true);
        st.rocket = null;
      } else {
        launch(st.pointer.x, st.pointer.y);
      }
    }

    function onPointerMove(e: PointerEvent) {
      updatePointer(e);
    }

    function onVisibility() {
      if (document.hidden) {
        st.paused = true;
      } else {
        st.paused = false;
        st.needResync = true; // avoid a huge dt jump on return
      }
    }
    function onBlur() {
      st.paused = true;
    }
    function onFocus() {
      st.paused = false;
      st.needResync = true;
    }

    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    st.reduce = mq.matches;
    const onMq = (e: MediaQueryListEvent) => (st.reduce = e.matches);

    // load persisted high score
    try {
      st.high = Number(localStorage.getItem(HS_KEY)) || 0;
    } catch {
      st.high = 0;
    }

    resize();
    syncHud();

    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    window.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", onFocus);
    mq.addEventListener("change", onMq);

    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", onFocus);
      mq.removeEventListener("change", onMq);
      if (audioCtx) void audioCtx.close();
    };
  }, []);

  const handleStart = useCallback(() => apiRef.current?.start(), []);
  const toggleMute = useCallback(() => setMuted((m) => !m), []);

  const lowTime = phase === "playing" && hud.timeLeft <= 10;

  return (
    <div style={styles.root}>
      <canvas ref={canvasRef} style={styles.canvas} />

      {/* HUD */}
      {phase === "playing" && (
        <div style={styles.hud}>
          <div style={styles.hudLeft}>
            <div style={styles.scoreVal}>{hud.score.toLocaleString()}</div>
            <div style={styles.hudSub}>
              BEST {hud.high.toLocaleString()}
            </div>
          </div>
          <div
            className={lowTime ? "fm-lowtime" : undefined}
            style={{ ...styles.timer, color: lowTime ? "#ff5a5a" : "#f5f7ff" }}
          >
            {hud.timeLeft}
          </div>
          <div style={styles.hudRight}>
            <div
              style={{
                ...styles.combo,
                opacity: hud.multiplier > 1 ? 1 : 0.4,
                color: hud.multiplier >= COMBO_250 ? "#ffd24a" : "#8ec5ff",
              }}
            >
              ×{hud.multiplier}
            </div>
            <div style={styles.hudSub}>COMBO</div>
          </div>
        </div>
      )}

      {/* Mute toggle */}
      <button
        onClick={toggleMute}
        aria-label={muted ? "Unmute" : "Mute"}
        style={styles.mute}
      >
        {muted ? "🔇" : "🔊"}
      </button>

      {/* Start screen */}
      {phase === "start" && (
        <div style={styles.overlay}>
          <div style={styles.panel}>
            <div style={styles.kicker}>USA 250 · JULY 4</div>
            <h1 style={styles.title}>
              Fireworks<span style={styles.titleAccent}> Master</span>
            </h1>
            <p style={styles.tagline}>Light up the sky. Time the perfect burst.</p>
            <button style={styles.cta} onClick={handleStart}>
              Launch
            </button>
            <p style={styles.how}>
              Move to aim, click/tap to launch. Tap again at the peak to burst —
              nail the apex for <b>PERFECT</b>. Chain different colors to build
              your combo. Hit ×5 to trigger the <b>USA&nbsp;250</b> finale.
            </p>
          </div>
        </div>
      )}

      {/* End screen */}
      {phase === "over" && (
        <div style={styles.overlay}>
          <div style={styles.panel}>
            {isNewHigh ? (
              <div style={{ ...styles.kicker, color: "#ffd24a" }}>
                ★ NEW HIGH SCORE ★
              </div>
            ) : (
              <div style={styles.kicker}>TIME&apos;S UP</div>
            )}
            <div style={styles.finalScore}>{hud.score.toLocaleString()}</div>
            <div style={styles.finalSub}>
              BEST {hud.high.toLocaleString()}
            </div>
            <button style={styles.cta} onClick={handleStart}>
              Play Again
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Inline styles (self-contained)
// ---------------------------------------------------------------------------

const styles: Record<string, React.CSSProperties> = {
  root: { position: "fixed", inset: 0, overflow: "hidden", background: "#05070f" },
  canvas: { position: "absolute", inset: 0, width: "100%", height: "100%" },
  hud: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    display: "flex",
    alignItems: "flex-start",
    justifyContent: "space-between",
    padding: "16px 20px",
    pointerEvents: "none",
    fontVariantNumeric: "tabular-nums",
  },
  hudLeft: { textAlign: "left" },
  hudRight: { textAlign: "right" },
  scoreVal: {
    fontSize: "clamp(24px, 6vw, 40px)",
    fontWeight: 800,
    lineHeight: 1,
    textShadow: "0 2px 12px rgba(0,0,0,0.6)",
  },
  hudSub: {
    fontSize: 11,
    letterSpacing: 1.5,
    opacity: 0.6,
    marginTop: 4,
    fontWeight: 600,
  },
  timer: {
    fontSize: "clamp(28px, 8vw, 52px)",
    fontWeight: 800,
    lineHeight: 1,
    textShadow: "0 2px 16px rgba(0,0,0,0.7)",
    transition: "color 0.2s",
  },
  combo: {
    fontSize: "clamp(22px, 5vw, 34px)",
    fontWeight: 800,
    lineHeight: 1,
    textShadow: "0 2px 12px rgba(0,0,0,0.6)",
    transition: "opacity 0.2s",
  },
  mute: {
    position: "absolute",
    bottom: 16,
    right: 16,
    width: 44,
    height: 44,
    borderRadius: 12,
    border: "1px solid rgba(255,255,255,0.15)",
    background: "rgba(10,14,39,0.5)",
    color: "#fff",
    fontSize: 18,
    cursor: "pointer",
    backdropFilter: "blur(6px)",
    WebkitBackdropFilter: "blur(6px)",
  },
  overlay: {
    position: "absolute",
    inset: 0,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: 20,
    background:
      "radial-gradient(ellipse at center, rgba(5,7,15,0.35) 0%, rgba(5,7,15,0.72) 100%)",
    backdropFilter: "blur(2px)",
    WebkitBackdropFilter: "blur(2px)",
  },
  panel: {
    width: "min(440px, 92vw)",
    textAlign: "center",
    padding: "36px 28px",
    borderRadius: 20,
    background: "rgba(10,14,39,0.55)",
    border: "1px solid rgba(255,255,255,0.12)",
    boxShadow: "0 20px 60px rgba(0,0,0,0.5)",
  },
  kicker: {
    fontSize: 12,
    letterSpacing: 3,
    fontWeight: 700,
    color: "#8ec5ff",
    marginBottom: 14,
  },
  title: {
    fontSize: "clamp(34px, 9vw, 52px)",
    fontWeight: 900,
    margin: 0,
    lineHeight: 1.02,
    letterSpacing: -1,
  },
  titleAccent: {
    background: "linear-gradient(90deg, #ff5a5a, #ffd24a)",
    WebkitBackgroundClip: "text",
    backgroundClip: "text",
    WebkitTextFillColor: "transparent",
  },
  tagline: {
    fontSize: 16,
    opacity: 0.75,
    margin: "14px 0 26px",
  },
  cta: {
    display: "inline-block",
    padding: "14px 44px",
    fontSize: 18,
    fontWeight: 800,
    letterSpacing: 0.5,
    color: "#06122b",
    background: "linear-gradient(90deg, #ffffff, #cfe3ff)",
    border: "none",
    borderRadius: 999,
    cursor: "pointer",
    boxShadow: "0 8px 30px rgba(120,170,255,0.35)",
  },
  how: {
    fontSize: 13,
    lineHeight: 1.6,
    opacity: 0.65,
    margin: "26px 0 0",
  },
  finalScore: {
    fontSize: "clamp(48px, 14vw, 78px)",
    fontWeight: 900,
    lineHeight: 1,
    margin: "6px 0",
    fontVariantNumeric: "tabular-nums",
    background: "linear-gradient(90deg, #8ec5ff, #ffffff, #ff9a9a)",
    WebkitBackgroundClip: "text",
    backgroundClip: "text",
    WebkitTextFillColor: "transparent",
  },
  finalSub: {
    fontSize: 13,
    letterSpacing: 2,
    opacity: 0.6,
    fontWeight: 600,
    marginBottom: 26,
  },
};
