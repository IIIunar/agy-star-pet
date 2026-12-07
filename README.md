# AGY Star Pet — 星空史莱姆猫 Antigravity 原生桌宠 & 无侵入 UI 套件

> **Clean-Room 独立实现 · 零第三方 npm 依赖**（仅使用 Node.js ≥ 22 内置模块与标准本地 CDP 协议）。全程**不修改 `/Applications/Antigravity.app` / `app.asar`**，也**不改写宿主 `~/.gemini/config/config.json`**，卸载即可 100% 无痕还原。

---

## 一、核心特色

- **大史莱姆主代理 + 子代理实时分身联动**：
  - 自动监听当前 Antigravity 会话的普通子代理与 `/swarm` 团队成员状态；
  - **开工即分裂**：子代理开始工作时，大史莱姆弹出独立小史莱姆分身并标注真实子代理名称，配色优先映射该子代理的模型色；
  - **交付即双向奔赴吃掉**：子代理完成任务交付回主代理后，小史莱姆主动飞奔过来、大史莱姆迎面跃起「大压小」压扁爆汗滴并开心吞并；后续再次唤醒干活时会重新分裂出场。
- **4 款模型配色 + 双击切换 + 最高档位超频表现**：
  - 自动同步模型色系：`Hydrogen / Flash`（青）、`Carbon`（黑）、`Neon`（白）、其余默认 `Starlight`（星空彩），**双击大史莱姆**在「星空彩色 ↔ 当前模型色」间一键切换；
  - 模型处于最高档位（如 `XHigh` / `Max` / `Ultra`）时，贴头皇冠自动升阶为**流光棱镜星冠** + 2D 画布呼吸星辉轮廓晕，移动/奔赴/抛投时速度轻快 **`+18%`** 并拖出 2–3 帧半透明像素残影。
- **M19 专属叠叠乐模型 & 无限叠高**：
  - 专为无缝叠叠乐绘制的 8 帧模块化 `M19` 姿态（底座缓冲 `base` / 夹心块 `mid` / 顶层抱头 `top` / 大压小压扁 `crushed`），基于像素级 `stackMetrics` 实现 0px 缝隙对齐；
  - 支持任意大小史莱姆**双向拖拽或空中抛投接住叠叠乐**（小叠大无限叠高、大压小爆像素汗滴、阻尼谐振回弹与惯性晃动）。
- **19 套核心动作（116 帧）+ 36 款史莱姆彩蛋（E01–E36）**：
  - 全部采用 **`256×256` Retina 4× 超采高清 WebP 离线图集**（支持 2×/3× HiDPI 显示器超采锐利渲染）与 **60fps 跨模组零暗闪融合 + 临界阻尼弹性平滑**，自带深/浅背景自适应轮廓对比度；
  - 严格按窗口独立隔离对话与子代理状态（多开窗口/新开对话零串台、零误触发分裂或回收），支持居中新对话卡片精准吸附与贴身圆角碰撞盒；
  - **v2.2 活泼正式版默认 & 右键等同左键**：正式版默认开启活泼主动行为，巡逻间自然随机触发**大小史莱姆互动**与 **36 款彩蛋**；正式版右键关闭特殊调试菜单，与左键作用完全一致（单击摸头、双击切换星光/模型色、拖拽抛投/叠叠乐），本地离线测试审阅台继续保留全部右键测试菜单；
  - **v2.1 全面防消失自愈机制**：`stepFrame` 全程异常保护与无限续航（杜绝宿主状态切换或偶发异常导致 `rAF` 停摆）、拒绝屏幕外隐藏抽屉/标签页误抢锚点、最小化窗口坐标保护与视口硬限位、DOM 被宿主移除/隐藏自动重挂、彩蛋未就绪时优雅回退主图集、Sidecar 守护进程心跳巡检 + 并发注入互斥锁 + 休眠唤醒后僵尸连接自动重连；
  - 空中连续抛掷支持 **`2x COMBO` / `3x SUPER!` / `5x FEVER! ✦`** 经典连击数字与纯像素星爆（零几何圆环 `ctx.arc`）。

---

## 二、快速上手（macOS / Antigravity 2.0）

### 1. 部署为原生 Sidecar 插件并生成无损启动器（推荐）

```bash
# 1) 部署插件到 ~/.gemini/config/plugins/agy-ui-kit（绝不修改宿主 config.json）
npm run deploy

# 2) 生成无损桌面启动器 ~/Applications/Antigravity DevKit.app
npm run launcher
```

