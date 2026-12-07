#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const ROOT_DIR = path.resolve(path.dirname(__filename), '..');

const themeCss = fs.readFileSync(path.join(ROOT_DIR, 'ui', 'theme.css'), 'utf8');
const atlasRaw = fs.readFileSync(path.join(ROOT_DIR, 'ui', 'pet-atlas.js'), 'utf8');
const eggsAtlasPath = path.join(ROOT_DIR, 'ui', 'pet-eggs-atlas.js');
const eggsAtlasRaw = fs.existsSync(eggsAtlasPath) ? fs.readFileSync(eggsAtlasPath, 'utf8') : '';
const agySignalsRaw = fs.readFileSync(path.join(ROOT_DIR, 'lib', 'agy-signals.mjs'), 'utf8');
const engineRaw = fs.readFileSync(path.join(ROOT_DIR, 'ui', 'pet-engine.js'), 'utf8');

const atlasScript = atlasRaw.replace(/\bexport\s+const\s+/g, 'const ');
const eggsAtlasScript = eggsAtlasRaw
  ? `${eggsAtlasRaw.replace(/\bexport\s+const\s+/g, 'const ')}\n        return { meta: PET_EGGS_META, dataUri: PET_EGGS_DATA_URI };`
  : '        return null;';
const agySignalsScript = `${agySignalsRaw.replace(/\bexport\s+function\s+/g, 'function ')}\n        return { resolveModelTheme, isMaxModelTier, parseModelSignal };`;

