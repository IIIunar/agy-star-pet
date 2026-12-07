// Clean-room Starry Slime-Cat (F3 / Big F3) & Dreamy Catgirl (D1) Desktop Pet Engine (v2.2 — Production Right-Click = Left-Click & Lively Active Default, 256px Retina HD, 60fps Blending, Anti-Vanish Self-Healing Loop, 5-Beat Eat Recall, Per-Window Isolation)
// Zero innerHTML, zero eval, zero external URLs — runs purely on offline 116-frame + 36-egg HD WebP atlases.
// Must return `({ meta, atlasMeta, atlasDataUri, eggsAtlas, agySignals, config, helpers }) => ({ mount, update, unmount, ... })`.

return function createPetEngine({ meta, atlasMeta, atlasDataUri, eggsAtlas = null, agySignals = null, config, helpers }) {
  const CELL = atlasMeta.cellSize || 128;
  const MODULES = Array.isArray(atlasMeta.modules) ? atlasMeta.modules : [];
  const MODULE_BY_ID = new Map();
  const MODULE_BY_KEY = new Map();
  for (const m of MODULES) {
    MODULE_BY_ID.set(m.id.toUpperCase(), m);
    MODULE_BY_KEY.set(m.key, m);
  }
  const ACTION_MODULES = MODULES.filter((m) => m.id !== 'PROPS');
  const PROPS_MODULE = MODULE_BY_ID.get('PROPS') || null;

  const EGG_CELL = eggsAtlas?.meta?.cellSize || 128;
  const EGGS = Array.isArray(eggsAtlas?.meta?.eggs) ? eggsAtlas.meta.eggs : [];
  const EGG_BY_ID = new Map();
  const EGG_BY_KEY = new Map();
  for (const e of EGGS) {
    if (!e || !e.id || !e.key) continue;
    EGG_BY_ID.set(String(e.id).toUpperCase(), e);
    EGG_BY_KEY.set(String(e.key), e);
  }

  const DEFAULT_STACK_METRICS = {
    base: { topY: 0.4355, bottomY: 0.9688, bodyWidth: 0.5879, centerX: 0.4736, frames: [0, 1] },
    mid: { topY: 0.4922, bottomY: 0.9688, bodyWidth: 0.6367, centerX: 0.4746, frames: [2, 3] },
    top: { topY: 0.4648, bottomY: 0.9727, bodyWidth: 0.6367, centerX: 0.4707, frames: [4, 5] },
    crushed: { topY: 0.5273, bottomY: 0.9688, bodyWidth: 0.6895, centerX: 0.4229, frames: [6, 7] },
  };
  const STACK_METRICS = {
    base: { ...DEFAULT_STACK_METRICS.base, ...(atlasMeta.stackMetrics?.base || {}) },
    mid: { ...DEFAULT_STACK_METRICS.mid, ...(atlasMeta.stackMetrics?.mid || {}) },
    top: { ...DEFAULT_STACK_METRICS.top, ...(atlasMeta.stackMetrics?.top || {}) },
    crushed: { ...DEFAULT_STACK_METRICS.crushed, ...(atlasMeta.stackMetrics?.crushed || {}) },
  };

  // Per-frame exact forehead dome anchors [xOffRatio, foreheadYRatio] measured directly on the 128x128 HD atlas
  // so Big Slime's pixel golden crown sits FLUSH ON the forehead contour nestled between the ears (ZERO air gap!).
  // Intentionally omits slime_shock (full puff), big_slime_split (draws its own worn crown), star_transform, and D1.
  const BIG_SLIME_CROWN_ANCHORS = {
    slime_idle: [[-0.027, 0.484], [-0.020, 0.453], [-0.031, 0.531], [-0.027, 0.484]],
    slime_hop: [
      [0.027, 0.500], [-0.020, 0.523], [0.023, 0.555], [-0.012, 0.484],
      [0.012, 0.445], [-0.004, 0.391], [0.027, 0.461], [0.031, 0.461],
      [0.023, 0.477], [0.023, 0.508], [0.027, 0.461], [0.020, 0.477],
    ],
    slime_melt: [
      [-0.027, 0.477], [-0.035, 0.531], [-0.040, 0.531], [-0.035, 0.531],
      [-0.035, 0.531], [-0.023, 0.461], [-0.027, 0.461], [-0.023, 0.531],
    ],
    slime_pet: [
      [-0.023, 0.469], [0.020, 0.477], [-0.031, 0.508], [-0.035, 0.469],
      [-0.035, 0.445], [0.020, 0.445], [-0.023, 0.484], [-0.023, 0.477],
    ],
    slime_drag: [[-0.004, 0.219], [0.012, 0.273], [-0.012, 0.281], [-0.004, 0.258]],
    slime_bounce: [[-0.004, 0.172], [0.020, 0.453], [0.012, 0.500], [0.027, 0.578], [-0.023, 0.352], [-0.031, 0.484]],
    slime_stack: [
      [-0.027, 0.438], [-0.025, 0.434],
      [-0.025, 0.492], [-0.025, 0.492],
      [-0.029, 0.465], [-0.029, 0.465],
      [-0.078, 0.527], [-0.076, 0.527],
    ],
  };

  function getBigSlimeCrownAnchor(modKey, frameIdx = 0) {
    const table = BIG_SLIME_CROWN_ANCHORS[modKey];
    if (!table || !table.length) return null;
    const idx = Math.max(0, Math.min(table.length - 1, Math.floor(frameIdx) || 0));
    const [xOffRatio, foreheadYRatio] = table[idx];
    return { xOffRatio, foreheadYRatio };
  }

  const CROSSFADE_MS_BY_MODULE = {
    slime_idle: 140,
    d1_idle: 80,
    slime_hop: 68,
    slime_pet: 90,
    slime_stack: 110,
    slime_melt: 75,
    slime_drag: 60,
    slime_bounce: 58,
    slime_shock: 58,
    big_slime_split: 72,
    c2_moon: 75,
    c3_box: 75,
    c4_sleep: 75,
    d1_walk: 48,
  };
  const CROSS_MODULE_BLEND_MS = 75;

  const DIRECTIONAL_MODULES = new Set([
    'slime_hop',
    'slime_drag',
    'slime_bounce',
    'd1_idle',
    'd1_walk',
    'd1_work',
    'd1_cheer',
    'c2_moon',
    'd1_drag',
    'd1_fall_land',
    'big_slime_split',
  ]);

  // Raw atlas modules whose tail sits on the RIGHT (naturally facing LEFT):
  // flip horizontally when activeFacing > 0 (RIGHT) so tail stays cleanly on LEFT across M01 <-> M02 <-> M06 <-> M19!
  const NATURAL_LEFT_MODULES = new Set([
    'slime_idle',
    'slime_melt',
    'slime_pet',
    'slime_shock',
    'slime_stack',
  ]);

  // Verified clean 100%-forward M02 hop sequence (skips f11 backward-head-turn eyeOff=-0.7 AND redundant f7):
  // monotonic crouch (f0->f1->f2) -> rise (f3->f4->f5) -> descent (f6->f8) -> cushion/rebound (f9->f10) -> f0.
  const SLIME_HOP_FORWARD_SEQ = [0, 1, 2, 3, 4, 5, 6, 8, 9, 10];
  const SLIME_HOP_FPS = 15;

  const DUO_INTERACTIONS = [
    { kind: 'head_stack', name: '叠叠乐骑头', icon: '👑' },
    { kind: 'nuzzle_purr', name: '贴贴蹭脸', icon: '💞' },
    { kind: 'sync_hop', name: '大小同步蹦迪', icon: '✨' },
    { kind: 'toss_play', name: '举高高玩耍', icon: '🎈' },
  ];

  function computeSpriteFlip(
    modKey,
    frameIdx = 0,
    activeFacing = 1,
    { isPreview = false, airPhase = 'none', throwDir = 'up', chFlipX = false } = {}
  ) {
    const face = activeFacing < 0 ? -1 : 1;
    if (NATURAL_LEFT_MODULES.has(modKey)) {
      return face > 0;
    }
    if (modKey === 'slime_bounce') {
      if (isPreview) {
        if (frameIdx === 4 || frameIdx === 5) return face > 0;
        return Boolean(chFlipX);
      }
      const dirFace =
        airPhase !== 'none'
          ? throwDir === 'left'
            ? -1
            : throwDir === 'right'
              ? 1
              : face
          : face;
      // In raw atlas: f0..f3 naturally face RIGHT (tail left), while f4..f5 rebound/settle have tail RIGHT!
      if (frameIdx === 4 || frameIdx === 5) return dirFace > 0;
      return dirFace < 0;
    }
    if (modKey === 'd1_fall_land') {
      if (isPreview) return Boolean(chFlipX);
      const dirFace =
        airPhase !== 'none'
          ? throwDir === 'left'
            ? -1
            : throwDir === 'right'
              ? 1
              : face
          : face;
      return dirFace < 0;
    }
    if (DIRECTIONAL_MODULES.has(modKey)) {
      return face < 0;
    }
    return false;
  }

  const SLIME_THEMES = ['starlight', 'hydrogen', 'carbon', 'neon'];
  const SLIME_RECOLOR_MODULE_KEYS = new Set([
    'slime_idle',
    'slime_hop',
    'slime_melt',
    'slime_pet',
    'slime_drag',
    'slime_bounce',
    'slime_shock',
    'big_slime_split',
    'slime_stack',
  ]);

  function isSlimeForm(form) {
    return form === 'slime' || form === 'big_slime';
  }

  function normalizeSlimeTheme(theme) {
    const t = String(theme || '').trim().toLowerCase();
    return SLIME_THEMES.includes(t) ? t : 'starlight';
  }

  function resolveModelTheme(modelName) {
    if (agySignals && typeof agySignals.resolveModelTheme === 'function') {
      return normalizeSlimeTheme(agySignals.resolveModelTheme(modelName));
    }
    const s = String(modelName || '').trim();
    if (!s) return 'starlight';
    if (/hydrogen|flash/i.test(s)) return 'hydrogen';
    if (/carbon/i.test(s)) return 'carbon';
    if (/neon/i.test(s)) return 'neon';
    return 'starlight';
  }

  function isMaxModelTier(modelOrTierText) {
    if (agySignals && typeof agySignals.isMaxModelTier === 'function') {
      return Boolean(agySignals.isMaxModelTier(modelOrTierText));
    }
    const s = String(modelOrTierText || '').trim();
    if (!s) return false;
    return /\b(xhigh|x-high|extra[\s_-]*high|ultra|max|highest|extreme)\b/i.test(s) || /-xhigh\b/i.test(s);
  }

  function getThemeVfxColors(form, slimeTheme) {
    if (form === 'catgirl') return ['#ffc94a', '#ff6fa3', '#c4a8ff', '#fff2b2'];
    switch (normalizeSlimeTheme(slimeTheme)) {
      case 'hydrogen':
        return ['#52f2eb', '#8cf9ff', '#ffd86b', '#d2ffff'];
      case 'carbon':
        return ['#a78bfa', '#e2e8f0', '#ffc94a', '#c4b5fd'];
      case 'neon':
        return ['#ffffff', '#d8e6ff', '#ffd86b', '#b8d4ff'];
      default:
        return ['#ff5c8d', '#ffc94a', '#c4a8ff', '#ffd1e3'];
    }
  }

  function smoothstep01(x) {
    const c = Math.max(0, Math.min(1, x));
    return c * c * (3 - 2 * c);
  }

  function classifyThrowDir(vx, vy) {
    if (vy < -150 && Math.abs(vy) >= Math.abs(vx) * 0.85) return 'up';
    if (vx < -65) return 'left';
    if (vx > 65) return 'right';
    return 'up';
  }

  /**
   * 60fps Calm High-FPS Spring & Choreography Evaluator (shared by live AGY stage & 17-card review wall).
   * Design philosophy: "静若处子，动若脱兔" — serene calm holds with minimal breathing and zero constant rocking,
   * paired with crisp 12–14 fps active transitions and subtle 55ms cross-fade on stationary calm states only.
   */
  function evaluateChoreography(
    modKey,
    elapsedMs,
    {
      reverse = false,
      vx = 0,
      vy = 0,
      isPreview = false,
      airPhase = 'none',
      impactStrength = 0.8,
      pendulumAngle = 0,
      throwDir = 'up',
      patrolRamp = 1,
      facing = 1,
      previewFacing = 1,
      isBigSlime = false,
      splitStage = 'preview',
      stackRole = null,
      stackTier = 0,
      stackHeight = 0,
      stackSquish = 0,
      stackSway = 0,
    } = {}
  ) {
    const egg = EGG_BY_KEY.get(modKey) || EGG_BY_ID.get(String(modKey || '').toUpperCase()) || null;
    if (egg) {
      const t = Math.max(0, elapsedMs) / 1000;
      const anim = egg.anim || 'cozy';
      let scaleX = 1;
      let scaleY = 1;
      let offsetX = 0;
      let offsetY = 0;
      let rotate = 0;
      let pivotY = egg.align === 'center' ? 0.5 : 1;
      let emitParticle = null;
      let emitIntervalMs = 700;
      const breathFreq = isBigSlime ? 0.88 : 1;

      switch (anim) {
        case 'bath': {
          const w = Math.sin(t * 2.2 * breathFreq);
          scaleX = 1 + 0.022 * w;
          scaleY = 1 - 0.022 * w;
          offsetY = Math.sin(t * 2.2) * 1.6;
          emitParticle = 'bubble';
          emitIntervalMs = 520;
          break;
        }
        case 'bubble': {
          pivotY = 0.5;
          const b = Math.sin(t * 1.6 * breathFreq);
          scaleX = 1 + 0.018 * b;
          scaleY = 1 - 0.018 * b;
          offsetY = -5 + Math.sin(t * 1.55) * 3.0;
          emitParticle = 'bubble';
          emitIntervalMs = 460;
          break;
        }
        case 'steam': {
          const b = Math.sin(t * 1.9 * breathFreq);
          scaleX = 1 + 0.020 * b;
          scaleY = 1 - 0.020 * b;
          emitParticle = 'steam';
          emitIntervalMs = 480;
          break;
        }
        case 'sleep': {
          const b = Math.sin(t * 1.25 * breathFreq);
          scaleX = 1 + 0.016 * b;
          scaleY = 1 - 0.016 * b;
          emitParticle = 'z';
          emitIntervalMs = 1700;
          break;
        }
        case 'float': {
          pivotY = 0.5;
          const b = Math.sin(t * 1.5 * breathFreq);
          scaleX = 1 + 0.015 * b;
          scaleY = 1 - 0.015 * b;
          offsetY = -6 + Math.sin(t * 1.3) * 3.2;
          emitParticle = 'star';
          emitIntervalMs = 740;
          break;
        }
        case 'magic': {
          const b = Math.sin(t * 2.3 * breathFreq);
          scaleX = 1 + 0.022 * b;
          scaleY = 1 - 0.022 * b;
          offsetY = -1.2 + Math.sin(t * 2.3) * 1.4;
          emitParticle = 'diamond';
          emitIntervalMs = 440;
          break;
        }
        case 'music': {
          const beat = Math.abs(Math.sin(t * 5.0));
          offsetY = -beat * 3.0;
          scaleX = 1 + 0.024 * (1 - beat);
          scaleY = 1 - 0.020 * (1 - beat);
          rotate = Math.sin(t * 2.5) * 0.028;
          emitParticle = 'note';
          emitIntervalMs = 520;
          break;
        }
        case 'type': {
          const tap = Math.abs(Math.sin(t * 10.5));
          offsetY = -tap * 1.5;
          scaleX = 1 + 0.020 * tap;
          scaleY = 1 - 0.020 * tap;
          emitParticle = 'keycap';
          emitIntervalMs = 340;
          break;
        }
        case 'breeze': {
          const sw = Math.sin(t * 1.8);
          offsetX = sw * 1.6;
          scaleX = 1 + 0.016 * Math.cos(t * 1.8);
          scaleY = 1 - 0.016 * Math.cos(t * 1.8);
          emitParticle = 'wind';
          emitIntervalMs = 460;
          break;
        }
        case 'smoke': {
          const p = Math.sin(t * 3.2 * breathFreq);
          scaleX = 1 + 0.024 * p;
          scaleY = 1 - 0.024 * p;
          offsetY = -Math.max(0, p) * 1.8;
          emitParticle = 'smoke';
          emitIntervalMs = 430;
          break;
        }
        default: {
          const b = Math.sin(t * 1.65 * breathFreq);
          scaleX = 1 + 0.020 * b;
          scaleY = 1 - 0.020 * b;
          emitParticle = 'star';
          emitIntervalMs = 1280;
          break;
        }
      }
      return {
        frameIdx: 0,
        scaleX,
        scaleY,
        offsetX: offsetX || 0,
        offsetY: offsetY || 0,
        rotate: rotate || 0,
        pivotY,
        done: false,
        emitParticle,
        emitIntervalMs,
        flipX: false,
        crossfadeMs: 0,
      };
    }

    const mod = MODULE_BY_KEY.get(modKey) || MODULE_BY_KEY.get('slime_idle');
    const n = Math.max(1, mod?.frames?.length || 1);
    const t = Math.max(0, elapsedMs) / 1000;
    let frameIdx = 0;
    let scaleX = 1;
    let scaleY = 1;
    let offsetX = 0;
    let offsetY = 0;
    let rotate = 0;
    let pivotY = 1; // 1 = anchored to ground/bottom, 0.5 = center, 0.1 = pinched top
    let done = false;
    let emitParticle = null; // null | 'heart' | 'star' | 'z'
    let emitIntervalMs = 460;
    let flipX = false;
    let crossfadeMs = CROSSFADE_MS_BY_MODULE[modKey] || 0;

    switch (modKey) {
      case 'slime_idle': {
        // Serene calm hold on f0: whisper-soft 60fps breathing (±1.5%, rotate=0; weightier 0.88x rhythm for Big Slime),
        // crisp ~150ms blink every ~4.8s, and rare ~10fps sparkle breath every ~7.5s.
        const breathFreq = isBigSlime ? 1.15 * 0.88 : 1.15;
        const b = Math.sin(t * breathFreq);
        scaleX = 1 + 0.015 * b;
        scaleY = 1 - 0.015 * b;
        const blinkCycle = t % 4.8;
        const breathCycle = t % 7.5;
        if (blinkCycle >= 4.65) {
          frameIdx = 2; // crisp 150ms natural blink
        } else if (breathCycle >= 7.10) {
          const u = breathCycle - 7.10;
          if (u < 0.10) frameIdx = 1;
          else if (u < 0.24) frameIdx = 3;
          else if (u < 0.34) frameIdx = 1;
          else frameIdx = 0;
        } else {
          frameIdx = 0;
        }
        break;
      }

      case 'slime_hop': {
        // v9 100%-forward monotonic hop sequence (skips f11 backward head-turn & redundant f7; 10f @ 12.5fps = 0.80s):
        // seq 0..2 (f0..f2, phase < 0.30) grounded anticipation, seq 3..7 (f3..f6,f8, 0.30..0.80) smooth 5.5px parabolic lift,
        // seq 8..9 (f9..f10, >= 0.80) grounded happy cushion & rebound; ZERO backward glance, minimal rock (<=0.012).
        const seq = n >= 12 ? SLIME_HOP_FORWARD_SEQ : Array.from({ length: n }, (_, i) => i);
        const seqLen = seq.length;
        const cycleDur = seqLen / SLIME_HOP_FPS;
        const phase = (t % cycleDur) / cycleDur;
        const seqIdx = Math.min(seqLen - 1, Math.floor(phase * seqLen));
        frameIdx = seq[seqIdx];
        const ramp = isPreview ? 1 : Math.max(0, Math.min(1, patrolRamp));
        if (phase < 0.30) {
          const u = phase / 0.30;
          const sq = Math.sin(u * Math.PI) * 0.020 * ramp;
          scaleX = 1 + sq;
          scaleY = 1 - sq;
          offsetY = 0;
          rotate = 0;
        } else if (phase < 0.80) {
          const hopPhase = (phase - 0.30) / 0.50;
          const lift = Math.sin(hopPhase * Math.PI);
          offsetY = -lift * 5.5 * ramp;
          const stretch = lift * 0.018 * ramp;
          scaleX = 1 - stretch * 0.75;
          scaleY = 1 + stretch;
          rotate = Math.sin(hopPhase * Math.PI * 2) * 0.011 * ramp;
        } else {
          const u = (phase - 0.80) / 0.20;
          const landSq = Math.sin(u * Math.PI) * Math.exp(-u * 1.4) * 0.022 * ramp;
          scaleX = 1 + landSq;
          scaleY = 1 - landSq;
          offsetY = 0;
          rotate = 0;
        }
        break;
      }

      case 'slime_melt': {
        // Calm attentive 8-frame typing-peek: crisp 180ms melt-in (f0->f1), then quiet resting holds
        // on f1/f4/f7 (~1.6–1.75s each) bridged by crisp 10–11fps glance/sparkle glides (f2,f3,f5,f6),
        // with tiny ±1.4% slow 60fps breathing and rotate=0 (ZERO jump back to f0).
        const introSec = 0.18;
        const b = Math.sin(t * 1.1);
        const bAtIntro = Math.sin(introSec * 1.1);
        if (t < introSec) {
          frameIdx = 0;
          const ease = smoothstep01(t / introSec);
          scaleX = 1 + (0.014 * bAtIntro + 0.008) * ease;
          scaleY = 1 - (0.014 * bAtIntro + 0.008) * ease;
        } else {
          const lt = (t - introSec) % 5.42;
          if (lt < 1.60) frameIdx = 1; // quiet left-glance hold (1.60s)
          else if (lt < 1.70) frameIdx = 2; // crisp 10fps ear-perk glide
          else if (lt < 1.80) frameIdx = 3; // crisp 10fps glance-right glide
          else if (lt < 3.55) frameIdx = 4; // cozy right-watch hold (1.75s)
          else if (lt < 3.64) frameIdx = 5; // crisp 11fps sparkle glide
          else if (lt < 3.74) frameIdx = 6; // crisp 10fps starry delight glide
          else frameIdx = 7; // calm happy smile hold (1.68s) -> loops to f1
          const settle = Math.exp(-(t - introSec) * 14) * 0.008;
          scaleX = 1 + 0.014 * b + settle;
          scaleY = 1 - 0.014 * b - settle;
        }
        break;
      }

      case 'slime_pet': {
        // v16 silky 8.5fps headpat purr + 90ms zero-dip morph on cohesive ^ w ^ sequence + 60fps purr squish wave:
        // Locked to cohesive ^ w ^ frames [0, 1, 2, 1, 0, 3, 6, 3] (zero face jump / eye flip).
        const petSeq = [0, 1, 2, 1, 0, 3, 6, 3];
        const fps = 8.5;
        const idx = Math.floor(t * fps) % petSeq.length;
        frameIdx = petSeq[idx];
        const env = isPreview ? 1 : smoothstep01(Math.min(1, t / 0.16));
        const wave = Math.sin(t * 4.4);
        scaleX = 1 + 0.020 * wave * env;
        scaleY = 1 - 0.020 * wave * env;
        rotate = 0;
        emitParticle = 'heart';
        emitIntervalMs = 520;
        break;
      }

      case 'slime_drag': {
        // Anchored right between ears + well-damped pendulum sway (supports explicit left/right facing)
        pivotY = 0.22;
        const activeFace = isPreview ? previewFacing : facing;
        flipX = activeFace < 0;
        const swing = isPreview ? Math.sin(t * 2.2) * 0.12 : pendulumAngle;
        const effSwing = flipX ? -swing : swing;
        const pickup = !isPreview ? Math.exp(-t * 16) * Math.sin(t * 26) * 0.06 : 0;
        rotate = swing;
        scaleY = 1.025 + 0.015 * Math.abs(Math.sin(t * 2.2)) + pickup;
        scaleX = 0.985 - 0.01 * Math.abs(Math.sin(t * 2.2)) - pickup * 0.7;
        if (effSwing < -0.10) frameIdx = 1;
        else if (effSwing > 0.10) frameIdx = 2;
        else frameIdx = (t % 2.8) > 2.2 ? 3 : 0;
        break;
      }

      case 'slime_bounce': {
        // v4 6-Frame 3-Way Directional Slime Physics:
        // f0=UP launch, f1=SIDE soar (right; flipped when left), f2=mid-air descent,
        // f3=pancake impact, f4=elastic rebound, f5=soft wobble settle
        const dir = throwDir === 'left' || throwDir === 'right' ? throwDir : 'up';
        const sideSign = dir === 'right' ? 1 : dir === 'left' ? -1 : 0;
        flipX = !isPreview && dir === 'left';

        if (!isPreview && airPhase === 'flying') {
          if (dir === 'up') {
            if (vy < -40) {
              frameIdx = 0; // UP launch stretch + vertical sparkle trail
              pivotY = 0.55;
              const upRatio = Math.min(1, Math.abs(vy) / 450);
              scaleY = 1.04 + 0.12 * upRatio;
              scaleX = 0.97 - 0.08 * upRatio;
              rotate = Math.max(-0.16, Math.min(0.16, vx * 0.00035));
              emitParticle = 'star';
            } else {
              frameIdx = 2; // mid-air descent
              pivotY = 0.58;
              const fallRatio = Math.min(1, Math.max(0, vy) / 450);
              scaleY = 1 + 0.08 * fallRatio;
              scaleX = 1 - 0.06 * fallRatio;
              rotate = Math.max(-0.18, Math.min(0.18, vx * 0.00042));
            }
          } else {
            if (vy < 120 && (Math.abs(vx) > 55 || vy < 80)) {
              frameIdx = 1; // SIDE soar comet (horizontally mirrored when dir === 'left')
              pivotY = 0.55;
              const spd = Math.hypot(vx, vy);
              const stretch = Math.min(0.12, spd * 0.00022);
              scaleX = 1 + stretch;
              scaleY = 1 - stretch * 0.65;
              const rawAngle = Math.atan2(vy, Math.max(80, Math.abs(vx))) * 0.32;
              rotate = Math.max(-0.26, Math.min(0.26, sideSign * rawAngle));
              if (spd > 180) emitParticle = 'star';
            } else {
              frameIdx = 2; // transition smoothly to descent near ground
              pivotY = 0.58;
              const fallRatio = Math.min(1, Math.max(0, vy) / 450);
              scaleY = 1 + 0.08 * fallRatio;
              scaleX = 1 - 0.06 * fallRatio;
              rotate = Math.max(-0.18, Math.min(0.18, vx * 0.00035));
            }
          }
          break;
        }
        if (!isPreview && airPhase === 'landing') {
          const imp = Math.max(0.30, Math.min(1.0, impactStrength));
          const massMul = isBigSlime ? 1.12 : 1.0;
          const landDur = 0.90;
          const lt = Math.min(t, landDur);
          if (t >= landDur) done = true;
          if (lt < 0.22) {
            const u = lt / 0.22;
            frameIdx = 3; // pancake impact
            const damp = Math.exp(-u * 3.8);
            scaleX = 1 + 0.16 * imp * massMul * damp;
            scaleY = 1 - 0.18 * imp * massMul * damp;
            if (sideSign !== 0) {
              offsetX = sideSign * (1 - Math.exp(-u * 3.2)) * 5 * imp;
              rotate = sideSign * 0.10 * imp * damp;
            }
          } else if (lt < 0.50) {
            const u = (lt - 0.22) / 0.28;
            frameIdx = 4; // elastic rebound
            const arc = Math.sin(u * Math.PI);
            offsetY = -arc * (10 * imp);
            scaleY = 1 + 0.09 * imp * arc;
            scaleX = 1 - 0.06 * imp * arc;
            if (sideSign !== 0) {
              offsetX = sideSign * (1 - u) * 5 * imp;
              rotate = sideSign * 0.06 * imp * (1 - u);
            }
          } else {
            const u = (lt - 0.50) / 0.40;
            frameIdx = 5; // soft wobble settle -> exact (1, 1, 0) into M01
            const env = Math.max(0, 1 - u);
            const wob = Math.exp(-u * 5.2) * Math.cos(u * 13) * env;
            scaleX = 1 + 0.07 * imp * wob;
            scaleY = 1 - 0.07 * imp * wob;
            rotate = sideSign * 0.03 * imp * wob;
          }
          break;
        }
        // Full 7-beat cohesive showcase (review wall / menu preview): UP -> RIGHT -> LEFT (flipped!) -> descent -> pancake -> rebound -> settle
        const totalDur = 2.84;
        const localT = isPreview ? t % totalDur : Math.min(t, totalDur);
        if (!isPreview && t >= totalDur) done = true;
        const pFlip = (isPreview ? previewFacing : facing) < 0;
        if (localT < 0.40) {
          const u = localT / 0.40;
          frameIdx = 0; // UP toss
          flipX = false;
          offsetY = -Math.sin(u * Math.PI * 0.65) * 20;
          scaleY = 1.09;
          scaleX = 0.92;
          emitParticle = 'star';
        } else if (localT < 0.82) {
          const u = (localT - 0.40) / 0.42;
          frameIdx = 1; // RIGHT soar
          flipX = false;
          offsetX = (u - 0.5) * 18;
          offsetY = -18 + u * 5;
          scaleX = 1.08;
          scaleY = 0.94;
          rotate = -0.10 + u * 0.20;
          emitParticle = 'star';
        } else if (localT < 1.24) {
          const u = (localT - 0.82) / 0.42;
          frameIdx = 1; // LEFT soar (explicitly mirrored!)
          flipX = true;
          offsetX = (0.5 - u) * 18;
          offsetY = -18 + u * 5;
          scaleX = 1.08;
          scaleY = 0.94;
          rotate = 0.10 - u * 0.20;
          emitParticle = 'star';
        } else if (localT < 1.58) {
          const u = (localT - 1.24) / 0.34;
          frameIdx = 2; // descent
          flipX = pFlip;
          offsetX = (pFlip ? -9 : 9) * (1 - u);
          offsetY = -12 * (1 - u * u);
          scaleY = 1.05;
          scaleX = 0.96;
        } else if (localT < 1.84) {
          const u = (localT - 1.58) / 0.26;
          frameIdx = 3; // pancake
          flipX = pFlip;
          const damp = Math.exp(-u * 4.0);
          scaleX = 1 + 0.15 * damp;
          scaleY = 1 - 0.17 * damp;
        } else if (localT < 2.24) {
          const u = (localT - 1.84) / 0.40;
          frameIdx = 4; // elastic rebound
          flipX = pFlip;
          const arc = Math.sin(u * Math.PI);
          offsetY = -arc * 12;
          scaleY = 1 + 0.08 * arc;
          scaleX = 1 - 0.06 * arc;
        } else {
          const u = (localT - 2.24) / 0.60;
          frameIdx = 5; // soft settle
          flipX = pFlip;
          const env = Math.max(0, 1 - u);
          const wob = Math.exp(-u * 5.2) * Math.cos(u * 13) * env;
          scaleX = 1 + 0.07 * wob;
          scaleY = 1 - 0.07 * wob;
        }
        break;
      }

      case 'slime_shock': {
        // v5 8-frame smooth startle arc (~2.45s cycle in preview, clean finish when played):
        // 0..0.24s crisp puff (f0->f1->f2 w/ 6px hop on f0-f1), 0.24..0.52s f2 peak hold,
        // 0.52..1.32s matched-pair f3<->f4 shiver (~8.5fps, ZERO eye/icon strobe) + 0.7px shiver,
        // 1.32..1.62s progressive deflate (f5->f6), 1.62..2.45s calm recovery (f6->f7) w/ 35ms cross-fade.
        const totalDur = 2.45;
        const localT = isPreview ? t % totalDur : Math.min(t, totalDur);
        if (!isPreview && t >= totalDur) done = true;
        if (localT < 0.16) {
          frameIdx = localT < 0.08 ? 0 : 1;
          const u = localT / 0.16;
          const hop = Math.sin(u * Math.PI);
          offsetY = -hop * 6;
          scaleY = 1 + 0.04 * hop;
          scaleX = 1 - 0.03 * hop;
        } else if (localT < 0.52) {
          frameIdx = 2; // full fluffy puff + readable '!'
          const popU = Math.min(1, (localT - 0.16) / 0.12);
          const pop = Math.sin(popU * Math.PI) * 0.035;
          scaleX = 1 + pop;
          scaleY = 1 + pop * 0.7;
        } else if (localT < 1.32) {
          const shiverT = localT - 0.52;
          frameIdx = Math.floor(shiverT * 8.5) % 2 === 0 ? 3 : 4; // strict matched-pair f3 <-> f4 only
          offsetX = Math.sin(shiverT * 44) * 0.7;
          scaleX = 1 + 0.012 * Math.sin(shiverT * 20);
          scaleY = 1 - 0.012 * Math.sin(shiverT * 20);
        } else if (localT < 1.46) {
          frameIdx = 5; // progressive half-deflate
          const u = (localT - 1.32) / 0.14;
          scaleX = 1 + 0.015 * (1 - u);
          scaleY = 1 - 0.015 * (1 - u);
        } else if (localT < 1.98) {
          frameIdx = 6; // smooth droopy-eared apologetic hold
          const u = (localT - 1.46) / 0.52;
          const sigh = Math.sin(u * Math.PI) * 0.012;
          scaleX = 1 + sigh;
          scaleY = 1 - sigh;
        } else {
          frameIdx = 7; // calm recovery bridging cleanly to M01 at exact (1, 1, 0)
          const u = (localT - 1.98) / 0.47;
          const env = Math.max(0, 1 - u);
          const damp = Math.exp(-u * 5.0) * Math.sin(u * 8) * env;
          scaleX = 1 + 0.012 * damp;
          scaleY = 1 - 0.012 * damp;
        }
        break;
      }

      case 'star_transform': {
        // Cinematic high-FPS C1 Star Transform with crisp starburst pop & clean settle
        const seg = isPreview ? [0.40, 0.26, 0.30, 0.94] : [0.18, 0.16, 0.18, 0.24];
        const total = seg[0] + seg[1] + seg[2] + seg[3];
        const localT = isPreview ? t % total : Math.min(t, total);
        if (!isPreview && t >= total) done = true;
        const evalT = reverse ? Math.max(0, total - localT) : localT;

        if (evalT < seg[0]) {
          const u = evalT / seg[0];
          frameIdx = 0;
          offsetY = -u * 5;
          scaleX = 1 + 0.03 * Math.sin(u * Math.PI * 3);
          scaleY = 1 - 0.03 * Math.sin(u * Math.PI * 3);
        } else if (evalT < seg[0] + seg[1]) {
          const u = (evalT - seg[0]) / seg[1];
          frameIdx = 1;
          pivotY = 0.5;
          const pop = 1.02 + 0.16 * Math.sin(u * Math.PI);
          scaleX = pop;
          scaleY = pop;
          rotate = (u - 0.5) * 0.18;
          emitParticle = 'star';
          emitIntervalMs = 260;
        } else if (evalT < seg[0] + seg[1] + seg[2]) {
          const u = (evalT - seg[0] - seg[1]) / seg[2];
          frameIdx = 2;
          pivotY = 0.5;
          scaleX = 1.04 - 0.04 * u;
          scaleY = 1.04 - 0.04 * u;
          offsetY = -4 * (1 - u);
          emitParticle = 'star';
          emitIntervalMs = 260;
        } else {
          const u = (evalT - seg[0] - seg[1] - seg[2]) / seg[3];
          frameIdx = 3;
          const env = Math.max(0, 1 - u);
          const land = Math.exp(-u * 7) * Math.sin(u * 12) * env;
          scaleX = 1 + 0.05 * land;
          scaleY = 1 - 0.05 * land;
        }
        break;
      }

      case 'd1_idle': {
        // Serene rock-steady clasped-hands stance: whisper-soft ±0.6% chest breathing (1.05 rad/s, rotate=0),
        // calm hold on f0 with smooth high-FPS breeze drift (~6.8s) & peaceful blink (~5.2s).
        const b = Math.sin(t * 1.05);
        scaleY = 1 + 0.006 * b;
        scaleX = 1 - 0.003 * b;
        const blinkCycle = t % 5.2;
        const breezeCycle = t % 6.8;
        if (blinkCycle >= 5.05) {
          frameIdx = 2; // peaceful 150ms blink
        } else if (breezeCycle >= 6.15) {
          const u = breezeCycle - 6.15;
          if (u < 0.16) frameIdx = 1;
          else if (u < 0.42) frameIdx = 3;
          else if (u < 0.56) frameIdx = 1;
          else frameIdx = 0;
        } else {
          frameIdx = 0;
        }
        break;
      }

      case 'd1_walk': {
        // Silky high-FPS (12 fps) 8-frame one-way natural stroll matched to stride length, subtle 0.9px step bounce & near-zero rock (<=0.008)
        const fps = 12;
        const cycleDur = n / fps;
        const phase = (t % cycleDur) / cycleDur;
        frameIdx = Math.min(n - 1, Math.floor(phase * n));
        const ramp = isPreview ? 1 : Math.max(0, Math.min(1, patrolRamp));
        offsetY = -Math.abs(Math.sin(phase * Math.PI * 2)) * 0.9 * ramp;
        rotate = (0.003 + Math.sin(phase * Math.PI * 2) * 0.0045) * ramp;
        break;
      }

      case 'd1_work': {
        // Focused steady casting: virtually still torso (<=0.005), calm ±0.7% breathing, wand sparkle pulse every ~2.2s
        const b = Math.sin(t * 1.25);
        scaleY = 1 + 0.007 * b;
        scaleX = 1 - 0.004 * b;
        rotate = Math.sin(t * 1.1) * 0.004;
        const pulse = t % 2.2;
        if (pulse < 1.62) frameIdx = 0;
        else if (pulse < 1.74) frameIdx = 1;
        else if (pulse < 1.94) frameIdx = 2;
        else if (pulse < 2.08) frameIdx = 3;
        else frameIdx = 1;
        emitParticle = 'star';
        emitIntervalMs = 950;
        break;
      }

      case 'd1_cheer': {
        // Crisp high-FPS joyful celebration hop settling cleanly without lingering wobble
        const dur = 1.05;
        const u = (t % dur) / dur;
        if (u < 0.16) {
          const p = u / 0.16;
          frameIdx = 0;
          scaleY = 1 - 0.045 * Math.sin(p * Math.PI);
          scaleX = 1 + 0.035 * Math.sin(p * Math.PI);
        } else if (u < 0.44) {
          const p = (u - 0.16) / 0.28;
          frameIdx = 1;
          offsetY = -Math.sin(p * Math.PI * 0.5) * 9.5;
          scaleY = 1.03;
          scaleX = 0.98;
          emitParticle = 'star';
          emitIntervalMs = 460;
        } else if (u < 0.72) {
          const p = (u - 0.44) / 0.28;
          frameIdx = 2;
          offsetY = -Math.cos(p * Math.PI * 0.5) * 9.5;
          rotate = Math.sin(p * Math.PI) * 0.022;
          emitParticle = 'star';
          emitIntervalMs = 460;
        } else {
          const p = (u - 0.72) / 0.28;
          frameIdx = 3;
          const env = Math.max(0, 1 - p);
          const damp = Math.exp(-p * 6.5) * Math.sin(p * 10) * env;
          scaleX = 1 + 0.04 * damp;
          scaleY = 1 - 0.04 * damp;
        }
        break;
      }

      case 'c2_moon': {
        // Serene meditation: slow dreamy levitation (-5 ± 2.4px), minimal tilt (<=0.012), calm hold + sparse stardust
        pivotY = 0.5;
        offsetY = -5 + Math.sin(t * 1.05) * 2.4;
        rotate = Math.sin(t * 0.85) * 0.011;
        const cycle = t % 4.6;
        if (cycle < 2.8) frameIdx = 0;
        else if (cycle < 3.0) frameIdx = 1;
        else if (cycle < 4.1) frameIdx = 2;
        else if (cycle < 4.35) frameIdx = 3;
        else frameIdx = 1;
        emitParticle = 'star';
        emitIntervalMs = 1100;
        break;
      }

      case 'c3_box': {
        // Quick crisp pop-open intro (f0->f1->f2 in ~0.55s), then stays quietly open peeking with ±0.8% breath & rare wink (~3.2s)
        const loopT = isPreview ? t % 6.2 : t;
        if (loopT < 0.28) {
          frameIdx = 0;
          const u = loopT / 0.28;
          rotate = Math.sin(u * Math.PI * 2) * 0.022;
          scaleY = 1 - 0.015 * Math.sin(u * Math.PI);
        } else if (loopT < 0.55) {
          const u = (loopT - 0.28) / 0.27;
          frameIdx = 1;
          scaleY = 1 + 0.04 * Math.sin(u * Math.PI);
          scaleX = 1 - 0.025 * Math.sin(u * Math.PI);
        } else {
          const openT = loopT - 0.55;
          const winkCycle = openT % 3.2;
          frameIdx = winkCycle >= 2.84 ? 3 : 2;
          const b = Math.sin(openT * 1.15);
          scaleY = 1 + 0.008 * b;
          scaleX = 1 - 0.006 * b;
        }
        break;
      }

      case 'c4_sleep': {
        // Ultra-peaceful slow breathing (1.0 rad/s, ±1.5%, rotate=0), slow calm hold, gentle Zzz every ~1.9s
        const b = Math.sin(t * 1.0);
        scaleX = 1 + 0.015 * b;
        scaleY = 1 - 0.013 * b;
        const sleepCycle = t % 5.6;
        if (sleepCycle < 2.2) frameIdx = 0;
        else if (sleepCycle < 2.55) frameIdx = 1;
        else if (sleepCycle < 4.55) frameIdx = 2;
        else if (sleepCycle < 5.25) frameIdx = 3;
        else frameIdx = 1;
        emitParticle = 'z';
        emitIntervalMs = 1900;
        break;
      }

      case 'd1_drag': {
        // Collar-lifted D1 catgirl dangling smoothly with higher damping & explicit left/right facing support
        pivotY = 0.16;
        const activeFace = isPreview ? previewFacing : facing;
        flipX = activeFace < 0;
        const swing = isPreview ? Math.sin(t * 2.1) * 0.12 : pendulumAngle;
        const effSwing = flipX ? -swing : swing;
        const pickup = !isPreview ? Math.exp(-t * 16) * Math.sin(t * 24) * 0.035 : 0;
        rotate = swing;
        scaleY = 1.012 + 0.008 * Math.abs(Math.sin(t * 2.1)) + pickup;
        scaleX = 0.992 - 0.006 * Math.abs(Math.sin(t * 2.1)) - pickup * 0.6;
        if (effSwing < -0.085) frameIdx = 1;
        else if (effSwing > 0.085) frameIdx = 2;
        else frameIdx = (t % 2.8) > 2.25 ? 3 : 0;
        break;
      }

      case 'd1_fall_land': {
        // v4 6-Frame 3-Way Directional D1 Catgirl Physics:
        // f0=UP launch, f1=SIDE soar (right; flipped when left), f2=graceful descent,
        // f3=cushioned crouch, f4=directional skid/balance recovery, f5=graceful stand-up smile
        const dir = throwDir === 'left' || throwDir === 'right' ? throwDir : 'up';
        const isSide = dir === 'left' || dir === 'right';
        const sideSign = dir === 'right' ? 1 : dir === 'left' ? -1 : 0;
        flipX = !isPreview && dir === 'left';

        if (!isPreview && airPhase === 'flying') {
          pivotY = 0.5;
          if (!isSide) {
            if (vy < -40) {
              frameIdx = 0; // UP launch stretch + vertical sparkle trail
              const upRatio = Math.min(1, Math.abs(vy) / 450);
              scaleY = 1.02 + 0.05 * upRatio;
              scaleX = 0.99 - 0.03 * upRatio;
              rotate = Math.max(-0.14, Math.min(0.14, vx * 0.0003));
              emitParticle = 'star';
            } else {
              frameIdx = 2; // graceful mid-air descent
              scaleY = 1.025;
              scaleX = 0.985;
              rotate = Math.max(-0.16, Math.min(0.16, vx * 0.00036));
              emitParticle = 'star';
            }
          } else {
            if (vy < 120 && (Math.abs(vx) > 55 || vy < 80)) {
              frameIdx = 1; // SIDE soar (horizontally mirrored when dir === 'left')
              const spd = Math.hypot(vx, vy);
              const stretch = Math.min(0.06, spd * 0.00012);
              scaleX = 1 + stretch;
              scaleY = 1 - stretch * 0.5;
              const rawAngle = Math.atan2(vy, Math.max(90, Math.abs(vx))) * 0.25;
              rotate = Math.max(-0.22, Math.min(0.22, sideSign * rawAngle));
              emitParticle = 'star';
            } else {
              frameIdx = 2; // graceful mid-air descent near ground
              scaleY = 1.025;
              scaleX = 0.985;
              rotate = Math.max(-0.16, Math.min(0.16, vx * 0.00034));
              emitParticle = 'star';
            }
          }
          break;
        }
        if (!isPreview && airPhase === 'landing') {
          const imp = Math.max(0.32, Math.min(1.0, impactStrength));
          if (isSide) {
            const landDur = 0.96;
            const lt = Math.min(t, landDur);
            if (t >= landDur) done = true;
            if (lt < 0.24) {
              const u = lt / 0.24;
              frameIdx = 3; // cushioned landing crouch
              const sq = Math.sin(u * Math.PI);
              scaleY = 1 - 0.08 * imp * sq;
              scaleX = 1 + 0.06 * imp * sq;
              rotate = sideSign * 0.07 * imp * (1 - u * 0.3);
            } else if (lt < 0.62) {
              const u = (lt - 0.24) / 0.38;
              frameIdx = 4; // directional skid/balance recovery
              const brace = Math.exp(-u * 3.2);
              scaleY = 1 - 0.03 * imp * brace;
              scaleX = 1 + 0.03 * imp * brace;
              rotate = sideSign * 0.055 * imp * brace;
              offsetX = sideSign * Math.sin(u * Math.PI) * 2.5 * imp;
            } else {
              const u = (lt - 0.62) / 0.34;
              frameIdx = 5; // graceful stand-up smile -> exact (1, 1, 0) into M09
              const env = Math.max(0, 1 - u);
              const damp = Math.exp(-u * 5.8) * Math.sin(u * 10) * env;
              scaleY = 1 + 0.03 * imp * damp;
              scaleX = 1 - 0.02 * imp * damp;
            }
          } else {
            const landDur = 0.78;
            const lt = Math.min(t, landDur);
            if (t >= landDur) done = true;
            if (lt < 0.30) {
              const u = lt / 0.30;
              frameIdx = 3; // cushioned landing crouch
              const sq = Math.sin(u * Math.PI);
              scaleY = 1 - 0.08 * imp * sq;
              scaleX = 1 + 0.06 * imp * sq;
            } else {
              const u = (lt - 0.30) / 0.48;
              frameIdx = 5; // graceful stand-up smile cleanly skipping side skid
              const env = Math.max(0, 1 - u);
              const damp = Math.exp(-u * 5.8) * Math.sin(u * 10) * env;
              scaleY = 1 + 0.03 * imp * damp;
              scaleX = 1 - 0.02 * imp * damp;
            }
          }
          break;
        }
        // Full 7-beat cohesive showcase (review wall / menu preview): UP -> RIGHT -> LEFT (flipped!) -> descent -> crouch -> skid -> stand-up
        const totalDur = 2.96;
        const localT = isPreview ? t % totalDur : Math.min(t, totalDur);
        if (!isPreview && t >= totalDur) done = true;
        const pFlip = (isPreview ? previewFacing : facing) < 0;
        const pSign = pFlip ? -1 : 1;
        if (localT < 0.42) {
          const u = localT / 0.42;
          frameIdx = 0; // UP launch
          flipX = false;
          offsetY = -Math.sin(u * Math.PI * 0.65) * 18;
          scaleY = 1.03;
          scaleX = 0.98;
          emitParticle = 'star';
        } else if (localT < 0.86) {
          const u = (localT - 0.42) / 0.44;
          frameIdx = 1; // RIGHT soar
          flipX = false;
          offsetX = (u - 0.5) * 18;
          offsetY = -16 + u * 5;
          scaleX = 1.04;
          scaleY = 0.97;
          rotate = -0.08 + u * 0.16;
          emitParticle = 'star';
        } else if (localT < 1.30) {
          const u = (localT - 0.86) / 0.44;
          frameIdx = 1; // LEFT soar (explicitly mirrored!)
          flipX = true;
          offsetX = (0.5 - u) * 18;
          offsetY = -16 + u * 5;
          scaleX = 1.04;
          scaleY = 0.97;
          rotate = 0.08 - u * 0.16;
          emitParticle = 'star';
        } else if (localT < 1.68) {
          const u = (localT - 1.30) / 0.38;
          frameIdx = 2; // graceful descent
          flipX = pFlip;
          offsetX = pSign * 9 * (1 - u);
          offsetY = -11 * (1 - u * u);
          scaleY = 1.025;
          scaleX = 0.985;
          emitParticle = 'star';
        } else if (localT < 2.02) {
          const u = (localT - 1.68) / 0.34;
          frameIdx = 3; // cushioned crouch
          flipX = pFlip;
          const sq = Math.sin(u * Math.PI);
          scaleY = 1 - 0.07 * sq;
          scaleX = 1 + 0.05 * sq;
        } else if (localT < 2.42) {
          const u = (localT - 2.02) / 0.40;
          frameIdx = 4; // directional skid/balance
          flipX = pFlip;
          const brace = Math.exp(-u * 3.0);
          rotate = pSign * 0.05 * brace;
          offsetX = pSign * Math.sin(u * Math.PI) * 3;
        } else {
          const u = (localT - 2.42) / 0.54;
          frameIdx = 5; // stand-up smile
          flipX = pFlip;
          const env = Math.max(0, 1 - u);
          const damp = Math.exp(-u * 5.5) * Math.sin(u * 10) * env;
          scaleY = 1 + 0.03 * damp;
          scaleX = 1 - 0.02 * damp;
        }
        break;
      }

      case 'big_slime_split': {
        // v13 M18 Big Slime Split (8 frames):
        // Live split stage (0..0.62s: strictly f0 puff -> f1 jiggly bulge -> f2 stretching bud; NEVER draws baked-2-slime f3!),
        // live merge stage (0..0.85s: f6->f7 glow), or cohesive 3.0s 8-frame showcase (review wall / preview).
        flipX = (isPreview ? previewFacing : facing) < 0;
        if (!isPreview && splitStage === 'split') {
          const splitDur = 0.62;
          const lt = Math.min(t, splitDur);
          if (t >= splitDur) done = true;
          if (lt < 0.16) {
            frameIdx = 0;
            const u = lt / 0.16;
            scaleX = 1 + 0.018 * Math.sin(u * Math.PI);
            scaleY = 1 - 0.018 * Math.sin(u * Math.PI);
          } else if (lt < 0.40) {
            frameIdx = 1; // jiggly bulge vibration
            offsetX = Math.sin((lt - 0.16) * 46) * 0.85;
            scaleX = 1.045;
            scaleY = 0.955;
          } else {
            frameIdx = 2; // stretching jelly bud (1 single connected blob — POP hands off cleanly to slime_idle + live mini!)
            const u = (lt - 0.40) / 0.22;
            scaleX = 1.05 + 0.03 * Math.sin(u * Math.PI);
            scaleY = 0.96 - 0.02 * Math.sin(u * Math.PI);
            emitParticle = 'star';
            emitIntervalMs = 200;
          }
          break;
        }
        if (!isPreview && splitStage === 'merge') {
          const mergeDur = 0.85;
          const lt = Math.min(t, mergeDur);
          if (t >= mergeDur) done = true;
          if (lt < 0.40) {
            frameIdx = 6; // joyful jelly merge hug
            const u = lt / 0.40;
            scaleX = 1 + 0.05 * Math.sin(u * Math.PI);
            scaleY = 1 - 0.05 * Math.sin(u * Math.PI);
            emitParticle = 'star';
            emitIntervalMs = 260;
          } else {
            frameIdx = 7; // re-unified happy glow settling cleanly to (1, 1, 0)
            const u = (lt - 0.40) / 0.45;
            const env = Math.max(0, 1 - u);
            const damp = Math.exp(-u * 5.2) * Math.sin(u * 10) * env;
            scaleX = 1 + 0.035 * damp;
            scaleY = 1 - 0.035 * damp;
          }
          break;
        }
        // Full 3.0s 8-frame cohesive showcase (review wall)
        const totalDur = 3.0;
        const localT = isPreview ? t % totalDur : Math.min(t, totalDur);
        if (!isPreview && t >= totalDur) done = true;
        if (localT < 0.25) {
          frameIdx = 0;
          scaleX = 1 + 0.012 * Math.sin((localT / 0.25) * Math.PI);
          scaleY = 1 - 0.012 * Math.sin((localT / 0.25) * Math.PI);
        } else if (localT < 0.60) {
          frameIdx = 1;
          offsetX = Math.sin((localT - 0.25) * 42) * 0.8;
          scaleX = 1.04;
          scaleY = 0.96;
        } else if (localT < 0.90) {
          frameIdx = 2;
          scaleX = 1.048;
          scaleY = 0.96;
        } else if (localT < 1.25) {
          frameIdx = 3;
          const u = (localT - 0.90) / 0.35;
          scaleY = 1 + 0.04 * Math.sin(u * Math.PI);
          scaleX = 1 - 0.028 * Math.sin(u * Math.PI);
          emitParticle = 'star';
          emitIntervalMs = 240;
        } else if (localT < 1.70) {
          frameIdx = 4;
          const u = (localT - 1.25) / 0.45;
          offsetY = -Math.sin(u * Math.PI) * 5;
        } else if (localT < 2.15) {
          frameIdx = 5;
          const u = (localT - 1.70) / 0.45;
          scaleX = 1 + 0.018 * Math.sin(u * Math.PI);
          scaleY = 1 - 0.018 * Math.sin(u * Math.PI);
          emitParticle = 'heart';
          emitIntervalMs = 420;
        } else if (localT < 2.55) {
          frameIdx = 6;
          const u = (localT - 2.15) / 0.40;
          scaleX = 1 + 0.045 * Math.sin(u * Math.PI);
          scaleY = 1 - 0.045 * Math.sin(u * Math.PI);
        } else {
          frameIdx = 7;
          const u = (localT - 2.55) / 0.45;
          const env = Math.max(0, 1 - u);
          const damp = Math.exp(-u * 5.0) * Math.sin(u * 9) * env;
          scaleX = 1 + 0.03 * damp;
          scaleY = 1 - 0.03 * damp;
          emitParticle = 'star';
          emitIntervalMs = 360;
        }
        break;
      }

      case 'slime_stack': {
        // v11 M19 Modular Slime-Stacking Choreography (8 frames):
        // f0/f1 = stack_base, f2/f3 = stack_mid, f4/f5 = stack_top, f6/f7 = stack_crushed (Big-on-Mini pancake!)
        if (isPreview || !stackRole) {
          const previewFrames = Math.min(8, n);
          frameIdx = Math.floor(t * 2.2) % previewFrames;
          const b = Math.sin(t * 2.2);
          scaleX = 1 + 0.02 * b;
          scaleY = 1 - 0.02 * b;
          if (frameIdx >= 6) {
            offsetX = Math.sin(t * 28) * 0.95;
            const strain = Math.abs(Math.sin(t * 7.5));
            scaleX = 1.03 + 0.02 * strain;
            scaleY = 0.96 - 0.02 * strain;
            emitParticle = 'sweat';
            emitIntervalMs = 520;
          } else if (frameIdx === 4 || frameIdx === 5) {
            offsetY = -Math.max(0, Math.sin(t * 2.4)) * 1.4;
            emitParticle = 'star';
            emitIntervalMs = 820;
          }
          break;
        }
        const sq = Math.max(-0.85, Math.min(1.35, Number(stackSquish) || 0));
        const sw = Number(stackSway) || 0;
        const tier = Math.max(0, Number(stackTier) || 0);
        if (stackRole === 'base') {
          frameIdx = Math.floor(t * 1.7) % 2;
          const b = Math.sin(t * (isBigSlime ? 1.55 : 1.75));
          scaleX = (1 + 0.022 * b) * (1 + 0.24 * sq);
          scaleY = (1 - 0.022 * b) * (1 - 0.22 * sq);
          rotate = sw * 0.16;
        } else if (stackRole === 'mid') {
          const mt = t + tier * 0.45;
          frameIdx = 2 + (Math.floor(mt * 1.7) % 2);
          const b = Math.sin(mt * 1.85);
          scaleX = (1 + 0.022 * b) * (1 + 0.24 * sq);
          scaleY = (1 - 0.022 * b) * (1 - 0.22 * sq);
          rotate = sw;
        } else if (stackRole === 'top') {
          const tt = t + tier * 0.35;
          frameIdx = 4 + (Math.floor(tt * 2.1) % 2);
          const bob = Math.sin(tt * 2.4);
          offsetY = -Math.max(0, bob) * 1.4;
          const b = Math.sin(tt * 2.1);
          scaleX = (1 + 0.024 * b) * (1 + 0.28 * sq);
          scaleY = (1 - 0.024 * b) * (1 - 0.26 * sq);
          rotate = sw;
          emitParticle = Math.floor(tt * 0.5) % 2 === 0 ? 'star' : 'heart';
          emitIntervalMs = 1550;
        } else {
          // 'crushed' — comical ultra-flat pancake straining with micro-tremble & cyan pixel sweat-drops!
          frameIdx = 6 + (Math.floor(t * 4.6) % 2);
          offsetX = Math.sin(t * 28) * 1.15;
          const strain = Math.abs(Math.sin(t * 7.5));
          scaleX = (1.03 + 0.025 * strain) * (1 + 0.24 * sq);
          scaleY = (0.96 - 0.025 * strain) * (1 - 0.20 * sq);
          rotate = sw * 0.12;
          emitParticle = 'sweat';
          emitIntervalMs = 620;
        }
        break;
      }

      default: {
        const fps = Math.max(1, mod?.fps || 6);
        frameIdx = Math.floor(t * fps) % n;
      }
    }

    frameIdx = Math.max(0, Math.min(n - 1, frameIdx));
    const effFacing = isPreview ? previewFacing : facing;
    flipX = computeSpriteFlip(modKey, frameIdx, effFacing, {
      isPreview,
      airPhase,
      throwDir,
      chFlipX: flipX,
    });
    return {
      frameIdx,
      scaleX,
      scaleY,
      offsetX: offsetX || 0,
      offsetY: offsetY || 0,
      rotate: rotate || 0,
      pivotY,
      done,
      emitParticle,
      emitIntervalMs,
      flipX,
      crossfadeMs,
    };
  }

  let cfg = {
    enabled: true,
    initialForm: 'big_slime',
    enableCatgirl: false,
    enableTestMenu: false,
    displaySize: 84,
    slimeScale: 0.80,
    bigSlimeScale: 1.32,
    catgirlScale: 1.28,
    slimeTheme: 'starlight',
    showHabitatProp: true,
    autoBehavior: true,
    calmMode: false,
    idleSleepSec: 90,
    ...(config?.pet || {}),
  };
  cfg.enableCatgirl = Boolean(cfg.enableCatgirl);
  cfg.enableTestMenu = Boolean(cfg.enableTestMenu);
  cfg.calmMode = Boolean(cfg.calmMode);
  cfg.slimeTheme = normalizeSlimeTheme(cfg.slimeTheme);

  function getFormDisplaySize(form) {
    const mul =
      form === 'catgirl'
        ? Number(cfg.catgirlScale) || 1.28
        : form === 'big_slime'
          ? Number(cfg.bigSlimeScale) || 1.32
          : Number(cfg.slimeScale) || 0.80;
    return Math.max(36, Math.round(cfg.displaySize * mul));
  }

  function getSubagentDisplaySize() {
    return Math.max(30, Math.round(cfg.displaySize * 0.50)); // ~42px at 84px default
  }

  function getStagePad(form) {
    return Math.round(getFormDisplaySize(form) * 0.45);
  }

  function computeNextWanderDelayMs(isInitial = false) {
    if (cfg.calmMode) {
      return isInitial
        ? 24000 + Math.random() * 14000
        : 30000 + Math.random() * 30000;
    }
    return isInitial
      ? 8000 + Math.random() * 5000
      : 10000 + Math.random() * 8000;
  }

  let mounted = false;
  let rafId = 0;
  let abortCtl = null;
  let resizeObs = null;
  let hostObs = null;

  let stageEl = null;
  let petCanvas = null;
  let petCtx = null;
  let petHitEl = null;
  let propCanvas = null;
  let propCtx = null;
  let menuEl = null;

  let atlasImg = null;
  let atlasReady = false;
  let eggsImg = null;
  let eggsReady = false;
  const themedAtlasCache = new Map();
  const themedEggsAtlasCache = new Map();
  let stageWidth = 640;
  const STAGE_HEIGHT = 176;
  const WRAP_DUR_MS = 220;
  const MAX_SUBAGENTS = 99;
  let nextSubagentSeq = 0;
  let nextStackSeq = 0;
  let lastRandomEggId = '';
  let lastDuoKind = '';
  let lastDuoSubId = null;
  let lastValidAnchorRect = null;
  let lastValidAnchorTs = 0;
  let lastStageBox = { left: NaN, top: NaN, width: NaN };
  let lastKnownLightBg = null;
  let anchorResizeObs = null;
  let observedAnchorEl = null;
  let lastAnchorHref = '';
  let lastStageSyncTs = 0;
  let lastStageWidth = 0;

  const requestedForm =
    cfg.initialForm === 'catgirl' || cfg.initialForm === 'big_slime' || cfg.initialForm === 'slime'
      ? cfg.initialForm
      : 'big_slime';
  const initialForm = requestedForm === 'catgirl' && !cfg.enableCatgirl ? 'big_slime' : requestedForm;
  const state = {
    form: initialForm,
    moduleKey: initialForm === 'catgirl' ? 'd1_idle' : 'slime_idle',
    moduleStartMs: performance.now(),
    frameIdx: 0,
    reverse: false,
    lockedUntil: 0,
    manualLock: false,
    afterOnce: null,
    // Live AGY host model/tier & max-tier Saturn star-ring state (v14)
    hostModelName: '',
    hostModelTheme: 'starlight',
    hostModelTier: '',
    colorOverrideMode: 'model', // 'model' | 'starlight'
    maxTierHalo: false,
    starRingAlpha: 0,
    hostTrackedSubagents: new Map(),
    hostSubagentHydrated: false,
    hostConversationId: null,
    // 2D physics relative to stage bottom
    x: 180,
    y: 0,
    vx: 0,
    vy: 0,
    facing: 1,
    renderSize: getFormDisplaySize(initialForm),
    transformFromSize: getFormDisplaySize('slime'),
    transformToSize: getFormDisplaySize('catgirl'),
    splitStage: 'preview', // 'preview' | 'split' | 'merge'
    subagents: [], // Persistent independent interactive mini-slime subagent avatars (up to 99!)
    stacks: [], // Persistent modular infinite slime towers (M19 slime_stack)
    stackId: null,
    stackRole: null, // null | 'base' | 'mid' | 'top' | 'crushed'
    stackTier: 0,
    stackSquish: 0,
    stackSquishAmp: 0,
    stackSquishStartMs: 0,
    stackSway: 0,
    stackArrive: null,
    stackDrop: null,
    throwCatchAlign: null,
    stackIgnoreId: null,
    stackIgnoreUntilMs: 0,
    hoverStackTargetId: null,
    hoverStackTickMs: 0,
    duo: null, // Active Big Slime x Mini-Slime duo interaction
    duoStackRole: null,
    eatRecall: null, // Active v12 Big Slime hop -> pounce -> Big-on-Mini crush-eat recall sequence
    eatStackRole: null,
    duoOffsetX: 0,
    duoOffsetY: 0,
    duoScaleX: 1,
    duoScaleY: 1,
    duoCrownAlpha: 1,
    wrapPhase: 'none', // 'none' | 'out' | 'in'
    wrapDir: 1, // 1 = right->left wrap, -1 = left->right wrap
    wrapAlpha: 1,
    wrapTimerMs: 0,
    dragging: false,
    dragAnimActive: false,
    dragPointerId: null,
    dragButton: 0,
    lastRightClickTs: 0,
    dragSamples: [],
    dragOffX: 0,
    dragOffY: 0,
    dragStartPx: 0,
    dragStartPy: 0,
    lastPx: 0,
    lastPy: 0,
    lastMoveTs: 0,
    dragVx: 0,
    dragVy: 0,
    pendulumAngle: 0,
    pendulumVel: 0,
    airPhase: 'none', // 'none' | 'flying' | 'landing'
    throwDir: 'up', // 'up' | 'left' | 'right'
    impactStrength: 0.8,
    bounceCount: 0,
    landSquish: 0,
    throwCombo: 0,
    comboLastLandMs: 0,
    caughtAirborne: false,
    groundedSinceMs: 0,
    lastStepNow: performance.now(),
    comboPopups: [],
    stackPopups: [],
    afterimages: [],
    lastAfterimageMs: 0,
    lastSpeedStarMs: 0,
    lastAuraSyncMs: 0,
    lastRenderedX: 180,
    lastRenderedY: 0,
    movedDuringDrag: false,
    downAt: 0,
    lastActivityAt: Date.now(),
    nextWanderAt: Date.now() + computeNextWanderDelayMs(true),
    hostStatus: 'idle',
    particles: [],
    lastParticleEmitMs: 0,
    smoothRot: 0,
    smoothScaleX: 1,
    smoothScaleY: 1,
    smoothOffX: 0,
    smoothOffY: 0,
    smoothInit: false,
    lastRenderModKey: '',
    lastRenderFrameIdx: 0,
    lastRenderFlip: false,
    prevRenderModKey: '',
    prevRenderFrameIdx: 0,
    prevRenderFlip: false,
    fadeStartMs: -1,
    fadeDurMs: 0,
    crossFadeActive: false,
    // v2.1 Anti-vanish telemetry & self-healing state
    mountAt: 0,
    lastHeartbeatAt: 0,
    renderCount: 0,
    stepErrorCount: 0,
    lastStepError: '',
    atlasRetryCount: 0,
    eggsRetryCount: 0,
  };

  // Hot-reload state carry: preserve pet position/form/theme seamlessly across daemon hot-reloads (< 5s window).
  try {
    const carry = typeof window !== 'undefined' ? window.__agyUiKitCarry : null;
    if (carry && typeof carry === 'object') {
      try {
        delete window.__agyUiKitCarry;
      } catch {
        window.__agyUiKitCarry = undefined;
      }
      const age = Date.now() - Number(carry.ts || 0);
      if (Number.isFinite(age) && age >= -1000 && age <= 5000) {
        if (Number.isFinite(carry.x)) {
          state.x = carry.x;
          state.lastRenderedX = carry.x;
        }
        if (carry.facing === 1 || carry.facing === -1) {
          state.facing = carry.facing;
        }
        if (
          carry.form === 'big_slime' ||
          carry.form === 'slime' ||
          (carry.form === 'catgirl' && cfg.enableCatgirl)
        ) {
          state.form = carry.form;
          state.moduleKey = carry.form === 'catgirl' ? 'd1_idle' : 'slime_idle';
          state.renderSize = getFormDisplaySize(carry.form);
        }
        if (typeof carry.slimeTheme === 'string' && carry.slimeTheme) {
          cfg.slimeTheme = normalizeSlimeTheme(carry.slimeTheme);
        }
        if (carry.colorOverrideMode === 'model' || carry.colorOverrideMode === 'starlight') {
          state.colorOverrideMode = carry.colorOverrideMode;
        }
        if (typeof carry.maxTierHalo === 'boolean') {
          state.maxTierHalo = carry.maxTierHalo;
        }
      }
    }
  } catch {}

  function resolveModule(idOrKey) {
    if (!idOrKey) return MODULE_BY_KEY.get('slime_idle');
    const s = String(idOrKey).trim();
    return MODULE_BY_ID.get(s.toUpperCase()) || MODULE_BY_KEY.get(s) || null;
  }

  function resolveEgg(idOrKey) {
    if (!idOrKey) return null;
    const s = String(idOrKey).trim();
    return EGG_BY_ID.get(s.toUpperCase()) || EGG_BY_KEY.get(s) || null;
  }

  function getIdleKeyForForm(form) {
    return form === 'catgirl' ? 'd1_idle' : 'slime_idle';
  }

  function getWalkKeyForForm(form) {
    return form === 'catgirl' ? 'd1_walk' : 'slime_hop';
  }

  // Exact 1:1 mirror of atlas-builder's refined high-contrast SLIME_RAMPS (#53/#54) for F3 slime themes:
  // preserves ruby left eye, golden-amber right eye, rosy blush, pure white speculars, coral '!', and gold stars.
  const SLIME_RAMPS = {
    hydrogen: [
      [0, [16, 102, 134]],
      [0.32, [62, 194, 218]],
      [0.68, [124, 240, 240]],
      [1, [218, 255, 252]],
    ],
    carbon: [
      [0, [156, 168, 220]],
      [0.24, [72, 80, 114]],
      [0.42, [20, 22, 34]],
      [0.76, [44, 48, 70]],
      [1, [112, 124, 166]],
    ],
    neon: [
      [0, [88, 100, 146]],
      [0.28, [194, 206, 238]],
      [0.64, [245, 248, 255]],
      [1, [255, 255, 255]],
    ],
  };

  function detectLightBackground() {
    if (typeof document !== 'undefined' && document.body) {
      const cl = document.body.classList;
      if (cl && typeof cl.contains === 'function') {
        if (cl.contains('light')) return true;
        if (cl.contains('dark')) return false;
      }
      if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
        try {
          const bg = String(window.getComputedStyle(document.body)?.backgroundColor || '');
          const m = bg.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/i);
          if (m) {
            const a = m[4] !== undefined ? Number(m[4]) : 1;
            if (a > 0.2) {
              const lum = (0.299 * Number(m[1]) + 0.587 * Number(m[2]) + 0.114 * Number(m[3])) / 255;
              return lum > 0.55;
            }
          }
        } catch {}
      }
    }
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      try {
        if (window.matchMedia('(prefers-color-scheme: light)')?.matches) return true;
      } catch {}
    }
    return false;
  }

  function resolveContrastFilter(
    form = state.form,
    slimeTheme = cfg.slimeTheme,
    isLightBg = detectLightBackground()
  ) {
    // 100% STATIC per (form, slimeTheme, isLightBg) — NEVER mutated on a timer (prevents macOS Electron GPU filter flicker!).
    // Max-tier breathing cosmic silhouette aura is rendered directly inside the 2D canvas pass via shadowBlur/shadowColor.
    const theme = normalizeSlimeTheme(slimeTheme);
    const slimeLike = isSlimeForm(form);
    if (slimeLike && theme === 'carbon') {
      return isLightBg
        ? 'drop-shadow(0 3px 6px rgba(16, 18, 36, 0.34))'
        : 'drop-shadow(0 0 1.8px rgba(210, 220, 255, 0.82)) drop-shadow(0 0 7px rgba(154, 170, 255, 0.42))';
    }
    if (slimeLike && theme === 'neon') {
      return isLightBg
        ? 'drop-shadow(0 0 1.6px rgba(62, 74, 122, 0.68)) drop-shadow(0 3px 7px rgba(42, 52, 96, 0.26))'
        : 'drop-shadow(0 0 6px rgba(210, 222, 255, 0.28)) drop-shadow(0 3px 6px rgba(10, 12, 26, 0.38))';
    }
    if (slimeLike && theme === 'hydrogen') {
      return isLightBg
        ? 'drop-shadow(0 0 1.4px rgba(18, 96, 128, 0.55)) drop-shadow(0 3px 6px rgba(18, 96, 128, 0.22))'
        : 'drop-shadow(0 0 6px rgba(90, 240, 242, 0.28)) drop-shadow(0 3px 6px rgba(10, 18, 32, 0.36))';
    }
    return isLightBg
      ? 'drop-shadow(0 0 1.2px rgba(64, 56, 118, 0.38)) drop-shadow(0 3px 6px rgba(30, 27, 75, 0.22))'
      : 'drop-shadow(0 0 5px rgba(184, 158, 255, 0.22)) drop-shadow(0 3px 6px rgba(14, 12, 34, 0.38))';
  }

  function syncContrastFilter(isLightOverride = null) {
    const isLight = typeof isLightOverride === 'boolean' ? isLightOverride : detectLightBackground();
    lastKnownLightBg = isLight;
    const nextFilter = resolveContrastFilter(state.form, cfg.slimeTheme, isLight);
    if (petCanvas && petCanvas.style.filter !== nextFilter) {
      petCanvas.style.filter = nextFilter;
    }
    for (const sub of state.subagents) {
      if (sub.canvas) {
        const subFilter = resolveContrastFilter('slime', sub.theme, isLight);
        if (sub.canvas.style.filter !== subFilter) {
          sub.canvas.style.filter = subFilter;
        }
      }
      if (sub.badgeEl) {
        sub.badgeEl.style.background = isLight ? 'rgba(255, 255, 255, 0.90)' : 'rgba(18, 20, 34, 0.86)';
        sub.badgeEl.style.color = isLight ? '#1e1b4b' : '#eef2ff';
        sub.badgeEl.style.borderColor = isLight ? 'rgba(124, 108, 224, 0.34)' : 'rgba(168, 139, 245, 0.36)';
      }
    }
    for (const tower of state.stacks) {
      if (tower.badgeEl) {
        tower.badgeEl.style.background = isLight ? 'rgba(255, 255, 255, 0.92)' : 'rgba(18, 20, 34, 0.90)';
        tower.badgeEl.style.color = isLight ? '#1e1b4b' : '#eef2ff';
        tower.badgeEl.style.borderColor = tower.crushed
          ? (isLight ? 'rgba(14, 165, 233, 0.52)' : 'rgba(56, 189, 248, 0.58)')
          : (isLight ? 'rgba(124, 108, 224, 0.42)' : 'rgba(255, 201, 74, 0.48)');
      }
    }
    return nextFilter;
  }

  function evalRamp(t, stops) {
    if (t <= stops[0][0]) return stops[0][1].slice();
    for (let i = 1; i < stops.length; i++) {
      const [t0, c0] = stops[i - 1];
      const [t1, c1] = stops[i];
      if (t <= t1) {
        const u = t1 > t0 ? (t - t0) / (t1 - t0) : 0;
        return [
          c0[0] + (c1[0] - c0[0]) * u,
          c0[1] + (c1[1] - c0[1]) * u,
          c0[2] + (c1[2] - c0[2]) * u,
        ];
      }
    }
    return stops[stops.length - 1][1].slice();
  }

  function clampByte(v) {
    return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
  }

  function recolorSlimePixel(r, g, b, theme) {
    const ramp = SLIME_RAMPS[theme];
    if (!ramp) return [r, g, b];
    const mx = Math.max(r, g, b);
    const mn = Math.min(r, g, b);
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;

    const isWhite = mn >= 234;
    const isGold = r > b + 22 && g > b + 10 && r > 110;
    const isRubyRed = r > b + 16 && r > g + 42 && r > 70 && g < 178;
    const isBlush = r > 205 && r > g + 56 && r > b + 15 && g < 188 && !isGold;
    const isCyanSweat = g > r + 48 && b > r + 55 && g > 155;
    if (isWhite || isGold || isRubyRed || isBlush || isCyanSweat) return [r, g, b];

    if (mx < 142 && g < 80) {
      // Facial ink (^ w ^, > <, w, o)
      if (theme === 'hydrogen') {
        return [clampByte(18 + lum * 45), clampByte(74 + lum * 55), clampByte(102 + lum * 60)];
      }
      if (theme === 'carbon') {
        const d = Math.max(0, Math.min(1, (0.38 - lum) / 0.28));
        return [clampByte(155 + d * 78), clampByte(168 + d * 72), clampByte(215 + d * 40)];
      }
      return [clampByte(54 + lum * 50), clampByte(62 + lum * 50), clampByte(96 + lum * 60)];
    }

    // Body + lavender outline + tail via piecewise-linear SLIME_RAMPS[theme]
    const t = Math.max(0, Math.min(1, (lum - 0.44) / 0.52));
    const grad = Math.max(0, Math.min(1, (r - g + 35) / 95));
    let [mr, mg, mb] = evalRamp(t, ramp);
    if (theme === 'hydrogen') {
      const w = Math.max(0, Math.min(1, (t - 0.25) / 0.45));
      mr -= grad * w * 10;
      mg -= grad * w * 8;
      mb += grad * w * 8;
    } else if (theme === 'carbon') {
      const w = Math.max(0, Math.min(1, (t - 0.35) / 0.45));
      mr -= grad * w * 6;
      mg -= grad * w * 7;
      mb -= grad * w * 4;
    } else {
      const w = Math.max(0, Math.min(1, (t - 0.25) / 0.45));
      mr -= (1 - grad) * w * 4;
      mg -= grad * w * 5;
      mb += w * 2;
    }
    return [clampByte(mr), clampByte(mg), clampByte(mb)];
  }

  function getThemedAtlas(theme = cfg.slimeTheme) {
    const key = normalizeSlimeTheme(theme);
    if (key === 'starlight' || !atlasReady || !atlasImg) return atlasImg;
    if (themedAtlasCache.has(key)) return themedAtlasCache.get(key);
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') return atlasImg;
    try {
      const aw = atlasImg.naturalWidth || atlasImg.width || atlasMeta.width || 1536;
      const ah = atlasImg.naturalHeight || atlasImg.height || atlasMeta.height || 1280;
      const off = document.createElement('canvas');
      off.width = aw;
      off.height = ah;
      const octx = off.getContext && off.getContext('2d');
      if (!octx || typeof octx.getImageData !== 'function' || typeof octx.putImageData !== 'function') {
        return atlasImg;
      }
      octx.clearRect(0, 0, aw, ah);
      octx.drawImage(atlasImg, 0, 0, aw, ah);

      // Collect ONLY F3 / Big F3 slime cells (M01-M07, M18 + M08[0]); leave all D1 catgirl cells & PROPS untouched
      const targetCells = [];
      for (const m of MODULES) {
        if (SLIME_RECOLOR_MODULE_KEYS.has(m.key)) {
          for (const f of m.frames) targetCells.push(f);
        } else if (m.key === 'star_transform' && m.frames.length > 0) {
          targetCells.push(m.frames[0]);
        }
      }

      let processed = false;
      for (const [cx, cy] of targetCells) {
        const imgData = octx.getImageData(cx, cy, CELL, CELL);
        if (!imgData || !imgData.data || imgData.data.length < CELL * CELL * 4) return atlasImg;
        const d = imgData.data;
        for (let i = 0; i < d.length; i += 4) {
          if (d[i + 3] === 0) continue;
          const [nr, ng, nb] = recolorSlimePixel(d[i], d[i + 1], d[i + 2], key);
          d[i] = nr;
          d[i + 1] = ng;
          d[i + 2] = nb;
        }
        octx.putImageData(imgData, cx, cy);
        processed = true;
      }
      if (!processed) return atlasImg;
      themedAtlasCache.set(key, off);
      return off;
    } catch {
      return atlasImg;
    }
  }

  function recolorEggPixel(r, g, b, theme) {
    // 1:1 mirror of atlas-builder's verified v8 qa_eggs_themes.png preservation guard (#72):
    // keeps midnight-navy props (E01 teacup, E05 blanket, E21 witch hat, E24 pedestal, E30 shades, E36 headband)
    // and vivid green props (E12 strawberry leaf, E04/E15 leaves) original across all 4 slime themes.
    const mx = Math.max(r, g, b);
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    const isDarkNavyProp = lum < 0.42 && b > r + 14 && mx < 155;
    const isGreenProp = g > r + 16 && g > b + 6;
    if (isDarkNavyProp || isGreenProp) return [r, g, b];
    return recolorSlimePixel(r, g, b, theme);
  }

  function getThemedEggsAtlas(theme = cfg.slimeTheme) {
    const key = normalizeSlimeTheme(theme);
    if (key === 'starlight' || !eggsReady || !eggsImg) return eggsImg;
    if (themedEggsAtlasCache.has(key)) return themedEggsAtlasCache.get(key);
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') return eggsImg;
    try {
      const ew = eggsImg.naturalWidth || eggsImg.width || eggsAtlas?.meta?.width || 768;
      const eh = eggsImg.naturalHeight || eggsImg.height || eggsAtlas?.meta?.height || 768;
      const off = document.createElement('canvas');
      off.width = ew;
      off.height = eh;
      const octx = off.getContext && off.getContext('2d');
      if (!octx || typeof octx.getImageData !== 'function' || typeof octx.putImageData !== 'function') {
        return eggsImg;
      }
      octx.clearRect(0, 0, ew, eh);
      octx.drawImage(eggsImg, 0, 0, ew, eh);
      const imgData = octx.getImageData(0, 0, ew, eh);
      if (!imgData || !imgData.data || imgData.data.length < ew * eh * 4) return eggsImg;
      const d = imgData.data;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] === 0) continue;
        const [nr, ng, nb] = recolorEggPixel(d[i], d[i + 1], d[i + 2], key);
        d[i] = nr;
        d[i + 1] = ng;
        d[i + 2] = nb;
      }
      octx.putImageData(imgData, 0, 0);
      themedEggsAtlasCache.set(key, off);
      return off;
    } catch {
      return eggsImg;
    }
  }

  function makeParticleRecord(kind, x, y, palette, spread = 34, i = 0) {
    if (kind === 'z') {
      return { kind, x: x + (Math.random() - 0.5) * 12 + 18, y: y - 42 - Math.random() * 14, vx: 10 + Math.random() * 6, vy: -18 - Math.random() * 8, life: 1, color: '#b89eff' };
    }
    if (kind === 'bubble') {
      return { kind, x: x + (Math.random() - 0.5) * 28, y: y - 28 - Math.random() * 12, vx: (Math.random() - 0.5) * 14, vy: -22 - Math.random() * 12, life: 1.05, color: i % 2 === 0 ? '#a5f3fc' : '#e0e7ff' };
    }
    if (kind === 'steam') {
      return { kind, x: x + (Math.random() - 0.5) * 22, y: y - 38 - Math.random() * 10, vx: (Math.random() - 0.5) * 10, vy: -24 - Math.random() * 10, life: 0.95, color: i % 2 === 0 ? '#eef2ff' : '#d8e4ff' };
    }
    if (kind === 'note') {
      return { kind, x: x + (Math.random() - 0.5) * 26, y: y - 34 - Math.random() * 12, vx: (Math.random() - 0.5) * 20, vy: -26 - Math.random() * 12, life: 1.05, color: ['#ffd859', '#ff7ba5', '#c4a8ff'][i % 3], glyph: i % 2 === 0 ? '♪' : '♫' };
    }
    if (kind === 'keycap') {
      return { kind, x: x + (Math.random() - 0.5) * 24, y: y - 22 - Math.random() * 10, vx: (Math.random() - 0.5) * 62, vy: -34 - Math.random() * 24, life: 0.85, color: ['#ff6fa3', '#52f2eb', '#ffc94a', '#a88bf5'][i % 4] };
    }
    if (kind === 'wind') {
      return { kind, x: x - 18 + (Math.random() - 0.5) * 18, y: y - 24 - Math.random() * 22, vx: 42 + Math.random() * 24, vy: (Math.random() - 0.5) * 8, life: 0.8, color: i % 2 === 0 ? '#7dd3fc' : '#bae6fd' };
    }
    if (kind === 'smoke') {
      return { kind, x: x + (Math.random() - 0.5) * 26, y: y - 22 - Math.random() * 12, vx: (Math.random() - 0.5) * 32, vy: -18 - Math.random() * 14, life: 0.85, color: i % 2 === 0 ? '#eef2ff' : '#cbd5e1' };
    }
    if (kind === 'sweat') {
      const dirX = i % 2 === 0 ? 1 : -1;
      return {
        kind,
        x: x + dirX * (9 + Math.random() * 12),
        y: y - 16 - Math.random() * 12,
        vx: dirX * (26 + Math.random() * 32),
        vy: -38 - Math.random() * 24,
        gravity: 165,
        life: 0.92,
        color: i % 2 === 0 ? '#38bdf8' : '#7dd3fc',
      };
    }
    return {
      kind,
      x: x + (Math.random() - 0.5) * spread,
      y: y - 26 - Math.random() * 14,
      vx: (Math.random() - 0.5) * (spread > 40 ? 95 : 38),
      vy: -24 - Math.random() * (spread > 40 ? 72 : 40),
      life: 1,
      color: palette[i % palette.length],
    };
  }

  function drawPixelParticle(ctx, p, lx, ly) {
    // Pure pixel-art fillRect / pixel-font rendering — zero geometric circle arcs!
    ctx.globalAlpha = Math.max(0, Math.min(1, p.life));
    ctx.fillStyle = p.color;
    const rx = Math.round(lx);
    const ry = Math.round(ly);
    if (p.kind === 'heart') {
      ctx.fillRect(rx - 3, ry - 2, 2, 2);
      ctx.fillRect(rx + 1, ry - 2, 2, 2);
      ctx.fillRect(rx - 3, ry, 6, 2);
      ctx.fillRect(rx - 1, ry + 2, 2, 2);
    } else if (p.kind === 'z') {
      ctx.font = 'bold 11px ui-monospace, monospace';
      ctx.fillText(p.life > 0.5 ? 'Z' : 'z', rx, ry);
    } else if (p.kind === 'note') {
      ctx.font = 'bold 12px ui-monospace, monospace';
      ctx.fillText(p.glyph || '♪', rx, ry);
    } else if (p.kind === 'bubble') {
      ctx.fillRect(rx - 2, ry - 2, 4, 1);
      ctx.fillRect(rx - 2, ry + 2, 4, 1);
      ctx.fillRect(rx - 2, ry - 1, 1, 3);
      ctx.fillRect(rx + 2, ry - 1, 1, 3);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(rx - 1, ry - 1, 1, 1);
    } else if (p.kind === 'steam') {
      ctx.globalAlpha *= 0.72;
      ctx.fillRect(rx - 1, ry - 3, 2, 3);
      ctx.fillRect(rx, ry, 2, 3);
    } else if (p.kind === 'keycap') {
      ctx.fillRect(rx - 2, ry - 2, 4, 4);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(rx - 1, ry - 1, 2, 1);
    } else if (p.kind === 'wind') {
      ctx.fillRect(rx - 4, ry, 8, 1);
      ctx.fillRect(rx - 2, ry + 2, 5, 1);
    } else if (p.kind === 'smoke') {
      ctx.globalAlpha *= 0.78;
      ctx.fillRect(rx - 3, ry - 1, 6, 3);
      ctx.fillRect(rx - 2, ry - 2, 4, 5);
    } else if (p.kind === 'sweat') {
      // Pure pixel cyan sweat droplet with crisp 1px white specular highlight
      ctx.fillRect(rx, ry - 4, 2, 2);
      ctx.fillRect(rx - 1, ry - 2, 4, 2);
      ctx.fillRect(rx - 2, ry, 6, 2);
      ctx.fillRect(rx - 1, ry + 2, 4, 2);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(rx - 1, ry - 1, 1, 2);
    } else if (p.kind === 'diamond') {
      ctx.fillRect(rx - 1, ry - 3, 2, 6);
      ctx.fillRect(rx - 3, ry - 1, 6, 2);
      ctx.fillRect(rx - 2, ry - 2, 4, 4);
    } else {
      ctx.fillRect(rx, ry - 3, 2, 6);
      ctx.fillRect(rx - 3, ry, 6, 2);
    }
    ctx.globalAlpha = 1;
  }

  function spawnParticles(kind, x, y, count = 6, spread = 34) {
    const palette = getThemeVfxColors(state.form, cfg.slimeTheme);
    for (let i = 0; i < count; i++) {
      state.particles.push(makeParticleRecord(kind, x, y, palette, spread, i));
    }
  }

  function spawnRadialPixelBurst(x, y, count, speedMin, speedMax) {
    const palette = getThemeVfxColors(state.form, cfg.slimeTheme);
    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.35;
      const spd = speedMin + Math.random() * (speedMax - speedMin);
      const radius0 = 10 + Math.random() * 10;
      state.particles.push({
        kind: i % 2 === 0 ? 'star' : 'diamond',
        x: x + Math.cos(ang) * radius0,
        y: y - 24 + Math.sin(ang) * radius0 * 0.7,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 16,
        life: 0.95 + Math.random() * 0.25,
        color: palette[i % palette.length],
      });
    }
  }

  function spawnComboBurst(combo, x, y) {
    if (combo <= 1) {
      spawnParticles('star', x, y, 7, 34);
      return;
    }
    // Classic aerial throw combo popups (v15.3) + radial pixel starbursts (zero geometric circle rings!)
    state.comboPopups.length = 0;
    if (combo === 2) {
      spawnRadialPixelBurst(x, y, 12, 58, 108);
      state.comboPopups.push({ text: '2x COMBO', color: '#7ef9ff', scale: 1.0, x, y: y - 42, vy: -34, life: 1.0 });
    } else if (combo <= 4) {
      spawnRadialPixelBurst(x, y, 18, 68, 126);
      state.comboPopups.push({ text: `${combo}x SUPER!`, color: '#e396eb', scale: 1.12, x, y: y - 44, vy: -38, life: 1.08 });
    } else {
      spawnRadialPixelBurst(x, y, 26, 76, 148);
      state.comboPopups.push({ text: `${combo}x FEVER! ✦`, color: '#ffd859', scale: 1.24, x, y: y - 48, vy: -42, life: 1.18 });
    }
  }

  function registerThrowLaunch(nowMs) {
    const refNow = Math.max(nowMs, state.lastStepNow || 0);
    const isChain =
      state.y < -4 ||
      state.airPhase === 'flying' ||
      state.caughtAirborne ||
      (state.comboLastLandMs > 0 && refNow - state.comboLastLandMs <= 650);
    state.throwCombo = isChain ? state.throwCombo + 1 : 1;
    state.caughtAirborne = false;
    state.groundedSinceMs = 0;
    return state.throwCombo;
  }

  function isMainAirborne() {
    return state.airPhase !== 'none' || state.y < -1 || Math.abs(state.vy) > 1;
  }

  function pushDragSample(samples, x, y, ts) {
    samples.push({ x, y, ts });
    const cutoff = ts - 75;
    while (samples.length > 2 && samples[0].ts < cutoff) {
      samples.shift();
    }
    while (samples.length > 8) {
      samples.shift();
    }
  }

  function computeReleaseVelocity(samples, fallbackVx, fallbackVy, now, maxVx, minVy, maxVy) {
    if (!Array.isArray(samples) || samples.length < 2) {
      return {
        vx: Math.max(-maxVx, Math.min(maxVx, fallbackVx || 0)),
        vy: Math.max(minVy, Math.min(maxVy, fallbackVy || 0)),
      };
    }
    const newest = samples[samples.length - 1];
    if (now - newest.ts > 85) {
      return { vx: 0, vy: 0 };
    }
    const cutoff = newest.ts - 75;
    let oldest = samples[0];
    for (let i = 0; i < samples.length - 1; i++) {
      if (samples[i].ts >= cutoff) {
        oldest = samples[i];
        break;
      }
    }
    const dtSpan = (newest.ts - oldest.ts) / 1000;
    if (dtSpan < 0.004) {
      return {
        vx: Math.max(-maxVx, Math.min(maxVx, fallbackVx || 0)),
        vy: Math.max(minVy, Math.min(maxVy, fallbackVy || 0)),
      };
    }
    const vx = (newest.x - oldest.x) / dtSpan;
    const vy = (newest.y - oldest.y) / dtSpan;
    return {
      vx: Math.max(-maxVx, Math.min(maxVx, vx)),
      vy: Math.max(minVy, Math.min(maxVy, vy)),
    };
  }

  function syncMainHitbox(renderX = state.x, renderY = state.y) {
    if (!petHitEl) return;
    const size = Math.round(state.renderSize || getFormDisplaySize(state.form));
    const isCat = state.form === 'catgirl';
    const hitW = Math.round(size * (isCat ? 0.54 : 0.62));
    const hitH = Math.round(size * (isCat ? 0.86 : state.stackRole === 'crushed' ? 0.40 : 0.54));
    const wStr = `${hitW}px`;
    const hStr = `${hitH}px`;
    if (petHitEl.style.width !== wStr) petHitEl.style.width = wStr;
    if (petHitEl.style.height !== hStr) petHitEl.style.height = hStr;
    const zStr = String(petCanvas?.style?.zIndex || '2');
    if (petHitEl.style.zIndex !== zStr) petHitEl.style.zIndex = zStr;
    const curStr = state.dragging ? 'grabbing' : 'grab';
    if (petHitEl.style.cursor !== curStr) petHitEl.style.cursor = curStr;
    petHitEl.style.transform = `translate3d(${(renderX - hitW / 2).toFixed(2)}px, ${(STAGE_HEIGHT + renderY - hitH - 1).toFixed(2)}px, 0)`;
  }

  function syncSubagentHitbox(sub, renderX = sub.x, renderY = sub.y) {
    if (!sub || !sub.hitEl) return;
    const size = getSubagentDisplaySize();
    const hitW = Math.round(size * 0.68);
    const hitH = Math.round(size * (sub.stackRole === 'crushed' ? 0.44 : 0.58));
    const wStr = `${hitW}px`;
    const hStr = `${hitH}px`;
    if (sub.hitEl.style.width !== wStr) sub.hitEl.style.width = wStr;
    if (sub.hitEl.style.height !== hStr) sub.hitEl.style.height = hStr;
    const disp = sub.visible ? 'block' : 'none';
    if (sub.hitEl.style.display !== disp) sub.hitEl.style.display = disp;
    const zStr = String(sub.canvas?.style?.zIndex || '3');
    if (sub.hitEl.style.zIndex !== zStr) sub.hitEl.style.zIndex = zStr;
    const curStr = sub.dragging ? 'grabbing' : 'grab';
    if (sub.hitEl.style.cursor !== curStr) sub.hitEl.style.cursor = curStr;
    sub.hitEl.style.transform = `translate3d(${(renderX - hitW / 2).toFixed(2)}px, ${(STAGE_HEIGHT + renderY - hitH - 1).toFixed(2)}px, 0)`;
  }

  function resetFlightPhysics() {
    state.dragging = false;
    state.dragAnimActive = false;
    state.dragPointerId = null;
    state.dragSamples = [];
    state.movedDuringDrag = false;
    state.caughtAirborne = false;
    state.y = 0;
    state.vx = 0;
    state.vy = 0;
    state.bounceCount = 0;
    state.landSquish = 0;
    state.pendulumAngle = 0;
    state.pendulumVel = 0;
    state.wrapPhase = 'none';
    state.wrapAlpha = 1;
    state.wrapTimerMs = 0;
    const pad = getStagePad(state.form);
    state.x = Math.min(Math.max(state.x, pad), Math.max(pad, stageWidth - pad));
    for (const sub of state.subagents) {
      sub.x = Math.min(Math.max(sub.x, 24), Math.max(24, stageWidth - 24));
    }
    for (const tw of state.stacks) {
      if (!tw.members.length) continue;
      const twPad = Math.max(26, Math.round(Math.max(...tw.members.map((id) => getEntityCanonicalSize(id))) * 0.42));
      tw.x = Math.min(Math.max(tw.x, twPad), Math.max(twPad, stageWidth - twPad));
      layoutTower(tw, 0, performance.now(), true);
    }
  }

  function setFacing(dir) {
    const next = dir === 'left' || Number(dir) < 0 ? -1 : 1;
    state.facing = next;
    if (state.stackId) {
      const tw = getTowerById(state.stackId);
      if (tw) {
        tw.facing = next;
        for (const mid of tw.members) {
          const ent = getEntity(mid);
          if (ent) ent.facing = next;
        }
        layoutTower(tw, 0, performance.now(), true);
      }
    }
    if (state.wrapPhase !== 'none') {
      state.wrapPhase = 'none';
      state.wrapAlpha = 1;
      state.wrapTimerMs = 0;
    }
  }

  function setSlimeTheme(theme) {
    cfg.slimeTheme = normalizeSlimeTheme(theme);
    state.colorOverrideMode =
      cfg.slimeTheme === 'starlight' && state.hostModelTheme !== 'starlight'
        ? 'starlight'
        : 'model';
    syncContrastFilter();
  }

  function setMaxTierHalo(enabled) {
    state.maxTierHalo = Boolean(enabled);
    return state.maxTierHalo;
  }

  function syncHostModel({ modelName = '', tier = '', isMaxTier = null } = {}) {
    const rawModel = String(modelName || '').trim();
    const rawTier = String(tier || '').trim();
    if (rawModel) {
      state.hostModelName = rawModel;
      state.hostModelTheme = normalizeSlimeTheme(resolveModelTheme(rawModel));
    }
    if (rawTier) {
      state.hostModelTier = rawTier;
    }
    const detectedMax =
      typeof isMaxTier === 'boolean'
        ? isMaxTier
        : isMaxModelTier(`${rawModel} ${rawTier}`.trim());
      const prevHalo = state.maxTierHalo;
      state.maxTierHalo = Boolean(detectedMax);

      if (state.colorOverrideMode === 'model' && rawModel) {
        const nextTheme = state.hostModelTheme;
        if (cfg.slimeTheme !== nextTheme) {
          cfg.slimeTheme = nextTheme;
          syncContrastFilter();
        } else if (prevHalo !== state.maxTierHalo) {
          syncContrastFilter();
        }
      } else if (prevHalo !== state.maxTierHalo) {
        syncContrastFilter();
      }
    return {
      hostModelName: state.hostModelName,
      hostModelTheme: state.hostModelTheme,
      hostModelTier: state.hostModelTier,
      slimeTheme: cfg.slimeTheme,
      colorOverrideMode: state.colorOverrideMode,
      maxTierHalo: state.maxTierHalo,
    };
  }

  function toggleModelStarlightColor() {
    if (state.hostModelTheme !== 'starlight') {
      if (state.colorOverrideMode === 'model' && cfg.slimeTheme !== 'starlight') {
        state.colorOverrideMode = 'starlight';
        cfg.slimeTheme = 'starlight';
      } else {
        state.colorOverrideMode = 'model';
        cfg.slimeTheme = state.hostModelTheme;
      }
    } else {
      const curIdx = SLIME_THEMES.indexOf(normalizeSlimeTheme(cfg.slimeTheme));
      const nextTheme = SLIME_THEMES[(curIdx + 1) % SLIME_THEMES.length];
      cfg.slimeTheme = nextTheme;
      state.colorOverrideMode = nextTheme === 'starlight' ? 'starlight' : 'model';
    }
    state.landSquish = Math.max(state.landSquish || 0, 0.35);
    syncContrastFilter();
    spawnParticles('star', state.x, STAGE_HEIGHT + state.y - 16, 10, 42);
    return {
      slimeTheme: cfg.slimeTheme,
      colorOverrideMode: state.colorOverrideMode,
      hostModelTheme: state.hostModelTheme,
    };
  }

  const SUBAGENT_STATUS_META = {
    working: { label: '工作中', dot: '#4ade80' },
    thinking: { label: '思考中', dot: '#c084fc' },
    idle: { label: '待机中', dot: '#94a3b8' },
    done: { label: '已完成', dot: '#fbbf24' },
  };

  function normalizeSubagentStatus(status) {
    const s = String(status || '').trim().toLowerCase();
    return SUBAGENT_STATUS_META[s] ? s : 'working';
  }

  function summarizeSubagent(sub) {
    return {
      id: sub.id,
      label: sub.label,
      theme: sub.theme,
      status: sub.status,
      x: Math.round(sub.x),
      y: Math.round(sub.y),
      vy: Math.round(sub.vy),
      merging: Boolean(sub.merging),
      visible: Boolean(sub.visible),
      hostManaged: Boolean(sub.hostManaged),
      eatTargeted: Boolean(sub.eatTargeted),
      eatAlpha: Number((sub.eatAlpha ?? 1).toFixed(2)),
      eatScaleX: Number((sub.eatScaleX ?? 1).toFixed(3)),
      eatScaleY: Number((sub.eatScaleY ?? 1).toFixed(3)),
      smoothScaleX: Number((sub.smoothScaleX ?? 1).toFixed(3)),
      smoothScaleY: Number((sub.smoothScaleY ?? 1).toFixed(3)),
      crossFadeActive: Boolean(sub.crossFadeActive),
      moduleKey: sub.moduleKey,
      stackId: sub.stackId || null,
      stackRole: sub.stackRole || sub.eatStackRole || null,
      stackTier: sub.stackId ? sub.stackTier : 0,
    };
  }

  function syncSubagentPill(sub) {
    if (!sub.badgeEl) return;
    const metaInfo = SUBAGENT_STATUS_META[sub.status] || SUBAGENT_STATUS_META.working;
    if (sub.dotEl) {
      sub.dotEl.style.background = metaInfo.dot;
      sub.dotEl.style.boxShadow = `0 0 6px ${metaInfo.dot}`;
    }
    if (sub.textEl) {
      sub.textEl.textContent = sub.label;
    }
    const isLight = detectLightBackground();
    sub.badgeEl.style.background = isLight ? 'rgba(255, 255, 255, 0.90)' : 'rgba(18, 20, 34, 0.86)';
    sub.badgeEl.style.color = isLight ? '#1e1b4b' : '#eef2ff';
    sub.badgeEl.style.borderColor = isLight ? 'rgba(124, 108, 224, 0.34)' : 'rgba(168, 139, 245, 0.36)';
  }

  function spawnSubagentParticles(sub, kind, count = 4, spread = 24) {
    const palette = getThemeVfxColors('slime', sub.theme);
    for (let i = 0; i < count; i++) {
      sub.particles.push(makeParticleRecord(kind, sub.x, STAGE_HEIGHT + sub.y, palette, spread, i));
    }
  }

  function removeSubagentEntity(sub) {
    if (sub.stackId) {
      detachFromStack(sub.id, { now: performance.now(), forDrag: false, skipPhysics: true });
    }
    if (sub.abortCtl) {
      try { sub.abortCtl.abort(); } catch {}
      sub.abortCtl = null;
    }
    if (sub.canvas) {
      sub.canvas.remove();
      sub.canvas = null;
      sub.ctx = null;
    }
    if (sub.hitEl) {
      sub.hitEl.remove();
      sub.hitEl = null;
    }
    if (sub.badgeEl) {
      sub.badgeEl.remove();
      sub.badgeEl = null;
      sub.dotEl = null;
      sub.textEl = null;
    }
    const idx = state.subagents.indexOf(sub);
    if (idx >= 0) state.subagents.splice(idx, 1);
  }

  function getMainHitTitle() {
    return cfg.enableTestMenu
      ? '单击摸头 · 双击切换星光/模型色 · 拖到其他史莱姆头上叠叠乐/大压小 · 连扔连击 · 右键测试菜单'
      : '左/右键单击摸头 · 左/右键双击切换星光/模型色 · 拖到其他史莱姆头上叠叠乐/大压小 · 连扔连击';
  }

  function getSubagentHitTitle(sub) {
    const label = sub?.label || '子代理';
    return cfg.enableTestMenu
      ? `${label} · 单击摸头 · 拖到其他史莱姆头上叠叠乐 · 抛投 · 右键菜单`
      : `${label} · 左/右键单击摸头 · 拖到其他史莱姆头上叠叠乐 · 抛投`;
  }

  function syncHitTooltips() {
    if (petHitEl) petHitEl.title = getMainHitTitle();
    for (const sub of state.subagents) {
      if (sub.hitEl) sub.hitEl.title = getSubagentHitTitle(sub);
    }
  }

  function openSubagentMenu(sub, clientX, clientY) {
    closeMenu();
    if (!cfg.enableTestMenu) return;
    if (!document.body) return;
    const menu = document.createElement('div');
    menu.id = 'agy-ui-kit-pet-menu';
    menu.setAttribute('role', 'menu');

    const statusInfo = SUBAGENT_STATUS_META[sub.status] || SUBAGENT_STATUS_META.working;
    const header = document.createElement('div');
    header.className = 'agy-pet-menu-hdr';
    header.textContent = `✦ ${sub.label} (${statusInfo.label})`;
    menu.appendChild(header);

    const mkBtn = (label, fn, active = false) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      if (active) {
        b.style.borderColor = '#a88bf5';
        b.style.background = 'rgba(168, 139, 245, 0.28)';
        b.style.fontWeight = '600';
      }
      b.addEventListener('click', (ev) => {
        ev.stopPropagation();
        fn();
        closeMenu();
      });
      return b;
    };

    const statusRow = document.createElement('div');
    statusRow.className = 'agy-pet-menu-quick';
    statusRow.append(
      mkBtn('工作中', () => updateSubagent(sub.id, { status: 'working' }), sub.status === 'working'),
      mkBtn('思考中', () => updateSubagent(sub.id, { status: 'thinking' }), sub.status === 'thinking'),
      mkBtn('待机', () => updateSubagent(sub.id, { status: 'idle' }), sub.status === 'idle')
    );

    const themeRow = document.createElement('div');
    themeRow.className = 'agy-pet-menu-quick';
    themeRow.append(
      mkBtn('✦ 星光', () => updateSubagent(sub.id, { theme: 'starlight' }), sub.theme === 'starlight'),
      mkBtn('● 青', () => updateSubagent(sub.id, { theme: 'hydrogen' }), sub.theme === 'hydrogen'),
      mkBtn('● 黑', () => updateSubagent(sub.id, { theme: 'carbon' }), sub.theme === 'carbon'),
      mkBtn('● 白', () => updateSubagent(sub.id, { theme: 'neon' }), sub.theme === 'neon')
    );

    const actRow = document.createElement('div');
    actRow.className = 'agy-pet-menu-quick';
    actRow.append(
      mkBtn('♥ 摸头', () => {
        const ts = performance.now();
        if (sub.stackId) {
          const tw = getTowerById(sub.stackId);
          if (tw) {
            triggerTowerSquish(tw, 0.78, ts, tw.members.length - 1);
            tw.swayVel += (Math.random() < 0.5 ? -1 : 1) * 0.22;
          }
          spawnSubagentParticles(sub, 'heart', 6, 26);
          return;
        }
        sub.moduleKey = 'slime_pet';
        sub.moduleStartMs = ts;
        sub.lockedUntil = ts + 2200;
        spawnSubagentParticles(sub, 'heart', 6, 22);
      }),
      mkBtn('💞 和大史莱姆互动', () => triggerDuoInteraction(null, { subId: sub.id }))
    );

    const stackRow = document.createElement('div');
    stackRow.className = 'agy-pet-menu-quick';
    stackRow.append(
      mkBtn('🥞 叠到大史莱姆头上', () => {
        if (!isSlimeForm(state.form)) {
          state.form = 'big_slime';
          state.renderSize = getFormDisplaySize('big_slime');
          syncContrastFilter();
        }
        stackSlimeOn(sub.id, 'main', { animate: true });
      }),
      mkBtn('💦 让大史莱姆压扁我', () => triggerBigOnMini(sub.id))
    );

    const mergeRow = document.createElement('div');
    mergeRow.className = 'agy-pet-menu-quick';
    if (sub.stackId) {
      mergeRow.append(mkBtn('💥 从塔上跳下来', () => unstackSlime(sub.id)));
    }
    mergeRow.append(mkBtn('😋 大压小吃掉回收', () => dismissSubagent(sub.id)));

    menu.append(statusRow, themeRow, actRow, stackRow, mergeRow);
    document.body.appendChild(menu);
    const mw = 248;
    const mh = Math.min(280, menu.offsetHeight || 236);
    const left = Math.min(Math.max(8, clientX), window.innerWidth - mw - 8);
    const top = Math.min(Math.max(8, clientY - mh), window.innerHeight - mh - 8);
    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;
    menuEl = menu;
  }

  function attachSubagentDom(sub) {
    if (!stageEl || typeof document === 'undefined') return;
    const subAbort = new AbortController();
    const sig = subAbort.signal;
    sub.abortCtl = subAbort;

    const cv = document.createElement('canvas');
    cv.className = 'agy-pet-subagent-canvas';
    cv.setAttribute('data-subagent-id', sub.id);
    cv.style.position = 'absolute';
    cv.style.left = '0';
    cv.style.top = '0';
    cv.style.pointerEvents = 'none';
    cv.style.zIndex = '3';
    cv.style.imageRendering = 'auto';
    cv.style.willChange = 'transform';
    cv.style.display = sub.visible ? 'block' : 'none';
    cv.style.filter = resolveContrastFilter('slime', sub.theme, detectLightBackground());

    const hit = document.createElement('div');
    hit.className = 'agy-pet-subagent-hit';
    hit.setAttribute('data-subagent-id', sub.id);
    hit.title = getSubagentHitTitle(sub);
    hit.style.position = 'absolute';
    hit.style.left = '0';
    hit.style.top = '0';
    hit.style.pointerEvents = 'auto';
    hit.style.cursor = 'grab';
    hit.style.background = 'transparent';
    hit.style.touchAction = 'none';
    hit.style.userSelect = 'none';
    hit.style.borderRadius = '46% 46% 36% 36%';
    hit.style.zIndex = '3';
    hit.style.display = sub.visible ? 'block' : 'none';

    const pill = document.createElement('div');
    pill.className = 'agy-pet-subagent-pill';
    pill.setAttribute('data-subagent-pill', sub.id);
    pill.style.position = 'absolute';
    pill.style.left = '0';
    pill.style.top = '0';
    pill.style.pointerEvents = 'none';
    pill.style.zIndex = '4';
    pill.style.display = sub.visible ? 'inline-flex' : 'none';
    pill.style.alignItems = 'center';
    pill.style.gap = '4px';
    pill.style.padding = '1px 6px';
    pill.style.borderRadius = '999px';
    pill.style.border = '1px solid rgba(168, 139, 245, 0.36)';
    pill.style.fontSize = '10px';
    pill.style.fontWeight = '600';
    pill.style.lineHeight = '1.35';
    pill.style.whiteSpace = 'nowrap';
    pill.style.fontFamily = 'ui-sans-serif, -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif';
    pill.style.boxShadow = '0 2px 8px rgba(0, 0, 0, 0.22)';

    const dot = document.createElement('span');
    dot.className = 'agy-pet-subagent-dot';
    dot.style.width = '5px';
    dot.style.height = '5px';
    dot.style.borderRadius = '50%';
    dot.style.flexShrink = '0';

    const txt = document.createElement('span');
    txt.className = 'agy-pet-subagent-label';
    pill.append(dot, txt);

    sub.canvas = cv;
    sub.ctx = cv.getContext('2d');
    sub.hitEl = hit;
    sub.badgeEl = pill;
    sub.dotEl = dot;
    sub.textEl = txt;
    syncSubagentPill(sub);
    syncSubagentHitbox(sub);

    hit.addEventListener('pointerenter', () => { sub.hovered = true; }, { signal: sig });
    hit.addEventListener('pointerleave', () => { sub.hovered = false; }, { signal: sig });

    hit.addEventListener(
      'pointerdown',
      (e) => {
        const isRightAsLeft = !cfg.enableTestMenu && e.button === 2;
        if ((e.button !== 0 && !isRightAsLeft) || sub.merging) return;
        if (typeof e.preventDefault === 'function') e.preventDefault();
        if (typeof e.stopPropagation === 'function') e.stopPropagation();
        closeMenu();
        if (state.duo && state.duo.subIds.includes(sub.id)) cancelDuoInteraction();
        const ts = Number.isFinite(e?.ts) ? e.ts : performance.now();
        sub.dragging = true;
        sub.dragAnimActive = false;
        sub.dragPointerId = e.pointerId ?? null;
        sub.movedDuringDrag = false;
        sub.lockedUntil = 0;
        sub.downAt = ts;
        sub.lastMoveTs = ts;
        sub.dragVx = 0;
        sub.dragVy = 0;
        sub.vx = 0;
        sub.vy = 0;
        sub.bounceCount = 0;
        sub.pendulumAngle = 0;
        sub.pendulumVel = 0;
        sub.hoverStackTargetId = null;
        const sr = stageEl.getBoundingClientRect();
        const px = e.clientX - sr.left;
        const py = e.clientY - sr.top;
        sub.dragStartPx = px;
        sub.dragStartPy = py;
        sub.dragOffX = px - sub.x;
        sub.dragOffY = py - (STAGE_HEIGHT + sub.y);
        sub.lastPx = px;
        sub.lastPy = py;
        sub.dragSamples = [{ x: px, y: py, ts }];
        syncSubagentHitbox(sub);
        if (typeof hit.setPointerCapture === 'function' && e.pointerId != null) {
          try { hit.setPointerCapture(e.pointerId); } catch {}
        }
      },
      { signal: sig }
    );

    const onSubPointerMove = (e) => {
      if (!sub.dragging) return;
      if (e.pointerId != null && sub.dragPointerId != null && e.pointerId !== sub.dragPointerId) return;
      const ts = Number.isFinite(e?.ts) ? e.ts : performance.now();
      const dtMove = Math.max(0.008, Math.min(0.08, (ts - sub.lastMoveTs) / 1000));
      const sr = stageEl.getBoundingClientRect();
      const px = e.clientX - sr.left;
      const py = e.clientY - sr.top;
      if (Math.hypot(px - sub.dragStartPx, py - sub.dragStartPy) > 3 || Math.hypot(px - sub.lastPx, py - sub.lastPy) > 3) {
        sub.movedDuringDrag = true;
        if (sub.stackId) {
          detachFromStack(sub.id, { now: ts, forDrag: true });
        }
        if (!sub.dragAnimActive) {
          sub.dragAnimActive = true;
          sub.moduleKey = 'slime_drag';
          sub.moduleStartMs = ts;
          sub.airPhase = 'none';
          if (sub.canvas) sub.canvas.style.zIndex = '120';
        }
      }
      pushDragSample(sub.dragSamples, px, py, ts);
      const instVx = (px - sub.lastPx) / dtMove;
      const instVy = (py - sub.lastPy) / dtMove;
      sub.dragVx = Math.max(-680, Math.min(680, sub.dragVx * 0.52 + instVx * 0.48));
      sub.dragVy = Math.max(-580, Math.min(440, sub.dragVy * 0.52 + instVy * 0.48));
      if (Math.abs(sub.dragVx) > 75) sub.facing = sub.dragVx > 0 ? 1 : -1;
      if (sub.movedDuringDrag || !sub.stackId) {
        const pad = 22;
        const minY = getViewportMinY(getSubagentDisplaySize());
        sub.x = Math.min(Math.max(px - sub.dragOffX, pad), Math.max(pad, stageWidth - pad));
        sub.y = Math.min(0, Math.max(minY, py - sub.dragOffY - STAGE_HEIGHT));
        applyDragHoverFeedback(sub.id, sub, ts);
      }
      sub.lastPx = px;
      sub.lastPy = py;
      sub.lastMoveTs = ts;
      syncSubagentHitbox(sub);
    };

    const endSubDrag = (e) => {
      if (!sub.dragging) return;
      if (e && e.pointerId != null && sub.dragPointerId != null && e.pointerId !== sub.dragPointerId) return;
      sub.dragging = false;
      sub.dragPointerId = null;
      const wasDragAnim = sub.dragAnimActive;
      sub.dragAnimActive = false;
      sub.hoverStackTargetId = null;
      const ts = Number.isFinite(e?.ts) ? e.ts : performance.now();
      const rel = computeReleaseVelocity(sub.dragSamples, sub.dragVx, sub.dragVy, ts, 680, -580, 440);
      sub.dragSamples = [];
      sub.dragVx = rel.vx;
      sub.dragVy = rel.vy;
      if (!sub.movedDuringDrag && !wasDragAnim && ts - sub.downAt < 250) {
        if (sub.stackId) {
          const tw = getTowerById(sub.stackId);
          if (tw) {
            triggerTowerSquish(tw, 0.78, ts, tw.members.length - 1);
            tw.swayVel += (Math.random() < 0.5 ? -1 : 1) * 0.24;
          }
          spawnSubagentParticles(sub, 'heart', 6, 26);
          syncSubagentHitbox(sub);
          return;
        }
        if (sub.canvas) sub.canvas.style.zIndex = '3';
        sub.airPhase = 'none';
        sub.moduleKey = 'slime_pet';
        sub.moduleStartMs = ts;
        sub.lockedUntil = ts + 2200;
        spawnSubagentParticles(sub, 'heart', 6, 22);
        syncSubagentHitbox(sub);
        return;
      }
      const speed = Math.hypot(rel.vx, rel.vy);
      if (speed <= 220) {
        const dropTarget = findStackDropTarget(sub.id, sub.x, sub.y);
        if (dropTarget) {
          stackSlimeOn(sub.id, dropTarget.targetId, { animate: true, fromX: sub.x, fromY: sub.y, startMs: ts });
          syncSubagentHitbox(sub);
          return;
        }
      }
      if (sub.canvas) sub.canvas.style.zIndex = '3';
      if (sub.y < -3 || speed > 70) {
        if (sub.stackIgnoreId) {
          sub.stackIgnoreUntilMs = Math.max(sub.stackIgnoreUntilMs || 0, Math.max(ts, state.lastStepNow || 0) + 220);
        }
        sub.vx = Math.max(-620, Math.min(620, rel.vx * 0.85));
        sub.vy = Math.max(-520, Math.min(340, rel.vy * 0.85));
        if (sub.y >= -3 && Math.abs(sub.vx) > 70) sub.vy = Math.min(sub.vy, -145);
        sub.throwDir = classifyThrowDir(sub.vx, sub.vy);
        if (sub.throwDir === 'left') sub.facing = -1;
        else if (sub.throwDir === 'right') sub.facing = 1;
        sub.airPhase = 'flying';
        sub.bounceCount = 0;
        sub.moduleKey = 'slime_bounce';
        sub.moduleStartMs = ts;
        sub.lockedUntil = 0;
        spawnSubagentParticles(sub, 'star', 6, 26);
      } else {
        sub.y = 0;
        sub.vx = 0;
        sub.vy = 0;
        sub.throwDir = 'up';
        sub.airPhase = 'landing';
        sub.impactStrength = 0.38;
        sub.moduleKey = 'slime_bounce';
        sub.moduleStartMs = ts;
      }
      syncSubagentHitbox(sub);
    };
    window.addEventListener('pointermove', onSubPointerMove, { signal: sig });
    window.addEventListener('pointerup', endSubDrag, { signal: sig });
    window.addEventListener('pointercancel', endSubDrag, { signal: sig });
    hit.addEventListener(
      'contextmenu',
      (e) => {
        if (typeof e.preventDefault === 'function') e.preventDefault();
        if (typeof e.stopPropagation === 'function') e.stopPropagation();
        if (cfg.enableTestMenu) {
          openSubagentMenu(sub, e.clientX, e.clientY);
        } else {
          closeMenu();
        }
      },
      { signal: sig }
    );

    stageEl.append(cv, hit, pill);
  }

  function revealSubagentWithPop(sub, now) {
    if (sub.visible) return;
    sub.visible = true;
    sub.moduleStartMs = now;
    if (sub.canvas) sub.canvas.style.display = 'block';
    if (sub.hitEl) sub.hitEl.style.display = 'block';
    if (sub.badgeEl) sub.badgeEl.style.display = 'inline-flex';
    syncSubagentHitbox(sub);
    spawnParticles('star', sub.x, STAGE_HEIGHT - 14, 8, 42);
  }

  function spawnSubagent(opts = {}) {
    const now = Number.isFinite(opts.startMs) ? opts.startMs : performance.now();
    // Reveal any still-pending split subagent immediately if spawning multiple rapidly
    for (const prev of state.subagents) {
      if (!prev.visible) revealSubagentWithPop(prev, now);
    }

    if (opts.id) {
      const existing = state.subagents.find((s) => s.id === String(opts.id));
      if (existing) {
        updateSubagent(existing.id, opts);
        return summarizeSubagent(existing);
      }
    }
    if (state.subagents.length >= MAX_SUBAGENTS) return null;

    const seq = ++nextSubagentSeq;
    const id = opts.id ? String(opts.id) : `agent-${seq}`;
    const label = opts.label ? String(opts.label) : `子代理 #${seq}`;
    const theme =
      opts.theme === 'auto'
        ? SLIME_THEMES[(seq - 1) % SLIME_THEMES.length]
        : opts.theme
          ? normalizeSlimeTheme(opts.theme)
          : cfg.slimeTheme;
    const status = normalizeSubagentStatus(opts.status);

    const subPad = 26;
    const dir = state.facing < 0 ? -1 : 1;
    const slotOffset = 52 + ((state.subagents.length % 3) * 44) + Math.round(Math.random() * 14);
    const side = state.subagents.length % 2 === 0 ? dir : -dir;
    let targetX = state.x + side * slotOffset;
    if (targetX < subPad || targetX > stageWidth - subPad) {
      targetX = Math.max(subPad, Math.min(stageWidth - subPad, state.x - side * slotOffset));
    }
    const customX = Number.isFinite(opts.x) ? Math.max(subPad, Math.min(stageWidth - subPad, opts.x)) : null;
    const delayedSplit = Boolean(opts.fromBigSlimeSplit);
    const startX = customX !== null
      ? customX
      : delayedSplit
        ? Math.max(subPad, Math.min(stageWidth - subPad, state.x + dir * 26))
        : Math.max(subPad, Math.min(stageWidth - subPad, state.x + (targetX >= state.x ? 22 : -22)));
    const hopDir = customX !== null ? (state.x >= customX ? 1 : -1) : delayedSplit ? dir : (targetX >= startX ? 1 : -1);

    const sub = {
      id,
      label,
      theme,
      status,
      hostManaged: Boolean(opts.hostManaged),
      x: startX,
      y: customX !== null ? 0 : delayedSplit ? -8 : -6,
      vx: customX !== null
        ? 0
        : delayedSplit
          ? dir * (105 + Math.round(Math.random() * 25))
          : hopDir * (95 + Math.min(70, Math.abs(targetX - startX) * 0.65)),
      vy: customX !== null ? 0 : delayedSplit ? -190 : -185,
      facing: hopDir,
      dragging: false,
      dragAnimActive: false,
      dragPointerId: null,
      dragSamples: [],
      movedDuringDrag: false,
      downAt: 0,
      lastMoveTs: 0,
      dragVx: 0,
      dragVy: 0,
      dragOffX: 0,
      dragOffY: 0,
      dragStartPx: 0,
      dragStartPy: 0,
      lastPx: 0,
      lastPy: 0,
      pendulumAngle: 0,
      pendulumVel: 0,
      airPhase: 'none',
      throwDir: 'up',
      impactStrength: 0.7,
      bounceCount: 0,
      moduleKey: 'slime_hop',
      moduleStartMs: now,
      lockedUntil: 0,
      afterOnce: null,
      nextAutoAt: now + 1800 + Math.random() * 2400,
      merging: false,
      mergeTargetX: state.x,
      mergeTimerMs: 0,
      eatTargeted: false,
      eatStackRole: null,
      eatScaleX: 1,
      eatScaleY: 1,
      eatAlpha: 1,
      eatScatter: null,
      stackId: null,
      stackRole: null,
      stackTier: 0,
      stackSquish: 0,
      stackSquishAmp: 0,
      stackSquishStartMs: 0,
      stackSway: 0,
      stackArrive: null,
      stackDrop: null,
      throwCatchAlign: null,
      stackIgnoreId: null,
      stackIgnoreUntilMs: 0,
      hoverStackTargetId: null,
      hoverStackTickMs: 0,
      hovered: false,
      duoActive: false,
      duoStackRole: null,
      duoOffsetX: 0,
      duoOffsetY: 0,
      duoScaleX: 1,
      duoScaleY: 1,
      visible: !delayedSplit,
      spawnVisibleAtMs: delayedSplit ? now + 680 : now,
      canvas: null,
      ctx: null,
      hitEl: null,
      badgeEl: null,
      dotEl: null,
      textEl: null,
      abortCtl: null,
      particles: [],
      lastParticleEmitMs: now,
      smoothRot: 0,
      smoothScaleX: 1,
      smoothScaleY: 1,
      smoothOffX: 0,
      smoothOffY: 0,
      smoothInit: false,
      lastRenderModKey: '',
      lastRenderFrameIdx: 0,
      lastRenderFlip: false,
      prevRenderModKey: '',
      prevRenderFrameIdx: 0,
      prevRenderFlip: false,
      fadeStartMs: -1,
      fadeDurMs: 0,
      crossFadeActive: false,
    };

    state.subagents.push(sub);
    if (mounted && stageEl) {
      attachSubagentDom(sub);
    }
    if (!delayedSplit) {
      spawnParticles('star', startX, STAGE_HEIGHT - 14, 8, 42);
    }
    return { id: sub.id, label: sub.label, theme: sub.theme, status: sub.status };
  }

  function updateSubagent(id, patch = {}) {
    const sub = state.subagents.find((s) => s.id === String(id));
    if (!sub || !patch || typeof patch !== 'object') return null;
    if (patch.label != null && String(patch.label).trim()) {
      sub.label = String(patch.label).trim();
    }
    if (patch.status != null) {
      sub.status = normalizeSubagentStatus(patch.status);
      if (!sub.dragging && !sub.stackId && !sub.eatTargeted && sub.airPhase === 'none' && !sub.merging) {
        sub.moduleKey = sub.status === 'working' ? 'slime_hop' : 'slime_idle';
        sub.moduleStartMs = performance.now();
        sub.lockedUntil = 0;
      }
    }
    if (patch.theme != null) {
      sub.theme = normalizeSlimeTheme(patch.theme);
      if (sub.canvas) {
        sub.canvas.style.filter = resolveContrastFilter('slime', sub.theme, detectLightBackground());
      }
    }
    syncSubagentPill(sub);
    return summarizeSubagent(sub);
  }

  function dismissSubagent(id, opts = {}) {
    const sub = state.subagents.find((s) => s.id === String(id));
    if (!sub) return false;
    const now = Number.isFinite(opts?.startMs) ? opts.startMs : performance.now();
    return enqueueEatRecall([sub.id], now) > 0;
  }

  function mergeAllSubagents(opts = {}) {
    const now = Number.isFinite(opts?.startMs) ? opts.startMs : performance.now();
    const ids = state.subagents.filter((s) => !s.merging && !s.eatTargeted).map((s) => s.id);
    return enqueueEatRecall(ids, now);
  }

  function listSubagents() {
    return state.subagents.map(summarizeSubagent);
  }

  function resetDuoVisualTransforms() {
    state.duoStackRole = null;
    state.duoOffsetX = 0;
    state.duoOffsetY = 0;
    state.duoScaleX = 1;
    state.duoScaleY = 1;
    state.duoCrownAlpha = 1;
  }

  function cancelDuoInteraction() {
    if (!state.duo) return;
    for (const sid of state.duo.subIds || [state.duo.subId]) {
      const sub = state.subagents.find((s) => s.id === sid);
      if (sub) {
        sub.duoActive = false;
        sub.duoStackRole = null;
        sub.duoOffsetX = 0;
        sub.duoOffsetY = 0;
        sub.duoScaleX = 1;
        sub.duoScaleY = 1;
        if (sub.y < 0 && sub.airPhase === 'none' && !sub.dragging) {
          sub.vy = Math.max(sub.vy, 10);
        }
      }
    }
    resetDuoVisualTransforms();
    state.duo = null;
  }

  function finishDuoInteraction(now) {
    if (!state.duo) return;
    for (const sid of state.duo.subIds || [state.duo.subId]) {
      const sub = state.subagents.find((s) => s.id === sid);
      if (sub) {
        sub.duoActive = false;
        sub.duoStackRole = null;
        sub.duoOffsetX = 0;
        sub.duoOffsetY = 0;
        sub.duoScaleX = 1;
        sub.duoScaleY = 1;
        sub.y = 0;
        sub.vx = 0;
        sub.vy = 0;
        sub.airPhase = 'none';
        // Calm closing beat: pause peacefully beside Big Slime instead of bolting away on frame 0
        sub.moduleKey = 'slime_idle';
        sub.moduleStartMs = now;
        sub.lockedUntil = now + 950;
        sub.nextAutoAt = now + 2600 + Math.random() * 2000;
      }
    }
    resetDuoVisualTransforms();
    state.duo = null;
    if (!state.dragging && !state.stackId && state.airPhase === 'none' && state.form === 'big_slime') {
      play('slime_idle', { manual: false, startMs: now });
    }
  }

  function pickRoundRobinPartners(eligible, count, pinnedSubId = null) {
    if (pinnedSubId != null && String(pinnedSubId).trim()) {
      const pid = String(pinnedSubId).trim();
      const target = state.subagents.find((s) => s.id === pid && !s.merging && !s.dragging);
      if (target) {
        lastDuoSubId = target.id;
        return [target];
      }
    }
    if (!eligible.length) return [];
    const lastIdx = lastDuoSubId ? eligible.findIndex((s) => s.id === lastDuoSubId) : -1;
    const startIdx = lastIdx >= 0 ? (lastIdx + 1) % eligible.length : 0;
    const take = Math.min(count, eligible.length);
    const picked = [];
    for (let i = 0; i < take; i++) {
      picked.push(eligible[(startIdx + i) % eligible.length]);
    }
    if (picked.length > 0) {
      lastDuoSubId = picked[0].id;
    }
    return picked;
  }

  function computeSyncHopSlots(count, bigX, subPad) {
    const baseOffsets = [-58, 58, -104, 104, -150, 150, -196, 196, -242, 242];
    const valid = [];
    for (const off of baseOffsets) {
      const cand = bigX + off;
      if (cand >= subPad && cand <= stageWidth - subPad) {
        valid.push(cand);
        if (valid.length >= count) break;
      }
    }
    while (valid.length < count) {
      const idx = valid.length;
      const side = idx % 2 === 0 ? 1 : -1;
      valid.push(Math.max(subPad, Math.min(stageWidth - subPad, bigX + side * (58 + idx * 32))));
    }
    return valid.slice(0, count).sort((a, b) => a - b);
  }

  function triggerDuoInteraction(kind = null, { subId = null, startMs = null } = {}) {
    closeMenu();
    cancelDuoInteraction();
    cancelEatRecall();
    const now = Number.isFinite(startMs) ? startMs : performance.now();
    if (state.stackId) {
      detachFromStack('main', { now, forDrag: false, skipPhysics: true });
    }

    // Cleanly reset ANY prior Big Slime timers, callbacks, wrap state, or flight physics so nothing cuts mid-duo!
    resetFlightPhysics();
    state.lockedUntil = 0;
    state.manualLock = false;
    state.afterOnce = null;
    state.wrapPhase = 'none';
    state.wrapAlpha = 1;
    state.wrapTimerMs = 0;
    state.vx = 0;
    state.vy = 0;
    state.y = 0;
    state.airPhase = 'none';
    state.landSquish = 0;
    resetDuoVisualTransforms();

    if (state.form !== 'big_slime') {
      state.form = 'big_slime';
      state.renderSize = getFormDisplaySize('big_slime');
      syncContrastFilter();
      syncStagePosition();
    }
    play('slime_idle', { manual: false, startMs: now });

    let eligible = state.subagents.filter((s) => !s.merging && !s.dragging && s.visible);
    if (!eligible.length) {
      eligible = state.subagents.filter((s) => !s.merging && !s.dragging);
    }
    if (!eligible.length) {
      const spawned = spawnSubagent({ fromBigSlimeSplit: false, startMs: now });
      if (!spawned) return null;
      const fresh = state.subagents.find((s) => s.id === spawned.id);
      if (fresh) eligible = [fresh];
    }
    if (!eligible.length) return null;

    let chosen = kind ? DUO_INTERACTIONS.find((d) => d.kind === String(kind).trim()) : null;
    if (!chosen) {
      const pool = DUO_INTERACTIONS.filter((d) => d.kind !== lastDuoKind);
      chosen = pool[Math.floor(Math.random() * pool.length)] || DUO_INTERACTIONS[0];
    }
    lastDuoKind = chosen.kind;

    const pinned = subId != null && String(subId).trim() ? String(subId).trim() : null;
    let partners;
    if (pinned) {
      partners = pickRoundRobinPartners(eligible, 1, pinned);
    } else if (chosen.kind === 'sync_hop') {
      // ALL eligible resident subagents join the chorus line (up to 6)!
      partners = eligible.slice(0, MAX_SUBAGENTS);
      if (partners.length > 0) lastDuoSubId = partners[0].id;
    } else if (chosen.kind === 'nuzzle_purr' && eligible.length >= 2) {
      // Double-cheek cuddle sandwich with 2 fairly-rotated partners!
      partners = pickRoundRobinPartners(eligible, 2, null);
    } else {
      // Single-partner fair round-robin rotation across ALL eligible subagents!
      partners = pickRoundRobinPartners(eligible, 1, null);
    }
    if (!partners.length) return null;

    const subPad = 24;
    const primary = partners[0];
    let primarySide = primary.x >= state.x ? 1 : -1;
    if (primarySide > 0 && stageWidth - state.x < 78 && state.x > 78) primarySide = -1;
    else if (primarySide < 0 && state.x < 78 && stageWidth - state.x > 78) primarySide = 1;

    // Compute per-participant approach destinations & distance-proportional durations (NEVER snap airborne sub.y = 0!)
    const duoSpeedMul = state.maxTierHalo ? 1.18 : 1;
    let members = [];
    if (chosen.kind === 'sync_hop') {
      const sortedSubs = partners.slice().sort((a, b) => a.x - b.x);
      const slots = computeSyncHopSlots(sortedSubs.length, state.x, subPad);
      members = sortedSubs.map((s, idx) => {
        const destX = slots[idx];
        const dist = Math.abs(destX - s.x);
        return {
          subId: s.id,
          startX: s.x,
          startY: s.y,
          destX,
          side: destX >= state.x ? 1 : -1,
          dur: (dist < 16 ? 0.28 : Math.max(0.38, Math.min(1.35, dist / 150))) / duoSpeedMul,
          hops: Math.max(1, Math.round(dist / 85)),
          arcAmp: Math.max(8, Math.min(18, dist * 0.12)),
          arrived: false,
        };
      });
    } else if (chosen.kind === 'nuzzle_purr' && partners.length >= 2) {
      const sorted2 = partners.slice(0, 2).sort((a, b) => a.x - b.x);
      const leftX = Math.max(subPad, state.x - 48);
      const rightX = Math.min(stageWidth - subPad, state.x + 48);
      const targets = [
        { sub: sorted2[0], destX: leftX, side: -1 },
        { sub: sorted2[1], destX: rightX, side: 1 },
      ];
      members = targets.map(({ sub: s, destX, side }) => {
        const dist = Math.abs(destX - s.x);
        return {
          subId: s.id,
          startX: s.x,
          startY: s.y,
          destX,
          side,
          dur: (dist < 16 ? 0.28 : Math.max(0.38, Math.min(1.35, dist / 150))) / duoSpeedMul,
          hops: Math.max(1, Math.round(dist / 85)),
          arcAmp: Math.max(8, Math.min(18, dist * 0.12)),
          arrived: false,
        };
      });
    } else {
      const destX = Math.max(subPad, Math.min(stageWidth - subPad, state.x + primarySide * 48));
      const dist = Math.abs(destX - primary.x);
      members = [
        {
          subId: primary.id,
          startX: primary.x,
          startY: primary.y,
          destX,
          side: primarySide,
          dur: (dist < 16 ? 0.28 : Math.max(0.38, Math.min(1.35, dist / 150))) / duoSpeedMul,
          hops: Math.max(1, Math.round(dist / 85)),
          arcAmp: Math.max(8, Math.min(18, dist * 0.12)),
          arrived: false,
        },
      ];
    }

    const subIds = [];
    const subLabels = [];
    for (const m of members) {
      const s = state.subagents.find((x) => x.id === m.subId);
      if (!s) continue;
      if (s.stackId) {
        detachFromStack(s.id, { now, forDrag: false, skipPhysics: true });
      }
      if (!s.visible) revealSubagentWithPop(s, now);
      s.duoActive = true;
      s.duoStackRole = null;
      s.duoOffsetX = 0;
      s.duoOffsetY = 0;
      s.duoScaleX = 1;
      s.duoScaleY = 1;
      s.dragging = false;
      s.dragAnimActive = false;
      s.merging = false;
      s.airPhase = 'none';
      s.vx = 0;
      s.vy = 0;
      s.lockedUntil = 0;
      s.moduleKey = 'slime_hop';
      s.moduleStartMs = now;
      subIds.push(s.id);
      subLabels.push(s.label);
    }

    state.lastActivityAt = Date.now();
    state.duo = {
      kind: chosen.kind,
      name: chosen.name,
      subId: subIds[0],
      subIds,
      subLabels,
      members,
      phase: 'approach',
      phaseStartMs: now,
      startMs: now,
      side: primarySide,
      hopCount: 0,
      lastSparkMs: now,
    };
    return {
      kind: chosen.kind,
      name: chosen.name,
      subId: subIds[0],
      subIds: subIds.slice(),
      subLabels: subLabels.slice(),
      phase: 'approach',
    };
  }

  function stepDuoInteraction(dt, now) {
    const duo = state.duo;
    if (!duo) return;
    if (state.dragging || state.form !== 'big_slime') {
      cancelDuoInteraction();
      return;
    }
    const subMap = new Map();
    for (const m of duo.members) {
      const s = state.subagents.find((x) => x.id === m.subId);
      if (!s || s.merging || s.dragging) {
        cancelDuoInteraction();
        return;
      }
      subMap.set(m.subId, s);
    }

    const subPad = 24;
    const phaseSec = Math.max(0, (now - duo.phaseStartMs) / 1000);
    const enterPhase = (nextPhase) => {
      duo.phase = nextPhase;
      duo.phaseStartMs = now;
      for (const m of duo.members) {
        const s = subMap.get(m.subId);
        if (s) {
          m.startX = s.x;
          m.startY = s.y;
        }
      }
    };

    // Shared natural multi-hop approach phase for ALL 4 duo interactions
    if (duo.phase === 'approach') {
      const lead = subMap.get(duo.members[0].subId);
      if (lead) {
        state.facing = lead.x >= state.x ? 1 : -1;
      }
      let allArrived = true;
      for (const m of duo.members) {
        const s = subMap.get(m.subId);
        const u = Math.min(1, phaseSec / m.dur);
        const e = smoothstep01(u);
        s.x = m.startX + (m.destX - m.startX) * e;
        s.y = m.startY * (1 - e) - Math.abs(Math.sin(u * Math.PI * m.hops)) * m.arcAmp;
        if (u < 1) {
          allArrived = false;
          s.facing = m.destX >= m.startX ? 1 : -1;
          s.moduleKey = 'slime_hop';
        } else {
          s.x = m.destX;
          s.y = 0;
          s.facing = state.x >= s.x ? 1 : -1;
          s.moduleKey = 'slime_idle';
          m.arrived = true;
        }
      }
      if (!allArrived) return;

      // All participants have arrived grounded at y = 0 -> enter interaction-specific phase!
      if (duo.kind === 'head_stack') {
        const s = subMap.get(duo.members[0].subId);
        s.facing = state.x >= s.x ? 1 : -1;
        state.facing = -s.facing;
        s.moduleKey = 'slime_idle';
        s.moduleStartMs = now;
        enterPhase('crouch');
      } else if (duo.kind === 'nuzzle_purr') {
        for (const m of duo.members) {
          const s = subMap.get(m.subId);
          s.facing = -m.side;
          s.moduleKey = 'slime_pet';
          s.moduleStartMs = now;
          spawnParticles('heart', (state.x + s.x) / 2, STAGE_HEIGHT - 24, 5, 22);
        }
        if (duo.members.length === 1) {
          state.facing = duo.members[0].side;
        }
        play('slime_pet', { manual: false, startMs: now });
        duo.lastSparkMs = now;
        enterPhase('nuzzle');
      } else if (duo.kind === 'sync_hop') {
        for (const m of duo.members) {
          const s = subMap.get(m.subId);
          s.facing = state.facing;
          s.moduleKey = 'slime_idle';
          s.moduleStartMs = now;
        }
        enterPhase('ready');
      } else if (duo.kind === 'toss_play') {
        const s = subMap.get(duo.members[0].subId);
        s.facing = state.x >= s.x ? 1 : -1;
        state.facing = duo.side;
        s.moduleKey = 'slime_bounce';
        s.moduleStartMs = now;
        s.airPhase = 'flying';
        s.throwDir = 'up';
        s.vy = -240;
        spawnSubagentParticles(s, 'star', 4, 20);
        enterPhase('board');
      }
      return;
    }

    // ── 1. head_stack (叠叠乐骑头): approach -> crouch -> jump_on -> perch (M19 slime_stack exact seat!) -> hop_off -> land_settle ──
    if (duo.kind === 'head_stack') {
      const m = duo.members[0];
      const sub = subMap.get(m.subId);
      const baseM = STACK_METRICS.base;
      const topM = STACK_METRICS.top;
      const bigSz = Math.round(state.renderSize || getFormDisplaySize('big_slime'));
      const subSz = getSubagentDisplaySize();
      const nestle = Math.max(1.5, Math.min(3.5, Math.min(bigSz, subSz) * 0.045));
      const perchY = -(1 - baseM.topY) * bigSz + (1 - topM.bottomY) * subSz + nestle;
      const stackFlip = computeSpriteFlip('slime_stack', 0, state.facing, { isPreview: false });
      const bigBodyOff = (stackFlip ? (0.5 - baseM.centerX) : (baseM.centerX - 0.5)) * bigSz;
      const subBodyOff = (stackFlip ? (0.5 - topM.centerX) : (topM.centerX - 0.5)) * subSz;
      const perchX = state.x + bigBodyOff - subBodyOff;

      if (duo.phase === 'crouch') {
        const u = Math.min(1, phaseSec / 0.22);
        const sq = Math.sin(u * Math.PI) * 0.14;
        sub.duoScaleX = 1 + sq;
        sub.duoScaleY = 1 - sq;
        if (u >= 1) {
          sub.duoScaleX = 1;
          sub.duoScaleY = 1;
          sub.moduleKey = 'slime_bounce';
          sub.moduleStartMs = now;
          sub.airPhase = 'flying';
          sub.throwDir = 'up';
          sub.vy = -360;
          spawnSubagentParticles(sub, 'star', 4, 22);
          enterPhase('jump_on');
        }
      } else if (duo.phase === 'jump_on') {
        const dur = 0.52;
        const u = Math.min(1, phaseSec / dur);
        const arcH = 42;
        sub.x = m.startX + (perchX - m.startX) * smoothstep01(u);
        sub.y = perchY * u - Math.sin(u * Math.PI) * arcH;
        // Real analytical vertical velocity dy/dt -> drives M06 f0 UP launch -> f2 descent seamlessly!
        sub.vy = (perchY - arcH * Math.PI * Math.cos(u * Math.PI)) / dur;
        sub.facing = state.facing;
        state.duoCrownAlpha = 1 - smoothstep01((u - 0.55) / 0.35);
        if (u >= 1) {
          sub.x = perchX;
          sub.y = perchY;
          sub.vy = 0;
          sub.airPhase = 'none';
          sub.duoStackRole = 'top';
          sub.moduleKey = 'slime_stack';
          sub.moduleStartMs = now;
          state.duoStackRole = 'base';
          state.duoCrownAlpha = 0;
          state.landSquish = 0.55;
          play('slime_stack', { manual: false, startMs: now });
          spawnParticles('heart', state.x, STAGE_HEIGHT + perchY - 12, 6, 36);
          duo.lastSparkMs = now;
          enterPhase('perch');
        }
      } else if (duo.phase === 'perch') {
        state.duoStackRole = 'base';
        state.duoCrownAlpha = 0;
        sub.duoStackRole = 'top';
        sub.x = perchX;
        sub.y = perchY;
        sub.facing = state.facing;
        sub.moduleKey = 'slime_stack';
        if (state.moduleKey !== 'slime_stack') {
          play('slime_stack', { manual: false, startMs: now });
        }
        if (now - duo.lastSparkMs > 520) {
          duo.lastSparkMs = now;
          spawnParticles(Math.random() < 0.6 ? 'heart' : 'star', state.x, STAGE_HEIGHT + perchY - 10, 2, 28);
        }
        if (phaseSec >= 2.60) {
          state.duoStackRole = null;
          sub.duoStackRole = null;
          sub.moduleKey = 'slime_bounce';
          sub.moduleStartMs = now;
          sub.airPhase = 'flying';
          sub.throwDir = 'up';
          sub.vy = -120;
          play('slime_idle', { manual: false, startMs: now });
          enterPhase('hop_off');
        }
      } else if (duo.phase === 'hop_off') {
        const dur = 0.50;
        const destX = Math.max(subPad, Math.min(stageWidth - subPad, state.x + duo.side * 56));
        const u = Math.min(1, phaseSec / dur);
        const arcH = 38;
        sub.x = m.startX + (destX - m.startX) * smoothstep01(u);
        sub.y = m.startY * (1 - u) - Math.sin(u * Math.PI) * arcH;
        sub.vy = (-m.startY - arcH * Math.PI * Math.cos(u * Math.PI)) / dur;
        sub.facing = destX >= state.x ? 1 : -1;
        // Fade crown smoothly back in ONLY once subagent has cleared the dome (u >= 0.45)
        state.duoCrownAlpha = smoothstep01((u - 0.45) / 0.45);
        if (u >= 1) {
          sub.x = destX;
          sub.y = 0;
          sub.vx = 0;
          sub.vy = 0;
          state.duoCrownAlpha = 1;
          sub.airPhase = 'landing';
          sub.impactStrength = 0.55;
          sub.throwDir = 'up';
          sub.moduleKey = 'slime_bounce';
          sub.moduleStartMs = now;
          spawnSubagentParticles(sub, 'star', 5, 24);
          enterPhase('land_settle');
        }
      } else {
        // land_settle: play full M06 landing settle cleanly to completion
        state.duoCrownAlpha = 1;
        const landCh = evaluateChoreography('slime_bounce', Math.max(0, now - sub.moduleStartMs), {
          isPreview: false,
          airPhase: 'landing',
          impactStrength: 0.55,
          throwDir: 'up',
        });
        if (landCh.done || phaseSec >= 0.92) {
          finishDuoInteraction(now);
        }
      }
      return;
    }

    // ── 2. nuzzle_purr (贴贴蹭脸): approach -> nuzzle (exact 3.0 cosine cycles) -> settle ──
    if (duo.kind === 'nuzzle_purr') {
      if (duo.phase === 'nuzzle') {
        const pulse = 0.5 * (1 - Math.cos(phaseSec * ((2 * Math.PI) / 0.90)));
        if (duo.members.length === 1) {
          const m0 = duo.members[0];
          const s0 = subMap.get(m0.subId);
          state.facing = m0.side;
          s0.facing = -m0.side;
          s0.x = m0.destX;
          s0.y = 0;
          state.duoOffsetX = m0.side * pulse * 4.0;
          s0.duoOffsetX = -m0.side * pulse * 4.5;
        } else {
          // Double-cheek cuddle sandwich: 2 exact smooth sway cycles in 2.70s (ends at exact 0.00!)
          state.duoOffsetX = Math.sin(phaseSec * ((2 * Math.PI) / 1.35)) * 2.8;
          for (const m of duo.members) {
            const s = subMap.get(m.subId);
            s.facing = -m.side;
            s.x = m.destX;
            s.y = 0;
            s.duoOffsetX = -m.side * pulse * 4.2;
          }
        }
        if (now - duo.lastSparkMs > 420) {
          duo.lastSparkMs = now;
          for (const m of duo.members) {
            const s = subMap.get(m.subId);
            spawnParticles('heart', (state.x + s.x) / 2, STAGE_HEIGHT - 26, 2, 20);
          }
        }
        if (phaseSec >= 2.70) {
          state.duoOffsetX = 0;
          for (const m of duo.members) {
            const s = subMap.get(m.subId);
            s.duoOffsetX = 0;
            s.moduleKey = 'slime_idle';
            s.moduleStartMs = now;
          }
          play('slime_idle', { manual: false, startMs: now });
          spawnParticles('heart', state.x, STAGE_HEIGHT - 30, 5, 32);
          enterPhase('settle');
        }
      } else {
        // settle (0.42s calm grounded exhale with duoOffsetX === 0)
        state.duoOffsetX = 0;
        for (const m of duo.members) {
          subMap.get(m.subId).duoOffsetX = 0;
        }
        if (phaseSec >= 0.42) {
          finishDuoInteraction(now);
        }
      }
      return;
    }

    // ── 3. sync_hop (大小同步蹦迪): approach -> ready -> hop_sync (exact 3 cycles + real lift) -> settle ──
    if (duo.kind === 'sync_hop') {
      if (duo.phase === 'ready') {
        const u = Math.min(1, phaseSec / 0.26);
        const sq = Math.sin(u * Math.PI) * 0.08;
        state.duoScaleX = 1 + sq;
        state.duoScaleY = 1 - sq;
        for (const m of duo.members) {
          const s = subMap.get(m.subId);
          s.x = m.destX;
          s.y = 0;
          s.facing = state.facing;
          s.duoScaleX = 1 + sq;
          s.duoScaleY = 1 - sq;
        }
        if (u >= 1) {
          state.duoScaleX = 1;
          state.duoScaleY = 1;
          for (const m of duo.members) {
            const s = subMap.get(m.subId);
            s.duoScaleX = 1;
            s.duoScaleY = 1;
            s.facing = state.facing;
            s.moduleKey = 'slime_hop';
            s.moduleStartMs = now;
          }
          play('slime_hop', { manual: false, startMs: now });
          duo.hopCount = 0;
          enterPhase('hop_sync');
        }
      } else if (duo.phase === 'hop_sync') {
        const cycleDur = (SLIME_HOP_FORWARD_SEQ.length / SLIME_HOP_FPS) / (state.maxTierHalo ? 1.12 : 1);
        const totalDur = cycleDur * 3;
        const clampedSec = Math.min(phaseSec, totalDur);
        const hopPhase = phaseSec >= totalDur ? 1.0 : (clampedSec % cycleDur) / cycleDur;
        const lift =
          hopPhase >= 0.28 && hopPhase < 0.80
            ? Math.sin(((hopPhase - 0.28) / 0.52) * Math.PI)
            : 0;
        state.duoOffsetY = -lift * 12;
        for (const m of duo.members) {
          const s = subMap.get(m.subId);
          s.x = m.destX;
          s.y = -lift * 14;
          s.facing = state.facing;
        }
        const hopIdx = Math.floor(clampedSec / cycleDur) + 1;
        if (hopIdx > duo.hopCount && hopIdx <= 3 && hopPhase >= 0.28) {
          duo.hopCount = hopIdx;
          spawnParticles('star', state.x, STAGE_HEIGHT - 8, 4, 28);
          for (const m of duo.members) {
            spawnSubagentParticles(subMap.get(m.subId), 'star', 3, 20);
          }
        }
        if (phaseSec >= totalDur) {
          state.duoOffsetY = 0;
          state.landSquish = 0.35;
          play('slime_idle', { manual: false, startMs: now });
          for (const m of duo.members) {
            const s = subMap.get(m.subId);
            s.y = 0;
            s.moduleKey = 'slime_idle';
            s.moduleStartMs = now;
          }
          spawnParticles('heart', state.x, STAGE_HEIGHT - 28, 6, 40);
          enterPhase('settle');
        }
      } else {
        // settle (0.45s calm grounded chorus recovery)
        state.duoOffsetY = 0;
        for (const m of duo.members) {
          subMap.get(m.subId).y = 0;
        }
        if (phaseSec >= 0.45) {
          finishDuoInteraction(now);
        }
      }
      return;
    }

    // ── 4. toss_play (举高高玩耍): approach -> board -> windup -> flight -> land_settle -> cheer ──
    if (duo.kind === 'toss_play') {
      const m = duo.members[0];
      const sub = subMap.get(m.subId);
      const perchY = -Math.round(state.renderSize * 0.60);

      if (duo.phase === 'board') {
        const dur = 0.38;
        const u = Math.min(1, phaseSec / dur);
        const arcH = 30;
        sub.x = m.startX + (state.x - m.startX) * smoothstep01(u);
        sub.y = perchY * u - Math.sin(u * Math.PI) * arcH;
        sub.vy = (perchY - arcH * Math.PI * Math.cos(u * Math.PI)) / dur;
        state.duoCrownAlpha = 1 - smoothstep01((u - 0.45) / 0.45);
        if (u >= 1) {
          sub.x = state.x;
          sub.y = perchY;
          sub.vy = 0;
          sub.airPhase = 'none';
          sub.moduleKey = 'slime_idle';
          sub.moduleStartMs = now;
          state.duoCrownAlpha = 0;
          enterPhase('windup');
        }
      } else if (duo.phase === 'windup') {
        const u = Math.min(1, phaseSec / 0.30);
        // Elastic cushion anticipation crouch in slime_idle (pulling subagent smoothly down with dome!)
        state.duoCrownAlpha = 0;
        state.duoScaleX = 1 + 0.16 * u;
        state.duoScaleY = 1 - 0.16 * u;
        sub.x = state.x;
        sub.y = Math.round(perchY * (1 - 0.16 * u));
        sub.duoScaleX = 1 + 0.08 * u;
        sub.duoScaleY = 1 - 0.08 * u;
        if (u >= 1) {
          sub.duoScaleX = 1;
          sub.duoScaleY = 1;
          sub.vx = duo.side * 95;
          sub.vy = -260;
          sub.facing = duo.side;
          sub.airPhase = 'flying';
          sub.throwDir = 'up';
          sub.moduleKey = 'slime_bounce';
          sub.moduleStartMs = now;
          state.duoScaleX = 0.88;
          state.duoScaleY = 1.16;
          play('slime_pet', { manual: false, startMs: now });
          spawnParticles('star', state.x, STAGE_HEIGHT + sub.y - 8, 8, 38);
          duo.lastSparkMs = now;
          enterPhase('flight');
        }
      } else if (duo.phase === 'flight') {
        const decay = Math.exp(-dt * 9);
        state.duoScaleX = 1 + (state.duoScaleX - 1) * decay;
        state.duoScaleY = 1 + (state.duoScaleY - 1) * decay;
        state.duoCrownAlpha = smoothstep01(phaseSec / 0.28);

        sub.vy += 820 * dt;
        sub.x += sub.vx * dt;
        sub.y += sub.vy * dt;
        if (sub.x < subPad) { sub.x = subPad; sub.vx = Math.abs(sub.vx) * 0.25; }
        if (sub.x > stageWidth - subPad) { sub.x = stageWidth - subPad; sub.vx = -Math.abs(sub.vx) * 0.25; }
        if (now - duo.lastSparkMs > 160) {
          duo.lastSparkMs = now;
          spawnSubagentParticles(sub, 'star', 1, 14);
        }
        if (sub.y >= 0) {
          sub.y = 0;
          sub.vy = 0;
          sub.vx *= 0.25;
          state.duoScaleX = 1;
          state.duoScaleY = 1;
          state.duoCrownAlpha = 1;
          sub.airPhase = 'landing';
          sub.impactStrength = 0.72;
          sub.throwDir = 'up';
          sub.moduleKey = 'slime_bounce';
          sub.moduleStartMs = now;
          spawnSubagentParticles(sub, 'star', 6, 26);
          enterPhase('land_settle');
        }
      } else if (duo.phase === 'land_settle') {
        state.duoScaleX = 1;
        state.duoScaleY = 1;
        state.duoCrownAlpha = 1;
        sub.x = Math.min(Math.max(sub.x + sub.vx * dt, subPad), Math.max(subPad, stageWidth - subPad));
        sub.vx *= Math.exp(-dt * 7.5);
        const landCh = evaluateChoreography('slime_bounce', Math.max(0, now - sub.moduleStartMs), {
          isPreview: false,
          airPhase: 'landing',
          impactStrength: 0.72,
          throwDir: 'up',
        });
        if (landCh.done || phaseSec >= 1.2) {
          sub.vx = 0;
          sub.airPhase = 'none';
          sub.facing = state.x >= sub.x ? 1 : -1;
          state.facing = -sub.facing;
          sub.moduleKey = 'slime_pet';
          sub.moduleStartMs = now;
          play('slime_pet', { manual: false, startMs: now });
          spawnParticles('heart', state.x, STAGE_HEIGHT - 28, 4, 24);
          spawnSubagentParticles(sub, 'heart', 4, 20);
          enterPhase('cheer');
        }
      } else {
        // cheer (0.55s joyful mutual beam before calm finish)
        if (phaseSec >= 0.55) {
          finishDuoInteraction(now);
        }
      }
    }
  }

  function listDuoInteractions() {
    return DUO_INTERACTIONS.map((d) => ({ ...d }));
  }

  // ── Unlimited Modular Persistent Slime-Stacking Engine (v11 — M19 slime_stack) ──

  function getViewportMinY(entitySize = 48) {
    let stageTop = 0;
    if (stageEl && typeof stageEl.getBoundingClientRect === 'function') {
      const r = stageEl.getBoundingClientRect();
      if (Number.isFinite(r?.top)) stageTop = r.top;
    }
    return Math.min(-STAGE_HEIGHT + 16, -(stageTop + STAGE_HEIGHT - Math.max(20, entitySize * 0.5)));
  }

  function getEntity(id) {
    if (id === 'main') return state;
    const sid = String(id);
    return state.subagents.find((s) => s.id === sid) || null;
  }

  function getEntityCanvas(id) {
    if (id === 'main') return petCanvas;
    const sub = getEntity(id);
    return sub ? sub.canvas : null;
  }

  function getEntityCanonicalSize(id) {
    return id === 'main' ? getFormDisplaySize(state.form) : getSubagentDisplaySize();
  }

  function getEntityLayoutSize(id) {
    if (id === 'main') {
      return Math.round(state.renderSize || getFormDisplaySize(state.form));
    }
    return getSubagentDisplaySize();
  }

  function getTowerById(stackId) {
    if (!stackId) return null;
    return state.stacks.find((tw) => tw.id === stackId) || null;
  }

  function getTowerHeight(stackId) {
    const tw = getTowerById(stackId);
    return tw ? tw.members.length : 0;
  }

  function shouldDrawBigSlimeCrown(modKey, frameIdx = 0) {
    if (state.form !== 'big_slime') return false;
    if (!BIG_SLIME_CROWN_ANCHORS[modKey]) return false;
    if (modKey === 'slime_stack') {
      if (state.stackId) return state.stackRole === 'top';
      if (state.eatRecall && state.eatStackRole) return state.eatStackRole === 'top';
      if (state.duo && state.duoStackRole) return state.duoStackRole === 'top';
      return frameIdx === 4 || frameIdx === 5;
    }
    return true;
  }

  function spawnEntityParticles(id, kind, count = 4, spread = 28, xOverride = null, yOverride = null) {
    const ent = getEntity(id);
    if (!ent) return;
    const px = Number.isFinite(xOverride) ? xOverride : ent.x;
    const py = Number.isFinite(yOverride) ? yOverride : STAGE_HEIGHT + ent.y;
    if (id === 'main') {
      spawnParticles(kind, px, py, count, spread);
    } else {
      const palette = getThemeVfxColors('slime', ent.theme);
      for (let i = 0; i < count; i++) {
        ent.particles.push(makeParticleRecord(kind, px, py, palette, spread, i));
      }
    }
  }

  function removeTowerBadge(tower) {
    if (tower && tower.badgeEl) {
      tower.badgeEl.remove();
      tower.badgeEl = null;
    }
  }

  // Pure-effect v14: zero tower text badges above stacks (keep all subagent name pills!).
  function syncTowerBadge(_tower) {}
  function attachTowerBadge(_tower) {}

  function triggerTowerSquish(tower, strength = 0.72, startMs = performance.now(), fromTier = null) {
    if (!tower || !tower.members.length) return;
    const origin =
      Number.isInteger(fromTier) && fromTier >= 0 && fromTier < tower.members.length
        ? fromTier
        : tower.members.length - 1;
    const wave = { startMs, strength, fromTier: origin, fired: new Set() };
    tower.squishWaves.push(wave);
    // Fire origin tier immediately when startMs <= current step clock so damped harmonic squish reacts on the exact impact frame
    const refNow = Math.max(performance.now(), state.lastStepNow || 0);
    const originEnt = getEntity(tower.members[origin]);
    if (originEnt && startMs <= refNow + 2) {
      wave.fired.add(origin);
      originEnt.stackSquishAmp = Math.max(Math.abs(originEnt.stackSquish || 0), strength);
      originEnt.stackSquishStartMs = startMs;
      originEnt.stackSquish = originEnt.stackSquishAmp;
    }
  }

  function fireStackLandingImpact(tower, topId, isBigOnMini, now) {
    if (!tower || !tower.members.length) return;
    const topEnt = getEntity(topId) || getEntity(tower.members[tower.members.length - 1]);
    const baseId = tower.members[0];
    if (isBigOnMini) {
      triggerTowerSquish(tower, 1.0, now, tower.members.length - 1);
      tower.swayVel += (tower.facing > 0 ? 1 : -1) * 0.34;
      const emitId = tower.members.includes('main') ? 'main' : baseId;
      spawnEntityParticles(emitId, 'sweat', 8, 34, tower.x, STAGE_HEIGHT - 8);
      spawnEntityParticles(emitId, 'star', 6, 38, tower.x, STAGE_HEIGHT + (topEnt ? topEnt.y : -14) - 10);
    } else {
      triggerTowerSquish(tower, 0.68, now, tower.members.length - 1);
      tower.swayVel += (Math.random() < 0.5 ? -1 : 1) * 0.14;
      const emitId = topEnt ? topId : baseId;
      const py = STAGE_HEIGHT + (topEnt ? topEnt.y : -30) - 10;
      spawnEntityParticles(emitId, 'heart', 4, 28, tower.x, py);
      spawnEntityParticles(emitId, 'star', 4, 30, tower.x, py);
    }
  }

  function recomputeTowerRoles(tower, now = performance.now()) {
    if (!tower || !tower.members.length) return;
    const sizes = tower.members.map((id) => getEntityCanonicalSize(id));
    let anyCrushed = false;
    for (let i = 0; i < tower.members.length; i++) {
      const id = tower.members[i];
      const ent = getEntity(id);
      if (!ent) continue;
      let isCrushed = false;
      for (let j = i + 1; j < sizes.length; j++) {
        if (sizes[j] > sizes[i] * 1.25) {
          isCrushed = true;
          break;
        }
      }
      if (isCrushed) anyCrushed = true;
      const role = isCrushed
        ? 'crushed'
        : i === 0
          ? 'base'
          : i === tower.members.length - 1
            ? 'top'
            : 'mid';
      ent.stackId = tower.id;
      ent.stackRole = role;
      ent.stackTier = i;
      ent.facing = tower.facing;
      if (ent.moduleKey !== 'slime_stack') {
        ent.moduleKey = 'slime_stack';
        ent.moduleStartMs = now;
      }
      const cv = getEntityCanvas(id);
      if (cv && !(ent.dragging && ent.dragAnimActive)) {
        cv.style.zIndex = String(4 + i);
      }
    }
    tower.crushed = anyCrushed;
    syncTowerBadge(tower);
    syncContrastFilter();
  }

  function getStackMotionVisual(ent, now) {
    let ox = 0;
    let oy = 0;
    let sx = 1;
    let sy = 1;
    if (ent.stackArrive) {
      const a = ent.stackArrive;
      const u = Math.max(0, Math.min(1, (now - a.startMs) / (a.dur * 1000)));
      const e = smoothstep01(u);
      ox += a.fromDx * (1 - e);
      if (a.isBigOnMini) {
        oy += a.fromDy * (1 - u * u);
        const rush = Math.sin(u * Math.PI);
        sx *= 1 - 0.05 * rush;
        sy *= 1 + 0.08 * rush;
      } else {
        oy += a.fromDy * (1 - e) - Math.sin(u * Math.PI) * a.arcH;
        const hop = Math.sin(u * Math.PI);
        sx *= 1 - 0.04 * hop;
        sy *= 1 + 0.05 * hop;
      }
    }
    if (ent.throwCatchAlign) {
      const ca = ent.throwCatchAlign;
      const u = Math.max(0, Math.min(1, (now - ca.startMs) / (ca.dur * 1000)));
      ox += ca.fromDx * (1 - smoothstep01(u));
    }
    if (ent.stackDrop) {
      const d = ent.stackDrop;
      const u = Math.max(0, Math.min(1, (now - d.startMs) / (d.dur * 1000)));
      if (u < 0.78) {
        const p = u / 0.78;
        oy += d.fromDy * (1 - p * p);
      } else {
        const p = (u - 0.78) / 0.22;
        const bounce = Math.sin(p * Math.PI) * 0.08;
        sx *= 1 + bounce;
        sy *= 1 - bounce;
      }
    }
    return { ox, oy, sx, sy };
  }

  function layoutTower(tower, dt = 0, now = performance.now(), snapImmediate = false) {
    if (!tower || tower.members.length === 0) return;
    const H = tower.members.length;
    if (dt > 0) {
      tower.hoverSquish *= Math.exp(-dt * 12);
      const swayFreq = tower.crushed ? 2.8 : Math.max(1.35, 2.2 - Math.min(0.65, H * 0.05));
      tower.swayPhase += dt * swayFreq;
      const baseAmp = tower.crushed
        ? 0.048
        : Math.min(0.055, 0.008 + Math.max(0, H - 2) * 0.0045);
      const swayTarget = Math.sin(tower.swayPhase) * baseAmp;
      const acc = (swayTarget - tower.swayAngle) * 24 - tower.swayVel * 5.2;
      tower.swayVel += acc * dt;
      tower.swayAngle = Math.max(-0.14, Math.min(0.14, tower.swayAngle + tower.swayVel * dt));

      for (let i = 0; i < H; i++) {
        const ent = getEntity(tower.members[i]);
        if (ent) {
          if ((ent.stackSquishAmp || 0) > 0.004) {
            const tOsc = Math.max(0, (now - (ent.stackSquishStartMs || now)) / 1000);
            const env = ent.stackSquishAmp * Math.exp(-tOsc * 8.2);
            if (env < 0.004) {
              ent.stackSquishAmp = 0;
              ent.stackSquish = 0;
            } else {
              ent.stackSquish = env * Math.cos(tOsc * 20.0);
            }
          } else {
            ent.stackSquish = 0;
          }
        }
      }
      for (let wi = tower.squishWaves.length - 1; wi >= 0; wi--) {
        const w = tower.squishWaves[wi];
        for (let i = 0; i < H; i++) {
          if (w.fired.has(i)) continue;
          const dist = Math.abs(w.fromTier - i);
          if (now >= w.startMs + dist * 45) {
            w.fired.add(i);
            const ent = getEntity(tower.members[i]);
            if (ent) {
              const amp = w.strength * Math.max(0.55, 1 - dist * 0.055);
              ent.stackSquishAmp = Math.max(Math.abs(ent.stackSquish || 0), amp);
              ent.stackSquishStartMs = now;
              ent.stackSquish = ent.stackSquishAmp;
            }
          }
        }
        if (w.fired.size >= H || now > w.startMs + (H + 3) * 45) {
          tower.squishWaves.splice(wi, 1);
        }
      }
    }

    const flipped = computeSpriteFlip('slime_stack', 0, tower.facing, { isPreview: false });
    let prevY = 0;
    let prevSize = 0;
    let prevRole = 'base';
    let prevEnt = null;
    let apexX = tower.x;
    let apexTopY = -42;

    for (let i = 0; i < H; i++) {
      const id = tower.members[i];
      const ent = getEntity(id);
      if (!ent) continue;

      // Advance arrival / drop / throw-align animations and trigger exact touchdown impact when done
      if (ent.stackArrive && now >= ent.stackArrive.startMs + ent.stackArrive.dur * 1000) {
        const finished = ent.stackArrive;
        ent.stackArrive = null;
        fireStackLandingImpact(tower, id, finished.isBigOnMini, now);
      }
      if (ent.stackDrop && now >= ent.stackDrop.startMs + ent.stackDrop.dur * 1000) {
        ent.stackDrop = null;
      }
      if (ent.throwCatchAlign && now >= ent.throwCatchAlign.startMs + ent.throwCatchAlign.dur * 1000) {
        ent.throwCatchAlign = null;
      }

      const role = ent.stackRole || (i === 0 ? 'base' : i === H - 1 ? 'top' : 'mid');
      const curM = STACK_METRICS[role] || STACK_METRICS.mid;
      const curSize = getEntityLayoutSize(id);

      let curY = 0;
      if (i > 0 && prevEnt) {
        const prevM = STACK_METRICS[prevRole] || STACK_METRICS.base;
        const prevBodyH = (1 - prevM.topY) * prevSize;
        const squishDrop = snapImmediate
          ? 0
          : Math.max(
              -prevBodyH * 0.08,
              Math.min(prevBodyH * 0.14, ((prevEnt.stackSquish || 0) + tower.hoverSquish * 0.22) * prevBodyH * 0.12)
            );
        const prevTopY = prevY - prevBodyH + squishDrop;
        const nestle = Math.max(1.5, Math.min(3.5, Math.min(prevSize, curSize) * 0.045));
        curY = prevTopY + (1 - curM.bottomY) * curSize + nestle;
      }

      const tierRatio = H > 1 ? i / (H - 1) : 0;
      const swayX =
        i === 0
          ? 0
          : Math.sin(tower.swayAngle) * Math.min(18, Math.pow(i, 1.15) * (tower.crushed ? 3.8 : 2.1));
      const bodyCenterOff = (flipped ? (0.5 - curM.centerX) : (curM.centerX - 0.5)) * curSize;

      ent.x = tower.x + swayX - bodyCenterOff;
      ent.y = curY;
      ent.facing = tower.facing;
      if (ent.moduleKey !== 'slime_stack') {
        ent.moduleKey = 'slime_stack';
        ent.moduleStartMs = now;
      }

      const isBigTopOnCrushed = role === 'top' && tower.crushed && id === 'main';
      if (role === 'base') {
        ent.stackSway = tower.swayAngle * 0.18;
      } else if (role === 'crushed') {
        ent.stackSway = tower.swayAngle * 0.12;
      } else if (isBigTopOnCrushed) {
        ent.stackSway = tower.swayAngle * 1.45 + Math.sin(tower.swayPhase * 1.65) * 0.042;
      } else {
        ent.stackSway = tower.swayAngle * (0.35 + 0.65 * tierRatio);
      }

      const cv = getEntityCanvas(id);
      if (cv && !(ent.dragging && ent.dragAnimActive)) {
        cv.style.zIndex = String(4 + i);
      }

      prevY = curY;
      prevSize = curSize;
      prevRole = role;
      prevEnt = ent;

      if (i === H - 1) {
        const crownMargin = id === 'main' && state.form === 'big_slime' && role === 'top' ? 10 : 0;
        apexX = tower.x + swayX;
        apexTopY = curY - (1 - curM.topY) * curSize - crownMargin;
      }
    }

    const stageTop =
      stageEl && typeof stageEl.getBoundingClientRect === 'function'
        ? stageEl.getBoundingClientRect()?.top || 0
        : 0;
    const minLocalY = -stageTop + 6;
    const badgeY = Math.max(minLocalY, STAGE_HEIGHT + apexTopY - 22);
    tower.apexX = apexX;
    tower.badgeY = badgeY;
    if (tower.badgeEl) {
      tower.badgeEl.style.transform = `translate3d(${apexX.toFixed(2)}px, ${badgeY.toFixed(2)}px, 0) translateX(-50%)`;
      tower.badgeEl.style.zIndex = String(6 + H);
    }
  }

  function stepStacks(dt, now) {
    for (let ti = state.stacks.length - 1; ti >= 0; ti--) {
      const tower = state.stacks[ti];
      // Prune any missing or non-slime members safely
      let changed = false;
      for (let i = tower.members.length - 1; i >= 0; i--) {
        const id = tower.members[i];
        const ent = getEntity(id);
        if (!ent || (id === 'main' && !isSlimeForm(state.form)) || (id !== 'main' && ent.merging)) {
          tower.members.splice(i, 1);
          changed = true;
        }
      }
      if (tower.members.length < 2) {
        if (tower.members.length === 1) {
          const soleId = tower.members[0];
          const sole = getEntity(soleId);
          if (sole) {
            sole.stackId = null;
            sole.stackRole = null;
            sole.stackTier = 0;
            sole.stackSquish = 0;
            sole.stackSway = 0;
            sole.stackArrive = null;
            sole.stackDrop = null;
            const cv = getEntityCanvas(soleId);
            if (cv) cv.style.zIndex = soleId === 'main' ? '2' : '3';
            if (soleId !== 'main' && sole.badgeEl) {
              sole.badgeEl.style.display = sole.visible ? 'inline-flex' : 'none';
            }
          }
        }
        removeTowerBadge(tower);
        state.stacks.splice(ti, 1);
        continue;
      }
      if (changed) {
        recomputeTowerRoles(tower, now);
      }
      layoutTower(tower, dt, now, false);
    }
  }

  function findStackDropTarget(dragId, dragX, dragY) {
    if (dragId === 'main' && !isSlimeForm(state.form)) return null;
    const candidates = [];

    // 1. Existing towers that do not contain dragId
    for (const tw of state.stacks) {
      if (tw.members.includes(dragId) || tw.members.length === 0) continue;
      const topId = tw.members[tw.members.length - 1];
      const topEnt = getEntity(topId);
      if (!topEnt) continue;
      const topRole = topEnt.stackRole || 'top';
      const topM = STACK_METRICS[topRole] || STACK_METRICS.top;
      const topSize = getEntityLayoutSize(topId);
      const topY = topEnt.y - (1 - topM.topY) * topSize;
      let maxW = 0;
      for (const mid of tw.members) {
        maxW = Math.max(maxW, getEntityLayoutSize(mid));
      }
      candidates.push({
        kind: 'tower',
        towerId: tw.id,
        targetId: topId,
        x: tw.x,
        topY,
        bottomY: 0,
        width: maxW,
        tower: tw,
      });
    }

    // 2. Free 'main' slime (when not dragging 'main' and main is slime/big_slime)
    if (dragId !== 'main' && isSlimeForm(state.form) && !state.stackId && !state.dragging && !state.duo) {
      const sz = getEntityLayoutSize('main');
      candidates.push({
        kind: 'entity',
        towerId: null,
        targetId: 'main',
        x: state.x,
        topY: state.y - sz * 0.58,
        bottomY: state.y,
        width: sz,
        tower: null,
      });
    }

    // 3. Free visible subagents
    for (const sub of state.subagents) {
      if (sub.id === dragId || sub.stackId || sub.dragging || sub.merging || !sub.visible || sub.duoActive) {
        continue;
      }
      const sz = getSubagentDisplaySize();
      candidates.push({
        kind: 'entity',
        towerId: null,
        targetId: sub.id,
        x: sub.x,
        topY: sub.y - sz * 0.58,
        bottomY: sub.y,
        width: sz,
        tower: null,
      });
    }

    let best = null;
    let bestScore = Infinity;
    for (const c of candidates) {
      const radiusX = Math.max(48, c.width * 0.65);
      const dx = Math.abs(dragX - c.x);
      if (dx > radiusX) continue;
      if (dragY > c.bottomY + 18 || dragY < c.topY - 68) continue;
      const score = dx + Math.abs(dragY - c.topY) * 0.25;
      if (score < bestScore) {
        bestScore = score;
        best = c;
      }
    }
    return best;
  }

  function applyDragHoverFeedback(dragId, ent, now) {
    const hit = findStackDropTarget(dragId, ent.x, ent.y);
    ent.hoverStackTargetId = hit ? hit.targetId : null;
    if (!hit) return null;
    if (hit.tower) {
      hit.tower.hoverSquish = Math.max(hit.tower.hoverSquish, 0.58);
    } else if (hit.targetId === 'main') {
      state.landSquish = Math.max(state.landSquish, 0.24);
    } else {
      const tSub = getEntity(hit.targetId);
      if (tSub) tSub.stackSquish = Math.max(tSub.stackSquish || 0, 0.30);
    }
    if (now - (ent.hoverStackTickMs || 0) >= 260) {
      ent.hoverStackTickMs = now;
      spawnEntityParticles(hit.targetId, 'star', 2, 22, hit.x, STAGE_HEIGHT + hit.topY - 6);
    }
    return hit;
  }

  function findAerialStackCatch(flyerId, prevX, prevY, curX, curY, now) {
    if (flyerId === 'main' && !isSlimeForm(state.form)) return null;
    const flyerEnt = getEntity(flyerId);
    if (!flyerEnt) return null;

    const ignoreId =
      flyerEnt.stackIgnoreId && now < (flyerEnt.stackIgnoreUntilMs || 0)
        ? flyerEnt.stackIgnoreId
        : null;
    if (ignoreId === '__all__') return null;
    const flyerCanonSize = getEntityCanonicalSize(flyerId);
    const flyerLayoutSize = getEntityLayoutSize(flyerId);
    const flyerM = STACK_METRICS.top;
    const flyerBodyW = flyerM.bodyWidth * flyerLayoutSize;
    const candidates = [];

    // 1. Existing towers
    for (const tw of state.stacks) {
      if (!tw.members.length || tw.members.includes(flyerId)) continue;
      if (ignoreId && (tw.id === ignoreId || tw.members.includes(ignoreId))) continue;
      const topId = tw.members[tw.members.length - 1];
      const topEnt = getEntity(topId);
      if (!topEnt) continue;
      const topCanonSize = getEntityCanonicalSize(topId);
      const topLayoutSize = getEntityLayoutSize(topId);
      const isBigOnMini = flyerCanonSize > topCanonSize * 1.25;
      const prospectiveTopRole = isBigOnMini ? 'crushed' : 'mid';
      const topM = STACK_METRICS[prospectiveTopRole] || STACK_METRICS.mid;
      const nestle = Math.max(1.5, Math.min(3.5, Math.min(topLayoutSize, flyerLayoutSize) * 0.045));
      const seatY = topEnt.y - (1 - topM.topY) * topLayoutSize + (1 - flyerM.bottomY) * flyerLayoutSize + nestle;
      candidates.push({
        kind: 'tower',
        towerId: tw.id,
        targetId: topId,
        targetCenterX: tw.x,
        seatY,
        targetBodyW: topM.bodyWidth * topLayoutSize,
        isBigOnMini,
        tower: tw,
      });
    }

    // 2. Free grounded 'main' slime
    if (
      flyerId !== 'main' &&
      isSlimeForm(state.form) &&
      !state.stackId &&
      !state.dragging &&
      !state.duo &&
      !state.eatRecall &&
      Math.abs(state.y) <= 6 &&
      state.airPhase !== 'flying' &&
      ignoreId !== 'main'
    ) {
      const topCanonSize = getEntityCanonicalSize('main');
      const topLayoutSize = getEntityLayoutSize('main');
      const isBigOnMini = flyerCanonSize > topCanonSize * 1.25;
      const prospectiveTopRole = isBigOnMini ? 'crushed' : 'base';
      const topM = STACK_METRICS[prospectiveTopRole] || STACK_METRICS.base;
      const nestle = Math.max(1.5, Math.min(3.5, Math.min(topLayoutSize, flyerLayoutSize) * 0.045));
      const seatY = state.y - (1 - topM.topY) * topLayoutSize + (1 - flyerM.bottomY) * flyerLayoutSize + nestle;
      const flipped = computeSpriteFlip('slime_stack', 0, state.facing, { isPreview: false });
      const targetCenterX = state.x + (flipped ? (0.5 - topM.centerX) : (topM.centerX - 0.5)) * topLayoutSize;
      candidates.push({
        kind: 'entity',
        towerId: null,
        targetId: 'main',
        targetCenterX,
        seatY,
        targetBodyW: topM.bodyWidth * topLayoutSize,
        isBigOnMini,
        tower: null,
      });
    }

    // 3. Free grounded visible subagents
    for (const sub of state.subagents) {
      if (
        sub.id === flyerId ||
        sub.stackId ||
        sub.dragging ||
        sub.merging ||
        !sub.visible ||
        sub.duoActive ||
        sub.eatTargeted ||
        Math.abs(sub.y) > 6 ||
        sub.airPhase === 'flying' ||
        ignoreId === sub.id
      ) {
        continue;
      }
      const topCanonSize = getSubagentDisplaySize();
      const topLayoutSize = topCanonSize;
      const isBigOnMini = flyerCanonSize > topCanonSize * 1.25;
      const prospectiveTopRole = isBigOnMini ? 'crushed' : 'base';
      const topM = STACK_METRICS[prospectiveTopRole] || STACK_METRICS.base;
      const nestle = Math.max(1.5, Math.min(3.5, Math.min(topLayoutSize, flyerLayoutSize) * 0.045));
      const seatY = sub.y - (1 - topM.topY) * topLayoutSize + (1 - flyerM.bottomY) * flyerLayoutSize + nestle;
      const flipped = computeSpriteFlip('slime_stack', 0, sub.facing, { isPreview: false });
      const targetCenterX = sub.x + (flipped ? (0.5 - topM.centerX) : (topM.centerX - 0.5)) * topLayoutSize;
      candidates.push({
        kind: 'entity',
        towerId: null,
        targetId: sub.id,
        targetCenterX,
        seatY,
        targetBodyW: topM.bodyWidth * topLayoutSize,
        isBigOnMini,
        tower: null,
      });
    }

    let bestCatch = null;
    let bestDx = Infinity;
    const segMinX = Math.min(prevX, curX);
    const segMaxX = Math.max(prevX, curX);

    for (const c of candidates) {
      const minRadius = c.isBigOnMini ? 54 : 46;
      const radiusX = Math.max(minRadius, (c.targetBodyW + flyerBodyW) * 0.48);
      const minDx =
        c.targetCenterX >= segMinX && c.targetCenterX <= segMaxX
          ? 0
          : Math.min(Math.abs(curX - c.targetCenterX), Math.abs(prevX - c.targetCenterX));

      // Pre-impact anticipation when descending right above a valid target
      if (
        curY < c.seatY - 18 &&
        curY >= c.seatY - 88 &&
        Math.abs(curX - c.targetCenterX) <= Math.max(54, radiusX + 10)
      ) {
        if (c.tower) {
          c.tower.hoverSquish = Math.max(c.tower.hoverSquish, 0.55);
        } else if (c.targetId === 'main') {
          state.landSquish = Math.max(state.landSquish, 0.28);
        } else {
          const tSub = getEntity(c.targetId);
          if (tSub) {
            tSub.stackSquish = Math.max(tSub.stackSquish || 0, 0.36);
            if (c.isBigOnMini && tSub.moduleKey !== 'slime_shock') {
              tSub.moduleKey = 'slime_shock';
              tSub.moduleStartMs = now;
              tSub.lockedUntil = now + 450;
            }
          }
        }
      }

      if (minDx > radiusX) continue;
      if (prevY <= c.seatY + 20 && curY >= c.seatY - 18) {
        const curDx = Math.abs(curX - c.targetCenterX);
        if (curDx < bestDx) {
          bestDx = curDx;
          bestCatch = c;
        }
      }
    }
    return bestCatch;
  }

  function clearStackPopups(towerId = null) {
    for (let i = state.stackPopups.length - 1; i >= 0; i--) {
      const pop = state.stackPopups[i];
      if (!towerId || pop.towerId === towerId) {
        if (pop.el) pop.el.remove();
        state.stackPopups.splice(i, 1);
      }
    }
  }

  // Pure-effect v14: zero floating action text popups (all visual particle VFX preserved!).
  function spawnStackPopup(_tower, _text, _color = '#ffc94a', _scale = 1.04) {}
  function stepStackPopups(_dt) {}

  function landThrownSlimeOnTarget(flyerId, catchHit, impactVx, impactVy, now) {
    const flyerEnt = getEntity(flyerId);
    if (!flyerEnt || !catchHit) return null;
    const catchFromX = flyerEnt.x;

    const summary = stackSlimeOn(flyerId, catchHit.targetId, {
      animate: false,
      skipLandingVfx: true,
      isBigOnMini: catchHit.isBigOnMini,
      startMs: now,
    });
    if (!summary) return null;

    const tower = getTowerById(flyerEnt.stackId);
    if (!tower) return summary;

    // Smooth horizontal center-glide over 0.18s so off-center catches never teleport horizontally!
    const catchDx = Math.max(-56, Math.min(56, catchFromX - flyerEnt.x));
    if (Math.abs(catchDx) > 1.5) {
      flyerEnt.throwCatchAlign = { startMs: now, dur: 0.18, fromDx: catchDx };
    }

    flyerEnt.airPhase = 'none';
    flyerEnt.vx = 0;
    flyerEnt.vy = 0;
    flyerEnt.bounceCount = 0;
    flyerEnt.stackIgnoreId = null;
    flyerEnt.stackIgnoreUntilMs = 0;
    if (flyerId === 'main') {
      state.throwCombo = 0;
      state.groundedSinceMs = 0;
      state.comboLastLandMs = 0;
      state.caughtAirborne = false;
    }

    const absVy = Math.abs(impactVy || 0);
    const vx = Number(impactVx) || 0;

    if (catchHit.isBigOnMini) {
      // Branch B — Thrown Big Slime (or Small Slime) Meteor Slam onto Mini-Slime / Mini-Tower!
      triggerTowerSquish(tower, 1.25, now, tower.members.length - 1);
      for (const mid of tower.members) {
        const mEnt = getEntity(mid);
        if (mEnt && mEnt.stackRole === 'crushed') {
          mEnt.stackSquishAmp = 1.25;
          mEnt.stackSquishStartMs = now;
          mEnt.stackSquish = 1.25;
        }
      }
      const swayImp = Math.max(-0.34, Math.min(0.34, vx * 0.0008 + (vx >= 0 ? 0.16 : -0.16)));
      tower.swayVel += swayImp;

      const emitId = tower.members.includes('main') ? 'main' : tower.members[0];
      spawnEntityParticles(emitId, 'sweat', 12, 42, tower.x, STAGE_HEIGHT - 8);
      spawnEntityParticles(emitId, 'star', 10, 44, tower.x, STAGE_HEIGHT + flyerEnt.y - 10);
    } else {
      // Branch A — Thrown Mini-Slime Trick-Shot Catch onto Big Slime / Tower!
      const impactStrength = Math.max(0.58, Math.min(1.05, absVy / 420));
      triggerTowerSquish(tower, impactStrength * 1.1, now, tower.members.length - 1);
      const swayImp = Math.max(-0.30, Math.min(0.30, vx * 0.00065));
      tower.swayVel += swayImp;

      const seamY = STAGE_HEIGHT + flyerEnt.y - 8;
      spawnEntityParticles(flyerId, 'star', 8, 36, tower.x, seamY);
      spawnEntityParticles(flyerId, 'heart', 6, 32, tower.x, seamY - 6);
    }

    return summarizeTower(tower);
  }

  function detachFromStack(id, { now = performance.now(), forDrag = false, skipPhysics = false } = {}) {
    const ent = getEntity(id);
    if (!ent || !ent.stackId) return false;
    const tower = getTowerById(ent.stackId);
    if (!tower) {
      ent.stackId = null;
      ent.stackRole = null;
      ent.stackTier = 0;
      return false;
    }

    const remainingBefore = tower.members.filter((m) => m !== id);
    const ignoreTarget = remainingBefore.length >= 2 ? tower.id : (remainingBefore[0] || tower.id);

    const oldPositions = new Map();
    for (const mid of tower.members) {
      const mEnt = getEntity(mid);
      if (mEnt) oldPositions.set(mid, { x: mEnt.x, y: mEnt.y });
    }
    const removedIdx = tower.members.indexOf(id);
    if (removedIdx >= 0) {
      tower.members.splice(removedIdx, 1);
    }

    const removedOldY = oldPositions.get(id)?.y ?? ent.y;
    ent.stackId = null;
    ent.stackRole = null;
    ent.stackTier = 0;
    ent.stackSquish = 0;
    ent.stackSquishAmp = 0;
    ent.stackSquishStartMs = 0;
    ent.stackSway = 0;
    ent.stackArrive = null;
    ent.stackDrop = null;
    ent.throwCatchAlign = null;
    ent.stackIgnoreId = ignoreTarget;
    ent.stackIgnoreUntilMs = Math.max(now, state.lastStepNow || 0) + 220;

    const cv = getEntityCanvas(id);
    if (cv) cv.style.zIndex = forDrag ? '120' : id === 'main' ? '2' : '3';
    if (id !== 'main' && ent.badgeEl) {
      ent.badgeEl.style.display = ent.visible ? 'inline-flex' : 'none';
      ent.badgeEl.style.zIndex = '4';
    }

    if (!forDrag && !skipPhysics) {
      if (removedOldY < -2) {
        const hopDir = Math.random() < 0.5 ? -1 : 1;
        ent.vx = hopDir * 85;
        ent.vy = -125;
        ent.airPhase = 'flying';
        ent.throwDir = hopDir > 0 ? 'right' : 'left';
        ent.bounceCount = 0;
        if (id === 'main') {
          play(state.form === 'catgirl' ? 'd1_fall_land' : 'slime_bounce', {
            manual: false,
            airPhase: 'flying',
            throwDir: ent.throwDir,
            startMs: now,
          });
        } else {
          ent.moduleKey = 'slime_bounce';
          ent.moduleStartMs = now;
        }
      } else {
        ent.y = 0;
        ent.vx = 0;
        ent.vy = 0;
        ent.airPhase = 'none';
        if (id === 'main') {
          state.landSquish = 0.32;
          play(getIdleKeyForForm(state.form), { manual: false, startMs: now });
        } else {
          ent.moduleKey = ent.status === 'working' ? 'slime_hop' : 'slime_idle';
          ent.moduleStartMs = now;
        }
      }
    }

    if (tower.members.length >= 2) {
      recomputeTowerRoles(tower, now);
      layoutTower(tower, 0, now, true);
      let anyDropped = false;
      for (let i = 0; i < tower.members.length; i++) {
        const mid = tower.members[i];
        const mEnt = getEntity(mid);
        const oldPos = oldPositions.get(mid);
        if (mEnt && oldPos && oldPos.y < mEnt.y - 1.5) {
          mEnt.stackDrop = { startMs: now, dur: 0.20, fromDy: oldPos.y - mEnt.y };
          anyDropped = true;
        }
      }
      if (anyDropped) {
        triggerTowerSquish(tower, 0.58, now + 150, tower.members.length - 1);
      }
    } else {
      // Dissolve 1-member (or empty) tower cleanly back to free slime(s)!
      const soleId = tower.members[0] || null;
      removeTowerBadge(tower);
      const tIdx = state.stacks.indexOf(tower);
      if (tIdx >= 0) state.stacks.splice(tIdx, 1);

      if (soleId) {
        const sole = getEntity(soleId);
        if (sole) {
          const soleOldY = oldPositions.get(soleId)?.y ?? sole.y;
          sole.stackId = null;
          sole.stackRole = null;
          sole.stackTier = 0;
          sole.stackSquish = 0;
          sole.stackSquishAmp = 0;
          sole.stackSquishStartMs = 0;
          sole.stackSway = 0;
          sole.stackArrive = null;
          sole.stackDrop = null;
          sole.throwCatchAlign = null;
          const scv = getEntityCanvas(soleId);
          if (scv) scv.style.zIndex = soleId === 'main' ? '2' : '3';
          if (soleId !== 'main' && sole.badgeEl) {
            sole.badgeEl.style.display = sole.visible ? 'inline-flex' : 'none';
            sole.badgeEl.style.zIndex = '4';
          }
          if (soleOldY < -2) {
            sole.y = soleOldY;
            sole.vx = 0;
            sole.vy = 10;
            sole.airPhase = 'flying';
            sole.throwDir = 'up';
            sole.bounceCount = 0;
            if (soleId === 'main') {
              play(state.form === 'catgirl' ? 'd1_fall_land' : 'slime_bounce', {
                manual: false,
                airPhase: 'flying',
                throwDir: 'up',
                startMs: now,
              });
            } else {
              sole.moduleKey = 'slime_bounce';
              sole.moduleStartMs = now;
            }
          } else {
            sole.y = 0;
            sole.vx = 0;
            sole.vy = 0;
            sole.airPhase = 'none';
            if (soleId === 'main') {
              state.landSquish = 0.35;
              play(getIdleKeyForForm(state.form), { manual: false, startMs: now });
            } else {
              sole.moduleKey = sole.status === 'working' ? 'slime_hop' : 'slime_idle';
              sole.moduleStartMs = now;
            }
          }
        }
      }
    }
    return true;
  }

  function summarizeTower(tower) {
    if (!tower) return null;
    return {
      id: tower.id,
      height: tower.members.length,
      x: Math.round(tower.x),
      facing: tower.facing,
      crushed: Boolean(tower.crushed),
      swayVel: Number((tower.swayVel || 0).toFixed(4)),
      swayAngle: Number((tower.swayAngle || 0).toFixed(4)),
      members: tower.members.map((id, idx) => {
        const ent = getEntity(id);
        const cv = getEntityCanvas(id);
        return {
          id,
          tier: idx,
          role: ent?.stackRole || null,
          size: getEntityCanonicalSize(id),
          x: Math.round(ent?.x || 0),
          y: Number((ent?.y || 0).toFixed(2)),
          zIndex: Number(cv?.style?.zIndex || (4 + idx)),
          squish: Number((ent?.stackSquish || 0).toFixed(4)),
        };
      }),
    };
  }

  function getStacks() {
    return state.stacks.map(summarizeTower);
  }

  function stackSlimeOn(topId, targetId, opts = {}) {
    const now = Number.isFinite(opts.startMs) ? opts.startMs : performance.now();
    const tid = topId === 'main' ? 'main' : String(topId || '');
    const tgtId = targetId === 'main' ? 'main' : String(targetId || '');
    if (!tid || !tgtId || tid === tgtId) return null;

    if ((tid === 'main' || tgtId === 'main') && !isSlimeForm(state.form)) {
      if (opts.autoSlime) {
        state.form = 'slime';
        state.renderSize = getFormDisplaySize('slime');
        syncContrastFilter();
      } else {
        return null;
      }
    }

    const topEnt = getEntity(tid);
    const targetEnt = getEntity(tgtId);
    if (!topEnt || !targetEnt) return null;
    if ((tid !== 'main' && topEnt.merging) || (tgtId !== 'main' && targetEnt.merging)) return null;

    if (tid !== 'main' && !topEnt.visible) revealSubagentWithPop(topEnt, now);
    if (tgtId !== 'main' && !targetEnt.visible) revealSubagentWithPop(targetEnt, now);
    if (state.duo) cancelDuoInteraction();
    if (state.eatRecall) cancelEatRecall();

    const startX = Number.isFinite(opts.fromX) ? opts.fromX : topEnt.x;
    const startY = Number.isFinite(opts.fromY) ? opts.fromY : topEnt.y;

    if (topEnt.stackId) {
      const existingTw = getTowerById(topEnt.stackId);
      if (
        existingTw &&
        existingTw.members.includes(tgtId) &&
        existingTw.members[existingTw.members.length - 1] === tid
      ) {
        return summarizeTower(existingTw);
      }
      detachFromStack(tid, { now, forDrag: false, skipPhysics: true });
    }

    let tower = targetEnt.stackId ? getTowerById(targetEnt.stackId) : null;
    if (!tower) {
      const pad = Math.max(
        26,
        Math.round(Math.max(getEntityCanonicalSize(tgtId), getEntityCanonicalSize(tid)) * 0.42)
      );
      const tx = Math.min(Math.max(targetEnt.x, pad), Math.max(pad, stageWidth - pad));
      tower = {
        id: `stack-${++nextStackSeq}`,
        members: [tgtId, tid],
        x: tx,
        facing: targetEnt.facing < 0 ? -1 : 1,
        swayPhase: Math.random() * Math.PI * 2,
        swayAngle: 0,
        swayVel: 0,
        hoverSquish: 0,
        crushed: false,
        squishWaves: [],
        badgeEl: null,
      };
      state.stacks.push(tower);
      attachTowerBadge(tower);

      targetEnt.vx = 0;
      targetEnt.vy = 0;
      targetEnt.y = 0;
      targetEnt.airPhase = 'none';
      targetEnt.dragging = false;
      targetEnt.dragAnimActive = false;
      targetEnt.lockedUntil = 0;
      targetEnt.hoverStackTargetId = null;
      targetEnt.stackDrop = null;
      if (tgtId === 'main') {
        state.manualLock = false;
        state.afterOnce = null;
        state.wrapPhase = 'none';
        state.wrapAlpha = 1;
        state.wrapTimerMs = 0;
        state.caughtAirborne = false;
        state.landSquish = 0;
      }
    } else {
      tower.members.push(tid);
    }

    topEnt.vx = 0;
    topEnt.vy = 0;
    topEnt.airPhase = 'none';
    topEnt.dragging = false;
    topEnt.dragAnimActive = false;
    topEnt.lockedUntil = 0;
    topEnt.hoverStackTargetId = null;
    topEnt.stackDrop = null;
    topEnt.throwCatchAlign = null;
    topEnt.stackSquishAmp = 0;
    topEnt.stackSquish = 0;
    if (tid === 'main') {
      state.manualLock = false;
      state.afterOnce = null;
      state.wrapPhase = 'none';
      state.wrapAlpha = 1;
      state.wrapTimerMs = 0;
      state.caughtAirborne = false;
      state.landSquish = 0;
    }

    recomputeTowerRoles(tower, now);
    layoutTower(tower, 0, now, true);

    const belowId = tower.members[tower.members.length - 2];
    const isBigOnMini =
      Boolean(opts.isBigOnMini) ||
      (belowId ? getEntityCanonicalSize(tid) > getEntityCanonicalSize(belowId) * 1.25 : false);

    if (opts.animate !== false) {
      const fromDx = startX - topEnt.x;
      let fromDy = startY - topEnt.y;
      if (isBigOnMini && Math.abs(fromDy) < 28) fromDy = -68;
      else if (!isBigOnMini && Math.hypot(fromDx, fromDy) < 12) fromDy = -28;
      topEnt.stackArrive = {
        startMs: now,
        dur: isBigOnMini ? 0.24 : 0.22,
        fromDx,
        fromDy,
        arcH: isBigOnMini ? 6 : 22,
        isBigOnMini,
        towerId: tower.id,
      };
    } else {
      topEnt.stackArrive = null;
      if (!opts.skipLandingVfx) {
        fireStackLandingImpact(tower, tid, isBigOnMini, now);
      }
    }

    state.lastActivityAt = Date.now();
    return summarizeTower(tower);
  }

  function stackNewSlime(opts = {}) {
    closeMenu();
    const now = Number.isFinite(opts.startMs) ? opts.startMs : performance.now();
    if (state.duo) cancelDuoInteraction();
    if (state.eatRecall) cancelEatRecall();

    let targetId = opts.targetId ? (opts.targetId === 'main' ? 'main' : String(opts.targetId)) : null;
    if (!targetId) {
      if (state.stackId) {
        const tw = getTowerById(state.stackId);
        targetId = tw && tw.members.length ? tw.members[tw.members.length - 1] : 'main';
      } else if (isSlimeForm(state.form)) {
        targetId = 'main';
      } else if (state.stacks.length > 0) {
        const tallest = state.stacks.reduce((best, tw) =>
          tw.members.length > best.members.length ? tw : best
        );
        targetId = tallest.members[tallest.members.length - 1];
      } else {
        state.form = 'big_slime';
        state.renderSize = getFormDisplaySize('big_slime');
        syncContrastFilter();
        targetId = 'main';
      }
    }

    const targetEnt = getEntity(targetId);
    if (!targetEnt) return null;
    const spawned = spawnSubagent({
      ...(opts || {}),
      theme: opts.theme || 'auto',
      status: opts.status || 'idle',
      x: targetEnt.x + (Math.random() < 0.5 ? -36 : 36),
      fromBigSlimeSplit: false,
      startMs: now,
    });
    if (!spawned) return null;

    const towerSummary = stackSlimeOn(spawned.id, targetId, {
      animate: opts.animate !== false,
      fromX: targetEnt.x + (Math.random() < 0.5 ? -34 : 34),
      fromY: targetEnt.y - 36,
      startMs: now,
    });
    const freshSub = getEntity(spawned.id);
    return {
      tower: towerSummary,
      subagent: freshSub ? summarizeSubagent(freshSub) : spawned,
    };
  }

  function triggerBigOnMini(subId = null, opts = {}) {
    closeMenu();
    const now = Number.isFinite(opts.startMs) ? opts.startMs : performance.now();
    if (state.duo) cancelDuoInteraction();
    if (state.eatRecall) cancelEatRecall();

    if (state.form !== 'big_slime') {
      state.form = 'big_slime';
      state.renderSize = getFormDisplaySize('big_slime');
      syncContrastFilter();
    } else {
      state.renderSize = getFormDisplaySize('big_slime');
    }

    // Detach main first if main is already stacked (e.g. sitting underneath a mini) so Big Slime drops ON TOP!
    if (state.stackId) {
      detachFromStack('main', { now, forDrag: false, skipPhysics: true });
    }

    let targetSub = null;
    if (subId != null && String(subId).trim()) {
      const sid = String(subId).trim();
      targetSub = state.subagents.find((s) => s.id === sid && !s.merging) || null;
    }
    if (!targetSub) {
      targetSub =
        state.subagents.find((s) => !s.merging && !s.dragging && s.visible && !s.stackId) ||
        state.subagents.find((s) => !s.merging && !s.dragging) ||
        null;
    }
    if (!targetSub) {
      const spawned = spawnSubagent({
        theme: opts.theme || 'auto',
        status: 'idle',
        x: state.x,
        fromBigSlimeSplit: false,
        startMs: now,
      });
      if (!spawned) return null;
      targetSub = getEntity(spawned.id);
    }
    if (!targetSub) return null;
    if (!targetSub.visible) revealSubagentWithPop(targetSub, now);
    targetSub.y = targetSub.stackId ? targetSub.y : 0;

    return stackSlimeOn('main', targetSub.id, {
      animate: opts.animate !== false,
      fromX: targetSub.x,
      fromY: targetSub.y - 84,
      isBigOnMini: true,
      startMs: now,
    });
  }

  function unstackSlime(id) {
    return detachFromStack(id === 'main' ? 'main' : String(id || ''), {
      now: performance.now(),
      forDrag: false,
    });
  }

  function unstackAll() {
    const now = performance.now();
    const towers = state.stacks.slice();
    state.stacks.length = 0;
    let unstackedCount = 0;

    for (const tw of towers) {
      removeTowerBadge(tw);
      const members = tw.members.slice();
      for (let i = 0; i < members.length; i++) {
        const id = members[i];
        const ent = getEntity(id);
        if (!ent) continue;
        unstackedCount += 1;
        const oldY = ent.y;
        ent.stackId = null;
        ent.stackRole = null;
        ent.stackTier = 0;
        ent.stackSquish = 0;
        ent.stackSquishAmp = 0;
        ent.stackSquishStartMs = 0;
        ent.stackSway = 0;
        ent.stackArrive = null;
        ent.stackDrop = null;
        ent.throwCatchAlign = null;
        ent.stackIgnoreId = '__all__';
        ent.stackIgnoreUntilMs = Math.max(now, state.lastStepNow || 0) + 950;
        const cv = getEntityCanvas(id);
        if (cv) cv.style.zIndex = id === 'main' ? '2' : '3';
        if (id !== 'main' && ent.badgeEl) {
          ent.badgeEl.style.display = ent.visible ? 'inline-flex' : 'none';
          ent.badgeEl.style.zIndex = '4';
        }
        if (i > 0 || oldY < -2) {
          const side = i % 2 === 0 ? -1 : 1;
          ent.vx = side * (70 + Math.min(180, i * 26));
          ent.vy = -120 - Math.min(140, i * 20);
          ent.airPhase = 'flying';
          ent.throwDir = side > 0 ? 'right' : 'left';
          ent.bounceCount = 0;
          if (id === 'main') {
            play(state.form === 'catgirl' ? 'd1_fall_land' : 'slime_bounce', {
              manual: false,
              airPhase: 'flying',
              throwDir: ent.throwDir,
              startMs: now,
            });
          } else {
            ent.moduleKey = 'slime_bounce';
            ent.moduleStartMs = now;
          }
        } else {
          ent.y = 0;
          ent.vx = 0;
          ent.vy = 0;
          ent.airPhase = 'none';
          if (id === 'main') {
            state.landSquish = 0.42;
            play(getIdleKeyForForm(state.form), { manual: false, startMs: now });
          } else {
            ent.moduleKey = ent.status === 'working' ? 'slime_hop' : 'slime_idle';
            ent.moduleStartMs = now;
          }
        }
      }
      spawnParticles('star', tw.x, STAGE_HEIGHT - 24, 8, 44);
    }
    return unstackedCount;
  }

  // ── v12 Big Slime Hop -> Pounce -> Big-on-Mini Crush-Eat Recall Choreography ──

  function computeBigOnMiniSeat(targetSub, facing) {
    const crushedM = STACK_METRICS.crushed;
    const topM = STACK_METRICS.top;
    const bigSz = Math.round(state.renderSize || getFormDisplaySize('big_slime'));
    const subSz = getSubagentDisplaySize();
    const nestle = Math.max(1.5, Math.min(3.5, Math.min(bigSz, subSz) * 0.045));
    const seatY = -(1 - crushedM.topY) * subSz + (1 - topM.bottomY) * bigSz + nestle;
    const flipped = computeSpriteFlip('slime_stack', 0, facing, { isPreview: false });
    const subBodyOff = (flipped ? (0.5 - crushedM.centerX) : (crushedM.centerX - 0.5)) * subSz;
    const bigBodyOff = (flipped ? (0.5 - topM.centerX) : (topM.centerX - 0.5)) * bigSz;
    const alignedBigX = targetSub.x + subBodyOff - bigBodyOff;
    return { seatY, alignedBigX };
  }

  function cancelEatRecall() {
    if (!state.eatRecall) return;
    state.eatRecall = null;
    state.eatStackRole = null;
    state.duoOffsetX = 0;
    state.duoOffsetY = 0;
    state.duoScaleX = 1;
    state.duoScaleY = 1;
    state.duoCrownAlpha = 1;
    state.y = 0;
    state.vx = 0;
    state.vy = 0;
    state.airPhase = 'none';
    if (petCanvas && !state.dragging && !state.stackId) {
      petCanvas.style.zIndex = '2';
    }
    const now = performance.now();
    for (const sub of state.subagents) {
      if (sub.merging || sub.eatTargeted) {
        sub.merging = false;
        sub.eatTargeted = false;
        sub.eatStackRole = null;
        sub.eatScaleX = 1;
        sub.eatScaleY = 1;
        sub.eatAlpha = 1;
        sub.eatScatter = null;
        sub.duoOffsetX = 0;
        sub.duoOffsetY = 0;
        sub.y = 0;
        sub.vx = 0;
        sub.vy = 0;
        sub.airPhase = 'none';
        sub.moduleKey = 'slime_idle';
        sub.moduleStartMs = now;
        if (sub.badgeEl && sub.visible && !sub.stackId) {
          sub.badgeEl.style.display = 'inline-flex';
        }
      }
    }
  }

  function pickNearestQueuedSub(er) {
    let bestIdx = -1;
    let bestDist = Infinity;
    for (let i = er.queue.length - 1; i >= 0; i--) {
      const sub = getEntity(er.queue[i]);
      if (!sub || sub === state) {
        er.queue.splice(i, 1);
        continue;
      }
      const tx = sub.eatScatter ? sub.eatScatter.toX : sub.x;
      const dist = Math.abs(tx - state.x);
      if (dist <= bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    if (bestIdx < 0) return null;
    const [pickedId] = er.queue.splice(bestIdx, 1);
    return getEntity(pickedId);
  }

  function enterEatBurp(er, now) {
    er.phase = 'burp';
    er.phaseStartMs = now;
    er.currentId = null;
    state.y = 0;
    state.vx = 0;
    state.vy = 0;
    state.airPhase = 'none';
    state.eatStackRole = null;
    state.duoOffsetX = 0;
    state.duoOffsetY = 0;
    state.duoScaleX = 1;
    state.duoScaleY = 1;
    state.duoCrownAlpha = 1;
    if (state.moduleKey !== 'slime_pet') {
      play('slime_pet', { manual: false, startMs: now });
    }
    spawnParticles('heart', state.x, STAGE_HEIGHT - 28, 5, 32);
  }

  function enterEatCrushEat(er, target, now) {
    const dir = target.x >= state.x ? 1 : -1;
    if (Math.abs(target.x - state.x) > 4) state.facing = dir;
    const { seatY, alignedBigX } = computeBigOnMiniSeat(target, state.facing);
    er.phase = 'crush_eat';
    er.phaseStartMs = now;
    er.currentId = target.id;
    er.seatY = seatY;
    er.targetX = alignedBigX;
    er.gulpPetStarted = false;
    state.x = alignedBigX;
    state.y = seatY;
    state.vx = 0;
    state.vy = 0;
    state.airPhase = 'none';
    state.eatStackRole = 'top';
    state.landSquish = 0;
    state.duoOffsetX = 0;
    state.duoOffsetY = 0;
    state.duoScaleX = 1.16;
    state.duoScaleY = 0.85;
    state.duoCrownAlpha = 1;
    if (petCanvas) petCanvas.style.zIndex = '12';
    play('slime_stack', { manual: false, startMs: now });

    target.eatScatter = null;
    target.y = 0;
    target.vx = 0;
    target.vy = 0;
    target.airPhase = 'none';
    target.duoOffsetX = 0;
    target.duoOffsetY = 0;
    target.duoScaleX = 1;
    target.duoScaleY = 1;
    target.eatStackRole = 'crushed';
    target.eatScaleX = 1.18;
    target.eatScaleY = 0.82;
    target.eatAlpha = 1;
    target.facing = state.facing;
    target.moduleKey = 'slime_stack';
    target.moduleStartMs = now;
    if (target.canvas) target.canvas.style.zIndex = '3';
    if (target.badgeEl) target.badgeEl.style.display = 'none';

    spawnParticles('sweat', target.x, STAGE_HEIGHT - 8, 8, 36);
    spawnParticles('star', target.x, STAGE_HEIGHT + seatY - 10, 6, 38);
  }

  function enterEatWindup(er, target, now) {
    const dir = target.x >= state.x ? 1 : -1;
    state.facing = dir;
    target.facing = -dir;
    er.phase = 'windup';
    er.phaseStartMs = now;
    er.currentId = target.id;
    er.windupStartBigOffY = state.duoOffsetY || 0;
    er.windupStartSubOffY = target.duoOffsetY || 0;
    state.y = 0;
    state.vx = 0;
    state.vy = 0;
    state.airPhase = 'none';
    state.eatStackRole = null;
    state.duoOffsetX = 0;
    state.duoScaleX = 1;
    state.duoScaleY = 1;
    state.duoCrownAlpha = 1;
    if (state.moduleKey !== 'slime_idle') {
      play('slime_idle', { manual: false, startMs: now });
    }
    target.y = 0;
    target.vx = 0;
    target.vy = 0;
    target.duoOffsetX = 0;
    target.moduleKey = 'slime_idle';
    target.moduleStartMs = now;
  }

  function enterEatPounce(er, target, now) {
    const dir = target.x >= state.x ? 1 : -1;
    state.facing = dir;
    target.facing = -dir;
    target.duoOffsetX = 0;
    target.duoOffsetY = 0;
    target.duoScaleX = 1;
    target.duoScaleY = 1;
    target.y = 0;
    const { seatY, alignedBigX } = computeBigOnMiniSeat(target, dir);
    er.phase = 'pounce';
    er.phaseStartMs = now;
    er.currentId = target.id;
    er.pounceStartX = state.x;
    er.pounceStartY = state.y;
    er.targetX = alignedBigX;
    er.seatY = seatY;
    er.pounceShocked = false;
    state.eatStackRole = null;
    state.duoOffsetX = 0;
    state.duoOffsetY = 0;
    state.duoScaleX = 1;
    state.duoScaleY = 1;
    state.duoCrownAlpha = 1;
    if (petCanvas) petCanvas.style.zIndex = '12';
    const pounceDur = state.maxTierHalo ? 0.29 : 0.34;
    state.vx = (alignedBigX - state.x) / pounceDur;
    state.vy = -310;
    play('slime_bounce', { manual: false, airPhase: 'flying', throwDir: 'up', startMs: now });
    spawnParticles('star', state.x, STAGE_HEIGHT - 10, 5, 28);
  }

  function beginNextEatTarget(er, now) {
    const target = pickNearestQueuedSub(er);
    if (!target) {
      enterEatBurp(er, now);
      return;
    }
    er.currentId = target.id;
    const tx = target.eatScatter ? target.eatScatter.toX : target.x;
    const dir = tx >= state.x ? 1 : -1;
    state.facing = dir;
    state.eatStackRole = null;
    state.duoOffsetX = 0;
    state.duoOffsetY = 0;
    state.duoScaleX = 1;
    state.duoScaleY = 1;
    state.duoCrownAlpha = 1;

    if (Math.abs(tx - state.x) <= 68 && !target.eatScatter) {
      enterEatWindup(er, target, now);
      return;
    }

    er.phase = 'converge';
    er.phaseStartMs = now;
    er.startX = state.x;
    er.startY = 0;
    er.targetX = tx;
    er.lastSparkMs = now;
    er.lastSubSparkMs = now;
    state.y = 0;
    state.vx = 0;
    state.vy = 0;
    state.airPhase = 'none';
    if (petCanvas) petCanvas.style.zIndex = '2';
    play('slime_hop', { manual: false, startMs: now });
    if (!target.eatScatter) {
      target.facing = state.x >= target.x ? 1 : -1;
      target.moduleKey = 'slime_hop';
      target.moduleStartMs = now;
    }
  }

  function enqueueEatRecall(subIds, now = performance.now()) {
    const uniqueTargets = [];
    const seen = new Set();
    const activeEr = state.eatRecall;
    for (const rawId of subIds || []) {
      const sid = String(rawId || '');
      if (!sid || seen.has(sid)) continue;
      if (activeEr && (activeEr.currentId === sid || activeEr.queue.includes(sid))) continue;
      const sub = state.subagents.find((s) => s.id === sid);
      if (!sub) continue;
      seen.add(sid);
      uniqueTargets.push(sub);
    }
    if (!uniqueTargets.length) return 0;

    closeMenu();
    cancelDuoInteraction();
    const targetIdSet = new Set(uniqueTargets.map((s) => s.id));

    // Case A: Check if main is ALREADY sitting directly on top of a crushed target mini in a stack!
    let directCrushSub = null;
    let directSeatX = state.x;
    let directSeatY = state.y;
    if (!activeEr && state.stackId) {
      const mainTw = getTowerById(state.stackId);
      const mainIdx = mainTw ? mainTw.members.indexOf('main') : -1;
      if (mainIdx > 0) {
        const belowId = mainTw.members[mainIdx - 1];
        if (targetIdSet.has(belowId)) {
          const belowEnt = getEntity(belowId);
          if (belowEnt && belowEnt.stackRole === 'crushed') {
            directCrushSub = belowEnt;
            directSeatX = state.x;
            directSeatY = state.y;
          }
        }
      }
    }

    // Snapshot which targets were stacked BEFORE detaching (so dissolving a 2-member tower doesn't skip Case B scatter for the remaining tier!)
    const wasStackedSnap = new Map();
    for (const sub of uniqueTargets) {
      if (!sub.visible) revealSubagentWithPop(sub, now);
      wasStackedSnap.set(sub.id, {
        wasStacked: Boolean(sub.stackId),
        fromX: sub.x,
        fromY: sub.y,
      });
    }

    // Detach main & stacked targets cleanly (Case A preserves crushed mini in place; Case B scatters stacked minis onto runway)
    if (directCrushSub) {
      if (state.stackId) {
        detachFromStack('main', { now, forDrag: false, skipPhysics: true });
      }
      if (directCrushSub.stackId) {
        detachFromStack(directCrushSub.id, { now, forDrag: false, skipPhysics: true });
      }
      directCrushSub.y = 0;
      directCrushSub.vx = 0;
      directCrushSub.vy = 0;
      directCrushSub.airPhase = 'none';
    } else if (!activeEr && state.stackId) {
      detachFromStack('main', { now, forDrag: false, skipPhysics: true });
    }

    let scatterCount = 0;
    for (const sub of uniqueTargets) {
      const snap = wasStackedSnap.get(sub.id);
      if (sub.stackId) {
        detachFromStack(sub.id, { now, forDrag: false, skipPhysics: true });
      }
      if (sub !== directCrushSub && snap && snap.wasStacked) {
        const side = scatterCount % 2 === 0 ? 1 : -1;
        const spread = 68 + (scatterCount % 3) * 32 + Math.round(Math.random() * 14);
        scatterCount += 1;
        let destX = state.x + side * spread;
        if (destX < 28 || destX > stageWidth - 28) {
          destX = Math.max(28, Math.min(stageWidth - 28, state.x - side * spread));
        }
        sub.eatScatter = {
          startMs: now,
          dur: 0.25,
          fromX: snap.fromX,
          fromY: snap.fromY,
          toX: destX,
          arcH: 22,
        };
        sub.x = snap.fromX;
        sub.y = snap.fromY;
        sub.moduleKey = 'slime_hop';
        sub.moduleStartMs = now;
      }
      sub.merging = true;
      sub.eatTargeted = true;
      sub.eatStackRole = null;
      sub.eatScaleX = 1;
      sub.eatScaleY = 1;
      sub.eatAlpha = 1;
      sub.dragging = false;
      sub.dragAnimActive = false;
      sub.lockedUntil = 0;
      sub.airPhase = 'none';
      sub.vx = 0;
      sub.vy = 0;
      if (!sub.eatScatter) {
        if (sub.y < 0) sub.y = 0;
        sub.moduleKey = 'slime_idle';
        sub.moduleStartMs = now;
      }
    }

    if (activeEr) {
      for (const sub of uniqueTargets) {
        activeEr.queue.push(sub.id);
      }
      if (activeEr.phase === 'burp') {
        beginNextEatTarget(activeEr, now);
      }
      return uniqueTargets.length;
    }

    // Start fresh Big Slime eatRecall cleanly
    const preservedX = directCrushSub ? directSeatX : state.x;
    const preservedY = directCrushSub ? directSeatY : 0;
    resetFlightPhysics();
    state.lockedUntil = 0;
    state.manualLock = false;
    state.afterOnce = null;
    state.wrapPhase = 'none';
    state.wrapAlpha = 1;
    state.wrapTimerMs = 0;
    state.landSquish = 0;
    state.duoOffsetX = 0;
    state.duoOffsetY = 0;
    state.duoScaleX = 1;
    state.duoScaleY = 1;
    state.duoCrownAlpha = 1;
    state.eatStackRole = null;

    if (state.form !== 'big_slime') {
      state.form = 'big_slime';
    }
    state.renderSize = getFormDisplaySize('big_slime');
    syncContrastFilter();
    const pad = getStagePad('big_slime');
    state.x = Math.min(Math.max(preservedX, pad), Math.max(pad, stageWidth - pad));
    state.y = preservedY;
    state.lastActivityAt = Date.now();

    const queue = uniqueTargets
      .filter((s) => s !== directCrushSub)
      .map((s) => s.id);

    const er = {
      queue,
      currentId: null,
      phase: 'init',
      phaseStartMs: now,
      startX: state.x,
      startY: state.y,
      targetX: state.x,
      pounceStartX: state.x,
      pounceStartY: 0,
      seatY: 0,
      hops: 1,
      hopDur: 0.8,
      lastSparkMs: now,
      eatenCount: 0,
      gulpPetStarted: false,
    };
    state.eatRecall = er;

    if (directCrushSub) {
      enterEatCrushEat(er, directCrushSub, now);
    } else {
      beginNextEatTarget(er, now);
    }
    return uniqueTargets.length;
  }

  function stepEatRecall(dt, now) {
    const er = state.eatRecall;
    if (!er) return;
    if (state.dragging || state.form !== 'big_slime') {
      cancelEatRecall();
      return;
    }

    const phaseSec = Math.max(0, (now - er.phaseStartMs) / 1000);

    // Phase 1: converge (双向奔赴! Big Slime & mini-slime both hop eagerly toward each other, stopping cleanly at ~68px gap!)
    if (er.phase === 'converge') {
      const target = getEntity(er.currentId);
      if (!target || target === state) {
        beginNextEatTarget(er, now);
        return;
      }
      const tx = target.eatScatter ? target.eatScatter.toX : target.x;
      const dirBig = tx >= state.x ? 1 : -1;
      state.facing = dirBig;
      if (state.moduleKey !== 'slime_hop') {
        play('slime_hop', { manual: false, startMs: now });
      }

      // Big Slime stride-synced brisk hop (~120 * maxSpeedMul px/s) toward target
      const bigCycleDur = SLIME_HOP_FORWARD_SEQ.length / SLIME_HOP_FPS;
      const bigPhase = (phaseSec % bigCycleDur) / bigCycleDur;
      let bigVelMul = 0.28;
      let bigLift = 0;
      if (bigPhase >= 0.26 && bigPhase < 0.80) {
        const airU = (bigPhase - 0.26) / 0.54;
        bigVelMul = 0.28 + 1.36 * Math.sin(airU * Math.PI);
        bigLift = Math.sin(airU * Math.PI);
      }
      const padBig = getStagePad('big_slime');
      const maxSpeedMul = state.maxTierHalo ? 1.18 : 1;
      const distBeforeBig = Math.abs(tx - state.x);
      const bigStep = Math.min(Math.max(0, distBeforeBig - 64), 120 * maxSpeedMul * bigVelMul * dt);
      state.x = Math.min(Math.max(state.x + dirBig * bigStep, padBig), Math.max(padBig, stageWidth - padBig));
      state.y = 0;
      const liftEaseBig = Math.min(1, Math.max(0, (Math.abs(tx - state.x) - 64) / 36));
      state.duoOffsetY = -bigLift * 11 * liftEaseBig;

      if (bigLift * liftEaseBig > 0.55 && now - er.lastSparkMs > 380) {
        er.lastSparkMs = now;
        spawnParticles('star', state.x, STAGE_HEIGHT - 8, 2, 22);
      }

      // Target mini-slime faces Big Slime & eagerly sprints/hops toward Big Slime (~155 px/s)
      if (!target.eatScatter) {
        const dirSub = state.x >= target.x ? 1 : -1;
        target.facing = dirSub;
        if (target.moduleKey !== 'slime_hop') {
          target.moduleKey = 'slime_hop';
          target.moduleStartMs = now;
        }
        const subCycleDur = 0.42;
        const subPhase = ((phaseSec + 0.14) % subCycleDur) / subCycleDur;
        let subVelMul = 0.36;
        let subLift = 0;
        if (subPhase >= 0.18 && subPhase < 0.82) {
          const airU = (subPhase - 0.18) / 0.64;
          subVelMul = 0.36 + 1.24 * Math.sin(airU * Math.PI);
          subLift = Math.sin(airU * Math.PI);
        }
        const remain = Math.abs(state.x - target.x);
        const subStep = Math.min(Math.max(0, remain - 64), 155 * subVelMul * dt);
        target.x = Math.min(Math.max(target.x + dirSub * subStep, 24), Math.max(24, stageWidth - 24));
        target.y = 0;
        target.duoOffsetX = 0;
        const liftEaseSub = Math.min(1, Math.max(0, (Math.abs(state.x - target.x) - 64) / 36));
        target.duoOffsetY = -subLift * 9 * liftEaseSub;
        if (subLift * liftEaseSub > 0.58 && now - (er.lastSubSparkMs || 0) > 340) {
          er.lastSubSparkMs = now;
          spawnSubagentParticles(target, 'star', 1, 18);
        }
      }

      if (!target.eatScatter && (Math.abs(target.x - state.x) <= 68 || phaseSec >= 3.2)) {
        enterEatWindup(er, target, now);
      }
      return;
    }

    // Phase 2: windup (0.14s: mini bounce-stop facing Big Slime + Big Slime elastic crouch-squish 1.18 / 0.82!)
    if (er.phase === 'windup') {
      const target = getEntity(er.currentId);
      if (!target || target === state) {
        beginNextEatTarget(er, now);
        return;
      }
      const w = Math.min(1, phaseSec / 0.14);
      const crouch = smoothstep01(w);
      const offEase = 1 - smoothstep01(Math.min(1, w * 2.2));
      state.y = 0;
      state.duoOffsetY = (er.windupStartBigOffY || 0) * offEase;
      state.duoScaleX = 1 + 0.18 * crouch;
      state.duoScaleY = 1 - 0.18 * crouch;
      const stopBounce = Math.sin(w * Math.PI) * Math.exp(-w * 2.0);
      target.y = 0;
      target.duoOffsetY = (er.windupStartSubOffY || 0) * offEase;
      target.duoScaleX = 1 + 0.08 * stopBounce;
      target.duoScaleY = 1 - 0.08 * stopBounce;
      if (w >= 1) {
        enterEatPounce(er, target, now);
      }
      return;
    }

    // Phase 3: pounce (跃起扑压! 0.34s normal / 0.29s max-tier nimble boost; natural arcH=44 across ~68px; mini startled M07 in final 45%!)
    if (er.phase === 'pounce') {
      const target = getEntity(er.currentId);
      if (!target || target === state) {
        beginNextEatTarget(er, now);
        return;
      }
      const dur = state.maxTierHalo ? 0.29 : 0.34;
      const u = Math.min(1, phaseSec / dur);
      const arcH = 44;
      const { seatY, alignedBigX } = computeBigOnMiniSeat(target, state.facing);
      er.targetX = alignedBigX;
      er.seatY = seatY;
      state.x = er.pounceStartX + (alignedBigX - er.pounceStartX) * smoothstep01(u);
      state.y = er.pounceStartY * (1 - u) + seatY * u - Math.sin(u * Math.PI) * arcH;
      state.vy = ((seatY - er.pounceStartY) - arcH * Math.PI * Math.cos(u * Math.PI)) / dur;
      if (petCanvas) petCanvas.style.zIndex = '12';
      if (u >= 0.55 && !er.pounceShocked) {
        er.pounceShocked = true;
        target.moduleKey = 'slime_shock';
        target.moduleStartMs = now;
        spawnSubagentParticles(target, 'star', 3, 20);
      }
      if (u >= 1) {
        enterEatCrushEat(er, target, now);
      }
      return;
    }

    // Phase 4: crush_eat (大压小吃掉! 0.68s: Beat 1 0..0.30s harmonic mochi bounce + Beat 2 0.30..0.68s wide belly-melt absorb)
    if (er.phase === 'crush_eat') {
      const target = getEntity(er.currentId);
      if (!target || target === state) {
        beginNextEatTarget(er, now);
        return;
      }
      if (petCanvas) petCanvas.style.zIndex = '12';
      state.x = er.targetX;
      if (phaseSec < 0.30) {
        const bU = phaseSec / 0.30;
        const damp = Math.exp(-bU * 4.4);
        const osc = Math.cos(bU * Math.PI * 2.6);
        const pulse = damp * osc;
        state.y = er.seatY + Math.max(0, -osc) * damp * 3.5;
        state.eatStackRole = 'top';
        state.duoScaleX = 1 + 0.16 * pulse;
        state.duoScaleY = 1 - 0.15 * pulse;
        target.eatStackRole = 'crushed';
        target.eatScaleX = 1 + 0.18 * damp * Math.abs(osc);
        target.eatScaleY = Math.max(0.72, 1 - 0.18 * damp * Math.abs(osc));
        target.eatAlpha = 1;
      } else {
        const g = smoothstep01((phaseSec - 0.30) / 0.38);
        state.y = er.seatY * (1 - g);
        const swell = Math.sin(g * Math.PI);
        state.duoScaleX = 1 + 0.15 * swell;
        state.duoScaleY = 1 - 0.11 * swell;
        if (g >= 0.42 && !er.gulpPetStarted) {
          er.gulpPetStarted = true;
          state.eatStackRole = null;
          play('slime_pet', { manual: false, startMs: now });
        }
        // Wide belly-melt: mini flattens & spreads WIDE into Big Slime's lower belly instead of shrinking to a tiny dot!
        target.eatScaleX = 1 + 0.25 * g;
        target.eatScaleY = Math.max(0.04, 1 - 0.96 * g);
        target.eatAlpha = Math.max(0, 1 - g * g);
        if (target.badgeEl) target.badgeEl.style.display = 'none';
      }
      if (phaseSec >= 0.68) {
        spawnParticles('heart', state.x, STAGE_HEIGHT - 22, 6, 36);
        spawnParticles('star', state.x, STAGE_HEIGHT - 16, 5, 34);
        removeSubagentEntity(target);
        er.eatenCount += 1;
        er.currentId = null;
        state.y = 0;
        state.duoScaleX = 1;
        state.duoScaleY = 1;
        state.eatStackRole = null;
        beginNextEatTarget(er, now);
      }
      return;
    }

    // Phase 5: burp (0.42s gentle happy belly settle -> smooth cross-fade into slime_idle)
    const b = Math.sin(Math.min(1, phaseSec / 0.42) * Math.PI);
    state.y = 0;
    state.duoScaleX = 1 + 0.05 * b;
    state.duoScaleY = 1 - 0.04 * b;
    if (phaseSec >= 0.42) {
      state.eatRecall = null;
      state.eatStackRole = null;
      state.duoOffsetX = 0;
      state.duoOffsetY = 0;
      state.duoScaleX = 1;
      state.duoScaleY = 1;
      state.duoCrownAlpha = 1;
      if (petCanvas && !state.dragging && !state.stackId) {
        petCanvas.style.zIndex = '2';
      }
      play('slime_idle', { manual: false, startMs: now });
    }
  }

  function stepAndRenderSubagents(dt, now) {
    const subPad = 24;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const size = getSubagentDisplaySize(); // ~42px at 84px default
    const padBox = Math.max(20, Math.round(size * 0.48));
    const cw = size + padBox * 2;
    const chBox = size + padBox * 2;
    const stageTop =
      stageEl && typeof stageEl.getBoundingClientRect === 'function'
        ? stageEl.getBoundingClientRect()?.top || 0
        : 0;
    const minStageLocalY = -stageTop + 6;

    for (let idx = state.subagents.length - 1; idx >= 0; idx--) {
      const sub = state.subagents[idx];
      if (!sub.visible) {
        if (now >= sub.spawnVisibleAtMs) {
          revealSubagentWithPop(sub, now);
        } else {
          continue;
        }
      }

      // 1. Physics & autonomous life per independent subagent
      if (sub.duoActive) {
        // Position & state driven by stepDuoInteraction(); fall through cleanly to 60fps rendering below
      } else if (sub.eatScatter) {
        // Case B gentle playful scatter hop onto the runway before Big Slime hops over to pounce-eat!
        const sc = sub.eatScatter;
        const u = Math.max(0, Math.min(1, (now - sc.startMs) / (sc.dur * 1000)));
        const e = smoothstep01(u);
        sub.x = sc.fromX + (sc.toX - sc.fromX) * e;
        sub.y = sc.fromY * (1 - e) - Math.sin(u * Math.PI) * sc.arcH;
        sub.facing = sc.toX >= sc.fromX ? 1 : -1;
        sub.moduleKey = 'slime_hop';
        if (u >= 1) {
          sub.x = sc.toX;
          sub.y = 0;
          sub.facing = state.x >= sub.x ? 1 : -1;
          sub.moduleKey = 'slime_idle';
          sub.moduleStartMs = now;
          sub.eatScatter = null;
        }
      } else if (sub.eatTargeted) {
        // Queued / actively targeted by Big Slime eatRecall: pause patiently on ground (driven by stepEatRecall)
        sub.pendulumAngle *= Math.exp(-dt * 14);
        sub.pendulumVel *= Math.exp(-dt * 14);
      } else if (sub.dragging) {
        if (!sub.dragAnimActive && now - sub.downAt >= 130) {
          if (sub.stackId) {
            detachFromStack(sub.id, { now, forDrag: true });
          }
          sub.dragAnimActive = true;
          sub.moduleKey = 'slime_drag';
          sub.moduleStartMs = now;
          if (sub.canvas) sub.canvas.style.zIndex = '120';
        }
        if (sub.dragAnimActive || !sub.stackId) {
          applyDragHoverFeedback(sub.id, sub, now);
        }
        const idleDecay = Math.exp(-dt * 11);
        if (now - sub.lastMoveTs > 32) {
          sub.dragVx *= idleDecay;
          sub.dragVy *= idleDecay;
        }
        const targetAng = Math.max(-0.46, Math.min(0.46, -sub.dragVx * 0.00125));
        const acc = (targetAng - sub.pendulumAngle) * 52 - sub.pendulumVel * 10.5;
        sub.pendulumVel += acc * dt;
        sub.pendulumAngle = Math.max(-0.55, Math.min(0.55, sub.pendulumAngle + sub.pendulumVel * dt));
      } else if (sub.stackId) {
        // Position, role, sway, and zIndex driven cleanly by stepStacks()
        sub.pendulumAngle *= Math.exp(-dt * 14);
        sub.pendulumVel *= Math.exp(-dt * 14);
      } else {
        sub.pendulumAngle *= Math.exp(-dt * 14);
        sub.pendulumVel *= Math.exp(-dt * 14);
        sub.stackSquish = (sub.stackSquish || 0) * Math.exp(-dt * 12);
        if (sub.stackSquish < 0.004) sub.stackSquish = 0;

        if (sub.y < 0 || Math.abs(sub.vy) > 1 || sub.airPhase === 'flying') {
          const prevSubX = sub.x;
          const prevSubY = sub.y;
          sub.vy += 940 * dt;
          sub.x += sub.vx * dt;
          sub.y += sub.vy * dt;
          if (sub.x < subPad) {
            sub.x = subPad;
            sub.vx = Math.abs(sub.vx) * 0.25; // dampen gently without flipping facing/throwDir
          } else if (sub.x > stageWidth - subPad) {
            sub.x = stageWidth - subPad;
            sub.vx = -Math.abs(sub.vx) * 0.25; // dampen gently without flipping facing/throwDir
          }
          // Mid-air descent catch onto Big Slime / another Mini-Slime / Tower!
          if (!sub.duoActive && !sub.merging && !sub.stackId && sub.airPhase === 'flying' && sub.vy > 0) {
            const aerialHit = findAerialStackCatch(sub.id, prevSubX, prevSubY, sub.x, sub.y, now);
            if (aerialHit) {
              landThrownSlimeOnTarget(sub.id, aerialHit, sub.vx, sub.vy, now);
            }
          }
          if (!sub.stackId && sub.y >= 0) {
            const impactVy = Math.abs(sub.vy);
            sub.y = 0;
            if (sub.airPhase === 'flying' && impactVy > 250 && sub.bounceCount < 1) {
              sub.bounceCount += 1;
              sub.vy = -impactVy * 0.25;
              sub.vx *= 0.55;
              spawnSubagentParticles(sub, 'star', 4, 20);
            } else if (sub.airPhase === 'flying') {
              sub.vy = 0;
              sub.vx *= 0.28;
              sub.bounceCount = 0;
              sub.airPhase = 'landing';
              sub.impactStrength = Math.max(0.35, Math.min(1, impactVy / 450));
              sub.moduleKey = 'slime_bounce';
              sub.moduleStartMs = now;
              spawnSubagentParticles(sub, 'star', 5, 22);
            } else {
              sub.vy = 0;
              sub.vx = 0;
            }
          }
        } else if (sub.airPhase === 'landing') {
          if (Math.abs(sub.vx) > 2) {
            sub.x = Math.min(Math.max(sub.x + sub.vx * dt, subPad), Math.max(subPad, stageWidth - subPad));
            sub.vx *= Math.exp(-dt * 7.5);
          } else {
            sub.vx = 0;
          }
        } else {
          // Independent resident status behavior (NEVER auto-deletes!)
          if (sub.lockedUntil > 0 && now >= sub.lockedUntil) {
            sub.lockedUntil = 0;
            sub.moduleKey = sub.status === 'working' ? 'slime_hop' : 'slime_idle';
            sub.moduleStartMs = now;
          }
          if (sub.lockedUntil === 0) {
            if (sub.status === 'working') {
              sub.moduleKey = 'slime_hop';
              sub.x += sub.facing * 26 * dt;
              if (sub.x <= subPad) { sub.x = subPad; sub.facing = 1; }
              else if (sub.x >= stageWidth - subPad) { sub.x = stageWidth - subPad; sub.facing = -1; }
              if (now - sub.lastParticleEmitMs > 1350) {
                sub.lastParticleEmitMs = now;
                spawnSubagentParticles(sub, 'star', 1, 18);
              }
            } else if (sub.status === 'thinking') {
              sub.moduleKey = 'slime_idle';
              if (now - sub.lastParticleEmitMs > 1750) {
                sub.lastParticleEmitMs = now;
                spawnSubagentParticles(sub, 'diamond', 1, 16);
              }
            } else if (sub.status === 'done') {
              sub.moduleKey = 'slime_idle';
              if (now >= sub.nextAutoAt) {
                sub.vy = -125;
                sub.nextAutoAt = now + 2600 + Math.random() * 1400;
                spawnSubagentParticles(sub, 'star', 2, 20);
              }
            } else {
              // 'idle' — calm mini breathing & occasional gentle mini-stroll
              if (sub.moduleKey === 'slime_hop') {
                sub.x += sub.facing * 20 * dt;
                if (sub.x <= subPad) { sub.x = subPad; sub.facing = 1; }
                else if (sub.x >= stageWidth - subPad) { sub.x = stageWidth - subPad; sub.facing = -1; }
                if (now >= sub.nextAutoAt) {
                  sub.moduleKey = 'slime_idle';
                  sub.moduleStartMs = now;
                  sub.nextAutoAt = now + 5500 + Math.random() * 5500;
                }
              } else {
                sub.moduleKey = 'slime_idle';
                if (now >= sub.nextAutoAt) {
                  sub.facing = Math.random() < 0.5 ? -1 : 1;
                  sub.moduleKey = 'slime_hop';
                  sub.moduleStartMs = now;
                  sub.nextAutoAt = now + 1800 + Math.random() * 1400;
                }
              }
            }
          }
        }
      }

      // 2. Evaluate 60fps choreography & render subagent canvas + pill
      const subElapsed = Math.max(0, now - sub.moduleStartMs);
      const subTower = sub.stackId ? getTowerById(sub.stackId) : null;
      const effSubStackRole = sub.stackRole || sub.duoStackRole || sub.eatStackRole || null;
      const effSubStackSquish = (sub.stackSquish || 0) + (subTower ? subTower.hoverSquish * 0.25 : 0);
      const sch = evaluateChoreography(sub.moduleKey, subElapsed, {
        vx: sub.vx,
        vy: sub.vy,
        isPreview: false,
        airPhase: sub.airPhase,
        impactStrength: sub.impactStrength,
        pendulumAngle: sub.pendulumAngle,
        throwDir: sub.throwDir,
        facing: sub.facing,
        stackRole: effSubStackRole,
        stackTier: sub.stackId ? sub.stackTier : 0,
        stackHeight: subTower ? subTower.members.length : (effSubStackRole ? 2 : 0),
        stackSquish: effSubStackSquish,
        stackSway: sub.stackId ? (sub.stackSway || 0) : 0,
      });
      if (!sub.stackId && sub.stackSquish > 0.02) {
        sch.scaleX *= 1 + 0.12 * sub.stackSquish;
        sch.scaleY *= 1 - 0.12 * sub.stackSquish;
      }
      if (!sub.duoActive && !sub.stackId && !sub.eatTargeted && sub.airPhase === 'landing' && sch.done) {
        sub.airPhase = 'none';
        sub.vx = 0;
        sub.moduleKey = sub.status === 'working' ? 'slime_hop' : 'slime_idle';
        sub.moduleStartMs = now;
      }
      if (!sub.duoActive && !sub.stackId && !sub.eatTargeted && sub.status === 'thinking' && !sub.dragging && sub.airPhase === 'none' && !sub.merging) {
        sch.offsetY += -5 + Math.sin(now * 0.0024) * 2.5;
      }
      if ((sub.stackId || sub.eatStackRole) && sch.emitParticle) {
        const subEmitCd = sch.emitIntervalMs || 620;
        if (now - sub.lastParticleEmitMs > subEmitCd) {
          sub.lastParticleEmitMs = now;
          spawnSubagentParticles(sub, sch.emitParticle, 1, 18);
        }
      }
      const subSmoothK = Math.min(1, dt * 26);
      const stackVis = getStackMotionVisual(sub, now);
      const eatAlpha = Math.max(0, Math.min(1, sub.eatAlpha ?? 1));
      const eatSx = Number.isFinite(sub.eatScaleX) ? sub.eatScaleX : 1;
      const eatSy = Number.isFinite(sub.eatScaleY) ? sub.eatScaleY : 1;
      const targetSubSx = sch.scaleX * (sub.duoScaleX || 1) * stackVis.sx * eatSx;
      const targetSubSy = sch.scaleY * (sub.duoScaleY || 1) * stackVis.sy * eatSy;
      const targetSubOx = sch.offsetX + (sub.duoOffsetX || 0);
      const targetSubOy = sch.offsetY + (sub.duoOffsetY || 0);
      if (!sub.smoothInit) {
        sub.smoothInit = true;
        sub.smoothScaleX = targetSubSx;
        sub.smoothScaleY = targetSubSy;
        sub.smoothOffX = targetSubOx;
        sub.smoothOffY = targetSubOy;
        sub.smoothRot = sch.rotate;
      } else {
        sub.smoothScaleX += (targetSubSx - sub.smoothScaleX) * subSmoothK;
        sub.smoothScaleY += (targetSubSy - sub.smoothScaleY) * subSmoothK;
        sub.smoothOffX += (targetSubOx - sub.smoothOffX) * subSmoothK;
        sub.smoothOffY += (targetSubOy - sub.smoothOffY) * subSmoothK;
        sub.smoothRot += (sch.rotate - sub.smoothRot) * subSmoothK;
      }

      if (sub.canvas && sub.ctx && atlasReady) {
        if (sub.canvas.width !== Math.round(cw * dpr) || sub.canvas.height !== Math.round(chBox * dpr)) {
          sub.canvas.width = Math.round(cw * dpr);
          sub.canvas.height = Math.round(chBox * dpr);
          sub.canvas.style.width = `${cw}px`;
          sub.canvas.style.height = `${chBox}px`;
        }
        sub.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        sub.ctx.imageSmoothingEnabled = true;
        sub.ctx.imageSmoothingQuality = 'high';
        sub.ctx.clearRect(0, 0, cw, chBox);

        const sMod = MODULE_BY_KEY.get(sub.moduleKey) || MODULE_BY_KEY.get('slime_idle');
        const safeSubIdx = Math.min(sch.frameIdx, sMod.frames.length - 1);
        const [sx, sy] = sMod.frames[safeSubIdx] || [0, 0];
        const flip = computeSpriteFlip(sMod.key, safeSubIdx, sub.facing, {
          isPreview: false,
          airPhase: sub.airPhase,
          throwDir: sub.throwDir,
          chFlipX: sch.flipX,
        });

        // Cross-module (75ms) & intra-module zero-dip frame blending for silky 60fps mini-slimes
        if (!sub.lastRenderModKey) {
          sub.lastRenderModKey = sMod.key;
          sub.lastRenderFrameIdx = safeSubIdx;
          sub.prevRenderModKey = sMod.key;
          sub.prevRenderFrameIdx = safeSubIdx;
          sub.prevRenderFlip = flip;
          sub.fadeStartMs = -1;
          sub.fadeDurMs = 0;
        } else if (sMod.key !== sub.lastRenderModKey) {
          if (MODULE_BY_KEY.has(sub.lastRenderModKey)) {
            sub.prevRenderModKey = sub.lastRenderModKey;
            sub.prevRenderFrameIdx = sub.lastRenderFrameIdx;
            sub.prevRenderFlip = Boolean(sub.lastRenderFlip);
            sub.fadeStartMs = now;
            sub.fadeDurMs = CROSS_MODULE_BLEND_MS;
          } else {
            sub.prevRenderModKey = sMod.key;
            sub.prevRenderFrameIdx = safeSubIdx;
            sub.prevRenderFlip = flip;
            sub.fadeStartMs = -1;
            sub.fadeDurMs = 0;
          }
          sub.lastRenderModKey = sMod.key;
          sub.lastRenderFrameIdx = safeSubIdx;
        } else if (safeSubIdx !== sub.lastRenderFrameIdx) {
          if (sch.crossfadeMs > 0) {
            sub.prevRenderModKey = sMod.key;
            sub.prevRenderFrameIdx = sub.lastRenderFrameIdx;
            sub.prevRenderFlip = Boolean(sub.lastRenderFlip);
            sub.fadeStartMs = now;
            sub.fadeDurMs = sch.crossfadeMs;
          } else {
            sub.prevRenderModKey = sMod.key;
            sub.prevRenderFrameIdx = safeSubIdx;
            sub.prevRenderFlip = flip;
            sub.fadeStartMs = -1;
            sub.fadeDurMs = 0;
          }
          sub.lastRenderFrameIdx = safeSubIdx;
        }
        sub.lastRenderFlip = flip;

        let subFadeAlpha = 1;
        if (
          sub.fadeDurMs > 0 &&
          sub.fadeStartMs >= 0 &&
          (sub.prevRenderModKey !== sMod.key || sub.prevRenderFrameIdx !== safeSubIdx)
        ) {
          const subFadeElapsed = now - sub.fadeStartMs;
          if (subFadeElapsed >= 0 && subFadeElapsed < sub.fadeDurMs) {
            subFadeAlpha = smoothstep01(subFadeElapsed / sub.fadeDurMs);
          } else {
            sub.fadeStartMs = -1;
            sub.fadeDurMs = 0;
            sub.prevRenderModKey = sMod.key;
            sub.prevRenderFrameIdx = safeSubIdx;
            sub.prevRenderFlip = flip;
          }
        }
        sub.crossFadeActive = subFadeAlpha < 1;

        const drawSrc = getThemedAtlas(sub.theme) || atlasImg;
        const pxPivot = padBox + size / 2;
        const pyPivot = padBox + size * sch.pivotY;

        sub.ctx.save();
        sub.ctx.translate(pxPivot + sub.smoothOffX, pyPivot + sub.smoothOffY);
        sub.ctx.rotate(sub.smoothRot);
        sub.ctx.scale((flip ? -1 : 1) * sub.smoothScaleX, sub.smoothScaleY);
        if (subFadeAlpha < 1) {
          const prevSubMod = MODULE_BY_KEY.get(sub.prevRenderModKey) || sMod;
          const [psx, psy] = prevSubMod.frames[Math.min(sub.prevRenderFrameIdx, prevSubMod.frames.length - 1)] || [sx, sy];
          const prevFlipDiff = Boolean(sub.prevRenderFlip) !== Boolean(flip);
          sub.ctx.globalAlpha = eatAlpha * Math.min(1, 2 * (1 - subFadeAlpha));
          if (prevFlipDiff) {
            sub.ctx.save();
            sub.ctx.scale(-1, 1);
            sub.ctx.drawImage(drawSrc, psx, psy, CELL, CELL, -size / 2, -size * sch.pivotY, size, size);
            sub.ctx.restore();
          } else {
            sub.ctx.drawImage(drawSrc, psx, psy, CELL, CELL, -size / 2, -size * sch.pivotY, size, size);
          }
          sub.ctx.globalAlpha = eatAlpha * Math.min(1, 2 * subFadeAlpha);
          sub.ctx.drawImage(drawSrc, sx, sy, CELL, CELL, -size / 2, -size * sch.pivotY, size, size);
        } else {
          sub.ctx.globalAlpha = eatAlpha;
          sub.ctx.drawImage(drawSrc, sx, sy, CELL, CELL, -size / 2, -size * sch.pivotY, size, size);
        }
        sub.ctx.globalAlpha = 1;
        sub.ctx.restore();

        const renderX = sub.x + stackVis.ox;
        const renderY = sub.y + stackVis.oy;
        for (let pi = sub.particles.length - 1; pi >= 0; pi--) {
          const p = sub.particles[pi];
          if (p.gravity) p.vy += p.gravity * dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.life -= dt * 1.2;
          if (p.life <= 0) { sub.particles.splice(pi, 1); continue; }
          const lx = p.x - renderX + cw / 2;
          const ly = p.y - (STAGE_HEIGHT + renderY) + chBox - padBox;
          drawPixelParticle(sub.ctx, p, lx, ly);
        }

        const tx = renderX - cw / 2;
        const ty = STAGE_HEIGHT + renderY - chBox + padBox;
        sub.canvas.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0)`;
        syncSubagentHitbox(sub, renderX, renderY);

        if (sub.badgeEl) {
          const isBuriedInStack = Boolean(
            sub.stackId &&
            subTower &&
            sub.stackTier < subTower.members.length - 1
          );
          if ((isBuriedInStack && !sub.hovered && !sub.dragging) || sub.eatStackRole === 'crushed' || eatAlpha < 0.99) {
            if (sub.badgeEl.style.display !== 'none') {
              sub.badgeEl.style.display = 'none';
            }
          } else {
            const wantDisp = sub.visible ? 'inline-flex' : 'none';
            if (sub.badgeEl.style.display !== wantDisp) {
              sub.badgeEl.style.display = wantDisp;
            }
            const topZ = subTower ? String(6 + subTower.members.length) : '4';
            sub.badgeEl.style.zIndex = sub.hovered || sub.dragging ? '121' : topZ;
            const pillX = renderX + (sub.duoOffsetX || 0);
            const pillY = Math.max(
              minStageLocalY,
              STAGE_HEIGHT + renderY - size - 14 + sch.offsetY + (sub.duoOffsetY || 0)
            );
            sub.badgeEl.style.transform = `translate3d(${pillX.toFixed(2)}px, ${pillY.toFixed(2)}px, 0) translateX(-50%)`;
          }
        }
      }
    }
  }

  const CROWN_PRISM_STOPS = [
    [255, 254, 242], // #fffef2 diamond white-gold
    [126, 249, 255], // #7ef9ff luminous cyan
    [240, 171, 252], // #f0abfc pastel prism orchid
    [255, 216, 89],  // #ffd859 royal gold
  ];

  function evalPrismGemColor(now, theme) {
    const themePhase =
      theme === 'hydrogen' ? 0.25 : theme === 'carbon' ? 0.50 : theme === 'neon' ? 0.08 : 0.72;
    const u = ((now / 1000) * 0.45 + themePhase) % 1;
    const scaled = u * CROWN_PRISM_STOPS.length;
    const i0 = Math.floor(scaled) % CROWN_PRISM_STOPS.length;
    const i1 = (i0 + 1) % CROWN_PRISM_STOPS.length;
    const f = scaled - Math.floor(scaled);
    const c0 = CROWN_PRISM_STOPS[i0];
    const c1 = CROWN_PRISM_STOPS[i1];
    const r = Math.round(c0[0] + (c1[0] - c0[0]) * f);
    const g = Math.round(c0[1] + (c1[1] - c0[1]) * f);
    const b = Math.round(c0[2] + (c1[2] - c0[2]) * f);
    return `rgb(${r}, ${g}, ${b})`;
  }

  function drawBigSlimeCrown(
    ctx,
    size,
    pivotY,
    modKey,
    frameIdx,
    prevFrameIdx = frameIdx,
    fadeAlpha = 1,
    now = performance.now(),
    maxTierAlpha = 0,
    theme = cfg.slimeTheme,
    prevModKey = modKey
  ) {
    // WORN golden 4-pointed star mini-crown seated FLUSH ON Big Slime's forehead contour between the ears
    // (0px floating air gap, ZERO bob, drawn inside the main sprite transform block, pure fillRect only!)
    // Upgrades seamlessly into the Prism Star-Crown when maxTierAlpha > 0.05!
    const curAnchor = getBigSlimeCrownAnchor(modKey, frameIdx);
    if (!curAnchor) return;
    const prevAnchor = fadeAlpha < 1 ? getBigSlimeCrownAnchor(prevModKey || modKey, prevFrameIdx) || curAnchor : curAnchor;
    const xOffRatio = prevAnchor.xOffRatio + (curAnchor.xOffRatio - prevAnchor.xOffRatio) * fadeAlpha;
    const fhYRatio = prevAnchor.foreheadYRatio + (curAnchor.foreheadYRatio - prevAnchor.foreheadYRatio) * fadeAlpha;

    const p = Math.max(1.5, Math.round(size / 54));
    const cx = Math.round(size * xOffRatio);
    // Seat crown base rim 1px INTO the top forehead outline so there is ZERO air gap!
    const baseY = Math.round(-size * pivotY + size * fhYRatio + Math.max(1, Math.round(p * 0.5)));
    const savedAlpha = ctx.globalAlpha;
    const mt = Math.max(0, Math.min(1, maxTierAlpha));

    // Warm amber seated crown base band (flush on forehead contour)
    ctx.fillStyle = '#c97a10';
    ctx.fillRect(Math.round(cx - 4.5 * p), Math.round(baseY - p), Math.round(9 * p), Math.round(p));
    ctx.fillRect(Math.round(cx - 1.5 * p), Math.round(baseY - 5 * p), Math.round(3 * p), Math.round(p));
    // Bright sunny gold crown body + 3-prong royal silhouette
    ctx.fillStyle = '#ffd859';
    ctx.fillRect(Math.round(cx - 4.5 * p), Math.round(baseY - 2.5 * p), Math.round(9 * p), Math.round(1.5 * p));
    ctx.fillRect(Math.round(cx - 4.5 * p), Math.round(baseY - 4 * p), Math.round(1.5 * p), Math.round(1.5 * p));
    ctx.fillRect(Math.round(cx + 3 * p), Math.round(baseY - 4 * p), Math.round(1.5 * p), Math.round(1.5 * p));
    ctx.fillRect(Math.round(cx - 2 * p), Math.round(baseY - 4 * p), Math.round(4 * p), Math.round(2 * p));
    ctx.fillRect(Math.round(cx - p), Math.round(baseY - 5.5 * p), Math.round(2 * p), Math.round(3.5 * p));

    if (mt <= 0.05) {
      // Standard sunny-gold center star crest + tiny pink ruby accent gem
      ctx.fillStyle = '#fff8d4';
      ctx.fillRect(Math.round(cx - 0.5 * p), Math.round(baseY - 5 * p), Math.round(p), Math.round(2.5 * p));
      ctx.fillRect(Math.round(cx - 1.5 * p), Math.round(baseY - 3.5 * p), Math.round(3 * p), Math.round(p));
      ctx.fillStyle = '#ff6fa3';
      ctx.fillRect(Math.round(cx - 0.5 * p), Math.round(baseY - 2 * p), Math.round(p), Math.round(p));
      return;
    }

    // Highest-Tier Prism Star-Crown Upgrade (pure fillRect, zero geometric circle calls!)
    // 1. Platinum-gold royal specular highlight along upper prongs
    ctx.globalAlpha = savedAlpha * mt;
    ctx.fillStyle = '#ffe47a';
    ctx.fillRect(Math.round(cx - 4.5 * p), Math.round(baseY - 4.2 * p), Math.round(1.5 * p), Math.round(p));
    ctx.fillRect(Math.round(cx + 3 * p), Math.round(baseY - 4.2 * p), Math.round(1.5 * p), Math.round(p));
    ctx.fillRect(Math.round(cx - 2 * p), Math.round(baseY - 4.3 * p), Math.round(4 * p), Math.round(p));
    ctx.fillStyle = '#fff9db';
    ctx.fillRect(Math.round(cx - 4.5 * p), Math.round(baseY - 4.5 * p), Math.round(p), Math.round(0.75 * p));
    ctx.fillRect(Math.round(cx + 3.5 * p), Math.round(baseY - 4.5 * p), Math.round(p), Math.round(0.75 * p));
    // 2. Slightly elevated (+1p) luminous central star-crest tip
    ctx.fillRect(Math.round(cx - 0.5 * p), Math.round(baseY - 6.5 * p), Math.round(p), Math.round(3.5 * p));
    ctx.fillRect(Math.round(cx - 1.5 * p), Math.round(baseY - 4.5 * p), Math.round(3 * p), Math.round(p));

    // 3. Shimmering Prism Star-Diamond Center Gem smoothly cycling luminous pastel hues
    ctx.fillStyle = evalPrismGemColor(now, theme);
    ctx.fillRect(Math.round(cx - 1 * p), Math.round(baseY - 2.5 * p), Math.round(2 * p), Math.round(p));
    ctx.fillRect(Math.round(cx - 0.5 * p), Math.round(baseY - 3 * p), Math.round(p), Math.round(2 * p));
    ctx.fillStyle = '#fffef2';
    ctx.fillRect(Math.round(cx - 0.5 * p), Math.round(baseY - 2.25 * p), Math.round(p), Math.round(0.75 * p));

    // 4. Subtle periodic 4-point pixel sparkle glint at the crown peak (~0.35s every ~2.4s, never noisy!)
    const glintCycle = ((now / 1000) % 2.4);
    if (glintCycle < 0.35) {
      const gWave = Math.sin((glintCycle / 0.35) * Math.PI);
      const gArm = Math.max(1.5, Math.round(p * (1.1 + 1.2 * gWave)));
      const gThick = Math.max(1, Math.round(p * 0.7));
      const tipX = cx;
      const tipY = Math.round(baseY - 6.5 * p);
      ctx.globalAlpha = savedAlpha * mt * gWave * 0.96;
      ctx.fillStyle = '#fffef2';
      ctx.fillRect(Math.round(tipX - gThick / 2), Math.round(tipY - gArm), Math.round(gThick), Math.round(gArm * 2));
      ctx.fillRect(Math.round(tipX - gArm), Math.round(tipY - gThick / 2), Math.round(gArm * 2), Math.round(gThick));
    }

    ctx.globalAlpha = savedAlpha;
  }

  function splitBabySlime(opts = {}) {
    if (!resolveModule('big_slime_split')) return false;
    closeMenu();
    cancelDuoInteraction();
    cancelEatRecall();
    if (state.stackId) {
      detachFromStack('main', { now: performance.now(), forDrag: false, skipPhysics: true });
    }
    resetFlightPhysics();
    const wasBig = state.form === 'big_slime';
    state.form = 'big_slime';
    syncContrastFilter();
    syncStagePosition();
    if (!wasBig) {
      spawnParticles('star', state.x, STAGE_HEIGHT + state.y - 10, 6, 36);
    }
    if (state.facing > 0 && stageWidth - state.x < 105 && state.x > 105) {
      state.facing = -1;
    } else if (state.facing < 0 && state.x < 105 && stageWidth - state.x > 105) {
      state.facing = 1;
    }
    state.lastActivityAt = Date.now();
    const baseMs = Number.isFinite(opts?.startMs) ? opts.startMs : performance.now();
    const spawned = spawnSubagent({ ...(opts || {}), startMs: baseMs, fromBigSlimeSplit: true });
    if (!spawned) return false;
    play('big_slime_split', {
      manual: false,
      splitStage: 'split',
      startMs: baseMs,
      onEnd: (endTs) => {
        state.form = 'big_slime';
        play('slime_idle', { startMs: endTs });
        state.landSquish = 0.36;
        for (const s of state.subagents) {
          if (!s.visible) revealSubagentWithPop(s, endTs);
        }
      },
    });
    return spawned;
  }

  function syncHostState(snapshot = {}) {
    if (!snapshot || typeof snapshot !== 'object') return getState();
    const now = Math.max(performance.now(), state.lastStepNow || 0);

    // 1. Sync host model & tier (automatic slime color + max-tier Saturn star-ring)
    if (
      snapshot.modelName != null ||
      snapshot.tier != null ||
      typeof snapshot.isMaxTier === 'boolean'
    ) {
      syncHostModel({
        modelName: snapshot.modelName || '',
        tier: snapshot.tier || '',
        isMaxTier: typeof snapshot.isMaxTier === 'boolean' ? snapshot.isMaxTier : null,
      });
    }

    // 2. Sync active-task subagent lifecycle (NEVER touches manual non-hostManaged subagents!)
    const hasConvField = Object.prototype.hasOwnProperty.call(snapshot, 'conversationId');
    const incomingConvId = hasConvField
      ? (snapshot.conversationId == null ? '' : String(snapshot.conversationId).trim())
      : null;

    if (Array.isArray(snapshot.subagents)) {
      const incomingMap = new Map();
      for (const raw of snapshot.subagents) {
        if (!raw || !raw.id) continue;
        const sid = String(raw.id);
        const label = String(raw.label || sid.slice(0, 10)).trim() || sid;
        const theme = raw.theme
          ? normalizeSlimeTheme(raw.theme)
          : raw.model
            ? normalizeSlimeTheme(resolveModelTheme(raw.model))
            : cfg.slimeTheme;
        incomingMap.set(sid, {
          id: sid,
          label,
          theme,
          active: Boolean(raw.active),
        });
      }

      const conversationSwitched = Boolean(
        state.hostSubagentHydrated &&
        hasConvField &&
        incomingConvId !== state.hostConversationId
      );

      if (!state.hostSubagentHydrated || conversationSwitched) {
        // Initial mount hydration OR switching conversations / New Conversation:
        // SILENT RE-HYDRATION (ZERO false split or false eat animations!)
        state.hostSubagentHydrated = true;
        if (hasConvField) {
          state.hostConversationId = incomingConvId;
        }
        if (conversationSwitched) {
          if (state.eatRecall) {
            cancelEatRecall();
          }
          if (state.duo) {
            cancelDuoInteraction();
          }
          for (let i = state.subagents.length - 1; i >= 0; i--) {
            const oldSub = state.subagents[i];
            if (!oldSub.hostManaged) continue;
            const keepRec = incomingMap.get(oldSub.id);
            if (!keepRec || !keepRec.active) {
              removeSubagentEntity(oldSub);
            }
          }
          state.hostTrackedSubagents.clear();
        }
        for (const [sid, rec] of incomingMap.entries()) {
          state.hostTrackedSubagents.set(sid, { ...rec });
          if (rec.active) {
            const existing = state.subagents.find((s) => s.id === sid);
            if (existing) {
              existing.hostManaged = true;
              updateSubagent(sid, { label: rec.label, theme: rec.theme, status: 'working' });
            } else {
              spawnSubagent({
                id: sid,
                label: rec.label,
                theme: rec.theme,
                status: 'working',
                hostManaged: true,
                fromBigSlimeSplit: false,
                startMs: now,
              });
            }
          }
        }
      } else {
        const newlyActive = [];
        const newlyInactive = [];

        for (const [sid, rec] of incomingMap.entries()) {
          const prev = state.hostTrackedSubagents.get(sid);
          const wasActive = Boolean(prev && prev.active);
          state.hostTrackedSubagents.set(sid, { ...rec });

          if (rec.active && !wasActive) {
            newlyActive.push(rec);
          } else if (!rec.active && wasActive) {
            newlyInactive.push(sid);
          } else if (rec.active && wasActive) {
            const existing = state.subagents.find((s) => s.id === sid);
            if (existing && !existing.merging && !existing.eatTargeted) {
              if (existing.label !== rec.label || existing.theme !== rec.theme) {
                updateSubagent(sid, { label: rec.label, theme: rec.theme });
              }
            }
          }
        }

        for (const [sid, prev] of state.hostTrackedSubagents.entries()) {
          if (!incomingMap.has(sid) && prev.active) {
            state.hostTrackedSubagents.set(sid, { ...prev, active: false });
            newlyInactive.push(sid);
          }
        }

        if (newlyActive.length > 0) {
          for (let i = 0; i < newlyActive.length; i++) {
            const rec = newlyActive[i];
            const existing = state.subagents.find((s) => s.id === rec.id);
            if (existing && (existing.merging || existing.eatTargeted)) {
              if (state.eatRecall) {
                const qIdx = state.eatRecall.queue.indexOf(rec.id);
                if (qIdx >= 0) state.eatRecall.queue.splice(qIdx, 1);
                if (state.eatRecall.currentId === rec.id) {
                  removeSubagentEntity(existing);
                  if (state.eatRecall.queue.length > 0) {
                    beginNextEatTarget(state.eatRecall, now);
                  } else {
                    cancelEatRecall();
                  }
                } else {
                  removeSubagentEntity(existing);
                }
              } else {
                removeSubagentEntity(existing);
              }
            }
            if (i === 0 && !state.dragging && !state.duo && !state.eatRecall && !isMainAirborne()) {
              splitBabySlime({
                id: rec.id,
                label: rec.label,
                theme: rec.theme,
                status: 'working',
                hostManaged: true,
                startMs: now,
              });
            } else {
              spawnSubagent({
                id: rec.id,
                label: rec.label,
                theme: rec.theme,
                status: 'working',
                hostManaged: true,
                fromBigSlimeSplit: false,
                startMs: now,
              });
            }
          }
        }

        if (newlyInactive.length > 0) {
          const toEat = [];
          for (const sid of newlyInactive) {
            const sub = state.subagents.find((s) => s.id === sid && s.hostManaged);
            if (sub && !sub.merging && !sub.eatTargeted) {
              toEat.push(sid);
            }
          }
          if (toEat.length > 0) {
            enqueueEatRecall(toEat, now);
          }
        }
      }
    }

    return getState();
  }

  function playRandomEgg({ durationMs = 5500, manual = false, startMs = null } = {}) {
    if (!EGGS.length) return null;
    let pool = EGGS.filter((e) => e.id !== lastRandomEggId);
    if (!pool.length) pool = EGGS;
    const picked = pool[Math.floor(Math.random() * pool.length)];
    lastRandomEggId = picked.id;
    play(picked.id, { durationMs, manual, startMs });
    return { id: picked.id, key: picked.key, name: picked.name, category: picked.category, anim: picked.anim };
  }

  function play(
    idOrKey,
    {
      durationMs = 0,
      reverse = false,
      manual = false,
      onEnd = null,
      airPhase = 'none',
      impactStrength = 0.8,
      throwDir = null,
      startMs = null,
      splitStage = null,
    } = {}
  ) {
    const egg = resolveEgg(idOrKey);
    if (egg) {
      if (manual) cancelDuoInteraction();
      cancelEatRecall();
      if (state.stackId) {
        detachFromStack('main', { now: Number.isFinite(startMs) ? startMs : performance.now(), forDrag: false, skipPhysics: true });
      }
      if (airPhase === 'none' && (manual || !state.dragging)) {
        resetFlightPhysics();
      }
      const baseMs = Number.isFinite(startMs) ? startMs : performance.now();
      state.moduleKey = egg.key;
      state.moduleStartMs = baseMs;
      state.reverse = false;
      state.frameIdx = 0;
      state.manualLock = Boolean(manual);
      state.lockedUntil = durationMs > 0 ? baseMs + durationMs : 0;
      state.afterOnce = onEnd;
      state.airPhase = 'none';
      state.splitStage = 'preview';
      if (!isSlimeForm(state.form)) {
        state.form = 'slime';
      }
      syncContrastFilter();
      spawnParticles('star', state.x, STAGE_HEIGHT + state.y - 12, 5, 28);
      return true;
    }

    const mod = resolveModule(idOrKey);
    if (!mod || mod.id === 'PROPS') return false;
    if (!cfg.enableCatgirl && (mod.form === 'catgirl' || mod.key === 'star_transform')) {
      return false;
    }
    if (manual) cancelDuoInteraction();
    if (manual || mod.form === 'catgirl' || mod.key === 'star_transform' || mod.key === 'big_slime_split') {
      cancelEatRecall();
    }
    if (state.stackId && mod.key !== 'slime_stack') {
      detachFromStack('main', { now: Number.isFinite(startMs) ? startMs : performance.now(), forDrag: false, skipPhysics: true });
    }
    if (mod.key === 'big_slime_split' && splitStage === null) {
      return Boolean(splitBabySlime({ startMs }));
    }
    if (airPhase === 'none' && (manual || !state.dragging)) {
      resetFlightPhysics();
    }
    const baseMs = Number.isFinite(startMs) ? startMs : performance.now();
    state.moduleKey = mod.key;
    state.moduleStartMs = baseMs;
    state.reverse = Boolean(reverse);
    state.frameIdx = state.reverse ? mod.frames.length - 1 : 0;
    state.manualLock = Boolean(manual);
    state.lockedUntil = durationMs > 0 ? baseMs + durationMs : 0;
    state.afterOnce = onEnd;
    state.airPhase = airPhase;
    state.impactStrength = impactStrength;
    state.splitStage = splitStage || 'preview';
    if (throwDir === 'up' || throwDir === 'left' || throwDir === 'right') {
      state.throwDir = throwDir;
    } else if (airPhase === 'none') {
      state.throwDir = 'up';
    }
    if (mod.form === 'big_slime') {
      state.form = 'big_slime';
      syncContrastFilter();
    } else if (mod.form === 'catgirl') {
      state.form = 'catgirl';
      syncContrastFilter();
    } else if (mod.form === 'slime') {
      // Keep big_slime intact when playing shared F3 slime actions (M01-M07)
      if (state.form !== 'big_slime') {
        state.form = 'slime';
      }
      syncContrastFilter();
    }
    if (mod.key === 'slime_pet' || mod.key === 'd1_cheer') {
      spawnParticles(mod.key === 'slime_pet' ? 'heart' : 'star', state.x, STAGE_HEIGHT + state.y, 9);
    } else if (mod.key === 'star_transform') {
      spawnParticles('star', state.x, STAGE_HEIGHT + state.y - 10, 14);
    }
    return true;
  }

  function throwPet(dir = 'up') {
    const normalized = dir === 'left' || dir === 'right' ? dir : 'up';
    closeMenu();
    cancelDuoInteraction();
    cancelEatRecall();
    const throwNow = Math.max(performance.now(), state.lastStepNow || 0);
    if (state.stackId) {
      detachFromStack('main', { now: throwNow, forDrag: false, skipPhysics: true });
    }
    if (state.stackIgnoreId) {
      state.stackIgnoreUntilMs = Math.max(state.stackIgnoreUntilMs || 0, throwNow + 220);
    }
    const combo = registerThrowLaunch(throwNow);
    state.dragging = false;
    state.dragAnimActive = false;
    state.movedDuringDrag = false;
    state.lockedUntil = 0;
    state.manualLock = false;
    state.afterOnce = null;
    state.bounceCount = 0;
    state.landSquish = 0;
    state.pendulumAngle = 0;
    state.pendulumVel = 0;
    state.wrapPhase = 'none';
    state.wrapAlpha = 1;
    state.wrapTimerMs = 0;
    state.lastActivityAt = Date.now();

    const pad = getStagePad(state.form);
    if (normalized === 'left' && state.x <= pad + 18) {
      state.x = Math.min(stageWidth - pad, Math.max(pad + 18, Math.round(stageWidth * 0.65)));
    } else if (normalized === 'right' && state.x >= stageWidth - pad - 18) {
      state.x = Math.max(pad, Math.min(stageWidth - pad - 18, Math.round(stageWidth * 0.35)));
    }

    state.y = -12;
    if (normalized === 'left') {
      state.vx = -360;
      state.vy = -220;
      state.facing = -1;
    } else if (normalized === 'right') {
      state.vx = 360;
      state.vy = -220;
      state.facing = 1;
    } else {
      state.vx = 0;
      state.vy = -430;
    }
    state.throwDir = normalized;

    const isCatgirl = state.form === 'catgirl';
    play(isCatgirl ? 'd1_fall_land' : 'slime_bounce', {
      manual: false,
      airPhase: 'flying',
      throwDir: normalized,
    });
    spawnComboBurst(combo, state.x, STAGE_HEIGHT + state.y);
    return true;
  }

  function setForm(targetForm) {
    const nextForm =
      targetForm === 'slime' || targetForm === 'big_slime' || targetForm === 'catgirl'
        ? targetForm
        : null;
    if (!nextForm) return false;
    if (nextForm === 'catgirl' && !cfg.enableCatgirl) return false;
    closeMenu();
    if (nextForm !== 'big_slime') {
      cancelDuoInteraction();
      cancelEatRecall();
    }
    state.lastActivityAt = Date.now();
    if (nextForm === state.form && state.moduleKey !== 'star_transform') {
      syncContrastFilter();
      return true;
    }
    // Switching slime <-> big_slime plays a springy elastic jelly grow/shrink puff with sparkles (independent subagents & towers persist!)
    if (isSlimeForm(state.form) && isSlimeForm(nextForm)) {
      state.form = nextForm;
      if (state.stackId) {
        const now = performance.now();
        const tw = getTowerById(state.stackId);
        if (tw) {
          recomputeTowerRoles(tw, now);
          layoutTower(tw, 0, now, true);
          triggerTowerSquish(tw, 0.55, now, state.stackTier);
        }
        syncContrastFilter();
        syncStagePosition();
        spawnParticles('star', state.x, STAGE_HEIGHT + state.y - 10, 10, 42);
        return true;
      }
      resetFlightPhysics();
      state.landSquish = nextForm === 'big_slime' ? 0.65 : 0.45;
      syncContrastFilter();
      syncStagePosition();
      spawnParticles('star', state.x, STAGE_HEIGHT + state.y - 10, 10, 42);
      play('slime_idle');
      return true;
    }
    triggerTransform(nextForm);
    return true;
  }

  function triggerTransform(targetForm = null) {
    const validTarget =
      targetForm === 'slime' || targetForm === 'big_slime' || targetForm === 'catgirl'
        ? targetForm
        : null;
    const nextForm = validTarget || (state.form === 'catgirl' ? 'big_slime' : 'catgirl');
    if (nextForm === 'catgirl' && !cfg.enableCatgirl) return false;
    if (nextForm === state.form && state.moduleKey !== 'star_transform') return false;
    if (isSlimeForm(state.form) && isSlimeForm(nextForm)) {
      return setForm(nextForm);
    }
    cancelDuoInteraction();
    cancelEatRecall();
    if (state.stackId) {
      detachFromStack('main', { now: performance.now(), forDrag: false, skipPhysics: true });
    }
    resetFlightPhysics();
    state.transformFromSize = getFormDisplaySize(state.form);
    state.transformToSize = getFormDisplaySize(nextForm);
    const toCatgirl = nextForm === 'catgirl';
    play('star_transform', {
      reverse: !toCatgirl,
      manual: false,
      onEnd: (endTs) => {
        state.form = nextForm;
        syncContrastFilter();
        syncStagePosition();
        play(getIdleKeyForForm(nextForm), { startMs: endTs });
      },
    });
    return true;
  }

  function resolveHabitatPropIndex() {
    const h = new Date().getHours();
    if (h >= 6 && h < 14) return 0;
    if (h >= 14 && h < 19) return 3;
    if (h >= 19 && h < 23) return 2;
    return 1;
  }

  function drawProp() {
    if (!propCanvas || !propCtx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const size = Math.round(cfg.displaySize * 0.56);
    propCanvas.width = Math.round(size * dpr);
    propCanvas.height = Math.round(size * dpr);
    propCanvas.style.width = `${size}px`;
    propCanvas.style.height = `${size}px`;
    propCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    propCtx.imageSmoothingEnabled = true;
    propCtx.imageSmoothingQuality = 'high';
    propCtx.clearRect(0, 0, size, size);
    if (!cfg.showHabitatProp || !atlasReady || !PROPS_MODULE) return;
    const idx = resolveHabitatPropIndex();
    const [sx, sy] = PROPS_MODULE.frames[idx] || PROPS_MODULE.frames[0];
    propCtx.drawImage(atlasImg, sx, sy, CELL, CELL, 0, 0, size, size);
  }

  function isVisualCard(el) {
    if (!el) return false;
    try {
      const cs =
        typeof window !== 'undefined' && typeof window.getComputedStyle === 'function'
          ? window.getComputedStyle(el)
          : null;
      const st = el.style || {};
      const br = parseFloat(cs?.borderRadius || st.borderRadius || '0');
      if (Number.isFinite(br) && br >= 6) return true;
      const bw = parseFloat(cs?.borderTopWidth || cs?.borderWidth || st.borderWidth || '0');
      const bs = String(cs?.borderTopStyle || cs?.borderStyle || st.borderStyle || '');
      if (
        (Number.isFinite(bw) && bw >= 1 && bs !== 'none' && bs !== 'hidden') ||
        (typeof st.border === 'string' && st.border.trim() !== '' && st.border.trim() !== 'none')
      ) {
        return true;
      }
      const bg = String(cs?.backgroundColor || st.backgroundColor || '').trim();
      if (bg && bg !== 'transparent' && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'rgba(0,0,0,0)') {
        return true;
      }
    } catch {}
    return false;
  }

  function findComposerAnchor() {
    const selectorGroups = [
      { sel: '[data-testid="agent-input-box"]', explicit: true },
      {
        sel: '[contenteditable="true"][aria-label*="Message" i], [contenteditable="true"][aria-label*="Ask" i], [contenteditable="true"][aria-label*="Prompt" i], [contenteditable="true"][aria-label*="Chat" i], [contenteditable="true"][aria-label*="Input" i]',
        explicit: false,
      },
      { sel: '[role="combobox"][contenteditable="true"], [role="textbox"][contenteditable="true"]', explicit: false },
      { sel: 'form textarea, textarea[placeholder], textarea', explicit: false },
      { sel: '[contenteditable="true"]', explicit: false },
    ];
    const vh = window.innerHeight || 900;
    const vw = window.innerWidth || 1440;
    for (const group of selectorGroups) {
      let rawNodes = [];
      try {
        if (typeof document.querySelectorAll === 'function') {
          rawNodes = Array.from(document.querySelectorAll(group.sel) || []);
        } else if (typeof document.querySelector === 'function') {
          const one = document.querySelector(group.sel);
          if (one) rawNodes = [one];
        }
      } catch {
        rawNodes = [];
      }
      const candidates = [];
      for (const el of rawNodes) {
        if (!el || typeof el.getBoundingClientRect !== 'function') continue;
        try {
          if (typeof el.closest === 'function' && el.closest('[aria-hidden="true"], [inert]')) {
            continue;
          }
          const cs =
            typeof window !== 'undefined' && typeof window.getComputedStyle === 'function'
              ? window.getComputedStyle(el)
              : null;
          if (cs && (cs.display === 'none' || cs.visibility === 'hidden' || String(cs.opacity) === '0')) {
            continue;
          }
        } catch {}
        const rect = el.getBoundingClientRect();
        if (!rect || !Number.isFinite(rect.width) || !Number.isFinite(rect.height)) continue;
        if (rect.width < 200 || rect.height < 20) continue;
        const bottom = Number.isFinite(rect.bottom) ? rect.bottom : rect.top + rect.height;
        const right = Number.isFinite(rect.right) ? rect.right : rect.left + rect.width;
        if (rect.top >= vh || bottom <= 0) continue;
        // v2.1: Reject horizontally off-screen slide drawers / hidden tabs so leftmost sort NEVER banishes the pet off-screen!
        const visHorizontal = Math.min(vw, right) - Math.max(0, rect.left);
        if (right <= 24 || rect.left >= vw - 24 || visHorizontal < Math.min(120, rect.width * 0.5)) continue;
        // Skip top navigation/search bars while keeping centered New Conversation composers anywhere in [72 .. vh].
        if (!group.explicit && vh > 400 && rect.top < 72) continue;
        candidates.push({ el, rect, bottom });
      }
      if (!candidates.length) continue;

      // Keep a single centered New Conversation composer even when above 45% vh; only prefer lower-band when multiple exist.
      const bottomBand = candidates.length > 1 ? candidates.filter((c) => c.bottom > vh * 0.45) : [];
      const pool = bottomBand.length > 0 ? bottomBand : candidates;
      // Deterministically pick the primary main-chat composer (leftmost rect.left) so dual-pane subagent inputs never hijack the pet!
      pool.sort((a, b) => a.rect.left - b.rect.left);
      const chosen = pool[0];
      const rect = chosen.rect;
      let cur = chosen.el;
      let bestCard = null;
      let bestTight = chosen.el;
      for (let i = 0; i < 6 && cur.parentElement; i++) {
        const parent = cur.parentElement;
        if (parent === document.body || parent === document.documentElement) break;
        if (typeof parent.getBoundingClientRect !== 'function') break;
        const pr = parent.getBoundingClientRect();
        if (
          pr &&
          Number.isFinite(pr.width) &&
          Number.isFinite(pr.height) &&
          pr.width >= rect.width - 2 &&
          pr.width <= rect.width + 180 &&
          pr.height <= rect.height + 180 &&
          pr.width < vw * 0.9
        ) {
          const cardStyled = isVisualCard(parent);
          const extraAbove = rect.top - pr.top;
          // NEVER climb into a transparent/borderless wrapper that adds > 44px above the input (e.g. welcome heading wrapper!)
          if (!cardStyled && extraAbove > 44) {
            break;
          }
          cur = parent;
          if (cardStyled) {
            bestCard = parent;
          } else if (extraAbove <= 24) {
            bestTight = parent;
          }
        } else {
          break;
        }
      }
      return bestCard || bestTight;
    }
    return null;
  }

  function isElementConnected(el) {
    if (!el) return false;
    if (typeof el.isConnected === 'boolean') return el.isConnected;
    let cur = el;
    let hops = 0;
    while (cur && hops < 64) {
      if (cur === document.body || cur === document.documentElement) return true;
      cur = cur.parentNode || cur.parentElement;
      hops += 1;
    }
    return false;
  }

  function ensureStageAttached() {
    if (!mounted || !stageEl || !document.body) return false;
    let healed = false;
    if (!isElementConnected(stageEl)) {
      document.body.appendChild(stageEl);
      lastStageBox = { left: NaN, top: NaN, width: NaN };
      healed = true;
    }
    if (propCanvas && propCanvas.parentNode !== stageEl) {
      stageEl.appendChild(propCanvas);
      healed = true;
    }
    if (petCanvas && petCanvas.parentNode !== stageEl) {
      stageEl.appendChild(petCanvas);
      healed = true;
    }
    if (petHitEl && petHitEl.parentNode !== stageEl) {
      stageEl.appendChild(petHitEl);
      healed = true;
    }
    if (stageEl.style.display === 'none') {
      stageEl.style.display = 'block';
      healed = true;
    }
    if (stageEl.style.visibility === 'hidden') {
      stageEl.style.visibility = 'visible';
      healed = true;
    }
    if (stageEl.style.opacity === '0') {
      stageEl.style.opacity = '1';
      healed = true;
    }
    if (petCanvas) {
      if (petCanvas.style.display === 'none') petCanvas.style.display = 'block';
      if (petCanvas.style.visibility === 'hidden') petCanvas.style.visibility = 'visible';
      if (petCanvas.style.opacity === '0') petCanvas.style.opacity = '1';
    }
    return healed;
  }

  function sanitizeNumericState() {
    if (!Number.isFinite(stageWidth) || stageWidth < 120) {
      stageWidth = 680;
    }
    if (!Number.isFinite(state.renderSize) || state.renderSize < 24 || state.renderSize > 260) {
      state.renderSize = getFormDisplaySize(state.form);
    }
    const pad = getStagePad(state.form);
    if (!Number.isFinite(state.x)) {
      state.x = Math.round(stageWidth / 2);
    }
    state.x = Math.min(Math.max(state.x, pad), Math.max(pad, stageWidth - pad));
    const maxLift = Math.max(600, Number(window?.innerHeight) || 900);
    if (!Number.isFinite(state.y)) {
      state.y = 0;
    }
    state.y = Math.min(0, Math.max(-maxLift, state.y));
    if (!Number.isFinite(state.vx)) state.vx = 0;
    if (!Number.isFinite(state.vy)) state.vy = 0;
    if (!Number.isFinite(state.smoothScaleX) || state.smoothScaleX <= 0.1 || state.smoothScaleX > 3.2) {
      state.smoothScaleX = 1;
    }
    if (!Number.isFinite(state.smoothScaleY) || state.smoothScaleY <= 0.1 || state.smoothScaleY > 3.2) {
      state.smoothScaleY = 1;
    }
    if (!Number.isFinite(state.smoothOffX) || Math.abs(state.smoothOffX) > 400) state.smoothOffX = 0;
    if (!Number.isFinite(state.smoothOffY) || Math.abs(state.smoothOffY) > 400) state.smoothOffY = 0;
    if (!Number.isFinite(state.smoothRot) || Math.abs(state.smoothRot) > Math.PI * 4) state.smoothRot = 0;
    if (!Number.isFinite(state.wrapAlpha) || state.wrapAlpha < 0.99 || state.wrapPhase !== 'none') {
      state.wrapPhase = 'none';
      state.wrapAlpha = 1;
    }
    if (!Number.isFinite(state.duoScaleX) || state.duoScaleX <= 0.1 || state.duoScaleX > 3.2) state.duoScaleX = 1;
    if (!Number.isFinite(state.duoScaleY) || state.duoScaleY <= 0.1 || state.duoScaleY > 3.2) state.duoScaleY = 1;
    if (!Number.isFinite(state.duoOffsetX) || Math.abs(state.duoOffsetX) > 400) state.duoOffsetX = 0;
    if (!Number.isFinite(state.duoOffsetY) || Math.abs(state.duoOffsetY) > 400) state.duoOffsetY = 0;
    if (!Number.isFinite(state.duoCrownAlpha)) state.duoCrownAlpha = 1;
    if (!Number.isFinite(state.starRingAlpha)) state.starRingAlpha = 0;
    for (const sub of state.subagents) {
      if (!Number.isFinite(sub.x)) sub.x = Math.round(stageWidth / 2);
      sub.x = Math.min(Math.max(sub.x, 24), Math.max(24, stageWidth - 24));
      if (!Number.isFinite(sub.y)) sub.y = 0;
      sub.y = Math.min(0, Math.max(-maxLift, sub.y));
      if (!Number.isFinite(sub.vx)) sub.vx = 0;
      if (!Number.isFinite(sub.vy)) sub.vy = 0;
    }
  }

  function syncStagePosition(nowOverride) {
    if (!stageEl) return;
    // v2.1: Skip geometry updates while Electron window is minimized/collapsed (<160px) so pet coordinates never collapse off-screen!
    const rawVw = Number(window?.innerWidth);
    const rawVh = Number(window?.innerHeight);
    if (Number.isFinite(rawVw) && Number.isFinite(rawVh) && (rawVw < 160 || rawVh < 160)) {
      return;
    }
    const safeVw = Number.isFinite(rawVw) && rawVw >= 160 ? rawVw : 1440;
    const safeVh = Number.isFinite(rawVh) && rawVh >= 160 ? rawVh : 900;
    const now =
      typeof nowOverride === 'number' && Number.isFinite(nowOverride)
        ? nowOverride
        : Math.max(performance.now(), state.lastStepNow || 0);

    // Clear transient anchor hold immediately on SPA route changes so new screens re-anchor without delay.
    const curHref =
      typeof window !== 'undefined' && window.location && typeof window.location.href === 'string'
        ? window.location.href
        : '';
    if (lastAnchorHref && curHref && curHref !== lastAnchorHref) {
      lastValidAnchorRect = null;
      lastValidAnchorTs = 0;
    }
    if (curHref) lastAnchorHref = curHref;

    const anchor = findComposerAnchor();
    if (anchor !== observedAnchorEl) {
      if (anchorResizeObs) {
        try {
          anchorResizeObs.disconnect();
        } catch {}
      }
      observedAnchorEl = anchor || null;
      if (observedAnchorEl && typeof ResizeObserver === 'function') {
        try {
          if (!anchorResizeObs) {
            anchorResizeObs = new ResizeObserver(() => syncStagePosition());
          }
          anchorResizeObs.observe(observedAnchorEl);
        } catch {}
      }
    }

    let nextLeft;
    let nextTop;
    let nextWidth;
    if (anchor) {
      const r = anchor.getBoundingClientRect();
      nextWidth = Math.max(220, Math.round(r.width));
      nextLeft = Math.round(r.left);
      nextTop = Math.max(4, Math.round(r.top - STAGE_HEIGHT + 6));
      lastValidAnchorRect = { left: nextLeft, top: nextTop, width: nextWidth };
      lastValidAnchorTs = now;
    } else if (lastValidAnchorRect && now - lastValidAnchorTs < 350) {
      // Hold last valid composer rect briefly during transient React re-renders so the stage never teleports!
      nextLeft = lastValidAnchorRect.left;
      nextTop = lastValidAnchorRect.top;
      nextWidth = lastValidAnchorRect.width;
    } else {
      nextWidth = Math.min(680, Math.max(260, safeVw - 48));
      nextLeft = Math.round((safeVw - nextWidth) / 2);
      nextTop = Math.max(4, safeVh - STAGE_HEIGHT - 14);
    }

    // v2.1: Hard-clamp stage strictly inside visible viewport bounds so an extreme rect can NEVER banish the pet off-screen!
    nextWidth = Math.min(Math.max(220, nextWidth), Math.max(220, safeVw - 8));
    nextLeft = Math.min(Math.max(0, nextLeft), Math.max(0, safeVw - nextWidth));
    nextTop = Math.min(Math.max(4, nextTop), Math.max(4, safeVh - STAGE_HEIGHT - 4));

    const prevStageWidth = lastStageWidth;
    stageWidth = nextWidth;
    lastStageWidth = nextWidth;
    if (
      !Number.isFinite(lastStageBox.left) ||
      Math.abs(nextLeft - lastStageBox.left) >= 1 ||
      Math.abs(nextTop - lastStageBox.top) >= 1 ||
      Math.abs(nextWidth - lastStageBox.width) >= 1
    ) {
      lastStageBox = { left: nextLeft, top: nextTop, width: nextWidth };
      stageEl.style.left = `${nextLeft}px`;
      stageEl.style.top = `${nextTop}px`;
      stageEl.style.width = `${nextWidth}px`;
    }

    const pad = getStagePad(state.form);
    if (prevStageWidth > 0 && Math.abs(nextWidth - prevStageWidth) >= 24 && !state.dragging && !state.stackId) {
      const prevSpan = Math.max(1, prevStageWidth - pad * 2);
      const nextSpan = Math.max(1, nextWidth - pad * 2);
      const ratio = Math.min(1, Math.max(0, (state.x - pad) / prevSpan));
      state.x = pad + ratio * nextSpan;
      state.lastRenderedX = state.x;
    }
    state.x = Math.min(Math.max(state.x, pad), Math.max(pad, stageWidth - pad));
    for (const sub of state.subagents) {
      sub.x = Math.min(Math.max(sub.x, 24), Math.max(24, stageWidth - 24));
    }
    for (const tw of state.stacks) {
      if (!tw.members.length) continue;
      const twPad = Math.max(26, Math.round(Math.max(...tw.members.map((id) => getEntityCanonicalSize(id))) * 0.42));
      tw.x = Math.min(Math.max(tw.x, twPad), Math.max(twPad, stageWidth - twPad));
      layoutTower(tw, 0, now, true);
    }
    syncMainHitbox();
  }

  function detectHostSignal() {
    const stopBtn = document.querySelector(
      'button[aria-label*="Stop" i], button[aria-label*="Cancel" i], [data-testid*="stop" i]'
    );
    const thinkingNode = document.querySelector(
      '[data-testid*="thinking" i], [aria-label*="Thinking" i]'
    );
    if (stopBtn) return thinkingNode ? 'thinking' : 'working';
    return 'idle';
  }

  function closeMenu() {
    if (menuEl) {
      menuEl.remove();
      menuEl = null;
    }
  }

  function openActionMenu(clientX, clientY) {
    closeMenu();
    if (!cfg.enableTestMenu) return;
    const menu = document.createElement('div');
    menu.id = 'agy-ui-kit-pet-menu';
    menu.setAttribute('role', 'menu');

    const header = document.createElement('div');
    header.className = 'agy-pet-menu-hdr';
    const formTitle =
      state.form === 'big_slime'
        ? 'Big F3 大史莱姆'
        : state.form === 'slime'
          ? 'F3 小史莱姆'
          : 'D1 全身猫娘';
    header.textContent = cfg.enableCatgirl
      ? `✦ 星灵猫娘动作模组 (${formTitle})`
      : `✦ 星灵史莱姆 (${formTitle})`;
    menu.appendChild(header);

    const formRow = document.createElement('div');
    formRow.className = 'agy-pet-menu-quick';
    const quickRow1 = document.createElement('div');
    quickRow1.className = 'agy-pet-menu-quick';
    const quickRow2 = document.createElement('div');
    quickRow2.className = 'agy-pet-menu-quick';
    const themeRow = document.createElement('div');
    themeRow.className = 'agy-pet-menu-quick';

    const mkQuick = (label, fn, active = false) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      if (active) {
        b.style.borderColor = '#a88bf5';
        b.style.background = 'rgba(168, 139, 245, 0.28)';
        b.style.fontWeight = '600';
      }
      b.addEventListener('click', (ev) => {
        ev.stopPropagation();
        fn();
        closeMenu();
      });
      return b;
    };

    if (cfg.enableCatgirl) {
      formRow.append(
        mkQuick('小史莱姆', () => setForm('slime'), state.form === 'slime'),
        mkQuick('大史莱姆', () => setForm('big_slime'), state.form === 'big_slime'),
        mkQuick('全身猫娘', () => setForm('catgirl'), state.form === 'catgirl')
      );
    } else {
      formRow.append(
        mkQuick('✦ 星光/模型色', () => toggleModelStarlightColor(), state.colorOverrideMode === 'starlight'),
        mkQuick('大史莱姆', () => setForm('big_slime'), state.form === 'big_slime'),
        mkQuick('小史莱姆', () => setForm('slime'), state.form === 'slime')
      );
    }
    quickRow1.append(
      mkQuick('✦ 分裂子代理', () => splitBabySlime()),
      mkQuick('💞 大小互动', () => triggerDuoInteraction()),
      mkQuick(EGGS.length ? '🎲 随机彩蛋' : (cfg.calmMode ? '性格：安静' : '性格：活泼'), () => {
        if (EGGS.length) {
          playRandomEgg({ manual: true, durationMs: 6000 });
        } else {
          cfg.calmMode = !cfg.calmMode;
          state.nextWanderAt = Date.now() + computeNextWanderDelayMs(false);
        }
      })
    );
    if (state.subagents.length > 0) {
      quickRow1.append(mkQuick('😋 吃掉收回', () => mergeAllSubagents()));
    }
    quickRow2.append(
      mkQuick(cfg.calmMode ? '安静' : '活泼', () => {
        cfg.calmMode = !cfg.calmMode;
        state.nextWanderAt = Date.now() + computeNextWanderDelayMs(false);
      }),
      mkQuick(state.facing < 0 ? '← 朝左' : '→ 朝右', () => {
        setFacing(state.facing < 0 ? 'right' : 'left');
      }),
      mkQuick(cfg.autoBehavior ? '自动:开' : '自动:关', () => {
        cfg.autoBehavior = !cfg.autoBehavior;
      }),
      mkQuick(cfg.showHabitatProp ? '摆件:开' : '摆件:关', () => {
        cfg.showHabitatProp = !cfg.showHabitatProp;
        drawProp();
      })
    );
    const stackRow = document.createElement('div');
    stackRow.className = 'agy-pet-menu-quick';
    stackRow.append(
      mkQuick('🥞 叠叠乐 +1', () => stackNewSlime()),
      mkQuick('💦 大压小', () => triggerBigOnMini()),
      mkQuick('💥 拆散叠叠乐', () => unstackAll())
    );
    themeRow.append(
      mkQuick('✦ 星光', () => setSlimeTheme('starlight'), cfg.slimeTheme === 'starlight'),
      mkQuick('● 青', () => setSlimeTheme('hydrogen'), cfg.slimeTheme === 'hydrogen'),
      mkQuick('● 黑', () => setSlimeTheme('carbon'), cfg.slimeTheme === 'carbon'),
      mkQuick('● 白', () => setSlimeTheme('neon'), cfg.slimeTheme === 'neon')
    );
    menu.append(formRow, quickRow1, stackRow, quickRow2, themeRow);

    const list = document.createElement('div');
    list.className = 'agy-pet-menu-list';

    const clearList = () => {
      if (typeof list.replaceChildren === 'function') list.replaceChildren();
      else while (list.children && list.children.length) list.children[0].remove();
    };

    const visibleModules = cfg.enableCatgirl
      ? ACTION_MODULES
      : ACTION_MODULES.filter((m) => m.form !== 'catgirl' && m.key !== 'star_transform');

    const renderActionList = () => {
      clearList();
      for (const mod of visibleModules) {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = mod.key === state.moduleKey ? 'agy-pet-menu-item active' : 'agy-pet-menu-item';
        const idSpan = document.createElement('span');
        idSpan.className = 'agy-pet-menu-id';
        idSpan.textContent = mod.id;
        const nameSpan = document.createElement('span');
        nameSpan.textContent = mod.name;
        item.append(idSpan, nameSpan);
        item.addEventListener('click', (ev) => {
          ev.stopPropagation();
          if (mod.key === 'star_transform') {
            triggerTransform();
          } else if (mod.key === 'big_slime_split') {
            splitBabySlime();
          } else {
            const oneShotDur =
              mod.key === 'slime_bounce' || mod.key === 'd1_fall_land'
                ? 3000
                : mod.key === 'slime_shock'
                  ? 2500
                  : mod.loop ? 0 : 1600;
            play(mod.key, { manual: true, durationMs: oneShotDur });
          }
          closeMenu();
        });
        list.appendChild(item);
      }
    };

    const renderEggList = () => {
      clearList();
      for (const egg of EGGS) {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = egg.key === state.moduleKey ? 'agy-pet-menu-item active' : 'agy-pet-menu-item';
        const idSpan = document.createElement('span');
        idSpan.className = 'agy-pet-menu-id';
        idSpan.textContent = egg.id;
        const nameSpan = document.createElement('span');
        nameSpan.textContent = egg.name;
        item.append(idSpan, nameSpan);
        item.addEventListener('click', (ev) => {
          ev.stopPropagation();
          play(egg.id, { manual: true, durationMs: 6500 });
          closeMenu();
        });
        list.appendChild(item);
      }
    };

    if (EGGS.length > 0) {
      const tabRow = document.createElement('div');
      tabRow.className = 'agy-pet-menu-quick';
      const tabAct = document.createElement('button');
      tabAct.type = 'button';
      tabAct.textContent = `动作 (${visibleModules.length})`;
      const tabEgg = document.createElement('button');
      tabEgg.type = 'button';
      tabEgg.textContent = `彩蛋 (${EGGS.length})`;
      const setTab = (tab) => {
        const isEgg = tab === 'eggs';
        tabAct.style.fontWeight = isEgg ? '400' : '600';
        tabAct.style.background = isEgg ? 'rgba(168, 139, 245, 0.10)' : 'rgba(168, 139, 245, 0.28)';
        tabEgg.style.fontWeight = isEgg ? '600' : '400';
        tabEgg.style.background = isEgg ? 'rgba(168, 139, 245, 0.28)' : 'rgba(168, 139, 245, 0.10)';
        if (isEgg) renderEggList();
        else renderActionList();
      };
      tabAct.addEventListener('click', (ev) => { ev.stopPropagation(); setTab('actions'); });
      tabEgg.addEventListener('click', (ev) => { ev.stopPropagation(); setTab('eggs'); });
      tabRow.append(tabAct, tabEgg);
      menu.appendChild(tabRow);
      setTab(EGG_BY_KEY.has(state.moduleKey) ? 'eggs' : 'actions');
    } else {
      renderActionList();
    }
    menu.appendChild(list);

    document.body.appendChild(menu);
    const mw = 236;
    const mh = Math.min(380, menu.offsetHeight || 340);
    const left = Math.min(Math.max(8, clientX), window.innerWidth - mw - 8);
    const top = Math.min(Math.max(8, clientY - mh), window.innerHeight - mh - 8);
    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;
    menuEl = menu;
  }

  let lastFrameTs = performance.now();
  let lastHostCheckTs = 0;

  function stepFrame(now) {
    if (!mounted) {
      rafId = 0;
      return;
    }
    rafId = 0;
    try {
      if (document.hidden) {
        lastFrameTs = now;
        state.lastHeartbeatAt = Date.now();
        return;
      }

      // v2.1 Self-healing DOM & image readiness checks every frame
      if (ensureStageAttached()) {
        syncStagePosition(now);
      }
      if (!atlasReady && atlasImg && atlasImg.complete && (atlasImg.naturalWidth > 0 || atlasImg.width > 0)) {
        atlasReady = true;
        themedAtlasCache.clear();
        drawProp();
      }
      if (!eggsReady && eggsImg && eggsImg.complete && (eggsImg.naturalWidth > 0 || eggsImg.width > 0)) {
        eggsReady = true;
        themedEggsAtlasCache.clear();
      }

      const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameTs) / 1000));
      lastFrameTs = now;
      state.lastStepNow = now;
      state.lastHeartbeatAt = Date.now();
      // Continuous lightweight composer layout tracking (catches centered->bottom transitions & flex shifts without window resize)
      if (now - lastStageSyncTs >= 220 || now < lastStageSyncTs) {
        lastStageSyncTs = now;
        syncStagePosition(now);
      }
      const mod = MODULE_BY_KEY.get(state.moduleKey) || MODULE_BY_KEY.get('slime_idle');

    // Observe AGY host status periodically (never interrupt an active duo interaction, stack tower, eat-recall, or mid-air flight!)
    if (cfg.autoBehavior && !state.dragging && !state.manualLock && !state.duo && !state.stackId && !state.eatRecall && !isMainAirborne() && now - lastHostCheckTs > 800) {
      lastHostCheckTs = now;
      const nextStatus = detectHostSignal();
      const prevStatus = state.hostStatus;
      state.hostStatus = nextStatus;

      if (nextStatus === 'thinking' && prevStatus !== 'thinking') {
        state.lastActivityAt = Date.now();
        if (cfg.enableCatgirl) {
          if (isSlimeForm(state.form)) {
            state.transformFromSize = getFormDisplaySize(state.form);
            state.transformToSize = getFormDisplaySize('catgirl');
            play('star_transform', { onEnd: () => { state.form = 'catgirl'; play('c2_moon'); } });
          } else {
            play('c2_moon');
          }
        } else {
          play('slime_melt');
        }
      } else if (nextStatus === 'working' && prevStatus !== 'working') {
        state.lastActivityAt = Date.now();
        if (cfg.enableCatgirl) {
          if (isSlimeForm(state.form)) {
            state.transformFromSize = getFormDisplaySize(state.form);
            state.transformToSize = getFormDisplaySize('catgirl');
            play('star_transform', { onEnd: () => { state.form = 'catgirl'; play('d1_work'); } });
          } else {
            play('d1_work');
          }
        } else {
          play('slime_idle');
        }
      } else if (nextStatus === 'idle' && (prevStatus === 'thinking' || prevStatus === 'working')) {
        state.lastActivityAt = Date.now();
        play(cfg.enableCatgirl && state.form === 'catgirl' ? 'd1_cheer' : 'slime_pet', {
          durationMs: 2400,
          onEnd: () => play(getIdleKeyForForm(state.form)),
        });
      }
    }

    // Unlock timed actions (wait briefly if mid-portal fade-out; NEVER cut off active duo interactions, stack towers, eat-recall, or mid-air flight!)
    if (state.lockedUntil > 0 && now >= state.lockedUntil && !state.dragging && !state.duo && !state.stackId && !state.eatRecall && !isMainAirborne() && state.wrapPhase !== 'out') {
      state.lockedUntil = 0;
      state.manualLock = false;
      const cb = state.afterOnce;
      state.afterOnce = null;
      if (typeof cb === 'function') cb();
      else play(getIdleKeyForForm(state.form));
    }

    // Autonomous idle wander & sleep (calm cadence by default; NEVER interrupt an active duo interaction, stack tower, eat-recall, or mid-air flight!)
    const pad = getStagePad(state.form);
    if (cfg.autoBehavior && !state.dragging && !state.manualLock && !state.duo && !state.stackId && !state.eatRecall && !isMainAirborne() && state.lockedUntil === 0 && state.hostStatus === 'idle') {
      const idleMs = Date.now() - state.lastActivityAt;
      const sleepKey = cfg.enableCatgirl
        ? 'c4_sleep'
        : EGG_BY_KEY.has('egg_slime_blanket')
          ? 'egg_slime_blanket'
          : 'slime_melt';
      if (idleMs > cfg.idleSleepSec * 1000 && state.moduleKey !== sleepKey) {
        play(sleepKey);
      } else if (!state.duo && Date.now() > state.nextWanderAt && (state.moduleKey === 'slime_idle' || state.moduleKey === 'd1_idle')) {
        const roll = Math.random();
        const dirSign = state.facing < 0 ? -1 : 1;
        const nearEdge = dirSign > 0 ? stageWidth - pad - state.x < 85 : state.x - pad < 85;
        const hasLiveSub = state.form === 'big_slime' && state.subagents.some((s) => !s.merging && !s.dragging);
        const startDirectionalPatrol = (isCalm) => {
          const walkKey = getWalkKeyForForm(state.form);
          let patrolDur;
          if (walkKey === 'slime_hop') {
            const hopCycleMs = (SLIME_HOP_FORWARD_SEQ.length / SLIME_HOP_FPS) * 1000;
            const cycles = isCalm ? 2 + Math.floor(Math.random() * 2) : 3 + Math.floor(Math.random() * 3);
            patrolDur = Math.round(cycles * hopCycleMs);
          } else {
            const walkMod = MODULE_BY_KEY.get('d1_walk');
            const walkCycleMs = ((walkMod?.frames?.length || 8) / 12) * 1000;
            const cycles = isCalm ? 3 + Math.floor(Math.random() * 2) : 4 + Math.floor(Math.random() * 3);
            patrolDur = Math.round(cycles * walkCycleMs);
          }
          play(walkKey, { durationMs: patrolDur });
        };

        if (!cfg.calmMode) {
          // v2.2 Lively production default: prominent random Big+Mini duo (~28%) & 36 Easter Eggs (~26–30%) alongside patrols & peeks!
          if (hasLiveSub && roll < 0.28) {
            triggerDuoInteraction(null, { startMs: now });
          } else if (roll < (hasLiveSub ? 0.54 : 0.30) && isSlimeForm(state.form) && EGGS.length > 0) {
            playRandomEgg({ durationMs: 5500, manual: false, startMs: now });
          } else if (roll < 0.80 && (!nearEdge || Math.random() < 0.55)) {
            startDirectionalPatrol(false);
          } else if (roll < 0.92) {
            play(isSlimeForm(state.form) ? 'slime_melt' : 'c3_box', { durationMs: 4200 });
          } else {
            play(cfg.enableCatgirl ? 'c2_moon' : 'slime_melt', { durationMs: 4600 });
          }
        } else {
          if (hasLiveSub && roll < 0.22) {
            // ~22% autonomous Big Slime x Mini-Slime duo interaction!
            triggerDuoInteraction(null, { startMs: now });
          } else if (roll < 0.42) {
            // Stay peacefully calm in idle
          } else if (roll < 0.64 && (!nearEdge || Math.random() < 0.4)) {
            startDirectionalPatrol(true);
          } else if (roll < 0.82 && isSlimeForm(state.form) && EGGS.length > 0) {
            // ~18% surprise Slime Easter Egg roll!
            playRandomEgg({ durationMs: 5500, manual: false, startMs: now });
          } else if (roll < 0.92) {
            play(isSlimeForm(state.form) ? 'slime_melt' : 'c3_box', { durationMs: 5200 });
          } else {
            play(cfg.enableCatgirl ? (state.form === 'catgirl' ? 'c2_moon' : 'c4_sleep') : 'slime_melt', { durationMs: 6500 });
          }
        }
        state.nextWanderAt = Date.now() + computeNextWanderDelayMs(false);
      }
    }

    // 2D gravity, damped drag pendulum, one-way portal-wrap patrol, and 3-way directional throw physics (both F3 & D1)
    let patrolRamp = 1;
    if (state.dragging) {
      // Enter drag animation after holding >= 130ms even if pointer hasn't moved yet (avoids flash on quick click)
      if (!state.dragAnimActive && now - state.downAt >= 130) {
        if (state.stackId) {
          detachFromStack('main', { now, forDrag: true });
        }
        state.dragAnimActive = true;
        if (petCanvas) petCanvas.style.zIndex = '120';
        play(state.form === 'catgirl' ? 'd1_drag' : 'slime_drag', { manual: false, startMs: now });
      }
      if ((state.dragAnimActive || !state.stackId) && isSlimeForm(state.form)) {
        applyDragHoverFeedback('main', state, now);
      }
      // Smoothly decay pointer velocity when hand pauses so pendulum settles calmly to vertical
      const idleDragDecay = Math.exp(-dt * 11);
      if (now - state.lastMoveTs > 32) {
        state.dragVx *= idleDragDecay;
        state.dragVy *= idleDragDecay;
      }
      const targetAng = Math.max(-0.46, Math.min(0.46, -state.dragVx * 0.00125));
      const springAcc = (targetAng - state.pendulumAngle) * 52 - state.pendulumVel * 10.5;
      state.pendulumVel += springAcc * dt;
      state.pendulumAngle = Math.max(-0.55, Math.min(0.55, state.pendulumAngle + state.pendulumVel * dt));
    } else if (state.stackId || state.eatRecall) {
      // Stacked in persistent tower or running eatRecall: position, role, sway, and zIndex driven cleanly by stepStacks() / stepEatRecall()
      state.pendulumAngle *= Math.exp(-dt * 14);
      state.pendulumVel *= Math.exp(-dt * 14);
      state.landSquish *= Math.exp(-dt * 14);
    } else {
      state.pendulumAngle *= Math.exp(-dt * 14);
      state.pendulumVel *= Math.exp(-dt * 14);
      state.landSquish *= Math.exp(-dt * 14);

      if (state.y < 0 || Math.abs(state.vy) > 1 || state.airPhase === 'flying') {
        const prevMainX = state.x;
        const prevMainY = state.y;
        const isCatgirl = state.form === 'catgirl';
        const isBigSlime = state.form === 'big_slime';
        const gravity = isCatgirl ? 760 : isBigSlime ? 1100 : 1020;
        state.vy += gravity * dt;
        if (isCatgirl) {
          state.vx *= Math.exp(-dt * 1.4); // dress catches gentle air resistance
        }
        state.x += state.vx * dt;
        state.y += state.vy * dt;
        if (state.x < pad) {
          state.x = pad;
          state.vx = Math.abs(state.vx) * 0.25; // dampen off left wall WITHOUT overwriting state.facing or state.throwDir!
        }
        if (state.x > stageWidth - pad) {
          state.x = stageWidth - pad;
          state.vx = -Math.abs(state.vx) * 0.25; // dampen off right wall WITHOUT overwriting state.facing or state.throwDir!
        }
        // Mid-air descent catch onto a Mini-Slime / Mini-Tower (Meteor Slam Big-on-Mini!)
        if (
          !isCatgirl &&
          !state.duo &&
          !state.eatRecall &&
          !state.stackId &&
          state.airPhase === 'flying' &&
          state.vy > 0
        ) {
          const aerialHit = findAerialStackCatch('main', prevMainX, prevMainY, state.x, state.y, now);
          if (aerialHit) {
            landThrownSlimeOnTarget('main', aerialHit, state.vx, state.vy, now);
          }
        }
        if (!state.stackId && state.y >= 0) {
          const impactVy = Math.abs(state.vy);
          state.y = 0;
          if (!isCatgirl && impactVy > 260 && state.bounceCount < 1) {
            // One playful elastic slime rebound before final settle
            state.bounceCount += 1;
            state.vy = -impactVy * 0.25;
            state.vx *= 0.58;
            state.landSquish = state.form === 'big_slime' ? 0.96 : 0.85;
            spawnParticles('star', state.x, STAGE_HEIGHT, 5);
          } else {
            const landDir = state.throwDir === 'left' || state.throwDir === 'right' ? state.throwDir : 'up';
            const sideSign = landDir === 'right' ? 1 : landDir === 'left' ? -1 : 0;
            const prevVx = Math.abs(state.vx);
            state.vy = 0;
            state.bounceCount = 0;
            const imp = Math.max(0.32, Math.min(1.0, impactVy / (isCatgirl ? 440 : 480)));
            state.comboLastLandMs = now;
            if (state.throwCombo >= 5) {
              spawnRadialPixelBurst(state.x, STAGE_HEIGHT, 16, 56, 128);
            }
            if (isCatgirl) {
              // Gentle directional horizontal skid velocity on sideways throw landing
              state.vx = sideSign !== 0 ? sideSign * Math.max(55, Math.min(185, prevVx * 0.45)) : 0;
              spawnParticles('star', state.x, STAGE_HEIGHT, 6);
              play('d1_fall_land', {
                manual: false,
                airPhase: 'landing',
                impactStrength: imp,
                throwDir: landDir,
                startMs: now,
                onEnd: () => {
                  state.vx = 0;
                  play('d1_idle', { startMs: now });
                },
              });
            } else {
              // Subtle directional micro-slide on sideways slime landing
              state.vx = sideSign !== 0 ? sideSign * Math.max(25, Math.min(110, prevVx * 0.30)) : 0;
              if (imp > 0.42) spawnParticles('star', state.x, STAGE_HEIGHT, 6);
              play('slime_bounce', {
                manual: false,
                airPhase: 'landing',
                impactStrength: imp,
                throwDir: landDir,
                startMs: now,
                onEnd: () => {
                  state.vx = 0;
                  play('slime_idle', { startMs: now });
                },
              });
            }
          }
        }
      } else if (state.airPhase === 'landing' && Math.abs(state.vx) > 2) {
        // Gentle horizontal slide friction during directional landing skid/micro-slide
        state.x += state.vx * dt;
        state.vx *= Math.exp(-dt * (state.form === 'catgirl' ? 5.2 : 7.5));
        if (Math.abs(state.vx) <= 2) state.vx = 0;
        if (state.x < pad) { state.x = pad; state.vx = 0; }
        if (state.x > stageWidth - pad) { state.x = stageWidth - pad; state.vx = 0; }
      } else if (!state.duo && (state.moduleKey === 'slime_hop' || state.moduleKey === 'd1_walk')) {
        const dirSign = state.facing < 0 ? -1 : 1; // patrol strictly follows active facing without wall-bounce turnaround
        const rampMs = 220;
        const walkElapsedMs = Math.max(0, now - state.moduleStartMs);
        const easeIn = smoothstep01(walkElapsedMs / rampMs);
        const easeOut = state.lockedUntil > 0 ? smoothstep01(Math.max(0, state.lockedUntil - now) / rampMs) : 1;
        patrolRamp = easeIn * easeOut;

        // Phase-synced horizontal velocity for M02 slime_hop (synced to 10-frame forward seq @ 12.5fps)
        let baseSpeed;
        let velMul = 1;
        if (state.moduleKey === 'slime_hop') {
          const hopCycleDur = SLIME_HOP_FORWARD_SEQ.length / SLIME_HOP_FPS;
          const hopPhaseNorm = ((walkElapsedMs / 1000) % hopCycleDur) / hopCycleDur;
          if (hopPhaseNorm < 0.28 || hopPhaseNorm >= 0.80) {
            velMul = 0.18;
          } else {
            const airU = (hopPhaseNorm - 0.28) / 0.52;
            velMul = 0.18 + 1.37 * Math.sin(airU * Math.PI);
          }
          const maxSpeedMul = state.maxTierHalo ? 1.18 : 1;
          baseSpeed = ((cfg.calmMode ? 34 : 44) / 0.67) * (state.form === 'big_slime' ? 1.08 : 1) * maxSpeedMul;
        } else {
          baseSpeed = cfg.calmMode ? 36 : 44;
        }

        // Clean, calm, always-visible stage-edge turnaround (NEVER fades wrapAlpha to 0 / invisible!)
        state.wrapPhase = 'none';
        state.wrapAlpha = 1;
        state.wrapTimerMs = 0;
        state.x += dirSign * baseSpeed * velMul * patrolRamp * dt;
        if (dirSign > 0 && state.x >= stageWidth - pad) {
          state.x = stageWidth - pad;
          state.facing = -1;
          if (!state.manualLock && state.lockedUntil > 0) {
            state.lockedUntil = 0;
            play(getIdleKeyForForm(state.form), { manual: false, startMs: now });
          }
        } else if (dirSign < 0 && state.x <= pad) {
          state.x = pad;
          state.facing = 1;
          if (!state.manualLock && state.lockedUntil > 0) {
            state.lockedUntil = 0;
            play(getIdleKeyForForm(state.form), { manual: false, startMs: now });
          }
        }
      } else if (state.wrapPhase !== 'none' || state.wrapAlpha < 1) {
        state.wrapPhase = 'none';
        state.wrapAlpha = 1;
        state.wrapTimerMs = 0;
      }
    }

    // Reset throw combo cleanly after resting grounded > 750ms
    if (!state.dragging && !state.stackId && !state.eatRecall && state.y >= 0 && Math.abs(state.vy) <= 1 && state.airPhase !== 'flying') {
      if (state.throwCombo > 0) {
        if (state.groundedSinceMs === 0) {
          state.groundedSinceMs = now;
        } else if (now - state.groundedSinceMs > 750) {
          state.throwCombo = 0;
          state.groundedSinceMs = 0;
          state.comboLastLandMs = 0;
        }
      }
    } else {
      state.groundedSinceMs = 0;
    }

    // Smooth 3-form scale interpolation (slime 0.80x, big_slime 1.32x, catgirl 1.28x, seamless across star_transform)
    const elapsedMs = Math.max(0, now - state.moduleStartMs);
    let targetRenderSize = getFormDisplaySize(state.form);
    if (state.moduleKey === 'star_transform') {
      const fromSz = state.transformFromSize || getFormDisplaySize('slime');
      const toSz = state.transformToSize || getFormDisplaySize('catgirl');
      const tfSec = elapsedMs / 1000;
      const u = smoothstep01((tfSec - (state.reverse ? 0.24 : 0.18)) / 0.34);
      targetRenderSize = fromSz + (toSz - fromSz) * u;
    }
    state.renderSize += (targetRenderSize - state.renderSize) * Math.min(1, dt * 12);
    if (Math.abs(targetRenderSize - state.renderSize) < 0.25) {
      state.renderSize = targetRenderSize;
    }

    // Advance active Big Slime x Mini-Slime duo interaction, eatRecall, & persistent modular slime towers before choreography & rendering
    if (state.duo) {
      stepDuoInteraction(dt, now);
    }
    if (state.eatRecall) {
      stepEatRecall(dt, now);
    }
    if (state.stacks.length > 0) {
      stepStacks(dt, now);
    }

    // Evaluate 60fps continuous choreography using up-to-date moduleStartMs
    const evalElapsedMs = Math.max(0, now - state.moduleStartMs);
    const mainTower = state.stackId ? getTowerById(state.stackId) : null;
    const effMainStackRole = state.stackRole || state.duoStackRole || state.eatStackRole || null;
    const effMainStackSquish = (state.stackSquish || 0) + (mainTower ? mainTower.hoverSquish * 0.25 : 0);
    let ch = evaluateChoreography(state.moduleKey, evalElapsedMs, {
      reverse: state.reverse,
      vx: state.vx,
      vy: state.vy,
      isPreview: false,
      airPhase: state.airPhase,
      impactStrength: state.impactStrength,
      pendulumAngle: state.pendulumAngle,
      throwDir: state.throwDir,
      patrolRamp,
      facing: state.facing,
      isBigSlime: state.form === 'big_slime',
      splitStage: state.splitStage,
      stackRole: effMainStackRole,
      stackTier: state.stackId ? state.stackTier : 0,
      stackHeight: mainTower ? mainTower.members.length : (effMainStackRole ? 2 : 0),
      stackSquish: effMainStackSquish,
      stackSway: state.stackId ? (state.stackSway || 0) : 0,
    });
    state.frameIdx = ch.frameIdx;
    const rotFollow = state.dragging ? 28 : 26;
    state.smoothRot += (ch.rotate - state.smoothRot) * Math.min(1, dt * rotFollow);
    if (Math.abs(ch.rotate) < 1e-4 && Math.abs(state.smoothRot) < 5e-4) {
      state.smoothRot = 0;
    }

    if (!state.duo && !state.stackId && !state.eatRecall && ch.done && typeof state.afterOnce === 'function') {
      const prevModKey = state.moduleKey;
      const cb = state.afterOnce;
      state.afterOnce = null;
      cb(now);
      if (state.moduleKey !== prevModKey) {
        ch = evaluateChoreography(state.moduleKey, Math.max(0, now - state.moduleStartMs), {
          reverse: state.reverse,
          vx: state.vx,
          vy: state.vy,
          isPreview: false,
          airPhase: state.airPhase,
          impactStrength: state.impactStrength,
          pendulumAngle: state.pendulumAngle,
          throwDir: state.throwDir,
          patrolRamp,
          facing: state.facing,
          isBigSlime: state.form === 'big_slime',
          splitStage: state.splitStage,
          stackRole: state.stackRole || state.duoStackRole || state.eatStackRole || null,
          stackTier: state.stackId ? state.stackTier : 0,
          stackHeight: mainTower ? mainTower.members.length : 0,
          stackSquish: effMainStackSquish,
          stackSway: state.stackId ? (state.stackSway || 0) : 0,
        });
        state.frameIdx = ch.frameIdx;
      }
    }

    if (state.landSquish > 0.02) {
      ch.scaleX *= 1 + 0.14 * state.landSquish;
      ch.scaleY *= 1 - 0.14 * state.landSquish;
    }

    const emitCd = ch.emitIntervalMs || (ch.emitParticle === 'z' ? 1900 : 460);
    if (ch.emitParticle && now - state.lastParticleEmitMs > emitCd) {
      state.lastParticleEmitMs = now;
      spawnParticles(ch.emitParticle, state.x, STAGE_HEIGHT + state.y, 1);
    }

    // Smooth max-tier prestige intensity fade (0 <-> 1 over ~0.4s: drives Prism Star-Crown, breathing aura, and speed afterimages)
    const wantMaxTier = state.maxTierHalo && isSlimeForm(state.form) ? 1 : 0;
    if (wantMaxTier > state.starRingAlpha) {
      state.starRingAlpha = Math.min(1, state.starRingAlpha + dt * 2.5);
    } else if (wantMaxTier < state.starRingAlpha) {
      state.starRingAlpha = Math.max(0, state.starRingAlpha - dt * 2.5);
    }

    // Render 60fps HD sprite or Easter Egg (+ zero-dip cross-fade, static contrast filter, 2D-canvas breathing cosmic aura, Prism Star-Crown, speed afterimages, and pure pixel VFX)
    sanitizeNumericState();
    const rawEgg = EGG_BY_KEY.get(state.moduleKey) || null;
    // v2.1: If an Easter egg (e.g. idle sleep blanket) is requested before eggsImg finishes decoding, fall back gracefully to main atlas instead of going blank!
    const activeEgg = rawEgg && eggsReady ? rawEgg : null;
    if (petCanvas && petCtx && (activeEgg ? eggsReady : atlasReady)) {
      const curLightBg = detectLightBackground();
      if (lastKnownLightBg === null || curLightBg !== lastKnownLightBg) {
        syncContrastFilter(curLightBg);
      }
      const activeMod = activeEgg
        ? null
        : (MODULE_BY_KEY.get(state.moduleKey) || MODULE_BY_KEY.get(getIdleKeyForForm(state.form)) || mod);
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      const size = Math.round(state.renderSize);
      const mainStackVis = getStackMotionVisual(state, now);
      const mainRenderX = state.x + mainStackVis.ox;
      const mainRenderY = state.y + mainStackVis.oy;

      // 60fps critically-damped transform smoothing (eliminates any 1-frame snap across phase/module transitions!)
      const targetMainSx = ch.scaleX * (state.duoScaleX || 1) * mainStackVis.sx;
      const targetMainSy = ch.scaleY * (state.duoScaleY || 1) * mainStackVis.sy;
      const targetMainOx = ch.offsetX + (state.duoOffsetX || 0);
      const targetMainOy = ch.offsetY + (state.duoOffsetY || 0);
      if (!state.smoothInit) {
        state.smoothInit = true;
        state.smoothScaleX = targetMainSx;
        state.smoothScaleY = targetMainSy;
        state.smoothOffX = targetMainOx;
        state.smoothOffY = targetMainOy;
      } else {
        const mainSmoothK = Math.min(1, dt * 26);
        state.smoothScaleX += (targetMainSx - state.smoothScaleX) * mainSmoothK;
        state.smoothScaleY += (targetMainSy - state.smoothScaleY) * mainSmoothK;
        state.smoothOffX += (targetMainOx - state.smoothOffX) * mainSmoothK;
        state.smoothOffY += (targetMainOy - state.smoothOffY) * mainSmoothK;
      }

      // Capture high-combo aerial comet trails (combo >= 3) OR max-tier pixel speed afterimages during active locomotion
      const moveDx = mainRenderX - (Number.isFinite(state.lastRenderedX) ? state.lastRenderedX : mainRenderX);
      const moveDy = mainRenderY - (Number.isFinite(state.lastRenderedY) ? state.lastRenderedY : mainRenderY);
      const moveSpeedPx = dt > 0 ? Math.hypot(moveDx, moveDy) / dt : 0;
      const isPounceOrFlying =
        state.airPhase === 'flying' ||
        (state.eatRecall && state.eatRecall.phase === 'pounce');
      const inMaxTierActiveMotion =
        !activeEgg &&
        !state.stackId &&
        !state.dragging &&
        state.wrapPhase === 'none' &&
        (
          isPounceOrFlying ||
          (state.eatRecall && state.eatRecall.phase === 'converge') ||
          (state.moduleKey === 'slime_hop' && !state.duo) ||
          Math.abs(state.vx) > 45
        );
      const wantsHighComboTrail = !activeEgg && state.airPhase === 'flying' && state.throwCombo >= 3;
      const wantsMaxTierTrail =
        state.maxTierHalo &&
        state.starRingAlpha > 0.2 &&
        isSlimeForm(state.form) &&
        inMaxTierActiveMotion &&
        moveSpeedPx > 8;

      const safeIdx = activeEgg ? 0 : Math.min(state.frameIdx, activeMod.frames.length - 1);
      const renderKey = activeEgg ? activeEgg.key : activeMod.key;
      const flip = activeEgg
        ? false
        : computeSpriteFlip(activeMod.key, safeIdx, state.facing, {
            isPreview: false,
            airPhase: state.airPhase,
            throwDir: state.throwDir,
            chFlipX: ch.flipX,
          });
      if (!state.lastRenderModKey) {
        state.lastRenderModKey = renderKey;
        state.lastRenderFrameIdx = safeIdx;
        state.prevRenderModKey = renderKey;
        state.prevRenderFrameIdx = safeIdx;
        state.prevRenderFlip = flip;
        state.fadeStartMs = -1;
        state.fadeDurMs = 0;
      } else if (renderKey !== state.lastRenderModKey) {
        const prevWasEgg = EGG_BY_KEY.has(state.lastRenderModKey);
        if (!activeEgg && !prevWasEgg && MODULE_BY_KEY.has(state.lastRenderModKey)) {
          state.prevRenderModKey = state.lastRenderModKey;
          state.prevRenderFrameIdx = state.lastRenderFrameIdx;
          state.prevRenderFlip = Boolean(state.lastRenderFlip);
          state.fadeStartMs = now;
          state.fadeDurMs = CROSS_MODULE_BLEND_MS;
        } else {
          state.prevRenderModKey = renderKey;
          state.prevRenderFrameIdx = safeIdx;
          state.prevRenderFlip = flip;
          state.fadeStartMs = -1;
          state.fadeDurMs = 0;
        }
        state.lastRenderModKey = renderKey;
        state.lastRenderFrameIdx = safeIdx;
      } else if (safeIdx !== state.lastRenderFrameIdx) {
        if (!activeEgg && ch.crossfadeMs > 0) {
          state.prevRenderModKey = renderKey;
          state.prevRenderFrameIdx = state.lastRenderFrameIdx;
          state.prevRenderFlip = Boolean(state.lastRenderFlip);
          state.fadeStartMs = now;
          state.fadeDurMs = ch.crossfadeMs;
        } else {
          state.prevRenderModKey = renderKey;
          state.prevRenderFrameIdx = safeIdx;
          state.prevRenderFlip = flip;
          state.fadeStartMs = -1;
          state.fadeDurMs = 0;
        }
        state.lastRenderFrameIdx = safeIdx;
      }
      state.lastRenderFlip = flip;

      let fadeAlpha = 1;
      if (
        !activeEgg &&
        state.fadeDurMs > 0 &&
        state.fadeStartMs >= 0 &&
        (state.prevRenderModKey !== renderKey || state.prevRenderFrameIdx !== safeIdx)
      ) {
        const fadeElapsed = now - state.fadeStartMs;
        if (fadeElapsed >= 0 && fadeElapsed < state.fadeDurMs) {
          fadeAlpha = smoothstep01(fadeElapsed / state.fadeDurMs);
        } else {
          state.fadeStartMs = -1;
          state.fadeDurMs = 0;
          state.prevRenderModKey = renderKey;
          state.prevRenderFrameIdx = safeIdx;
          state.prevRenderFlip = flip;
        }
      }
      state.crossFadeActive = fadeAlpha < 1;

      const [sx, sy] = activeEgg ? (activeEgg.frame || [0, 0]) : (activeMod.frames[safeIdx] || [0, 0]);
      const cellSz = activeEgg ? EGG_CELL : CELL;

      const drawSrc = activeEgg
        ? getThemedEggsAtlas(cfg.slimeTheme) || eggsImg
        : isSlimeForm(activeMod.form) || activeMod.key === 'star_transform'
          ? getThemedAtlas(cfg.slimeTheme) || atlasImg
          : atlasImg;

      // Constant padBox for a given display size (NEVER conditional on afterimages/combos -> ZERO mid-motion canvas GPU reallocation flicker!)
      const padBox = Math.max(68, Math.round(size * 0.58));
      const cw = size + padBox * 2;
      const chBox = size + padBox * 2;
      if (petCanvas.width !== Math.round(cw * dpr) || petCanvas.height !== Math.round(chBox * dpr)) {
        petCanvas.width = Math.round(cw * dpr);
        petCanvas.height = Math.round(chBox * dpr);
        petCanvas.style.width = `${cw}px`;
        petCanvas.style.height = `${chBox}px`;
      }
      petCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      petCtx.imageSmoothingEnabled = true;
      petCtx.imageSmoothingQuality = 'high';
      petCtx.clearRect(0, 0, cw, chBox);

      const pxPivot = padBox + size / 2;
      const pyPivot = padBox + size * ch.pivotY;
      const baseAlpha = Math.max(0, Math.min(1, state.wrapAlpha));

      // 1. Render fading translucent pixel speed / comet afterimages strictly behind main sprite
      for (let i = state.afterimages.length - 1; i >= 0; i--) {
        const ai = state.afterimages[i];
        ai.life -= dt * (ai.decay || 2.8);
        if (ai.life <= 0) {
          state.afterimages.splice(i, 1);
          continue;
        }
        const ax = pxPivot + (ai.x - mainRenderX) + (ai.offsetX || 0);
        const ay = padBox + ai.size * ai.pivotY + (ai.y - mainRenderY) + (ai.offsetY || 0);
        petCtx.save();
        petCtx.globalAlpha = Math.max(0, Math.min(0.65, ai.life * (ai.alphaScale || 0.46) * baseAlpha));
        petCtx.translate(ax, ay);
        petCtx.rotate(ai.rot);
        petCtx.scale((ai.flip ? -1 : 1) * ai.scaleX, ai.scaleY);
        petCtx.drawImage(ai.src || drawSrc, ai.sx, ai.sy, CELL, CELL, -ai.size / 2, -ai.size * ai.pivotY, ai.size, ai.size);
        petCtx.restore();
      }

      // Capture current pose into trail AFTER rendering existing ghosts so every rendered ghost sits cleanly behind Big Slime
      if (wantsHighComboTrail || wantsMaxTierTrail) {
        const isHighCombo = wantsHighComboTrail && state.throwCombo >= 5;
        const trailInterval = isHighCombo
          ? 32
          : isPounceOrFlying
            ? 40
            : 62;
        const maxTrails = isHighCombo ? 4 : 3;
        if (now - state.lastAfterimageMs >= trailInterval) {
          state.lastAfterimageMs = now;
          state.afterimages.push({
            x: mainRenderX,
            y: mainRenderY,
            offsetX: state.smoothOffX,
            offsetY: state.smoothOffY,
            sx,
            sy,
            size,
            flip,
            rot: state.smoothRot,
            scaleX: state.smoothScaleX,
            scaleY: state.smoothScaleY,
            pivotY: ch.pivotY,
            life: wantsHighComboTrail ? 0.90 : 0.95,
            decay: wantsHighComboTrail ? 2.2 : 2.8,
            alphaScale: wantsHighComboTrail ? 0.54 : 0.46,
            src: drawSrc,
          });
          while (state.afterimages.length > maxTrails) state.afterimages.shift();
        }
        // Sparse tiny trailing pixel star-motes strictly while actively moving fast (zero spam when idle!)
        if (wantsMaxTierTrail && moveSpeedPx > 28 && now - state.lastSpeedStarMs >= 220) {
          state.lastSpeedStarMs = now;
          spawnParticles('star', mainRenderX - state.facing * 12, STAGE_HEIGHT + mainRenderY - 12, 1, 14);
        }
      }

      // 2. Main HD sprite or Easter Egg with 2D-canvas soft breathing cosmic silhouette aura & worn Prism Star-Crown (ZERO CSS filter thrashing, ZERO hard rings!)
      const flipSign = flip ? -1 : 1;
      const showMaxAura = !activeEgg && state.starRingAlpha > 0.02 && isSlimeForm(state.form);
      petCtx.save();
      petCtx.translate(
        pxPivot + state.smoothOffX,
        pyPivot + state.smoothOffY
      );
      petCtx.rotate(state.smoothRot);
      petCtx.scale(
        flipSign * state.smoothScaleX,
        state.smoothScaleY
      );
      if (showMaxAura) {
        const auraPulse = 0.5 + 0.5 * Math.sin((now / 1000) * 0.35 * Math.PI * 2);
        const auraTheme = normalizeSlimeTheme(cfg.slimeTheme);
        const auraRgb = curLightBg
          ? (auraTheme === 'hydrogen' ? '56, 189, 248' : auraTheme === 'carbon' ? '139, 92, 246' : auraTheme === 'neon' ? '168, 139, 245' : '192, 132, 252')
          : (auraTheme === 'hydrogen' ? '103, 245, 255' : auraTheme === 'carbon' ? '196, 181, 253' : auraTheme === 'neon' ? '255, 232, 163' : '235, 168, 255');
        const auraAlpha = ((curLightBg ? 0.30 + 0.22 * auraPulse : 0.38 + 0.24 * auraPulse) * state.starRingAlpha * baseAlpha).toFixed(3);
        petCtx.shadowColor = `rgba(${auraRgb}, ${auraAlpha})`;
        petCtx.shadowBlur = Number((5.5 + 6.5 * auraPulse).toFixed(1));
        petCtx.shadowOffsetX = 0;
        petCtx.shadowOffsetY = 0;
      }
      if (!activeEgg && fadeAlpha < 1) {
        const prevMod = MODULE_BY_KEY.get(state.prevRenderModKey) || activeMod;
        const [psx, psy] = prevMod.frames[Math.min(state.prevRenderFrameIdx, prevMod.frames.length - 1)] || [sx, sy];
        const prevFlipDiff = Boolean(state.prevRenderFlip) !== Boolean(flip);
        petCtx.globalAlpha = baseAlpha * Math.min(1, 2 * (1 - fadeAlpha));
        if (prevFlipDiff) {
          petCtx.save();
          petCtx.scale(-1, 1);
          petCtx.drawImage(drawSrc, psx, psy, cellSz, cellSz, -size / 2, -size * ch.pivotY, size, size);
          petCtx.restore();
        } else {
          petCtx.drawImage(drawSrc, psx, psy, cellSz, cellSz, -size / 2, -size * ch.pivotY, size, size);
        }
        petCtx.globalAlpha = baseAlpha * Math.min(1, 2 * fadeAlpha);
        petCtx.drawImage(drawSrc, sx, sy, cellSz, cellSz, -size / 2, -size * ch.pivotY, size, size);
        petCtx.globalAlpha = 1;
      } else {
        petCtx.globalAlpha = baseAlpha;
        petCtx.drawImage(drawSrc, sx, sy, cellSz, cellSz, -size / 2, -size * ch.pivotY, size, size);
        petCtx.globalAlpha = 1;
      }
      if (showMaxAura) {
        petCtx.shadowColor = 'transparent';
        petCtx.shadowBlur = 0;
      }
      // WORN golden / max-tier Prism Star-Crown seated FLUSH on Big Slime's forehead contour
      const crownAlpha = Math.max(0, Math.min(1, state.duoCrownAlpha));
      if (!activeEgg && crownAlpha > 0.02 && shouldDrawBigSlimeCrown(activeMod.key, safeIdx)) {
        petCtx.globalAlpha = baseAlpha * crownAlpha;
        drawBigSlimeCrown(
          petCtx,
          size,
          ch.pivotY,
          activeMod.key,
          safeIdx,
          state.prevRenderFrameIdx,
          fadeAlpha,
          now,
          state.starRingAlpha,
          cfg.slimeTheme,
          state.prevRenderModKey
        );
        petCtx.globalAlpha = 1;
      }
      petCtx.restore();

      state.lastRenderedX = mainRenderX;
      state.lastRenderedY = mainRenderY;

      // 3. Draw live 60fps themed pixel particles (hearts, Zzz, starbursts, diamonds, bubbles, steam, notes, keycaps, wind, smoke, sweat)
      for (let i = state.particles.length - 1; i >= 0; i--) {
        const p = state.particles[i];
        if (p.gravity) p.vy += p.gravity * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.life -= dt * (p.kind === 'z' ? 0.65 : p.kind === 'bubble' || p.kind === 'note' ? 0.85 : 1.15);
        if (p.life <= 0) {
          state.particles.splice(i, 1);
          continue;
        }
        const lx = p.x - mainRenderX + cw / 2;
        const ly = p.y - (STAGE_HEIGHT + mainRenderY) + chBox - padBox;
        drawPixelParticle(petCtx, p, lx, ly);
      }

      // 4. Classic floating dark-stroked monospace aerial throw combo popup (2x COMBO / 3x SUPER! / 5x FEVER! ✦)
      for (let i = state.comboPopups.length - 1; i >= 0; i--) {
        const pop = state.comboPopups[i];
        pop.y += pop.vy * dt;
        pop.vy *= Math.exp(-dt * 2.8);
        pop.life -= dt * 1.15;
        if (pop.life <= 0) {
          state.comboPopups.splice(i, 1);
          continue;
        }
        const bx = Math.max(60, Math.min(cw - 60, pop.x - mainRenderX + cw / 2));
        const by = Math.max(22, Math.min(chBox - 16, pop.y - (STAGE_HEIGHT + mainRenderY) + chBox - padBox));
        petCtx.save();
        petCtx.globalAlpha = Math.max(0, Math.min(1, pop.life * 1.4));
        petCtx.font = `800 ${Math.round(12 * pop.scale)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
        petCtx.textAlign = 'center';
        if (typeof petCtx.strokeText === 'function') {
          petCtx.strokeStyle = 'rgba(14, 16, 24, 0.88)';
          petCtx.lineWidth = 3;
          petCtx.strokeText(pop.text, Math.round(bx), Math.round(by));
        }
        petCtx.fillStyle = pop.color;
        petCtx.fillText(pop.text, Math.round(bx), Math.round(by));
        petCtx.restore();
      }

      const tx = mainRenderX - cw / 2;
      const ty = STAGE_HEIGHT + mainRenderY - chBox + padBox;
      petCanvas.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0)`;
      syncMainHitbox(mainRenderX, mainRenderY);
      state.renderCount += 1;
      state.lastHeartbeatAt = Date.now();
    }

    if (state.subagents.length > 0) {
      stepAndRenderSubagents(dt, now);
    }
    if (state.stackPopups.length > 0) {
      stepStackPopups(dt);
    }
    } catch (err) {
      state.stepErrorCount += 1;
      state.lastStepError = String(err?.message || err || 'stepFrame error');
      try {
        sanitizeNumericState();
        state.dragging = false;
        state.dragAnimActive = false;
        state.wrapPhase = 'none';
        state.wrapAlpha = 1;
        if (!MODULE_BY_KEY.has(state.moduleKey) && !EGG_BY_KEY.has(state.moduleKey)) {
          state.moduleKey = getIdleKeyForForm(state.form);
          state.frameIdx = 0;
        }
      } catch {}
    } finally {
      if (mounted && !rafId) {
        rafId = requestAnimationFrame(stepFrame);
      }
    }
  }

  function mount() {
    if (mounted || !cfg.enabled || !document.body) return;
    mounted = true;
    state.mountAt = Date.now();
    state.lastHeartbeatAt = state.mountAt;
    state.renderCount = 0;
    state.stepErrorCount = 0;
    state.lastStepError = '';
    state.atlasRetryCount = 0;
    state.eggsRetryCount = 0;
    abortCtl = new AbortController();
    const sig = abortCtl.signal;

    atlasImg = new Image();
    atlasImg.onload = () => {
      atlasReady = true;
      themedAtlasCache.clear();
      drawProp();
    };
    atlasImg.onerror = () => {
      if (!mounted || state.atlasRetryCount >= 2) return;
      state.atlasRetryCount += 1;
      setTimeout(() => {
        if (mounted && atlasImg && !atlasReady) {
          atlasImg.src = atlasDataUri;
        }
      }, 300 * state.atlasRetryCount);
    };
    atlasImg.src = atlasDataUri;
    if (!atlasReady && atlasImg.complete && (atlasImg.naturalWidth > 0 || atlasImg.width > 0)) {
      atlasReady = true;
      themedAtlasCache.clear();
    }

    if (eggsAtlas && eggsAtlas.dataUri) {
      eggsImg = new Image();
      eggsImg.onload = () => {
        eggsReady = true;
        themedEggsAtlasCache.clear();
      };
      eggsImg.onerror = () => {
        if (!mounted || state.eggsRetryCount >= 2) return;
        state.eggsRetryCount += 1;
        setTimeout(() => {
          if (mounted && eggsImg && !eggsReady) {
            eggsImg.src = eggsAtlas.dataUri;
          }
        }, 300 * state.eggsRetryCount);
      };
      eggsImg.src = eggsAtlas.dataUri;
      if (!eggsReady && eggsImg.complete && (eggsImg.naturalWidth > 0 || eggsImg.width > 0)) {
        eggsReady = true;
        themedEggsAtlasCache.clear();
      }
    }

    stageEl = document.createElement('div');
    stageEl.id = 'agy-ui-kit-pet-stage';
    stageEl.style.height = `${STAGE_HEIGHT}px`;

    propCanvas = document.createElement('canvas');
    propCanvas.id = 'agy-ui-kit-pet-prop';
    propCanvas.title = '昼夜星空小摆件';
    propCanvas.style.zIndex = '1';
    propCanvas.style.imageRendering = 'auto';

    petCanvas = document.createElement('canvas');
    petCanvas.id = 'agy-ui-kit-pet-canvas';
    petCanvas.style.pointerEvents = 'none';
    petCanvas.style.zIndex = '2';
    petCanvas.style.imageRendering = 'auto';

    petHitEl = document.createElement('div');
    petHitEl.id = 'agy-ui-kit-pet-hit';
    petHitEl.title = getMainHitTitle();
    petHitEl.style.position = 'absolute';
    petHitEl.style.left = '0';
    petHitEl.style.top = '0';
    petHitEl.style.pointerEvents = 'auto';
    petHitEl.style.cursor = 'grab';
    petHitEl.style.background = 'transparent';
    petHitEl.style.touchAction = 'none';
    petHitEl.style.userSelect = 'none';
    petHitEl.style.borderRadius = '46% 46% 36% 36%';
    petHitEl.style.zIndex = '2';

    petCtx = petCanvas.getContext('2d');
    propCtx = propCanvas.getContext('2d');

    stageEl.append(propCanvas, petCanvas, petHitEl);
    for (const sub of state.subagents) {
      attachSubagentDom(sub);
    }
    for (const tw of state.stacks) {
      attachTowerBadge(tw);
    }
    document.body.appendChild(stageEl);

    syncContrastFilter();
    if (atlasReady) drawProp();
    syncStagePosition();
    syncMainHitbox();

    petHitEl.addEventListener(
      'pointerdown',
      (e) => {
        const isRightAsLeft = !cfg.enableTestMenu && e.button === 2;
        if (e.button !== 0 && !isRightAsLeft) return;
        if (typeof e.preventDefault === 'function') e.preventDefault();
        closeMenu();
        cancelDuoInteraction();
        cancelEatRecall();
        const ts = Number.isFinite(e?.ts) ? e.ts : performance.now();
        // Preserve airborne catch state so mid-air catch + fling continues throw combo!
        state.caughtAirborne = !state.stackId && (state.y < -4 || state.airPhase === 'flying');
        state.dragging = true;
        state.dragAnimActive = false;
        state.dragPointerId = e.pointerId ?? null;
        state.dragButton = e.button;
        state.movedDuringDrag = false;
        state.lockedUntil = 0;
        state.manualLock = false;
        state.afterOnce = null;
        state.downAt = ts;
        state.lastMoveTs = ts;
        state.dragVx = 0;
        state.dragVy = 0;
        state.vx = 0;
        state.vy = 0;
        state.bounceCount = 0;
        state.pendulumAngle = 0;
        state.pendulumVel = 0;
        state.hoverStackTargetId = null;
        state.wrapPhase = 'none';
        state.wrapAlpha = 1;
        state.wrapTimerMs = 0;
        state.lastActivityAt = Date.now();
        const sr = stageEl.getBoundingClientRect();
        const px = e.clientX - sr.left;
        const py = e.clientY - sr.top;
        state.dragStartPx = px;
        state.dragStartPy = py;
        state.dragOffX = px - state.x;
        state.dragOffY = py - (STAGE_HEIGHT + state.y);
        state.lastPx = px;
        state.lastPy = py;
        state.dragSamples = [{ x: px, y: py, ts }];
        syncMainHitbox();
        if (typeof petHitEl.setPointerCapture === 'function' && e.pointerId != null) {
          try { petHitEl.setPointerCapture(e.pointerId); } catch {}
        }
      },
      { signal: sig }
    );

    const onMainPointerMove = (e) => {
      if (!state.dragging) return;
      if (e.pointerId != null && state.dragPointerId != null && e.pointerId !== state.dragPointerId) return;
      const ts = Number.isFinite(e?.ts) ? e.ts : performance.now();
      const dtMove = Math.max(0.008, Math.min(0.08, (ts - state.lastMoveTs) / 1000));
      const sr = stageEl.getBoundingClientRect();
      const px = e.clientX - sr.left;
      const py = e.clientY - sr.top;
      if (Math.hypot(px - state.dragStartPx, py - state.dragStartPy) > 3 || Math.hypot(px - state.lastPx, py - state.lastPy) > 3) {
        state.movedDuringDrag = true;
        if (state.stackId) {
          detachFromStack('main', { now: ts, forDrag: true });
        }
        if (!state.dragAnimActive) {
          state.dragAnimActive = true;
          if (petCanvas) petCanvas.style.zIndex = '120';
          play(state.form === 'catgirl' ? 'd1_drag' : 'slime_drag', { manual: false });
        }
      }
      pushDragSample(state.dragSamples, px, py, ts);
      const instVx = (px - state.lastPx) / dtMove;
      const instVy = (py - state.lastPy) / dtMove;
      state.dragVx = Math.max(-720, Math.min(720, state.dragVx * 0.52 + instVx * 0.48));
      state.dragVy = Math.max(-620, Math.min(480, state.dragVy * 0.52 + instVy * 0.48));
      if (Math.abs(state.dragVx) > 85) {
        state.facing = state.dragVx > 0 ? 1 : -1;
      }
      if (state.movedDuringDrag || !state.stackId) {
        const pad = getStagePad(state.form);
        const minY = getViewportMinY(state.renderSize);
        state.x = Math.min(Math.max(px - state.dragOffX, pad), Math.max(pad, stageWidth - pad));
        state.y = Math.min(0, Math.max(minY, py - state.dragOffY - STAGE_HEIGHT));
        if (isSlimeForm(state.form)) {
          applyDragHoverFeedback('main', state, ts);
        }
      }
      state.lastPx = px;
      state.lastPy = py;
      state.lastMoveTs = ts;
      syncMainHitbox();
    };

    const endDrag = (e) => {
      if (!state.dragging) return;
      if (e && e.pointerId != null && state.dragPointerId != null && e.pointerId !== state.dragPointerId) return;
      state.dragging = false;
      state.dragPointerId = null;
      const releaseButton = state.dragButton;
      state.dragButton = 0;
      const wasDragAnim = state.dragAnimActive;
      state.dragAnimActive = false;
      state.hoverStackTargetId = null;
      const ts = Number.isFinite(e?.ts) ? e.ts : performance.now();
      const rel = computeReleaseVelocity(state.dragSamples, state.dragVx, state.dragVy, ts, 720, -620, 480);
      state.dragSamples = [];
      state.dragVx = rel.vx;
      state.dragVy = rel.vy;
      const isCatgirl = state.form === 'catgirl';
      if (!state.movedDuringDrag && !wasDragAnim && ts - state.downAt < 250) {
        if (!cfg.enableTestMenu && releaseButton === 2) {
          // Double right-click parity with left double-click (browsers don't emit native dblclick for button=2!)
          if (state.lastRightClickTs > 0 && ts - state.lastRightClickTs < 340) {
            state.lastRightClickTs = 0;
            state.lastActivityAt = Date.now();
            if (petCanvas && !state.stackId) petCanvas.style.zIndex = '2';
            toggleModelStarlightColor();
            syncMainHitbox();
            return;
          }
          state.lastRightClickTs = ts;
        } else {
          state.lastRightClickTs = 0;
        }
        if (state.stackId) {
          const tw = getTowerById(state.stackId);
          if (tw) {
            triggerTowerSquish(tw, 0.78, ts, tw.members.length - 1);
            tw.swayVel += (Math.random() < 0.5 ? -1 : 1) * 0.24;
          }
          spawnParticles('heart', state.x, STAGE_HEIGHT + state.y - 12, 8, 36);
          syncMainHitbox();
          return;
        }
        if (petCanvas) petCanvas.style.zIndex = '2';
        state.caughtAirborne = false;
        state.airPhase = 'none';
        if (isCatgirl) play('d1_cheer', { durationMs: 2200 });
        else play('slime_pet', { durationMs: 2400 });
        syncMainHitbox();
        return;
      }
      state.lastRightClickTs = 0;
      const speed = Math.hypot(rel.vx, rel.vy);
      if (!isCatgirl && speed <= 220) {
        const dropTarget = findStackDropTarget('main', state.x, state.y);
        if (dropTarget) {
          stackSlimeOn('main', dropTarget.targetId, { animate: true, fromX: state.x, fromY: state.y, startMs: ts });
          syncMainHitbox();
          return;
        }
      }
      if (petCanvas) petCanvas.style.zIndex = '2';
      if (state.y < -3 || speed > 75) {
        if (state.stackIgnoreId) {
          state.stackIgnoreUntilMs = Math.max(state.stackIgnoreUntilMs || 0, Math.max(ts, state.lastStepNow || 0) + 220);
        }
        const combo = registerThrowLaunch(ts);
        state.vx = Math.max(-660, Math.min(660, rel.vx * 0.85));
        state.vy = Math.max(-560, Math.min(380, rel.vy * 0.85));
        if (state.y >= -3 && Math.abs(state.vx) > 80) {
          state.vy = Math.min(state.vy, -150);
        }
        const throwDir = classifyThrowDir(state.vx, state.vy);
        state.throwDir = throwDir;
        if (throwDir === 'left') {
          state.facing = -1;
        } else if (throwDir === 'right') {
          state.facing = 1;
        }
        state.bounceCount = 0;
        if (isCatgirl) {
          play('d1_fall_land', { manual: false, airPhase: 'flying', throwDir });
        } else {
          play('slime_bounce', { manual: false, airPhase: 'flying', throwDir });
        }
        spawnComboBurst(combo, state.x, STAGE_HEIGHT + state.y);
      } else {
        // Gently put down on ground -> smooth soft cushion settle
        state.caughtAirborne = false;
        state.y = 0;
        state.vx = 0;
        state.vy = 0;
        state.throwDir = 'up';
        if (isCatgirl) {
          play('d1_fall_land', {
            manual: false,
            airPhase: 'landing',
            impactStrength: 0.35,
            throwDir: 'up',
            onEnd: () => play('d1_idle'),
          });
        } else {
          play('slime_bounce', {
            manual: false,
            airPhase: 'landing',
            impactStrength: 0.35,
            throwDir: 'up',
            onEnd: () => play('slime_idle'),
          });
        }
      }
      syncMainHitbox();
    };
    window.addEventListener('pointermove', onMainPointerMove, { signal: sig });
    window.addEventListener('pointerup', endDrag, { signal: sig });
    window.addEventListener('pointercancel', endDrag, { signal: sig });

    petHitEl.addEventListener(
      'dblclick',
      (e) => {
        e.preventDefault();
        state.lastActivityAt = Date.now();
        toggleModelStarlightColor();
      },
      { signal: sig }
    );

    petHitEl.addEventListener(
      'contextmenu',
      (e) => {
        if (typeof e.preventDefault === 'function') e.preventDefault();
        if (cfg.enableTestMenu) {
          openActionMenu(e.clientX, e.clientY);
        } else {
          closeMenu();
        }
      },
      { signal: sig }
    );

    window.addEventListener('pointerdown', (e) => {
      if (menuEl && !menuEl.contains(e.target)) closeMenu();
    }, { signal: sig });

    const onLayoutSync = () => {
      if (!mounted) return;
      ensureStageAttached();
      syncStagePosition();
      if (!rafId && !document.hidden) {
        lastFrameTs = performance.now();
        state.lastHeartbeatAt = Date.now();
        rafId = requestAnimationFrame(stepFrame);
      }
    };
    window.addEventListener('resize', onLayoutSync, { signal: sig });
    window.addEventListener('focus', onLayoutSync, { signal: sig });
    window.addEventListener('popstate', onLayoutSync, { signal: sig });
    if (typeof document.addEventListener === 'function') {
      document.addEventListener(
        'visibilitychange',
        () => {
          if (!document.hidden && mounted) {
            lastFrameTs = performance.now();
            state.lastHeartbeatAt = Date.now();
            ensureStageAttached();
            syncStagePosition();
            if (!rafId) {
              rafId = requestAnimationFrame(stepFrame);
            }
          }
        },
        { signal: sig }
      );
    }
    if (typeof setTimeout === 'function' && typeof clearTimeout === 'function') {
      const bootSyncTimers = [150, 450, 1000, 2000].map((delayMs) =>
        setTimeout(() => {
          if (mounted) syncStagePosition();
        }, delayMs)
      );
      sig.addEventListener('abort', () => {
        for (const tid of bootSyncTimers) clearTimeout(tid);
      });
    }

    document.addEventListener(
      'input',
      (e) => {
        if (!cfg.autoBehavior || state.dragging || state.manualLock || state.duo || state.stackId || state.eatRecall || isMainAirborne()) return;
        const t = e.target;
        if (!t || (t.tagName !== 'TEXTAREA' && t.tagName !== 'INPUT' && !t.isContentEditable)) return;
        state.lastActivityAt = Date.now();
        const typingHoldMs = cfg.calmMode ? 4500 : 3600;
        if (state.moduleKey === 'c4_sleep' || state.moduleKey === 'slime_idle' || state.moduleKey === 'd1_idle') {
          play(isSlimeForm(state.form) ? 'slime_melt' : 'c3_box', { durationMs: typingHoldMs });
        } else if (state.moduleKey === 'slime_melt' || state.moduleKey === 'c3_box') {
          if (state.lockedUntil > 0) {
            state.lockedUntil = performance.now() + typingHoldMs;
          }
        }
      },
      { capture: true, signal: sig }
    );

    if (typeof ResizeObserver === 'function') {
      resizeObs = new ResizeObserver(() => syncStagePosition());
      resizeObs.observe(document.body);
    }

    if (helpers && typeof helpers.watchHostMutations === 'function') {
      hostObs = helpers.watchHostMutations(() => syncStagePosition(), 250);
    }

    lastFrameTs = performance.now();
    lastStageSyncTs = lastFrameTs;
    rafId = requestAnimationFrame(stepFrame);
  }

  function update(nextCfg = {}) {
    if (nextCfg?.pet && typeof nextCfg.pet === 'object') {
      cfg = { ...cfg, ...nextCfg.pet };
      cfg.enableCatgirl = Boolean(cfg.enableCatgirl);
      cfg.enableTestMenu = Boolean(cfg.enableTestMenu);
      cfg.calmMode = Boolean(cfg.calmMode);
      cfg.slimeTheme = normalizeSlimeTheme(cfg.slimeTheme);
      if (!cfg.enableTestMenu) closeMenu();
      syncHitTooltips();
      if (!cfg.enableCatgirl && state.form === 'catgirl') {
        state.form = 'big_slime';
        play('slime_idle');
      }
      state.renderSize = getFormDisplaySize(state.form);
      syncContrastFilter();
      drawProp();
      syncStagePosition();
    }
  }

  function unmount() {
    mounted = false;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (resizeObs) {
      resizeObs.disconnect();
      resizeObs = null;
    }
    if (anchorResizeObs) {
      try {
        anchorResizeObs.disconnect();
      } catch {}
      anchorResizeObs = null;
    }
    observedAnchorEl = null;
    lastAnchorHref = '';
    lastStageSyncTs = 0;
    lastStageWidth = 0;
    if (hostObs) {
      hostObs.disconnect();
      hostObs = null;
    }
    if (abortCtl) {
      abortCtl.abort();
      abortCtl = null;
    }
    closeMenu();
    cancelDuoInteraction();
    cancelEatRecall();
    clearStackPopups();
    for (let i = state.stacks.length - 1; i >= 0; i--) {
      removeTowerBadge(state.stacks[i]);
    }
    state.stacks.length = 0;
    state.stackId = null;
    state.stackRole = null;
    state.stackTier = 0;
    state.stackSquish = 0;
    state.stackSway = 0;
    state.stackArrive = null;
    state.stackDrop = null;
    state.starRingAlpha = 0;
    state.afterimages.length = 0;
    state.lastSpeedStarMs = 0;
    state.lastAuraSyncMs = 0;
    lastValidAnchorRect = null;
    lastValidAnchorTs = 0;
    lastStageBox = { left: NaN, top: NaN, width: NaN };
    lastKnownLightBg = null;
    state.hostTrackedSubagents.clear();
    state.hostSubagentHydrated = false;
    state.hostConversationId = null;
    state.smoothInit = false;
    state.crossFadeActive = false;
    state.dragButton = 0;
    state.lastRightClickTs = 0;
    for (let i = state.subagents.length - 1; i >= 0; i--) {
      removeSubagentEntity(state.subagents[i]);
    }
    if (stageEl) {
      stageEl.remove();
      stageEl = null;
    }
    if (petHitEl) {
      petHitEl.remove();
      petHitEl = null;
    }
    petCanvas = null;
    petCtx = null;
    propCanvas = null;
    propCtx = null;
    atlasImg = null;
    atlasReady = false;
    eggsImg = null;
    eggsReady = false;
    themedAtlasCache.clear();
    themedEggsAtlasCache.clear();
  }

  function getState() {
    return {
      mounted,
      form: state.form,
      moduleKey: state.moduleKey,
      frameIdx: state.frameIdx,
      facing: state.facing,
      throwDir: state.throwDir,
      throwCombo: state.throwCombo,
      airPhase: state.airPhase,
      x: state.x,
      y: state.y,
      vx: state.vx,
      vy: state.vy,
      wrapAlpha: state.wrapAlpha,
      slimeTheme: cfg.slimeTheme,
      enableCatgirl: cfg.enableCatgirl,
      enableTestMenu: cfg.enableTestMenu,
      hostConversationId: state.hostConversationId,
      hostModelName: state.hostModelName,
      hostModelTheme: state.hostModelTheme,
      hostModelTier: state.hostModelTier,
      colorOverrideMode: state.colorOverrideMode,
      maxTierHalo: state.maxTierHalo,
      starRingAlpha: Number(state.starRingAlpha.toFixed(3)),
      afterimageCount: state.afterimages.length,
      comboPopupCount: state.comboPopups.length,
      smoothScaleX: Number((state.smoothScaleX ?? 1).toFixed(3)),
      smoothScaleY: Number((state.smoothScaleY ?? 1).toFixed(3)),
      smoothOffX: Number((state.smoothOffX ?? 0).toFixed(2)),
      smoothOffY: Number((state.smoothOffY ?? 0).toFixed(2)),
      crossFadeActive: Boolean(state.crossFadeActive),
      hostStatus: state.hostStatus,
      displaySize: cfg.displaySize,
      slimeScale: cfg.slimeScale,
      bigSlimeScale: cfg.bigSlimeScale,
      catgirlScale: cfg.catgirlScale,
      effectiveSize: getFormDisplaySize(state.form),
      subagentCount: state.subagents.length,
      subagents: listSubagents(),
      hasBabySlime: state.subagents.length > 0,
      stacks: getStacks(),
      maxStackHeight: state.stacks.reduce((mx, tw) => Math.max(mx, tw.members.length), 0),
      stackId: state.stackId || null,
      stackRole: state.stackRole || state.eatStackRole || null,
      stackTier: state.stackId ? state.stackTier : 0,
      crownVisible: shouldDrawBigSlimeCrown(state.moduleKey, state.frameIdx) && state.duoCrownAlpha > 0.02,
      eatRecall: state.eatRecall
        ? {
            phase: state.eatRecall.phase,
            currentId: state.eatRecall.currentId,
            remaining: state.eatRecall.queue.length + (state.eatRecall.currentId ? 1 : 0),
            eatenCount: state.eatRecall.eatenCount,
          }
        : null,
      duoInteraction: state.duo
        ? {
            kind: state.duo.kind,
            name: state.duo.name,
            subId: state.duo.subId,
            subIds: state.duo.subIds.slice(),
            subLabels: state.duo.subLabels.slice(),
            phase: state.duo.phase,
          }
        : null,
      duoTransforms: {
        offsetX: state.duoOffsetX,
        offsetY: state.duoOffsetY,
        scaleX: state.duoScaleX,
        scaleY: state.duoScaleY,
        crownAlpha: state.duoCrownAlpha,
      },
      autoBehavior: cfg.autoBehavior,
      calmMode: cfg.calmMode,
      showHabitatProp: cfg.showHabitatProp,
      mountAt: state.mountAt,
      lastHeartbeatAt: state.lastHeartbeatAt,
      renderCount: state.renderCount,
      stepErrorCount: state.stepErrorCount,
      rafActive: Boolean(rafId),
      atlasReady,
      eggsReady,
      stageConnected: isElementConnected(stageEl),
      canvasConnected: isElementConnected(petCanvas),
      canvasWidth: petCanvas ? petCanvas.width : 0,
      canvasHeight: petCanvas ? petCanvas.height : 0,
    };
  }

  return {
    mount,
    update,
    unmount,
    play,
    playRandomEgg,
    throwPet,
    setForm,
    splitBabySlime,
    spawnSubagent,
    updateSubagent,
    dismissSubagent,
    mergeAllSubagents,
    listSubagents,
    triggerDuoInteraction,
    listDuoInteractions,
    stackSlimeOn,
    stackNewSlime,
    triggerBigOnMini,
    unstackSlime,
    unstackAll,
    getStacks,
    computeSpriteFlip,
    transform: triggerTransform,
    evaluateChoreography,
    getBigSlimeCrownAnchor,
    setFacing,
    setSlimeTheme,
    setMaxTierHalo,
    syncHostModel,
    syncHostState,
    toggleModelStarlightColor,
    getThemedAtlas,
    getThemedEggsAtlas,
    resolveContrastFilter,
    syncContrastFilter,
    setScale(sizePx) {
      const n = Math.max(48, Math.min(144, Number(sizePx) || 84));
      cfg.displaySize = n;
      state.renderSize = getFormDisplaySize(state.form);
      drawProp();
      syncStagePosition();
    },
    setPropVisible(v) {
      cfg.showHabitatProp = Boolean(v);
      drawProp();
    },
    setCalmMode(v) {
      cfg.calmMode = Boolean(v);
      state.nextWanderAt = Date.now() + computeNextWanderDelayMs(false);
    },
    listModules() {
      return ACTION_MODULES.map((m) => ({
        id: m.id,
        key: m.key,
        name: m.name,
        form: m.form,
        fps: m.fps,
        frames: m.frames.length,
        loop: m.loop,
      }));
    },
    listEggs() {
      return EGGS.map((e) => ({
        id: e.id,
        key: e.key,
        name: e.name,
        category: e.category,
        anim: e.anim,
        align: e.align,
        frame: Array.isArray(e.frame) ? e.frame.slice() : [0, 0],
      }));
    },
    getState,
  };
};