之后直接从 `~/Applications/Antigravity DevKit.app` 启动 Antigravity（会自动附带 `--remote-debugging-port=0`），原生 Sidecar 会自动拉起并把星空大史莱姆挂载到聊天输入框正上方。

### 2. 本地离线审阅台（可选）

如需在独立浏览器窗口预览全部 19 套动作与 36 款彩蛋，可本地运行 `npm run build:preview` 生成 `preview/standalone.html` 后直接打开（生成的测试页默认已在 `.gitignore` 中排除，不上传仓库）。

### 3. 开发调试与一键卸载

| 命令 | 作用 |
| :--- | :--- |
| `npm run doctor` | 检查 Node 版本、AGY 安装、CDP 调试端口与 Sidecar 运行状态 |
| `npm run probe` | **只读**探测当前 AGY 窗口锚点（零 DOM 修改） |
| `npm run watch -- --clean-on-exit` | 热重载开发模式，保存 `ui/` 或 `config/` 120ms 内自动刷新，退出自动卸载 |
| `npm run inject` / `npm run remove` | 单次注入 / 一键清理窗口 DOM |
| `npm run deploy` / `npm run undeploy` | 安装 / 彻底卸载原生 Sidecar 插件 |
| `npm run launcher -- --remove` | 移除受管的 `Antigravity DevKit.app` 启动器 |
| `npm test` | 运行全套自动化单元与安全边界测试（`node --test`） |

---

## 三、架构与内置安全红线

```text
agy-star-pet/
├── plugin.json                   # Antigravity 原生插件清单
├── config/defaults.json          # 默认配置（个人覆盖写入 config/local.json，已 gitignore）
├── lib/
│   ├── security.mjs              # 安全原语：CDP 域白名单、仅限回环地址、主帧鉴权、防符号链接原子写入
│   ├── target-filter.mjs         # Electron 主窗口过滤器（排除 DevTools / 扩展 / iframe）
│   ├── cdp-client.mjs            # 零依赖本地 CDP WebSocket 客户端
│   ├── agy-signals.mjs           # 模型配色与最高档位解析
│   ├── agy-host-watcher.mjs      # 只读会话与子代理状态监听器（零 SQLite、零宿主改写）
│   └── bundler.mjs               # CSS + JS + 离线图集幂等打包器与无痕卸载器
├── sidecars/bridge/
│   ├── sidecar.json              # Antigravity 原生 Sidecar 声明
│   └── daemon.mjs                # 常驻守护进程（DOM 存活自愈、文件热重载、状态推送）
├── ui/
│   ├── pet-engine.js             # 60fps 桌宠物理、叠叠乐、彩蛋与子代理生命周期引擎
│   ├── pet-atlas.js              # 116 帧 256×256 Retina 高清核心动作图集（M01–M19 + PROPS）
│   ├── pet-eggs-atlas.js         # 36 款 256×256 Retina 高清史莱姆彩蛋图集（E01–E36）
│   ├── runtime.js                # 幂等前端运行时（零 innerHTML / 零 eval）
│   └── theme.css / custom.css    # 命名空间隔离样式
├── tools/                        # CLI、DOM 探针、离线审阅台打包器、macOS 无损启动器
└── test/kit.test.mjs             # 29 项自动化单元、自愈与安全边界测试
```

**内置安全红线**：
- **CDP 域白名单**：仅允许 `Page.*` / `Runtime.*` / `Target.*`；严格限制本地回环地址（`127.0.0.1` / `localhost` / `::1`）。
- **主帧上下文校验**：`Runtime.bindingCalled` 强制校验顶层主帧默认上下文，拒绝嵌套 `<iframe>` 调用。
- **零 `innerHTML` / 零 `eval` / 零外链**：全部 DOM 通过 `createElement` + `textContent` 构建，100% 离线图集，卸载无残留。

---

## 四、开源协议（双协议）

本仓库采用 **代码与美术素材分离双协议**：

- **全部源代码、工具脚本与 Sidecar 运行时**：采用 **[MIT License](./LICENSE)**，允许自由使用、修改与分发。
- **星空史莱姆猫像素精灵图集素材**（`ui/pet-atlas.js`、`ui/pet-eggs-atlas.js` 及 `preview/standalone.html` 内嵌图集）：采用 **[CC BY-NC-SA 4.0](./LICENSE-ASSETS.md)**（署名 - 非商业性使用 - 相同方式共享），欢迎个人学习、二次创作与开源交流，禁止未经授权用于商业用途。