const html = `<!DOCTYPE html>
<html lang="zh-CN" data-agy-ui-kit="preview">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>✦ 小史莱姆 (F3) × 大史莱姆 (Big) × 星空猫娘 (D1) · 19 套动作 + 36 彩蛋 + 无限叠叠乐审阅台</title>
  <style>
    :root {
      --bg: #0e1018;
      --surface: #151824;
      --composer: #1a1e2e;
      --border: rgba(168, 139, 245, 0.24);
      --fg: #eef2ff;
      --muted: #94a3b8;
      --accent: #a88bf5;
      --pink: #ff5c8d;
      --gold: #ffc94a;
    }
    body.light {
      --bg: #f3f6fb;
      --surface: #ffffff;
      --composer: #f8fafd;
      --border: rgba(124, 108, 224, 0.22);
      --fg: #1e1b4b;
      --muted: #64748b;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 20px 24px 48px;
      background: var(--bg);
      color: var(--fg);
      font-family: ui-sans-serif, -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", sans-serif;
      transition: background 180ms ease, color 180ms ease;
    }
    .wrap { max-width: 1180px; margin: 0 auto; display: flex; flex-direction: column; gap: 20px; }
    .hdr {
      display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between;
      gap: 12px; padding-bottom: 14px; border-bottom: 1px solid var(--border);
    }
    h1 { margin: 0; font-size: 18px; letter-spacing: -0.01em; }
    .sub { font-size: 12px; color: var(--muted); margin-top: 4px; }
    .toolbar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; font-size: 12px; }
    .btn {
      padding: 6px 12px; border-radius: 8px; border: 1px solid var(--border);
      background: var(--surface); color: var(--fg); cursor: pointer; font-size: 12px;
      transition: border-color 140ms ease, background 140ms ease;
    }
    .btn:hover { border-color: var(--accent); background: rgba(168, 139, 245, 0.14); }
    .btn.primary {
      border-color: var(--accent); background: rgba(168, 139, 245, 0.22); font-weight: 600;
    }

    /* Interactive AGY Mock Stage */
    .stage-panel {
      background: var(--surface); border: 1px solid var(--border); border-radius: 16px;
      padding: 16px 20px 20px; display: flex; flex-direction: column; gap: 14px;
      overflow: visible;
    }
    .stage-bar {
      display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px;
      font-size: 12px;
    }
    .status-chip {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      padding: 3px 10px; border-radius: 999px;
      background: rgba(168, 139, 245, 0.15); border: 1px solid var(--border);
    }
    .composer-arena {
      padding-top: 230px; padding-bottom: 8px; overflow: visible;
      display: flex; justify-content: center; position: relative;
    }
    .mock-composer {
      width: min(760px, 100%);
      border-radius: 16px;
      border: 1px solid var(--border);
      background: var(--composer);
      padding: 14px 16px 12px;
      box-shadow: 0 8px 28px rgba(0, 0, 0, 0.18);
    }
    .mock-composer textarea {
      width: 100%; border: 0; outline: 0; resize: none; background: transparent;
      color: var(--fg); font-size: 13px; font-family: inherit; line-height: 1.45;
    }
    .mock-composer-foot {
      display: flex; justify-content: space-between; align-items: center;
      margin-top: 8px; font-size: 11px; color: var(--muted);
    }
    .hint { font-size: 12px; color: var(--muted); }

    /* 17-Action Wall */
    .wall-hdr {
      display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px;
    }
    .wall-hdr h2 { margin: 0; font-size: 15px; }
    .grid {
      display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 14px;
    }
    .card {
      background: var(--surface); border: 1px solid var(--border); border-radius: 14px;
      padding: 12px; display: flex; flex-direction: column; align-items: center; gap: 8px;
      transition: border-color 140ms ease, transform 140ms ease;
    }
    .card:hover { border-color: var(--accent); transform: translateY(-1px); }
    .card-top {
      width: 100%; display: flex; justify-content: space-between; align-items: center;
      font-size: 11px; color: var(--muted);
    }
    .badge {
      padding: 2px 7px; border-radius: 999px; font-family: ui-monospace, monospace;
      background: rgba(168, 139, 245, 0.16); color: var(--accent); font-weight: 600;
    }
    .badge.slime { background: rgba(124, 147, 245, 0.18); color: #8ea5ff; }
    .badge.big_slime { background: rgba(255, 201, 74, 0.22); color: #ffd859; }
    .badge.catgirl { background: rgba(255, 92, 141, 0.16); color: #ff7ba5; }
    .badge.both { background: rgba(255, 201, 74, 0.18); color: #ffd063; }
    .badge.cozy { background: rgba(125, 211, 252, 0.18); color: #7dd3fc; }
    .badge.food { background: rgba(251, 146, 60, 0.20); color: #fdba74; }
    .badge.cosmic { background: rgba(192, 132, 252, 0.22); color: #d8b4fe; }
    .badge.playful { background: rgba(74, 222, 128, 0.18); color: #86efac; }
    .card-stage {
      border-radius: 10px;
      background: radial-gradient(circle at 50% 80%, rgba(168, 139, 245, 0.16), transparent 72%);
      overflow: hidden;
    }
    .card canvas {
      display: block;
      background: transparent;
      image-rendering: auto;
      cursor: pointer;
    }
    .card-title { font-size: 13px; font-weight: 600; text-align: center; }
    .card-meta { font-size: 11px; color: var(--muted); font-family: ui-monospace, monospace; }
    .card-actions { display: flex; gap: 6px; width: 100%; }
    .card-actions button {
      flex: 1; padding: 4px 6px; border-radius: 7px; border: 1px solid var(--border);
      background: transparent; color: var(--fg); font-size: 11px; cursor: pointer;
    }
    .card-actions button:hover { border-color: var(--accent); background: rgba(168, 139, 245, 0.16); }

    /* Embedded AGY UI Kit Pet CSS */
    ${themeCss}
  </style>
</head>
<body>
  <div class="wrap">
    <header class="hdr">
      <div>
        <h1>✦ 星灵大史莱姆 (Big F3) · AGY 实时联动审阅台 v2.2（256px Retina HD · 活泼随机彩蛋与互动 · 完整测试菜单 · 5段自然吃掉）</h1>
        <div class="sub">离线测试版审阅台（保留完整右键测试菜单与全量调试按钮） · 正式版默认活泼自动随机触发大小互动与 36 款彩蛋，右键等同左键无特殊菜单 · 256×256 Retina 超采画质与 60fps 跨模组丝滑融合</div>
      </div>
      <div class="toolbar">
        <button id="btn-theme" class="btn">切换深 / 浅背景</button>
        <button id="btn-star-ring" class="btn" type="button">👑 最高档位超频：关</button>
        <button id="btn-calm" class="btn" type="button">性格：活泼</button>
        <button id="btn-facing" class="btn" type="button">朝向：→ 朝右</button>
        <button id="btn-prop" class="btn">昼夜摆件：开</button>
        <label class="toolbar">
          桌宠尺寸
          <select id="sel-size" class="btn">
            <option value="64">64px（紧凑：大史莱姆 84px / 小史莱姆 51px）</option>
            <option value="84" selected>84px（推荐：大史莱姆 111px / 小史莱姆 67px）</option>
            <option value="108">108px（大图：大史莱姆 143px / 小史莱姆 86px）</option>
            <option value="128">128px（超大：大史莱姆 169px / 小史莱姆 102px）</option>
          </select>
        </label>
      </div>
    </header>

    <!-- 1:1 AGY Live Composer Interactive Stage -->
    <section class="stage-panel">
      <div class="stage-bar">
        <span id="live-state" class="status-chip">当前运行：M01 待机果冻呼吸 (大史莱姆)</span>
        <div class="toolbar">
          <button id="btn-form-big" class="btn primary" type="button">大史莱姆 Big</button>
          <button id="btn-form-slime" class="btn" type="button">小史莱姆 F3</button>
          <button id="btn-form-catgirl" class="btn" type="button" style="display:none">全身猫娘 D1</button>
          <button id="btn-split" class="btn" type="button">✦ 分裂子代理</button>
          <button id="btn-duo" class="btn" type="button">💞 大小互动</button>
          <button id="btn-stack-add" class="btn" type="button">🥞 叠叠乐 +1</button>
          <button id="btn-big-on-mini" class="btn" type="button">💦 大压小</button>
          <button id="btn-unstack" class="btn" type="button">💥 拆散塔</button>
          <button id="btn-merge-all" class="btn" type="button">😋 吃掉收回</button>
          <button id="btn-random-egg" class="btn" type="button">🎲 随机彩蛋</button>
        </div>
        <div class="toolbar">
          <label class="toolbar">
            模拟 AGY 模型
            <select id="sel-agy-model" class="btn">
              <option value="gemini-3-pro" selected>Starlight (彩 · 默认)</option>
              <option value="gemini-4-hydrogen">Hydrogen (青)</option>
              <option value="gemini-4-carbon">Carbon (黑)</option>
              <option value="gemini-4-neon">Neon (白)</option>
            </select>
          </label>
          <button id="btn-sim-xhigh" class="btn" type="button">XHigh 最高档：关</button>
          <button id="btn-sim-sub-start" class="btn" type="button">✦ 模拟子代理开工</button>
          <button id="btn-sim-sub-deliver" class="btn" type="button">😋 交付被吃</button>
        </div>
        <div class="toolbar">
          <button id="btn-throw-up" class="btn" type="button">↑ 向上抛</button>
          <button id="btn-throw-left" class="btn" type="button">← 向左抛</button>
          <button id="btn-throw-right" class="btn" type="button">→ 向右抛</button>
          <button id="btn-theme-starlight" class="btn primary" type="button">✦ 星光</button>
          <button id="btn-theme-hydrogen" class="btn" type="button">● 青</button>
          <button id="btn-theme-carbon" class="btn" type="button">● 黑</button>
          <button id="btn-theme-neon" class="btn" type="button">● 白</button>
        </div>
        <span class="hint">操作：<strong>双击大史莱姆切换「星光彩色 ↔ 当前模型色」</strong> · <strong>开启「👑 最高档位超频」体验棱镜星冠升阶、呼吸星辉轮廓与 +18% 星速残影</strong> · <strong>点「✦ 模拟子代理开工 / 😋 交付被吃」体验双向奔赴大压小吃掉！</strong></span>
      </div>
      <div class="composer-arena">
        <div class="mock-composer">
          <textarea data-testid="agent-input-box" rows="2" placeholder="在这里随便敲几个字试试——大/小史莱姆会融化趴边偷看（M03）…"></textarea>
          <div class="mock-composer-foot">
            <span>模拟 Antigravity 输入框（1:1 真实挂载锚点）</span>
            <span id="mock-model-label">Gemini 3 Pro · Starlight</span>
          </div>
        </div>
      </div>
    </section>

    <!-- 19-Action Simultaneous Animation Wall -->
    <section class="wall-hdr">
      <h2>19 套核心动作模组 + 4 款摆件，共 116 帧（256px Retina HD · 三形态 · 贴头皇冠 · M19 叠叠乐 · 持久化子代理）</h2>
      <div class="toolbar">
        <button id="btn-smooth" class="btn primary">60fps 弹簧微动：开</button>
        <button id="btn-pause" class="btn">暂停 / 播放</button>
        <button id="btn-prev" class="btn">◀ 上一帧</button>
        <button id="btn-next" class="btn">下一帧 ▶</button>
        <label class="toolbar">速度 <input id="rng-speed" type="range" min="0.25" max="2" step="0.25" value="1" /> <span id="lbl-speed">1.0x</span></label>
      </div>
    </section>
    <div id="grid" class="grid"></div>

    <!-- 36-Easter-Egg Interactive Showcase Wall -->
    <section id="eggs-section" class="wall-hdr" style="margin-top: 12px; padding-top: 16px; border-top: 1px solid var(--border);">
      <h2>36 款史莱姆彩蛋形象（E01–E36 · 60fps 专属微动 + 4 款配色同步 + 点击上舞台试播）</h2>
      <div class="toolbar">
        <button id="egg-filter-all" class="btn primary" type="button">全部 36 款</button>
        <button id="egg-filter-cozy" class="btn" type="button">慵懒治愈 (E01–E09)</button>
        <button id="egg-filter-food" class="btn" type="button">吃货甜点 (E10–E18)</button>
        <button id="egg-filter-cosmic" class="btn" type="button">星空魔法 (E19–E27)</button>
        <button id="egg-filter-playful" class="btn" type="button">摸鱼整活 (E28–E36)</button>
      </div>
    </section>
    <div id="egg-grid" class="grid"></div>
  </div>

  <script>
    (async () => {
      // 1. Load embedded offline lossless WebP atlases (108-frame core + 36-egg showcase)
      const ATLAS = (() => {
${atlasScript}
        return { meta: PET_ATLAS_META, dataUri: PET_ATLAS_DATA_URI };
      })();
      const EGGS_ATLAS = (() => {
${eggsAtlasScript}
      })();
      const AGY_SIGNALS = (() => {
${agySignalsScript}
      })();

      // 2. Boot the exact same Clean-Room pet-engine.js used inside AGY
      const createPetEngine = (() => {
${engineRaw}
      })();

      const pet = createPetEngine({
        meta: { version: '2.2.0', styleId: 'agy-ui-kit-style' },
        atlasMeta: ATLAS.meta,
        atlasDataUri: ATLAS.dataUri,
        eggsAtlas: EGGS_ATLAS,
        agySignals: AGY_SIGNALS,
        config: {
          pet: {
            enabled: true,
            initialForm: 'big_slime',
            enableCatgirl: false,
            enableTestMenu: true,
            displaySize: 84,
            slimeScale: 0.80,
            bigSlimeScale: 1.32,
            catgirlScale: 1.28,
            slimeTheme: 'starlight',
            showHabitatProp: true,
            autoBehavior: true,
            calmMode: false,
            idleSleepSec: 90,
          },
        },
        helpers: {},
      });
      pet.mount();
      window.__reviewPet = pet;

      const liveStateEl = document.getElementById('live-state');
      const btnStarRing = document.getElementById('btn-star-ring');
      const btnCalm = document.getElementById('btn-calm');
      const btnFacing = document.getElementById('btn-facing');
      const btnSplit = document.getElementById('btn-split');
      const btnDuo = document.getElementById('btn-duo');
      const btnStackAdd = document.getElementById('btn-stack-add');
      const btnBigOnMini = document.getElementById('btn-big-on-mini');
      const btnUnstack = document.getElementById('btn-unstack');
      const btnMergeAll = document.getElementById('btn-merge-all');
      const btnRandomEgg = document.getElementById('btn-random-egg');
      const selAgyModel = document.getElementById('sel-agy-model');
      const btnSimXhigh = document.getElementById('btn-sim-xhigh');
      const btnSimSubStart = document.getElementById('btn-sim-sub-start');
      const btnSimSubDeliver = document.getElementById('btn-sim-sub-deliver');
      const mockModelLabel = document.getElementById('mock-model-label');
      const formBtns = {
        slime: document.getElementById('btn-form-slime'),
        big_slime: document.getElementById('btn-form-big'),
        catgirl: document.getElementById('btn-form-catgirl'),
      };
      const themeBtns = {
        starlight: document.getElementById('btn-theme-starlight'),
        hydrogen: document.getElementById('btn-theme-hydrogen'),
        carbon: document.getElementById('btn-theme-carbon'),
        neon: document.getElementById('btn-theme-neon'),
      };
      let previewFacing = 1;
      let activeSlimeTheme = 'starlight';
      const runners = [];
      const eggRunners = [];
      const modByKey = new Map(ATLAS.meta.modules.map((m) => [m.key, m]));
      const eggByKey = new Map((EGGS_ATLAS?.meta?.eggs || []).map((e) => [e.key, e]));
      const syncCalmBtn = (isCalm) => {
        btnCalm.textContent = isCalm ? '性格：安静' : '性格：活泼';
        btnCalm.classList.toggle('primary', isCalm);
      };
      syncCalmBtn(pet.getState().calmMode);
      const syncFormBtns = (form) => {
        for (const [k, b] of Object.entries(formBtns)) {
          if (b) b.classList.toggle('primary', k === form);
        }
      };
      const syncFacingBtn = (face) => {
        const isLeft = face < 0;
        previewFacing = isLeft ? -1 : 1;
        btnFacing.textContent = isLeft ? '朝向：← 朝左' : '朝向：→ 朝右';
        btnFacing.classList.toggle('primary', isLeft);
      };
      const syncCardFilters = () => {
        const isLight = document.body.classList.contains('light');
        for (const r of runners) {
          const cardForm = r.mod.form === 'slime' || r.mod.form === 'big_slime' ? 'slime' : 'catgirl';
          const nextF = pet.resolveContrastFilter(cardForm, activeSlimeTheme, isLight);
          if (r.cv.style.filter !== nextF) r.cv.style.filter = nextF;
        }
        const eggFilter = pet.resolveContrastFilter('slime', activeSlimeTheme, isLight);
        for (const er of eggRunners) {
          if (er.cv.style.filter !== eggFilter) er.cv.style.filter = eggFilter;
        }
      };
      const syncThemeBtns = (theme) => {
        activeSlimeTheme = theme || 'starlight';
        for (const [k, b] of Object.entries(themeBtns)) {
          if (b) b.classList.toggle('primary', k === activeSlimeTheme);
        }
        syncCardFilters();
      };
      setInterval(() => {
        const st = pet.getState();
        const m = modByKey.get(st.moduleKey);
        const eg = eggByKey.get(st.moduleKey);
        const formLabel =
          st.form === 'big_slime' ? '大史莱姆' : st.form === 'slime' ? '小史莱姆 F3' : '猫娘 D1';
        const dirTag =
          (st.moduleKey === 'slime_bounce' || st.moduleKey === 'd1_fall_land') && st.airPhase !== 'none'
            ? ' · ' + (st.throwDir === 'left' ? '←向左抛' : st.throwDir === 'right' ? '→向右抛' : '↑向上抛')
            : '';
        const modeTag = st.calmMode ? '安静' : '活泼';
        const subTag = st.subagentCount > 0 ? ' · ✦ 子代理 ×' + st.subagentCount : '';
        const anyCrushedStack = Array.isArray(st.stacks) && st.stacks.some((tw) => tw.crushed);
        const stackTag =
          st.maxStackHeight >= 2
            ? (anyCrushedStack ? ' · 💦 大压小！×' : ' · 🥞 叠叠乐 ×') + st.maxStackHeight
            : '';
        const eatTag = st.eatRecall
          ? (st.eatRecall.phase === 'burp'
              ? ' · 😋 吃饱满足！'
              : ' · 😋 大压小吃掉 (剩 ' + st.eatRecall.remaining + ' 只)')
          : '';
        let duoTag = '';
        if (st.duoInteraction) {
          const labels = Array.isArray(st.duoInteraction.subLabels) ? st.duoInteraction.subLabels : [];
          const who =
            st.duoInteraction.kind === 'sync_hop' && labels.length >= 2
              ? '全部 ' + labels.length + ' 只'
              : labels.length >= 2
                ? labels.join(' & ')
                : labels[0] || st.duoInteraction.subId || '';
          duoTag = ' · 💞 大小互动：' + st.duoInteraction.name + (who ? ' (' + who + ')' : '');
        }
        const comboTag = st.throwCombo >= 2 ? ' · 🔥 ' + st.throwCombo + 'x 连击' : '';
        const haloTag = st.maxTierHalo ? ' · 👑 极速超频' : '';
        const actLabel = eg ? eg.id + ' ' + eg.name + ' [彩蛋]' : (m ? m.id + ' ' + m.name : st.moduleKey);
        liveStateEl.textContent =
          '当前运行：' + actLabel + ' (' + formLabel + ' · ' + modeTag + haloTag + dirTag + subTag + stackTag + eatTag + duoTag + comboTag + ')';
        if (btnMergeAll) {
          btnMergeAll.textContent = st.subagentCount > 0 ? '😋 吃掉收回 (' + st.subagentCount + ')' : '😋 吃掉收回';
        }
        if (btnStarRing) {
          btnStarRing.textContent = st.maxTierHalo ? '👑 最高档位超频：开' : '👑 最高档位超频：关';
          btnStarRing.classList.toggle('primary', Boolean(st.maxTierHalo));
        }
        if (btnSimXhigh) {
          btnSimXhigh.textContent = st.maxTierHalo ? 'XHigh 最高档：开' : 'XHigh 最高档：关';
          btnSimXhigh.classList.toggle('primary', Boolean(st.maxTierHalo));
        }
        syncCalmBtn(Boolean(st.calmMode));
        syncFormBtns(st.form);
        syncFacingBtn(st.facing);
        syncThemeBtns(st.slimeTheme);
      }, 200);

      for (const [formKey, btnEl] of Object.entries(formBtns)) {
        btnEl.addEventListener('click', () => {
          pet.setForm(formKey);
          syncFormBtns(formKey);
        });
      }
      btnSplit.addEventListener('click', () => {
        pet.splitBabySlime();
        syncFormBtns('big_slime');
      });
      btnDuo.addEventListener('click', () => {
        pet.triggerDuoInteraction();
        syncFormBtns('big_slime');
      });
      btnStackAdd.addEventListener('click', () => {
        pet.stackNewSlime();
        syncFormBtns(pet.getState().form);
      });
      btnBigOnMini.addEventListener('click', () => {
        pet.triggerBigOnMini();
        syncFormBtns('big_slime');
      });
      btnUnstack.addEventListener('click', () => {
        pet.unstackAll();
      });
      btnMergeAll.addEventListener('click', () => {
        pet.mergeAllSubagents();
      });
      btnRandomEgg.addEventListener('click', () => {
        pet.playRandomEgg({ manual: true, durationMs: 6500 });
      });

      document.getElementById('btn-throw-up').addEventListener('click', () => {
        pet.throwPet('up');
        syncFacingBtn(pet.getState().facing);
      });
      document.getElementById('btn-throw-left').addEventListener('click', () => {
        pet.throwPet('left');
        syncFacingBtn(pet.getState().facing);
      });
      document.getElementById('btn-throw-right').addEventListener('click', () => {
        pet.throwPet('right');
        syncFacingBtn(pet.getState().facing);
      });

      document.getElementById('btn-theme').addEventListener('click', () => {
        document.body.classList.toggle('light');
        pet.syncContrastFilter();
        syncCardFilters();
      });

      // Live AGY Model / Tier & Active Subagent Delivery Simulator
      const simSubPool = [
        { id: 'sim-stack-dev', label: 'stack-dev', model: 'gemini-4-neon-xhigh' },
        { id: 'sim-verifier', label: 'verifier', model: 'gemini-4-hydrogen' },
        { id: 'sim-researcher', label: 'Codebase Researcher', model: 'gemini-4-carbon' },
        { id: 'sim-atlas', label: 'atlas-builder', model: 'gemini-3-pro' },
      ];
      const simSubActive = new Map();
      let simSubSeq = 0;
      let simXhigh = false;

      const buildSimModelString = () => {
        const base = selAgyModel ? selAgyModel.value : 'gemini-3-pro';
        return simXhigh ? base + '-xhigh' : base;
      };
      const pushSimHostState = () => {
        const modelName = buildSimModelString();
        const parsed = AGY_SIGNALS.parseModelSignal(modelName);
        if (mockModelLabel) {
          mockModelLabel.textContent = modelName + (parsed.isMaxTier ? ' · XHigh 👑' : '');
        }
        const subagents = [];
        for (const [sid, rec] of simSubActive.entries()) {
          subagents.push({
            id: sid,
            label: rec.label,
            model: rec.model,
            theme: AGY_SIGNALS.resolveModelTheme(rec.model),
            active: rec.active,
            kind: 'swarm',
          });
        }
        pet.syncHostState({
          conversationId: 'preview-sim',
          modelName,
          modelTheme: parsed.theme,
          isMaxTier: parsed.isMaxTier,
          subagents,
        });
      };
      // Hydrate simulator baseline once (empty active list) so first simulated start triggers split!
      pet.syncHostState({ conversationId: 'preview-sim', modelName: 'gemini-3-pro', isMaxTier: false, subagents: [] });

      if (btnStarRing) {
        btnStarRing.addEventListener('click', () => {
          simXhigh = !pet.getState().maxTierHalo;
          pet.setMaxTierHalo(simXhigh);
          if (mockModelLabel) {
            mockModelLabel.textContent = buildSimModelString() + (simXhigh ? ' · XHigh 👑' : '');
          }
        });
      }
      if (selAgyModel) {
        selAgyModel.addEventListener('change', () => {
          const modelName = buildSimModelString();
          const parsed = AGY_SIGNALS.parseModelSignal(modelName);
          pet.syncHostModel({ modelName, tier: simXhigh ? 'xhigh' : '', isMaxTier: parsed.isMaxTier });
          if (mockModelLabel) {
            mockModelLabel.textContent = modelName + (parsed.isMaxTier ? ' · XHigh 👑' : '');
          }
        });
      }
      if (btnSimXhigh) {
        btnSimXhigh.addEventListener('click', () => {
          simXhigh = !pet.getState().maxTierHalo;
          const modelName = buildSimModelString();
          pet.syncHostModel({ modelName, tier: simXhigh ? 'xhigh' : '', isMaxTier: simXhigh });
          if (mockModelLabel) {
            mockModelLabel.textContent = modelName + (simXhigh ? ' · XHigh 👑' : '');
          }
        });
      }
      if (btnSimSubStart) {
        btnSimSubStart.addEventListener('click', () => {
          const tpl = simSubPool[simSubSeq % simSubPool.length];
          simSubSeq += 1;
          const sid = simSubActive.get(tpl.id)?.active ? tpl.id + '-' + simSubSeq : tpl.id;
          simSubActive.set(sid, { label: tpl.label, model: tpl.model, active: true });
          pushSimHostState();
        });
      }
      if (btnSimSubDeliver) {
        btnSimSubDeliver.addEventListener('click', () => {
          for (const [sid, rec] of simSubActive.entries()) {
            if (rec.active) {
              simSubActive.set(sid, { ...rec, active: false });
              pushSimHostState();
              return;
            }
          }
          // Fallback: eat any manual subagent if none from simulator are active
          pet.mergeAllSubagents();
        });
      }
      btnCalm.addEventListener('click', () => {
        const nextCalm = !pet.getState().calmMode;
        pet.setCalmMode(nextCalm);
        syncCalmBtn(nextCalm);
      });
      btnFacing.addEventListener('click', () => {
        const nextFace = pet.getState().facing < 0 ? 'right' : 'left';
        pet.setFacing(nextFace);
        syncFacingBtn(nextFace === 'left' ? -1 : 1);
      });
      for (const [themeKey, btnEl] of Object.entries(themeBtns)) {
        btnEl.addEventListener('click', () => {
          pet.setSlimeTheme(themeKey);
          syncThemeBtns(themeKey);
        });
      }
      let propOn = true;
      document.getElementById('btn-prop').addEventListener('click', (e) => {
        propOn = !propOn;
        pet.setPropVisible(propOn);
        e.target.textContent = '昼夜摆件：' + (propOn ? '开' : '关');
      });
      document.getElementById('sel-size').addEventListener('change', (e) => {
        pet.setScale(Number(e.target.value));
      });

      // 3. Build 18-Action + Props simultaneous review wall
      const img = new Image();
      img.src = ATLAS.dataUri;
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = reject;
      });

      const CELL = ATLAS.meta.cellSize || 256;
      const WALL_DPR = Math.min(window.devicePixelRatio || 1, 3);
      const DIRECTIONAL_KEYS = new Set([
        'slime_hop',
        'slime_drag',
        'slime_bounce',
        'd1_walk',
        'd1_work',
        'c2_moon',
        'd1_drag',
        'd1_fall_land',
        'big_slime_split',
      ]);
      const grid = document.getElementById('grid');
      let paused = false;
      let smoothMode = true;
      let speedMul = 1;

      const btnSmooth = document.getElementById('btn-smooth');
      btnSmooth.addEventListener('click', () => {
        smoothMode = !smoothMode;
        for (const r of runners) {
          r.fadeAccMs = 999;
          r.prevIdx = r.lastIdx;
          if (!smoothMode) r.particles.length = 0;
        }
        btnSmooth.textContent = smoothMode ? '60fps 弹簧微动：开' : '60fps 弹簧微动：关（纯原帧）';
        btnSmooth.classList.toggle('primary', smoothMode);
      });
      const btnPause = document.getElementById('btn-pause');
      btnPause.addEventListener('click', () => {
        paused = !paused;
        btnPause.textContent = paused ? '继续播放' : '暂停 / 播放';
      });
      document.getElementById('btn-prev').addEventListener('click', () => {
        paused = true;
        btnPause.textContent = '继续播放';
        for (const r of runners) {
          r.particles.length = 0;
          r.manualIdx = (r.lastIdx - 1 + r.mod.frames.length) % r.mod.frames.length;
          r.prevIdx = r.manualIdx;
          r.fadeAccMs = 999;
        }
      });
      document.getElementById('btn-next').addEventListener('click', () => {
        paused = true;
        btnPause.textContent = '继续播放';
        for (const r of runners) {
          r.particles.length = 0;
          r.manualIdx = (r.lastIdx + 1) % r.mod.frames.length;
          r.prevIdx = r.manualIdx;
          r.fadeAccMs = 999;
        }
      });
      document.getElementById('rng-speed').addEventListener('input', (e) => {
        speedMul = Number(e.target.value) || 1;
        document.getElementById('lbl-speed').textContent = speedMul.toFixed(2).replace(/0$/, '') + 'x';
      });

      for (const mod of ATLAS.meta.modules) {
        const card = document.createElement('div');
        card.className = 'card';

        const top = document.createElement('div');
        top.className = 'card-top';
        const badge = document.createElement('span');
        badge.className = 'badge ' + mod.form;
        badge.textContent = mod.id;
        const formTag = document.createElement('span');
        formTag.textContent =
          mod.form === 'big_slime' ? '大史莱姆' :
          mod.form === 'slime' ? 'F3 史莱姆' :
          mod.form === 'catgirl' ? 'D1 猫娘' :
          mod.form === 'both' ? 'C1 双形态' : '昼夜摆件';
        top.append(badge, formTag);

        const cv = document.createElement('canvas');
        cv.width = Math.round(160 * WALL_DPR);
        cv.height = Math.round(148 * WALL_DPR);
        cv.style.width = '160px';
        cv.style.height = '148px';
        cv.title = '点击发送到上方模拟 AGY 舞台试播';
        const ctx = cv.getContext('2d');
        ctx.setTransform(WALL_DPR, 0, 0, WALL_DPR, 0, 0);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';

        const title = document.createElement('div');
        title.className = 'card-title';
        title.textContent = mod.name;

        const meta = document.createElement('div');
        meta.className = 'card-meta';
        meta.textContent = '帧 1/' + mod.frames.length + ' · ' + mod.fps + ' fps';

        const actions = document.createElement('div');
        actions.className = 'card-actions';
        if (mod.id !== 'PROPS') {
          const playBtn = document.createElement('button');
          playBtn.type = 'button';
          const isLockedD1 = !pet.getState().enableCatgirl && (mod.form === 'catgirl' || mod.key === 'star_transform');
          playBtn.textContent = isLockedD1 ? '🔒 D1 暂存形态（卡片预览）' : '▶ 在上方舞台试播';
          if (isLockedD1) {
            playBtn.disabled = true;
          } else {
            const trigger = () => {
              if (mod.key === 'star_transform') pet.transform();
              else if (mod.key === 'big_slime_split') pet.splitBabySlime();
              else {
                const oneShotDur =
                  mod.key === 'slime_bounce' || mod.key === 'd1_fall_land'
                    ? 3000
                    : mod.key === 'slime_shock'
                      ? 2500
                      : mod.loop ? 0 : 1600;
                pet.play(mod.key, { manual: true, durationMs: oneShotDur });
              }
              window.scrollTo({ top: 0, behavior: 'smooth' });
            };
            playBtn.addEventListener('click', trigger);
            cv.addEventListener('click', trigger);
          }
          actions.appendChild(playBtn);
        } else {
          const propNames = ['星杯奶茶', '弯月夜灯', '星星瓶', '小史莱姆'];
          const infoBtn = document.createElement('button');
          infoBtn.type = 'button';
          infoBtn.textContent = propNames.join(' / ');
          infoBtn.disabled = true;
          actions.appendChild(infoBtn);
        }

        const stageWrap = document.createElement('div');
        stageWrap.className = 'card-stage';
        stageWrap.appendChild(cv);

        card.append(top, stageWrap, title, meta, actions);
        grid.appendChild(card);
        runners.push({ mod, cv, ctx, elapsedMs: 0, manualIdx: null, lastIdx: 0, prevIdx: 0, fadeAccMs: 999, meta, particles: [], emitAcc: 0 });
      }

      // 4. Build 36-Easter-Egg Interactive Showcase Wall (E01-E36)
      let eggsImg = null;
      const EGG_CELL = EGGS_ATLAS?.meta?.cellSize || 256;
      const eggGrid = document.getElementById('egg-grid');
      const eggsSection = document.getElementById('eggs-section');
      const CAT_LABELS = { cozy: '慵懒治愈', food: '吃货甜点', cosmic: '星空魔法', playful: '摸鱼整活' };
      const ANIM_LABELS = {
        bath: '泡泡浴', bubble: '漂浮泡泡', steam: '热气腾腾', sleep: '熟睡呼呼',
        float: '失重悬浮', magic: '星光魔法', music: '律动音符', type: '敲键盘',
        breeze: '清风拂面', smoke: '忍者烟雾', cozy: '果冻微动',
      };
      let activeEggFilter = 'all';
      const eggFilterBtns = {
        all: document.getElementById('egg-filter-all'),
        cozy: document.getElementById('egg-filter-cozy'),
        food: document.getElementById('egg-filter-food'),
        cosmic: document.getElementById('egg-filter-cosmic'),
        playful: document.getElementById('egg-filter-playful'),
      };
      const applyEggFilter = (cat) => {
        activeEggFilter = cat;
        for (const [k, b] of Object.entries(eggFilterBtns)) {
          if (b) b.classList.toggle('primary', k === cat);
        }
        for (const er of eggRunners) {
          er.card.style.display = cat === 'all' || er.egg.category === cat ? '' : 'none';
        }
      };
      for (const [catKey, bEl] of Object.entries(eggFilterBtns)) {
        if (bEl) bEl.addEventListener('click', () => applyEggFilter(catKey));
      }

      if (EGGS_ATLAS && EGGS_ATLAS.dataUri && Array.isArray(EGGS_ATLAS.meta?.eggs) && EGGS_ATLAS.meta.eggs.length > 0) {
        eggsImg = new Image();
        eggsImg.src = EGGS_ATLAS.dataUri;
        await new Promise((resolve, reject) => {
          eggsImg.onload = resolve;
          eggsImg.onerror = reject;
        });

        for (const egg of EGGS_ATLAS.meta.eggs) {
          const card = document.createElement('div');
          card.className = 'card';
          card.setAttribute('data-egg-id', egg.id);
          card.setAttribute('data-egg-category', egg.category || 'cozy');

          const top = document.createElement('div');
          top.className = 'card-top';
          const badge = document.createElement('span');
          badge.className = 'badge ' + (egg.category || 'cozy');
          badge.textContent = egg.id;
          const catTag = document.createElement('span');
          catTag.textContent = CAT_LABELS[egg.category] || '彩蛋';
          top.append(badge, catTag);

          const cv = document.createElement('canvas');
          cv.width = Math.round(160 * WALL_DPR);
          cv.height = Math.round(140 * WALL_DPR);
          cv.style.width = '160px';
          cv.style.height = '140px';
          cv.title = '点击发送到上方舞台播放彩蛋：' + egg.name;
          const ctx = cv.getContext('2d');
          ctx.setTransform(WALL_DPR, 0, 0, WALL_DPR, 0, 0);
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';

          const title = document.createElement('div');
          title.className = 'card-title';
          title.textContent = egg.name;

          const meta = document.createElement('div');
          meta.className = 'card-meta';
          meta.textContent = (ANIM_LABELS[egg.anim] || '60fps微动') + ' · ' + EGG_CELL + 'px HD';

          const actions = document.createElement('div');
          actions.className = 'card-actions';
          const playBtn = document.createElement('button');
          playBtn.type = 'button';
          playBtn.textContent = '▶ 舞台试播';
          const triggerEgg = () => {
            pet.play(egg.id, { manual: true, durationMs: 6500 });
            window.scrollTo({ top: 0, behavior: 'smooth' });
          };
          playBtn.addEventListener('click', triggerEgg);
          cv.addEventListener('click', triggerEgg);
          actions.appendChild(playBtn);

          const stageWrap = document.createElement('div');
          stageWrap.className = 'card-stage';
          stageWrap.appendChild(cv);

          card.append(top, stageWrap, title, meta, actions);
          eggGrid.appendChild(card);
          eggRunners.push({ egg, card, cv, ctx, elapsedMs: Math.random() * 1500, particles: [], emitAcc: 0 });
        }
      } else if (eggsSection) {
        eggsSection.style.display = 'none';
      }
      syncCardFilters();

      function drawCardPixelParticle(ctx, p) {
        ctx.globalAlpha = Math.max(0, Math.min(1, p.life));
        ctx.fillStyle = p.color;
        const rx = Math.round(p.x);
        const ry = Math.round(p.y);
        if (p.kind === 'heart') {
          ctx.fillRect(rx - 3, ry - 2, 2, 2);
          ctx.fillRect(rx + 1, ry - 2, 2, 2);
          ctx.fillRect(rx - 3, ry, 6, 2);
          ctx.fillRect(rx - 1, ry + 2, 2, 2);
        } else if (p.kind === 'z') {
          ctx.font = 'bold 12px ui-monospace, monospace';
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

      let last = performance.now();
      function loop(now) {
        const dtMs = Math.min(60, Math.max(1, now - last));
        const dt = dtMs / 1000;
        last = now;
        for (const r of runners) {
          if (!paused) {
            r.manualIdx = null;
            r.elapsedMs += dtMs * speedMul;
          }
          const rawFrameIdx =
            r.manualIdx !== null
              ? r.manualIdx
              : Math.floor((r.elapsedMs / 1000) * Math.max(1, r.mod.fps || 4)) % r.mod.frames.length;
          const ch =
            smoothMode && r.mod.id !== 'PROPS' && r.manualIdx === null
              ? pet.evaluateChoreography(r.mod.key, r.elapsedMs, { isPreview: true, previewFacing })
              : {
                  frameIdx: rawFrameIdx,
                  scaleX: 1,
                  scaleY: 1,
                  offsetX: 0,
                  offsetY: 0,
                  rotate: 0,
                  pivotY: 1,
                  emitParticle: null,
                  emitIntervalMs: 460,
                  flipX: pet.computeSpriteFlip(r.mod.key, rawFrameIdx, previewFacing, { isPreview: true }),
                  crossfadeMs: 0,
                };
          if (ch.frameIdx !== r.lastIdx) {
            if (smoothMode && ch.crossfadeMs > 0 && r.manualIdx === null) {
              r.prevIdx = r.lastIdx;
              r.fadeAccMs = 0;
            } else {
              r.prevIdx = ch.frameIdx;
              r.fadeAccMs = 999;
            }
          } else if (!paused && ch.crossfadeMs > 0 && r.fadeAccMs < ch.crossfadeMs) {
            r.fadeAccMs += dtMs;
          }
          r.lastIdx = ch.frameIdx;
          const [sx, sy] = r.mod.frames[ch.frameIdx] || r.mod.frames[0];
          const drawSize =
            r.mod.form === 'big_slime' ? 114 :
            r.mod.form === 'slime' ? 84 :
            r.mod.form === 'catgirl' ? 122 :
            r.mod.form === 'both' ? 104 : 86;
          const padX = (160 - drawSize) / 2;
          const padY = 148 - drawSize - 10;

          r.ctx.clearRect(0, 0, 160, 148);

          // Ground soft shadow
          if (r.mod.key !== 'slime_drag' && r.mod.key !== 'd1_drag' && r.mod.key !== 'c2_moon' && r.mod.id !== 'PROPS') {
            const shScale = Math.max(0.45, 1 + ch.offsetY / 45);
            const shRx = (r.mod.form === 'slime' ? 24 : r.mod.form === 'big_slime' ? 32 : 30) * shScale;
            r.ctx.fillStyle = document.body.classList.contains('light') ? 'rgba(30,27,75,0.12)' : 'rgba(0,0,0,0.34)';
            r.ctx.beginPath();
            r.ctx.ellipse(80, 138, shRx, 5 * shScale, 0, 0, Math.PI * 2);
            r.ctx.fill();
          }

          const cardSrc =
            r.mod.form === 'slime' || r.mod.form === 'big_slime' || r.mod.key === 'star_transform'
              ? pet.getThemedAtlas(activeSlimeTheme) || img
              : img;

          r.ctx.save();
          r.ctx.imageSmoothingEnabled = true;
          r.ctx.imageSmoothingQuality = 'high';
          r.ctx.translate(padX + drawSize / 2 + ch.offsetX, padY + drawSize * ch.pivotY + ch.offsetY);
          r.ctx.rotate(ch.rotate);
          r.ctx.scale((ch.flipX ? -1 : 1) * ch.scaleX, ch.scaleY);
          if (smoothMode && ch.crossfadeMs > 0 && r.manualIdx === null && r.fadeAccMs < ch.crossfadeMs && r.prevIdx !== ch.frameIdx) {
            const u = Math.max(0, Math.min(1, r.fadeAccMs / ch.crossfadeMs));
            const a = u * u * (3 - 2 * u);
            const [psx, psy] = r.mod.frames[r.prevIdx] || [sx, sy];
            r.ctx.globalAlpha = Math.min(1, 2 * (1 - a));
            r.ctx.drawImage(cardSrc, psx, psy, CELL, CELL, -drawSize / 2, -drawSize * ch.pivotY, drawSize, drawSize);
            r.ctx.globalAlpha = Math.min(1, 2 * a);
            r.ctx.drawImage(cardSrc, sx, sy, CELL, CELL, -drawSize / 2, -drawSize * ch.pivotY, drawSize, drawSize);
            r.ctx.globalAlpha = 1;
          } else {
            r.ctx.drawImage(cardSrc, sx, sy, CELL, CELL, -drawSize / 2, -drawSize * ch.pivotY, drawSize, drawSize);
          }
          r.ctx.restore();

          // Card-level live 60fps micro particles (hearts / stars / Zzz / cyan sweat) with calm cadence
          if (!paused && ch.emitParticle) {
            r.emitAcc += dtMs;
            const emitCd = ch.emitIntervalMs || (ch.emitParticle === 'z' ? 1900 : 460);
            if (r.emitAcc > emitCd) {
              r.emitAcc = 0;
              const isSweat = ch.emitParticle === 'sweat';
              const sDir = Math.random() < 0.5 ? -1 : 1;
              r.particles.push({
                kind: ch.emitParticle,
                x: isSweat ? 80 + sDir * (14 + Math.random() * 10) : 80 + (Math.random() - 0.5) * 44 + (ch.emitParticle === 'z' ? 24 : 0),
                y: isSweat ? 94 + Math.random() * 10 : ch.emitParticle === 'z' ? 48 : 74 + Math.random() * 14,
                vx: isSweat ? sDir * (24 + Math.random() * 20) : ch.emitParticle === 'z' ? 12 : (Math.random() - 0.5) * 26,
                vy: isSweat ? -34 - Math.random() * 16 : ch.emitParticle === 'z' ? -18 : -26 - Math.random() * 20,
                gravity: isSweat ? 155 : 0,
                life: 1,
                color: isSweat ? '#38bdf8' : ch.emitParticle === 'z' ? '#b89eff' : Math.random() < 0.5 ? '#ff5c8d' : '#ffc94a',
              });
            }
          }
          for (let i = r.particles.length - 1; i >= 0; i--) {
            const p = r.particles[i];
            if (!paused) {
              if (p.gravity) p.vy += p.gravity * dt;
              p.x += p.vx * dt;
              p.y += p.vy * dt;
              p.life -= dt * (p.kind === 'z' ? 0.7 : 1.2);
            }
            if (p.life <= 0) { r.particles.splice(i, 1); continue; }
            r.ctx.globalAlpha = Math.max(0, p.life);
            r.ctx.fillStyle = p.color;
            if (p.kind === 'heart') {
              r.ctx.fillRect(Math.round(p.x - 3), Math.round(p.y - 2), 2, 2);
              r.ctx.fillRect(Math.round(p.x + 1), Math.round(p.y - 2), 2, 2);
              r.ctx.fillRect(Math.round(p.x - 3), Math.round(p.y), 6, 2);
              r.ctx.fillRect(Math.round(p.x - 1), Math.round(p.y + 2), 2, 2);
            } else if (p.kind === 'sweat') {
              const rx = Math.round(p.x);
              const ry = Math.round(p.y);
              r.ctx.fillRect(rx, ry - 4, 2, 2);
              r.ctx.fillRect(rx - 1, ry - 2, 4, 2);
              r.ctx.fillRect(rx - 2, ry, 6, 2);
              r.ctx.fillRect(rx - 1, ry + 2, 4, 2);
              r.ctx.fillStyle = '#ffffff';
              r.ctx.fillRect(rx - 1, ry - 1, 1, 2);
            } else if (p.kind === 'z') {
              r.ctx.font = 'bold 12px ui-monospace, monospace';
              r.ctx.fillText(p.life > 0.5 ? 'Z' : 'z', Math.round(p.x), Math.round(p.y));
            } else {
              r.ctx.fillRect(Math.round(p.x), Math.round(p.y - 3), 2, 6);
              r.ctx.fillRect(Math.round(p.x - 3), Math.round(p.y), 6, 2);
            }
            r.ctx.globalAlpha = 1;
          }

          r.meta.textContent = '帧 ' + (ch.frameIdx + 1) + '/' + r.mod.frames.length + ' · ' + (smoothMode && r.mod.id !== 'PROPS' ? '60fps微动' : r.mod.fps + ' fps');
        }

        // Render visible 36-Easter-Egg cards at 60fps with bespoke choreography, 4-theme recolor, and pure pixel particles
        if (eggsImg && eggRunners.length > 0) {
          const themedEggs = pet.getThemedEggsAtlas(activeSlimeTheme) || eggsImg;
          const isLightBg = document.body.classList.contains('light');
          for (const er of eggRunners) {
            if (er.card.style.display === 'none') continue;
            if (!paused) er.elapsedMs += dtMs * speedMul;
            const ech = smoothMode
              ? pet.evaluateChoreography(er.egg.key, er.elapsedMs, { isPreview: true })
              : { scaleX: 1, scaleY: 1, offsetX: 0, offsetY: 0, rotate: 0, pivotY: er.egg.align === 'center' ? 0.5 : 1, emitParticle: null, emitIntervalMs: 700 };
            const [ex, ey] = er.egg.frame || [0, 0];
            const drawSz = 108;
            const px = (160 - drawSz) / 2;
            const py = er.egg.align === 'center' ? (140 - drawSz) / 2 : 140 - drawSz - 10;

            er.ctx.clearRect(0, 0, 160, 140);
            if (er.egg.align !== 'center') {
              const shScale = Math.max(0.55, 1 + ech.offsetY / 45);
              er.ctx.fillStyle = isLightBg ? 'rgba(30,27,75,0.12)' : 'rgba(0,0,0,0.34)';
              er.ctx.beginPath();
              er.ctx.ellipse(80, 130, 28 * shScale, 4.5 * shScale, 0, 0, Math.PI * 2);
              er.ctx.fill();
            }

            er.ctx.save();
            er.ctx.imageSmoothingEnabled = true;
            er.ctx.imageSmoothingQuality = 'high';
            er.ctx.translate(px + drawSz / 2 + ech.offsetX, py + drawSz * ech.pivotY + ech.offsetY);
            er.ctx.rotate(ech.rotate);
            er.ctx.scale(ech.scaleX, ech.scaleY);
            er.ctx.drawImage(themedEggs, ex, ey, EGG_CELL, EGG_CELL, -drawSz / 2, -drawSz * ech.pivotY, drawSz, drawSz);
            er.ctx.restore();

            if (!paused && ech.emitParticle) {
              er.emitAcc += dtMs;
              if (er.emitAcc > (ech.emitIntervalMs || 600)) {
                er.emitAcc = 0;
                const k = ech.emitParticle;
                er.particles.push({
                  kind: k,
                  x: k === 'wind' ? 42 : 80 + (Math.random() - 0.5) * 44 + (k === 'z' ? 22 : 0),
                  y: k === 'z' || k === 'steam' ? 42 : 66 + Math.random() * 16,
                  vx: k === 'wind' ? 42 : k === 'z' ? 10 : (Math.random() - 0.5) * 24,
                  vy: k === 'wind' ? 0 : -20 - Math.random() * 14,
                  life: 1,
                  color:
                    k === 'z' ? '#b89eff' :
                    k === 'bubble' ? '#a5f3fc' :
                    k === 'steam' || k === 'smoke' ? '#e2e8f0' :
                    k === 'wind' ? '#7dd3fc' :
                    k === 'note' ? '#ffd859' :
                    k === 'keycap' ? ['#ff6fa3', '#52f2eb', '#ffc94a', '#a88bf5'][Math.floor(Math.random() * 4)] :
                    Math.random() < 0.5 ? '#ff5c8d' : '#ffc94a',
                  glyph: Math.random() < 0.5 ? '♪' : '♫',
                });
              }
            }
            for (let i = er.particles.length - 1; i >= 0; i--) {
              const p = er.particles[i];
              if (!paused) {
                p.x += p.vx * dt;
                p.y += p.vy * dt;
                p.life -= dt * (p.kind === 'z' ? 0.7 : 1.05);
              }
              if (p.life <= 0) { er.particles.splice(i, 1); continue; }
              drawCardPixelParticle(er.ctx, p);
            }
          }
        }
        requestAnimationFrame(loop);
      }
      requestAnimationFrame(loop);
    })();
  </script>
</body>
</html>
`;

const outPath = path.join(ROOT_DIR, 'preview', 'standalone.html');
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, html, 'utf8');
console.log(`Built standalone reviewer: ${outPath} (${Buffer.byteLength(html, 'utf8').toLocaleString()} bytes)`);
