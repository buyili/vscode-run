import * as vscode from 'vscode';
import { TaskService } from './taskService';
import { TaskTreeProvider } from './taskTreeProvider';
import { revealTaskInTasksJson } from './reveal';

/**
 * 命令的入参在不同触发路径下不一样：
 * - 行内 command.arguments → vscode.Task
 * - view/item/context 菜单 → TreeItem（我们把 task 挂在上面）
 * - 树节点 Node → 带 task 字段
 * 统一解析成真正的 Task，取不到就返回 undefined。
 */
function resolveTask(arg: unknown): vscode.Task | undefined {
	if (!arg || typeof arg !== 'object') {
		return undefined;
	}
	const candidate = arg as {
		execution?: unknown;
		task?: { execution?: unknown };
		command?: { arguments?: Array<{ execution?: unknown }> };
	};
	if (candidate.execution) {
		return arg as vscode.Task;
	}
	if (candidate.task?.execution) {
		return candidate.task as vscode.Task;
	}
	const fromCommand = candidate.command?.arguments?.[0];
	if (fromCommand?.execution) {
		return fromCommand as vscode.Task;
	}
	return undefined;
}

export function activate(context: vscode.ExtensionContext): void {
	const service = new TaskService();
	const provider = new TaskTreeProvider(service);
	// 同一个 provider 同时喂两个入口：活动栏独立视图 + 资源管理器里的「任务」区块。
	// 两个 TreeView 共享数据与状态，刷新/运行/停止在两边同步生效。
	const views = ['vscode-run.taskList', 'vscode-run.taskListExplorer'].map((id) =>
		vscode.window.createTreeView(id, {
			treeDataProvider: provider,
			showCollapseAll: true,
		})
	);

	let timer: NodeJS.Timeout | undefined;
	const scheduleReload = (): void => {
		if (timer) {
			clearTimeout(timer);
		}
		// 编辑器保存时 change 事件会连发多次，必须防抖
		timer = setTimeout(() => void service.reload(), 300);
	};

	context.subscriptions.push(
		service,
		provider,
		...views,

		vscode.commands.registerCommand('vscode-run.refreshTasks', () => service.reload()),

		vscode.commands.registerCommand('vscode-run.runTask', (arg?: unknown) => {
			const task = resolveTask(arg);
			if (task) {
				void service.run(task);
			}
		}),

		vscode.commands.registerCommand('vscode-run.stopTask', (arg?: unknown) => {
			const task = resolveTask(arg);
			if (task) {
				service.stop(task);
			}
		}),

		vscode.commands.registerCommand('vscode-run.revealTask', (arg?: unknown) => {
			const task = resolveTask(arg);
			if (task) {
				void revealTaskInTasksJson(task);
			}
		}),

		vscode.commands.registerCommand('vscode-run.openTasksJson', async () => {
			const folder = vscode.workspace.workspaceFolders?.[0];
			if (!folder) {
				vscode.window.showWarningMessage('请先打开一个文件夹');
				return;
			}
			const uri = vscode.Uri.joinPath(folder.uri, '.vscode', 'tasks.json');
			try {
				const document = await vscode.workspace.openTextDocument(uri);
				await vscode.window.showTextDocument(document);
			} catch {
				vscode.window.showWarningMessage('当前工作区还没有 .vscode/tasks.json');
			}
		})
	);

	// 监听必须无条件注册：窗口先空着、之后才 Add Folder 的场景下，
	// 若只在「已有文件夹」时注册，watcher 和 onDidChangeWorkspaceFolders 会永远缺位。
	const watcher = vscode.workspace.createFileSystemWatcher('**/.vscode/tasks.json');
	context.subscriptions.push(
		watcher,
		watcher.onDidCreate(scheduleReload),
		watcher.onDidChange(scheduleReload),
		watcher.onDidDelete(scheduleReload),
		vscode.workspace.onDidChangeWorkspaceFolders(scheduleReload),
		vscode.workspace.onDidChangeConfiguration((e) => {
			if (e.affectsConfiguration('vscode-run.showUserTasks')) {
				void service.reload();
			}
		})
	);

	void service.reload();
}

export function deactivate(): void {
	// 所有资源都挂在 context.subscriptions 上，无需额外清理
}