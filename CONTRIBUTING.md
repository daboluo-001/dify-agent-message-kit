# 贡献指南（Contributing Guide）

感谢你关注并愿意参与 **`dify-agent-message-kit`** 的共建！无论是修复 Bug、补充跨行业业务预设（Preset）、新增原子样式积木（Block），还是完善文档与案例，我们都非常欢迎。

---

## 一、开发环境要求

- **Node.js**：`>= 18.0.0`（用于运行零依赖构建脚本 `scripts/build.mjs` 与内置 `node --test` 单元测试）
- **零第三方运行时依赖**：项目刻意保持 `dependencies` 与 `devDependencies` 均为空，以保障在受限内网、静态托管与任意前端工程中开箱即用。提 PR 时请勿引入外部依赖包。

---

## 二、本地开发与验证流程

1. 克隆仓库并创建特性分支：
   ```bash
   git checkout -b feat/your-feature-name
   ```
2. 修改源码（位于 `src/`）或样式（`src/styles/`）。
3. 重新生成预构建产物并执行全量单元测试：
   ```bash
   npm run verify
   ```
   > 该命令等价于 `npm run build && npm test`，会同步更新 `dist/dify-msg-kit.{css,esm.js,umd.js}` 并校验源码渲染与 ESM/UMD/CJS 产物的一致性及 `demo/index.html` 脚本语法。
4. 双击或通过本地静态服务器打开 `demo/index.html`，在「样式积木图鉴」「智能体实战案例」「实时演练与流式模拟」中分别验证标准主题与紧凑主题（`.dm-compact`）的视觉与交互效果。

---

## 三、开发规范

### 1. 样式隔离与浏览器兼容
- 所有新增 CSS 选择器必须严格限定在 `.dm-root` 作用域下，严禁污染全局标签（`body` / `button` / `table` 等）。
- 颜色、字号、间距、圆角尽量复用 `src/styles/tokens.css` 中的 `--dm-*` CSS 变量，并兼容 `.dm-root.dm-compact` 紧凑模式。
- 保持 **Chrome 75+** 兼容性：避免使用 `:has()`、`aspect-ratio`、`inset` 简写等较新特性。

### 2. 流式安全与 XSS 防护
- 新增积木必须容错 SSE 推流过程中产生的截断 Markdown（未闭合代码块、半截表格、残缺粗体/列表等），不能抛出异常或导致布局剧烈抖动。
- 所有来自 Markdown 与指令属性的文本必须通过 `ctx.escapeHtml` / `ctx.escapeAttr` 转义，链接必须经由 `sanitizeUrl` 校验。

### 3. 新增积木或业务预设检查清单
- [ ] 在 `src/blocks/` 或 `src/presets/` 实现模块，并在 `index.js` 完成注册与导出。
- [ ] 如新增模块文件，同步将其加入 `scripts/build.mjs` 的 `jsModulesInOrder` 列表与 `publicExports` 导出清单。
- [ ] 更新 `types/index.d.ts` TypeScript 类型声明。
- [ ] 在 `tests/kit.test.mjs` 补充覆盖正常态、流式态与 XSS 边界的单元测试。
- [ ] 运行 `npm run verify` 确保 `dist/` 产物最新且全部测试通过。
- [ ] 视需要同步更新 `demo/index.html`、`README.md`、`docs/案例介绍.md` 或 `docs/使用手册.md`。

---

## 四、提交信息约定（Conventional Commits）

建议使用清晰的语义化提交前缀：

- `feat:` 新增积木、预设、指令或 API 能力
- `fix:` 修复解析、渲染、交互或样式缺陷
- `docs:` 补充或修订文档、案例与提示词契约
- `style:` 仅涉及样式微调或代码格式化
- `refactor:` 不改变外部行为的内部结构重构
- `test:` 补充或修正测试用例
- `chore:` 构建脚本、仓库配置与维护工作

---

## 五、反馈问题（Issue）

提交 Issue 时建议附带：
1. 触发问题的原始 Dify Markdown 片段（可脱敏）
2. 使用的 `preset` 与 `renderMessage` 配置项（如 `isStreaming`、`compact`）
3. 预期渲染效果与实际现象（如有浏览器版本信息更佳）
