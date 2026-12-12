# vscode-run

读取工作区 `.vscode/tasks.json`，在活动栏独立「任务」视图里以按钮列表列出任务，点一下就跑，运行中转圈并实时跳秒，结束显示退出码。

不自己解析 tasks.json，走 `vscode.tasks` API，所以 JSONC 注释、`${workspaceFolder}` 变量、`dependsOn` 依赖链、`inputs` 交互输入、`problemMatcher` 错误定位都由 VS Code 原生处理。

## 使用

1. 打开一个带 `.vscode/tasks.json` 的工作区。
2. 两个入口任选：活动栏的「任务」图标，或资源管理器里的「任务」区块（同一份数据，状态同步）。
3. 点击任务名运行；运行中显示 `运行中 1.2s`（每秒刷新）和转圈图标。
4. 结束后显示 `✓ 0.8s` 或 `✗ exit 1 · 0.8s`，失败标红。

## 命令

| 命令 ID | 说明 |
|---|---|
| `vscode-run.refreshTasks` | 重新读取任务列表 |
| `vscode-run.runTask` | 运行任务（点击任务节点即触发） |
| `vscode-run.stopTask` | 终止运行中的任务 |
| `vscode-run.revealTask` | 在 tasks.json 中定位该任务 |
| `vscode-run.openTasksJson` | 打开工作区的 tasks.json |

## 配置

| 设置项 | 默认 | 说明 |
|---|---|---|
| `vscode-run.showUserTasks` | `false` | 是否同时显示用户级全局任务（`User/tasks.json`） |

## 行为说明

- 同一任务重复点击会被拦住，不会并发起两个进程。
- 活动栏与资源管理器两个视图共用同一个数据源，任一边运行/停止，另一边同步变化。
- 任务按 `group` 分为「构建 / 测试 / 其他」；只有一个分组时自动平铺。
- 多根工作区按文件夹 URI 区分任务，同名 label、同名文件夹都不会串。
- 修改 `.vscode/tasks.json` 保存后自动刷新（300ms 防抖）；窗口原本没有文件夹、之后才添加进来也能正常刷新。
- 「在 tasks.json 中定位」会跳过注释里的 `label`，任务名含转义字符（如 `\u4e2d`）也能对上。
- `isBackground: true` 的任务没有退出码，结束后回到初始的 ▶ 状态，只保留运行耗时。

## 开发

```bash
npm install
npm run compile      # 类型检查 + lint + esbuild 打包到 dist/
npm run watch        # 并行监听 esbuild 与 tsc
npm run package      # 生产打包
```

F5「Run Extension」直接启动扩展开发宿主。注意本仓库自带的 `.vscode/tasks.json` 里 `watch` 系列任务带 `isBackground`，会一直显示运行中，这是预期行为。

## 测试

```bash
npm test             # 在扩展宿主里跑 src/test 下的用例
```

## 已知限制

- `presentation.reveal` 为 `never`/`silent` 的任务不会弹出终端面板，看起来像"点了没反应"，需要在该任务里改成 `always` 或 `open`。
- `dependsOn` 的任务只显示主任务一条，依赖由 VS Code 自动执行。
- 任务 type 来自未安装扩展时，`fetchTasks` 会跳过它，列表里看不到。
- Tooltip 里的 Markdown 未开 `isTrusted`，任务描述中带命令链接不会被渲染。