# Auto Writing · 自助写作

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20Web%20%7C%20PWA-lightgrey.svg)](#运行方式)

一个本地优先、AI 驱动的写作工作台。三栏布局：左侧历史版本、中间写作区、右侧 AI 对话；写作过程中自动把新增文本交给 AI 检查，并以红绿标记直观呈现修改建议。

> 无需任何 API Key 即可使用内置离线检查器；配置任意 OpenAI 兼容接口后即可获得真正的智能检查与对话。

## 功能特性

- **三栏写作**：顶部写作工具栏，左侧历史版本 / 文档管理，中间写作区，右侧 AI 对话。
- **定时智能检查**：默认每 10 秒检查一次**新增文本**，问题红色标记、建议绿色显示。
  - 语法、病句、用词、标点、风格、流畅度、一致性、逻辑、学术规范共 9 类，逐项开关与严重度过滤。
  - `F1` 接受光标处建议，`F3` 忽略；`F2` 全部接受，`F4` 全部忽略（全部可在设置里改）。
  - 点击标记弹出详情卡片，可单独接受 / 忽略；`F5` 立即发起一次全文检查。
  - 多重校验防止 AI 建议错位：按原文片段重新定位、兼容 Markdown 标记、过滤带引号与上下文污染的建议、屏蔽公式/代码区域。
- **内置离线检查器**：无需 API Key（常见错别字、重复词、标点、超长句等）。
- **自定义 AI 接口**：支持任何 OpenAI 兼容的 `/chat/completions` 服务（OpenAI、DeepSeek、Kimi、智谱、通义、Ollama 等预设）。
- **Markdown + 数学**：所见即所得输入、Markdown 源码模式 + 实时预览、KaTeX 行内 / 块级公式。
- **中英文**：界面语言切换、中英文写作、中英文检查规则。
- **历史版本**：自动快照 + 手动保存，可一键恢复。
- **三端形态**：Windows 桌面客户端（Electron）、手机/平板 PWA（可添加到主屏幕、离线使用）、浏览器网页版，共用同一套代码。
- **三端互通**：内置零依赖同步服务，文档 / 历史版本 / 对话按时间戳合并，API 密钥保留在本机不同步；支持 JSON 整体导出 / 导入。
- **桌面端 OTA 更新**：启动时自动检测 GitHub Release，发现新版本提示；可在「设置 → 版本更新」查看更新说明、下载安装包并一键安装（安装保留原目录）。
- **大量设置**：AI、检查、快捷键、外观、编辑器、历史、对话、同步、版本更新、高级共 10 组。

## 运行方式

### 1. Windows 桌面客户端（推荐）

从 [Releases](../../releases) 下载 `Auto Writing Setup x.x.x.exe` 安装包，双击安装。启动时会先选择安装语言（简体中文 / English），向导第二步是「选择安装位置」，默认 `C:\Program Files\Auto Writing`，可改为任意目录（如 D 盘）。升级安装会默认沿用上一次的目录。

从源码构建客户端：

```bash
npm install
npm run electron:build       # 生成安装包（需联网下载 Electron/NSIS 组件）
npm run electron:dir         # 仅生成免安装便携版
```

开发模式（热更新）：`npm run electron:dev`。便携版位于 `release-*/win-unpacked/`，整个目录可拷贝到 U 盘。

### 自动更新（OTA）

仅桌面客户端支持。默认在启动时自动检查 GitHub Release，并在应用保持打开时每 6 小时检查一次（间隔可在设置中修改）。发现新版本后右下角提示；打开「设置 → 版本更新」可查看更新说明、手动重新检查、下载安装包并点击「立即安装」。安装程序会静默运行并保留当前安装目录，完成后客户端自动重启。

网页版 / PWA 不会自动下载 exe，请在 Release 页面手动下载安装包。若网络无法访问 GitHub API，检查会静默失败，可在设置里重试或手动打开 Release 页面。

### 2. 网页版 / 手机 PWA

```bash
npm install
npm run dev
```

电脑打开 http://127.0.0.1:5173 。手机需要局域网访问时，把 `vite.config.ts` 的 server.host 改为 `0.0.0.0`，然后用 `http://电脑IP:5173` 打开，浏览器菜单中选择「添加到主屏幕」即可像 App 一样使用（生产构建 `npm run build && npm run preview` 后同样支持离线）。

Windows 用户也可双击 `start.bat` 启动网页版。

## 三端同步（桌面 / 手机 / 网页）

1. 双击项目根目录的 `start-sync.bat`（或运行 `npm run sync`）。控制台会打印本机地址与局域网地址。
2. 在每一端的「设置 → 三端同步」中：
   - 勾选「启用三端同步」
   - 服务地址填 `http://127.0.0.1:8787`（手机/其他电脑填控制台打印的局域网地址，如 `http://192.168.1.11:8787`）
   - 设备标识填不同名字（如 `desktop` / `phone`）
   - 点「测试连接 / 立即同步」确认
3. 之后各端按设置的间隔自动同步，也可随时手动「立即同步」。

数据保存在 `sync-server/data.json`，首次使用建议先导出备份。同步服务只监听本机/局域网，默认无鉴权；如需在公网使用，请设置 `AW_SYNC_TOKEN` 环境变量并在客户端填写相同密钥。

## 配置 AI 检查与对话

1. 打开右上角「设置」→「AI 服务」。
2. 检查引擎选择「自定义 AI 接口」。
3. 选择服务商预设（或自定义），填入 Base URL、API Key、模型名。
4. 点击「测试连接」确认。

不配置也能使用内置离线检查器，AI 对话会给出离线结构建议。

## 默认快捷键

| 操作 | 快捷键 |
| --- | --- |
| 接受光标下建议 | F1 |
| 接受全部建议 | F2 |
| 忽略光标下建议 | F3 |
| 忽略全部建议 | F4 |
| 立即发起 AI 检查（全文，忽略自动检查开关） | F5 |
| 切换左侧栏 | Ctrl+B |
| 切换右侧栏 | Ctrl+I |
| 保存历史版本 | Ctrl+Shift+S |
| 聚焦 AI 对话 | Ctrl+Shift+L |

> 浏览器可能占用 Ctrl+B / Ctrl+I 等组合键，如冲突可在设置中改成 F5–F12 或其他组合。F5 在浏览器中通常是刷新，按下会阻止刷新并执行检查。

## 数据存储

各端使用 `localStorage`（键名 `auto-writing-storage-v1`）本地持久化，同步服务只是中转与合并，不会替代本地数据。清理浏览器/应用数据会丢失本机内容，请定期在「设置 → 三端同步 → 导出全部数据」备份。

## 技术栈

React 19 + TypeScript + Vite + Tailwind CSS + TipTap 3 (ProseMirror) + KaTeX + Zustand + Electron（桌面）+ vite-plugin-pwa（移动端）+ 零依赖 Node HTTP 同步服务。

## 测试

```bash
node tests/smoke.mjs             # 核心写作流程 13 项
node tests/ai-mode.mjs           # 自定义 AI 接口 7 项
node tests/settings-labels.mjs   # 设置面板 9 项（宽屏/窄屏/英文）
node tests/shortcut-check.mjs    # 立即检查快捷键 6 项
node tests/ai-offset.mjs         # AI 索引错位修正 3 项
node tests/ai-bad-advice.mjs     # AI 坏建议过滤 5 项
node tests/sync.mjs              # 双设备同步 3 项（需先启动同步服务）
node tests/ota.mjs               # OTA 检测与真实下载 14 项（本地假 API）
node tests/ota-ui.mjs            # 更新设置界面全流程 9 项
```

测试用 Playwright 驱动本机 Chrome 进行真实交互验证。

## 贡献

欢迎提交 Issue 和 Pull Request。提交前请确保 `npm run build` 与上述测试通过。

## 许可

[MIT](LICENSE) © 2026 Auto Writing contributors
