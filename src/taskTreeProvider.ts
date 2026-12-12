import * as vscode from 'vscode';
import { TaskService, taskKey } from './taskService';

type GroupId = 'build' | 'test' | 'other';

export type Node =
	| { kind: 'group'; id: GroupId }
	| { kind: 'task'; task: vscode.Task }
	| { kind: 'empty' };

/** 把 task 挂在 TreeItem 上：view/item/context 菜单触发命令时，VS Code 传的是 TreeItem 本身 */
export type TaskTreeItem = vscode.TreeItem & { task?: vscode.Task };

const GROUP_ORDER: GroupId[] = ['build', 'test', 'other'];

const GROUPS: Record<GroupId, { label: string; icon: string }> = {
	build: { label: '构建', icon: 'tools' },
	test: { label: '测试', icon: 'beaker' },
	other: { label: '其他', icon: 'list-unordered' },
};

function groupIdOf(task: vscode.Task): GroupId {
	const id = task.group?.id;
	if (id === 'build' || id === 'test') {
		return id;
	}
	return 'other';
}

function formatDuration(ms: number): string {
	return ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`;
}

export class TaskTreeProvider implements vscode.TreeDataProvider<Node>, vscode.Disposable {
	private readonly emitter = new vscode.EventEmitter<Node | undefined>();
	readonly onDidChangeTreeData = this.emitter.event;
	private readonly listener: vscode.Disposable;
	/** 有任务在跑时每秒重绘一次，让「运行中 1.2s」真的跳秒 */
	private ticker: NodeJS.Timeout | undefined;

	constructor(private readonly service: TaskService) {
		this.listener = service.onDidChange(() => {
			this.syncTicker();
			this.emitter.fire(undefined);
		});
	}

	private syncTicker(): void {
		const anyRunning = this.service
			.getTasks()
			.some((task) => this.service.getState(task)?.running);

		if (anyRunning && !this.ticker) {
			this.ticker = setInterval(() => this.emitter.fire(undefined), 1000);
		} else if (!anyRunning && this.ticker) {
			clearInterval(this.ticker);
			this.ticker = undefined;
		}
	}

	refresh(): void {
		this.emitter.fire(undefined);
	}

	getChildren(element?: Node): Node[] {
		if (!element) {
			const tasks = this.service.getTasks();
			if (tasks.length === 0) {
				return [{ kind: 'empty' }];
			}

			const kinds = new Set(tasks.map(groupIdOf));
			// 只有一个分组时直接平铺，省掉一层无意义的折叠
			if (kinds.size <= 1) {
				return tasks.map((task) => ({ kind: 'task' as const, task }));
			}

			return GROUP_ORDER.filter((id) => kinds.has(id)).map((id) => ({
				kind: 'group' as const,
				id,
			}));
		}

		if (element.kind === 'group') {
			return this.service
				.getTasks()
				.filter((t) => groupIdOf(t) === element.id)
				.map((task) => ({ kind: 'task' as const, task }));
		}

		return [];
	}

	getTreeItem(node: Node): vscode.TreeItem {
		if (node.kind === 'empty') {
			const item = new vscode.TreeItem('没有找到可运行的任务');
			item.description = '点击打开 tasks.json';
			item.iconPath = new vscode.ThemeIcon('info');
			item.command = {
				command: 'vscode-run.openTasksJson',
				title: '打开 tasks.json',
			};
			return item;
		}

		if (node.kind === 'group') {
			const count = this.service.getTasks().filter((t) => groupIdOf(t) === node.id).length;
			const item = new vscode.TreeItem(GROUPS[node.id].label, vscode.TreeItemCollapsibleState.Expanded);
			item.description = String(count);
			item.iconPath = new vscode.ThemeIcon(GROUPS[node.id].icon);
			return item;
		}

		return this.buildTaskItem(node.task);
	}

	private buildTaskItem(task: vscode.Task): vscode.TreeItem {
		const state = this.service.getState(task);
		const item: TaskTreeItem = new vscode.TreeItem(task.name, vscode.TreeItemCollapsibleState.None);
		item.task = task;
		item.id = taskKey(task);
		item.contextValue = state?.running ? 'task.running' : 'task';
		item.command = {
			command: 'vscode-run.runTask',
			title: '运行任务',
			arguments: [task],
		};

		if (state?.running) {
			item.iconPath = new vscode.ThemeIcon('sync~spin');
			item.description =
				state.startedAt !== undefined
					? `运行中 ${formatDuration(Date.now() - state.startedAt)}`
					: '运行中…';
		} else if (state?.exitCode !== undefined) {
			const ok = state.exitCode === 0;
			item.iconPath = new vscode.ThemeIcon(
				ok ? 'pass-filled' : 'error',
				new vscode.ThemeColor(ok ? 'testing.iconPassed' : 'testing.iconFailed')
			);
			item.description = ok
				? `✓ ${formatDuration(state.durationMs ?? 0)}`
				: `✗ exit ${state.exitCode} · ${formatDuration(state.durationMs ?? 0)}`;
		} else {
			item.iconPath = new vscode.ThemeIcon('play');
			if (task.group?.id === 'build' && task.group.isDefault) {
				item.description = '默认构建';
			}
		}

		const tooltip = new vscode.MarkdownString();
		tooltip.appendMarkdown(`**${task.name}**\n\n`);
		tooltip.appendMarkdown(`来源：\`${task.source}\`  \n`);
		tooltip.appendMarkdown(`类型：\`${task.definition.type ?? 'shell'}\`  \n`);
		if (task.detail) {
			tooltip.appendMarkdown(`\n${task.detail}\n`);
		}
		if (task.isBackground) {
			tooltip.appendMarkdown(`\n（后台任务，不返回退出码）\n`);
		}
		item.tooltip = tooltip;

		return item;
	}

	dispose(): void {
		if (this.ticker) {
			clearInterval(this.ticker);
			this.ticker = undefined;
		}
		this.listener.dispose();
		this.emitter.dispose();
	}
}