import * as vscode from 'vscode';

export interface TaskState {
	running: boolean;
	startedAt?: number;
	exitCode?: number;
	durationMs?: number;
}

/** 任务唯一标识：作用域 + label，避免多根工作区里同名任务互相干扰 */
export function taskKey(task: vscode.Task): string {
	let scope = 'unknown';
	if (task.scope === vscode.TaskScope.Global) {
		scope = 'global';
	} else if (task.scope === vscode.TaskScope.Workspace) {
		scope = 'workspace';
	} else if (task.scope) {
		const folder = task.scope as vscode.WorkspaceFolder;
		// 用 uri 而不是文件夹名：多根工作区里两个同名目录不会撞 key，
		// 重命名目录也不会让历史状态错位
		scope = folder.uri?.toString() ?? folder.name;
	}
	return `${scope}::${task.name}`;
}

/**
 * 任务的数据层：负责拉取、执行、跟踪运行状态。
 * 不自己解析 tasks.json —— 交给 vscode.tasks，变量替换 / dependsOn / inputs 全部由 VS Code 处理。
 */
export class TaskService implements vscode.Disposable {
	private tasks: vscode.Task[] = [];
	private readonly states = new Map<string, TaskState>();
	private readonly executions = new Map<string, vscode.TaskExecution>();
	private readonly pending = new Set<string>();
	private readonly disposables: vscode.Disposable[] = [];

	private readonly emitter = new vscode.EventEmitter<void>();
	readonly onDidChange = this.emitter.event;

	constructor() {
		this.disposables.push(
			vscode.tasks.onDidStartTask((e) => {
				const key = taskKey(e.execution.task);
				const state = this.states.get(key);
				this.executions.set(key, e.execution);
				this.states.set(key, {
					running: true,
					startedAt: state?.startedAt ?? Date.now(),
				});
				this.emitter.fire();
			}),

			vscode.tasks.onDidEndTaskProcess((e) => {
				const key = taskKey(e.execution.task);
				const state = this.states.get(key);
				const startedAt = state?.startedAt ?? Date.now();
				this.states.set(key, {
					running: false,
					startedAt,
					exitCode: e.exitCode,
					durationMs: Date.now() - startedAt,
				});
				this.executions.delete(key);
				this.emitter.fire();
			}),

			// 后台任务（isBackground）不会触发 onDidEndTaskProcess，在这里兜底收尾
			vscode.tasks.onDidEndTask((e) => {
				const key = taskKey(e.execution.task);
				this.executions.delete(key);
				const state = this.states.get(key);
				if (state?.running) {
					this.states.set(key, {
						running: false,
						startedAt: state.startedAt,
						exitCode: state.exitCode,
						durationMs: Date.now() - (state.startedAt ?? Date.now()),
					});
				}
				this.emitter.fire();
			})
		);
	}

	getTasks(): vscode.Task[] {
		return this.tasks;
	}

	getState(task: vscode.Task): TaskState | undefined {
		return this.states.get(taskKey(task));
	}

	async reload(): Promise<void> {
		const showUser = vscode.workspace
			.getConfiguration('vscode-run')
			.get<boolean>('showUserTasks', false);

		try {
			const all = await vscode.tasks.fetchTasks();
			this.tasks = all.filter(
				(t) => t.source === 'Workspace' || (showUser && t.source === 'User')
			);
		} catch (err) {
			this.tasks = [];
			vscode.window.showErrorMessage(
				`读取任务失败：${err instanceof Error ? err.message : String(err)}`
			);
		}
		this.emitter.fire();
	}

	async run(task: vscode.Task): Promise<void> {
		const key = taskKey(task);
		if (this.pending.has(key) || this.executions.has(key) || this.states.get(key)?.running) {
			vscode.window.showInformationMessage(`任务「${task.name}」正在运行中`);
			return;
		}

		this.pending.add(key);
		this.states.set(key, { running: true, startedAt: Date.now() });
		this.emitter.fire();

		try {
			const execution = await vscode.tasks.executeTask(task);
			this.executions.set(key, execution);
		} catch (err) {
			this.states.set(key, { running: false });
			vscode.window.showErrorMessage(
				`启动任务「${task.name}」失败：${err instanceof Error ? err.message : String(err)}`
			);
		} finally {
			this.pending.delete(key);
			this.emitter.fire();
		}
	}

	stop(task: vscode.Task): void {
		const key = taskKey(task);
		const execution = this.executions.get(key);
		if (!execution) {
			vscode.window.showInformationMessage(`任务「${task.name}」没有在运行`);
			return;
		}
		execution.terminate();
	}

	dispose(): void {
		this.disposables.forEach((d) => d.dispose());
		this.emitter.dispose();
	}
}