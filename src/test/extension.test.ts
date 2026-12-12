import * as assert from 'assert';
import * as vscode from 'vscode';
import { taskKey } from '../taskService';
import { decodeJsonString, findLabelOffset, stripJsonComments } from '../reveal';

function fakeTask(name: string, scope: unknown): vscode.Task {
	return { name, scope } as unknown as vscode.Task;
}

function fakeFolder(name: string, uri: string): vscode.WorkspaceFolder {
	return { name, uri: { toString: () => uri } } as unknown as vscode.WorkspaceFolder;
}

suite('taskKey', () => {
	test('全局任务和工作区任务用不同前缀', () => {
		assert.strictEqual(taskKey(fakeTask('build', vscode.TaskScope.Global)), 'global::build');
		assert.strictEqual(taskKey(fakeTask('build', vscode.TaskScope.Workspace)), 'workspace::build');
	});

	test('多根工作区按 uri 区分，同名文件夹也不会串', () => {
		const a = fakeTask('build', fakeFolder('app', 'file:///d/one/app'));
		const b = fakeTask('build', fakeFolder('app', 'file:///d/two/app'));
		assert.notStrictEqual(taskKey(a), taskKey(b));
	});

	test('同一文件夹同一 label 的 key 稳定', () => {
		const folder = fakeFolder('app', 'file:///d/one/app');
		assert.strictEqual(taskKey(fakeTask('build', folder)), taskKey(fakeTask('build', folder)));
	});
});

suite('stripJsonComments', () => {
	test('行注释和块注释被抹成空白，长度不变', () => {
		const text = '{\n  // "label": "a"\n  "label": "b" /* tail */\n}';
		const stripped = stripJsonComments(text);
		assert.strictEqual(stripped.length, text.length);
		assert.ok(!stripped.includes('"a"'));
		assert.ok(stripped.includes('"label": "b"'));
		assert.strictEqual(stripped.split('\n').length, text.split('\n').length);
	});

	test('字符串里的 // 不当注释', () => {
		const text = '{"command": "curl https://example.com"}';
		assert.strictEqual(stripJsonComments(text), text);
	});
});

suite('findLabelOffset', () => {
	test('命中第一个真实 label', () => {
		const text = '{\n  "label": "build",\n  "label": "test"\n}';
		const offset = findLabelOffset(text, 'test');
		assert.ok(offset > text.indexOf('build'));
	});

	test('跳过注释里的 label', () => {
		const text = '{\n  // "label": "build"\n  "label": "build"\n}';
		const offset = findLabelOffset(text, 'build');
		assert.ok(offset > text.indexOf('//'));
	});

	test('转义过的 label 也能对上', () => {
		const text = '{"label": "\\u4e2d\\u6587"}';
		const offset = findLabelOffset(text, '中文');
		assert.ok(offset > 0);
		assert.ok(text.slice(offset).startsWith('\\u4e2d'));
	});

	test('找不到返回 -1', () => {
		assert.strictEqual(findLabelOffset('{"label": "a"}', 'missing'), -1);
	});
});

suite('decodeJsonString', () => {
	test('还原常见转义', () => {
		assert.strictEqual(decodeJsonString('\\u4e2d\\u6587'), '中文');
		assert.strictEqual(decodeJsonString('a\\"b'), 'a"b');
	});

	test('非法转义原样返回', () => {
		assert.strictEqual(decodeJsonString('a\\qb'), 'a\\qb');
	});
});