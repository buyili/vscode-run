import * as vscode from 'vscode';

/**
 * 把 JSONC 里的 // 和 /* *\/ 注释替换成等长空白（换行保留）。
 * 长度不变，所以处理后的偏移量可以直接拿去原文定位。
 * 字符串内的 // 不是注释，靠 inString / escape 状态跳过。
 */
export function stripJsonComments(text: string): string {
	let result = '';
	let inString = false;
	let escape = false;
	let inLineComment = false;
	let inBlockComment = false;

	for (let i = 0; i < text.length; i++) {
		const char = text[i];
		const next = text[i + 1];

		if (inLineComment) {
			if (char === '\n') {
				inLineComment = false;
				result += char;
			} else {
				result += ' ';
			}
			continue;
		}

		if (inBlockComment) {
			if (char === '*' && next === '/') {
				inBlockComment = false;
				result += '  ';
				i++;
			} else {
				result += char === '\n' ? '\n' : ' ';
			}
			continue;
		}

		if (inString) {
			result += char;
			if (escape) {
				escape = false;
			} else if (char === '\\') {
				escape = true;
			} else if (char === '"') {
				inString = false;
			}
			continue;
		}

		if (char === '"') {
			inString = true;
			result += char;
		} else if (char === '/' && next === '/') {
			inLineComment = true;
			result += '  ';
			i++;
		} else if (char === '/' && next === '*') {
			inBlockComment = true;
			result += '  ';
			i++;
		} else {
			result += char;
		}
	}

	return result;
}

/** 还原 JSON 字符串里的转义（"\\u4e2d" → "中"），解析失败就按原样比较 */
export function decodeJsonString(raw: string): string {
	try {
		return JSON.parse(`"${raw}"`) as string;
	} catch {
		return raw;
	}
}

/**
 * 在 JSONC 文本里找某个 label 值的起始偏移。
 * 找不到返回 -1；注释里的 label 不算，转义过的 label 也能对上。
 */
export function findLabelOffset(text: string, label: string): number {
	const clean = stripJsonComments(text);
	const pattern = /"label"\s*:\s*"((?:[^"\\]|\\.)*)"/g;

	let match: RegExpExecArray | null;
	while ((match = pattern.exec(clean)) !== null) {
		if (decodeJsonString(match[1]) !== label) {
			continue;
		}
		const colon = match[0].indexOf(':');
		const quote = match[0].indexOf('"', colon + 1);
		return match.index + quote + 1;
	}

	// 兜底：label 可能不是标准写法（比如用了变量拼出来的字符），退化为整串搜索
	return clean.indexOf(label);
}

/**
 * 在 tasks.json 中滚动到某个任务的 label 所在行。
 */
export async function revealTaskInTasksJson(task: vscode.Task): Promise<void> {
	const folder =
		task.scope && typeof task.scope === 'object'
			? (task.scope as vscode.WorkspaceFolder)
			: vscode.workspace.workspaceFolders?.[0];

	if (!folder) {
		vscode.window.showWarningMessage('没有可用的工作区目录');
		return;
	}

	const uri = vscode.Uri.joinPath(folder.uri, '.vscode', 'tasks.json');
	let document: vscode.TextDocument;
	try {
		document = await vscode.workspace.openTextDocument(uri);
	} catch {
		vscode.window.showWarningMessage(`没有找到 ${uri.fsPath}`);
		return;
	}

	const editor = await vscode.window.showTextDocument(document);
	const offset = findLabelOffset(document.getText(), task.name);
	if (offset < 0) {
		vscode.window.showWarningMessage(`在 ${uri.fsPath} 里没有找到「${task.name}」`);
		return;
	}

	const position = document.positionAt(offset);
	const range = new vscode.Range(position, position);
	editor.selection = new vscode.Selection(position, position);
	editor.revealRange(range, vscode.TextEditorRevealType.InCenter);
}