import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MarkdownView, normalizePath, TFile } from "obsidian";
import R2UploaderPlugin from "../src/main";
import { createS3Client } from "../src/uploader";
import { DEFAULT_SETTINGS, R2UploaderSettings } from "../src/settings";

// handleFileCreate, pasteHandler and the S3 client are real. Only Obsidian's
// APIs are stubbed, including requestUrl, so nothing reaches a network.
const { requestUrl, notices } = vi.hoisted(() => ({ requestUrl: vi.fn(), notices: [] as string[] }));
vi.mock("obsidian", async (importOriginal) => ({
	...(await importOriginal<typeof import("obsidian")>()),
	requestUrl,
	Notice: class { constructor(message: string) { notices.push(message); } },
}));

const ACCESS_KEY = "fake-access-key";
const SECRET_KEY = "fake-secret-key";
const SUCCESS = "All files uploaded successfully";
const NOTE = "before ![[image.png]] after";
const OTHER_NOTE = "other ![[image.png]] note";
const OK = { headers: {}, status: 200, arrayBuffer: new ArrayBuffer(0) };

interface PluginInternals {
	handleFileCreate(file: TFile): Promise<void>;
}

function makeFile(path: string): TFile {
	const name = path.split("/").pop() ?? path;
	const [basename, extension] = name.split(".");
	return Object.assign(Object.create(TFile.prototype) as TFile, { path, name, basename, extension });
}

/** Resolves links like Obsidian: relative to the note, by full path, or by the end of the path. */
function resolveLink(files: TFile[], linkpath: string, sourcePath: string): TFile | null {
	const isRelative = /^\.\.?\//.test(linkpath);
	const path = decodeURI(new URL(encodeURI(linkpath), `http://vault/${isRelative ? sourcePath : ""}`).pathname).slice(1);
	return files.find((f) => f.path === path)
		?? (isRelative ? undefined : files.find((f) => f.path.endsWith(`/${path}`)))
		?? null;
}

interface Change { from: { ch: number }; to?: { ch: number }; text: string }

/** Keeps the text and the cursor as CodeMirror does: all changes of a transaction use the positions before it. */
function makeEditor(initial: string) {
	const editor = {
		text: initial,
		cursor: 0,
		getCursor: () => ({ line: 0, ch: editor.cursor }),
		getValue: () => editor.text,
		offsetToPos: (ch: number) => ({ line: 0, ch }),
		replaceRange: (text: string, from: { ch: number }, to: { ch: number }) => editor.transaction({ changes: [{ from, to, text }] }),
		transaction: vi.fn((tx: { changes: Change[] }) => {
			for (const { from, to = from, text } of [...tx.changes].sort((a, b) => b.from.ch - a.from.ch)) {
				editor.text = editor.text.slice(0, from.ch) + text + editor.text.slice(to.ch);
				if (editor.cursor >= to.ch && editor.cursor > from.ch) editor.cursor += text.length - (to.ch - from.ch);
				else if (editor.cursor > from.ch) editor.cursor = from.ch;
			}
		}),
	};
	return editor;
}

function setup(overrides: Partial<R2UploaderSettings> = {}, noteText = NOTE, imagePath = "Assets/image.png") {
	const note = makeFile("Notes/foo.md");
	const other = makeFile("Notes/other.md");
	const image = makeFile(imagePath);
	const files = [image];
	const metadataCache = {
		getFileCache: () => null,
		getFirstLinkpathDest: (linkpath: string, sourcePath: string) => resolveLink(files, linkpath, sourcePath),
		resolvedLinks: {} as Record<string, Record<string, number>>,
		unresolvedLinks: {} as Record<string, Record<string, number>>,
	};
	const editor = makeEditor(noteText);
	const leaf: { view?: unknown } = {};
	const view = Object.assign(Object.create(MarkdownView.prototype) as MarkdownView, { editor, file: note, leaf });
	leaf.view = view;
	const open = { leaves: [leaf] as unknown[], activeFile: note as TFile | null };
	const trashFile = vi.fn().mockResolvedValue(undefined);
	const writeBinary = vi.fn().mockResolvedValue(undefined);
	const readBinary = vi.fn().mockResolvedValue(new Uint8Array([1, 2, 3]).buffer);
	const settings: R2UploaderSettings = {
		...DEFAULT_SETTINGS,
		accessKey: ACCESS_KEY,
		secretKey: SECRET_KEY,
		region: "auto",
		bucket: "fake-bucket",
		useCustomEndpoint: true,
		customEndpoint: "http://127.0.0.1:9/",
		forcePathStyle: true,
		imageUrlPath: "http://127.0.0.1:9/fake-bucket/",
		convertToWebP: false,
		...overrides,
	};
	const plugin = Object.assign(Object.create(R2UploaderPlugin.prototype) as R2UploaderPlugin, {
		settings,
		s3: createS3Client(settings),
		saveData: vi.fn().mockResolvedValue(undefined),
		app: {
			workspace: {
				getActiveFile: () => open.activeFile,
				getActiveViewOfType: () => view,
				iterateAllLeaves: (callback: (leaf: unknown) => void) => open.leaves.forEach(callback),
			},
			vault: {
				adapter: { writeBinary },
				readBinary,
				getConfig: () => false,
				getAbstractFileByPath: () => note,
			},
			metadataCache,
			fileManager: { trashFile },
		},
	}) as unknown as PluginInternals;

	return {
		/** The note with each uploaded link shortened to NEW. */
		shownText: () => editor.text.replace(/!\[image\]\((?:http:\/\/127\.0\.0\.1:9|copies)\/\S+?\.png\)/g, "NEW"),
		plugin, editor, view, note, other, open, files, metadataCache, trashFile, writeBinary, readBinary,
		create: () => plugin.handleFileCreate(image),
		createAt: (path: string) => {
			const file = makeFile(path);
			files.push(file);
			return plugin.handleFileCreate(file);
		},
		trashedPaths: () => trashFile.mock.calls.map(([file]) => (file as TFile).path),
		// Obsidian reuses the same view and editor when another note opens in the same tab.
		switchNoteInSameTab: () => {
			view.file = other;
			open.activeFile = other;
			editor.text = OTHER_NOTE;
		},
		// The original note's view stays open in the background.
		openNoteInNewTab: () => {
			open.leaves.push({});
			open.activeFile = other;
		},
		// A non-Markdown view replaces the note in its leaf; the old view keeps its stale state.
		replaceView: () => { leaf.view = {}; },
		closeNote: () => {
			open.leaves = [];
			open.activeFile = null;
		},
		expectKept: (text = NOTE) => {
			expect.soft(trashFile).not.toHaveBeenCalled();
			expect.soft(editor.text).toBe(text);
			expect.soft(notices).not.toContain(SUCCESS);
		},
		expectReplaced: (link: RegExp) => {
			expect(editor.text).toMatch(link);
			expect(editor.text).not.toContain("![[image.png]]");
			expect(trashFile).toHaveBeenCalledExactlyOnceWith(image);
			expect(notices).toContain(SUCCESS);
		},
	};
}

const REMOTE_LINK = /^before !\[image\]\(http:\/\/127\.0\.0\.1:9\/fake-bucket\/\S+\.png\) after$/;

beforeEach(() => {
	notices.length = 0;
	requestUrl.mockReset().mockResolvedValue(OK);
	// Only the plugin waits through window, so its waits run ten times faster
	vi.stubGlobal("window", { setTimeout: (callback: () => void, ms: number) => setTimeout(callback, ms / 10) });
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe("auto-upload on create: failed upload keeps the original (#43)", () => {
	it.each([
		["rejected by Obsidian", () => Promise.reject(new Error("Request failed, status 403"))],
		["403 response", () => Promise.resolve({ ...OK, status: 403 })],
		["offline", () => Promise.reject(new Error("net::ERR_INTERNET_DISCONNECTED"))],
		["timeout", () => Promise.reject(Object.assign(new Error("timed out"), { name: "TimeoutError" }))],
	])("%s", async (_name, respond) => {
		requestUrl.mockImplementation(respond);
		const t = setup();
		await t.create();
		expect(requestUrl).toHaveBeenCalled();
		t.expectKept();
		expect(notices.some((n) => n.includes("image.png") && /fail/i.test(n))).toBe(true);
	});

	it("does not put credentials in a notice", async () => {
		requestUrl.mockRejectedValue(new Error(`bad header ${ACCESS_KEY} ${SECRET_KEY}`));
		const t = setup();
		await t.create();
		t.expectKept();
		expect(notices.join("\n")).not.toContain(ACCESS_KEY);
		expect(notices.join("\n")).not.toContain(SECRET_KEY);
	});

	it("local copy cannot be written", async () => {
		const t = setup({ localUpload: true, localUploadFolder: "missing" });
		t.writeBinary.mockRejectedValue(new Error("ENOENT"));
		await t.create();
		expect(t.writeBinary).toHaveBeenCalledTimes(1);
		t.expectKept();
	});
});

describe("auto-upload on create: link not in the original note keeps the original (#43)", () => {
	it("open note is ignored", async () => {
		const t = setup({ ignorePattern: "Notes/**" });
		await t.create();
		expect(requestUrl).not.toHaveBeenCalled();
		t.expectKept();
	});

	it("upload is skipped because the active note disappears while the image is read", async () => {
		const t = setup();
		t.readBinary.mockImplementation(() => {
			t.closeNote();
			return Promise.resolve(new ArrayBuffer(1));
		});
		await t.create();
		expect(requestUrl).not.toHaveBeenCalled();
		t.expectKept();
	});

	it("editor rejects the insertion", async () => {
		const t = setup();
		t.editor.transaction.mockImplementation(() => { throw new Error("read-only"); });
		await t.create();
		t.expectKept();
	});

	it("editor silently drops the insertion", async () => {
		const t = setup();
		t.editor.transaction.mockImplementation(() => {});
		await t.create();
		t.expectKept();
	});

	it("another note opens in the same tab during the upload", async () => {
		const t = setup();
		requestUrl.mockImplementation(() => { t.switchNoteInSameTab(); return Promise.resolve(OK); });
		await t.create();
		t.expectKept(OTHER_NOTE);
	});

	it("another note opens in the same tab while the image is read", async () => {
		const t = setup();
		t.readBinary.mockImplementation(() => {
			t.switchNoteInSameTab();
			return Promise.resolve(new ArrayBuffer(1));
		});
		await t.create();
		expect(requestUrl).not.toHaveBeenCalled();
		t.expectKept(OTHER_NOTE);
	});

	it("another note opens in the same tab right after the link is inserted", async () => {
		const t = setup();
		const insert = t.editor.transaction.getMockImplementation()!;
		t.editor.transaction.mockImplementation((tx) => { insert(tx); setTimeout(t.switchNoteInSameTab, 0); });
		await t.create();
		expect(t.trashFile).not.toHaveBeenCalled();
		expect(t.editor.text).toBe(OTHER_NOTE);
	});

	it("another view replaces the note in the same leaf during the upload", async () => {
		const t = setup();
		requestUrl.mockImplementation(() => { t.replaceView(); return Promise.resolve(OK); });
		await t.create();
		t.expectKept();
	});

	it("the new link is removed, for example by undo, before the cleanup", async () => {
		const t = setup();
		const insert = t.editor.transaction.getMockImplementation()!;
		t.editor.transaction.mockImplementation((tx) => {
			insert(tx);
			setTimeout(() => { t.editor.text = NOTE; }, 0);
		});
		await t.create();
		expect(t.trashFile).not.toHaveBeenCalled();
		expect(t.editor.text).toBe(NOTE);
	});

	describe("the same link text was already in the note", () => {
		const existing = "![image](http://127.0.0.1:9/fake-bucket/0000_20270102030405.png)";
		const text = `${NOTE} ${existing}`;
		beforeEach(() => {
			vi.useFakeTimers({ toFake: ["Date"], now: new Date(2027, 0, 2, 3, 4, 5) });
		});

		it("insertion silently dropped", async () => {
			const t = setup({}, text);
			t.editor.transaction.mockImplementation(() => {});
			await t.create();
			t.expectKept(text);
		});

		it("insertion undone before the cleanup", async () => {
			const t = setup({}, text);
			const insert = t.editor.transaction.getMockImplementation()!;
			t.editor.transaction.mockImplementation((tx) => {
				insert(tx);
				expect(t.editor.text).toBe(`before ${existing} after ${existing}`);
				setTimeout(() => { t.editor.text = text; }, 0);
			});
			await t.create();
			expect(t.trashFile).not.toHaveBeenCalled();
			expect(t.editor.text).toBe(text);
		});
	});

	it("the note is closed during the upload", async () => {
		const t = setup();
		requestUrl.mockImplementation(() => { t.closeNote(); return Promise.resolve(OK); });
		await t.create();
		t.expectKept();
	});
});

describe("auto-upload on create: success", () => {
	it("replaces the link and trashes the original", async () => {
		const t = setup();
		await t.create();
		t.expectReplaced(REMOTE_LINK);
	});

	it("still finishes in the original note when another note opens in a new tab", async () => {
		const t = setup();
		requestUrl.mockImplementation(() => { t.openNoteInNewTab(); return Promise.resolve(OK); });
		await t.create();
		t.expectReplaced(REMOTE_LINK);
	});

	it("uploads the unconverted image when WebP conversion fails", async () => {
		const t = setup({ convertToWebP: true }); // Node has no Image, so conversion throws
		await t.create();
		expect(console.warn).toHaveBeenCalledWith("[R2Uploader] WebP conversion failed:", expect.anything());
		t.expectReplaced(REMOTE_LINK);
	});

	it("localUpload copies the file, then trashes the original", async () => {
		const t = setup({ localUpload: true, localUploadFolder: "copies" });
		await t.create();
		expect(t.writeBinary).toHaveBeenCalledTimes(1);
		expect(requestUrl).not.toHaveBeenCalled();
		t.expectReplaced(/^before !\[image\]\(copies\/\S+\.png\) after$/);
	});
});

const png = (name: string) => new File([new Uint8Array([1])], name, { type: "image/png" });
const makeEvent = (type: string, files: File[]) => ({
	type, preventDefault: vi.fn(),
	clipboardData: { files }, dataTransfer: { files }, target: { files },
});
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Runs an upload through the handlers registered by onload, as Obsidian would. */
async function run(t: ReturnType<typeof setup>, type: string, files: File[], whilePicking?: () => void, info: unknown = t.view) {
	const handlers: Record<string, (...args: unknown[]) => void> = {};
	const on = (name: string, handler: (...args: unknown[]) => void) => { handlers[name] = handler; };
	const input = { click: () => {}, remove: () => {}, oninput: (_ev: unknown) => {} };
	vi.stubGlobal("createEl", () => input);
	const plugin = t.plugin as unknown as {
		app: { workspace: object; vault: object };
		settings: R2UploaderSettings;
		onload(): Promise<void>;
	};
	Object.assign(plugin.app.workspace, { on });
	Object.assign(plugin.app.vault, { on });
	Object.assign(plugin, {
		loadData: () => Promise.resolve(plugin.settings),
		addSettingTab: () => {},
		registerEvent: () => {},
		addCommand: (command: { editorCallback(...args: unknown[]): void }) => {
			handlers.command = (...args) => command.editorCallback(...args);
		},
	});
	await plugin.onload();
	const event = makeEvent(type, files);
	if (type === "input") {
		handlers.command(t.editor, info);
		whilePicking?.();
		input.oninput(event);
	} else {
		handlers[`editor-${type}`](event, t.editor, info);
	}
	await wait(30);
	return event;
}

describe("auto-upload on create: old link", () => {
	it.each([
		["wikilink", "![[image.png]]"],
		["wikilink with path", "![[Assets/image.png]]"],
		["wikilink with size", "![[image.png|300]]"],
		["wikilink with path, alias and size", "![[Assets/image.png|a photo|300]]"],
		["wikilink with escaped pipe in a table", "![[image.png\\|300]]"],
		["wikilink with relative path", "![[../Assets/image.png]]"],
		["wikilink with subpath", "![[image.png#center]]"],
		["Markdown link", "![](image.png)"],
		["Markdown link with alt text and path", "![a photo|300](Assets/image.png)"],
		["Markdown link with relative path", "![](../Assets/image.png)"],
		["Markdown link with title", '![x](Assets/image.png "Title")'],
		["Markdown link in angle brackets", "![x](<Assets/image.png>)"],
	])("is replaced in place and nothing else changes: %s", async (_name, link) => {
		const t = setup({}, `a ${link} b [[foo]] ![[other.png]]`);
		await t.create();
		expect(t.shownText()).toBe("a NEW b [[foo]] ![[other.png]]");
		expect(t.trashedPaths()).toEqual(["Assets/image.png"]);
	});

	it.each([
		["encoded space", "My files/image x.png", "![](My%20files/image%20x.png)"],
		["space in angle brackets", "My files/image x.png", "![](<My files/image x.png>)"],
		["parentheses", "Assets/image (1).png", "![](image%20(1).png)"],
		["percent sign", "Assets/100%.png", "![](<100%.png>)"],
		["encoded hash", "Assets/a#b.png", "![](a%23b.png)"],
		["non-ASCII name", "附件/圖片 1.png", "![](%E9%99%84%E4%BB%B6/%E5%9C%96%E7%89%87%201.png)"],
	])("is replaced for a file name with special characters: %s", async (_name, path, link) => {
		const t = setup({}, `a ${link} b`, path);
		t.metadataCache.getFirstLinkpathDest = (linkpath) =>
			t.files.find((f) => f.path === linkpath || f.path.endsWith(`/${linkpath}`)) ?? null;
		await t.create();
		expect(t.shownText()).toBe("a NEW b");
		expect(t.trashedPaths()).toEqual([path]);
	});

	async function expectLocalFileKept(t: ReturnType<typeof setup>, expected: string) {
		t.editor.cursor = t.editor.text.length; // inserting first would break properties
		await t.create();
		expect.soft(t.trashFile).not.toHaveBeenCalled();
		expect.soft(t.shownText()).toBe(expected);
		expect.soft(notices.some((n) => n.startsWith("Uploaded image.png but kept the local file"))).toBe(true);
	}

	it.each([
		["two embeds", "![[image.png]] and ![](Assets/image.png)", "NEW and NEW"],
		["an embed and a plain link", "![[image.png]] and [[image.png|photo]]", "NEW and [[image.png|photo]]"],
		["an embed and a reference definition", "![[image.png]]\n\n[photo]: Assets/image.png", "NEW\n\n[photo]: Assets/image.png"],
		["an embed and a code block", "![[image.png]]\n```\n![[image.png]]\n```", "NEW\n```\n![[image.png]]\n```"],
	])("every embed is replaced in place but the original is kept: %s", async (_name, text, expected) => {
		await expectLocalFileKept(setup({}, text), expected);
	});

	it.each([
		["no link", "no link here"],
		["a link that is not an embed", "see [the photo](Assets/image.png)"],
		["HTML image", '<img src="Assets/image.png">'],
		["a link in properties", '---\ncover: "![[image.png]]"\n---\ntext'],
		["a link in a code block", "```\n![[image.png]]\n```\ntext"],
		["a link in a code block in a list", "- ~~~md\n  ![[image.png]]\n  ~~~\n- text"],
		["a link after a shorter fence in a code block", "````\n```\n![[image.png]]\n````\ntext"],
		["a link in inline code", "use `![[image.png]]` here"],
	])("without an embed the new link goes to the cursor and the original is kept: %s", async (_name, text) => {
		await expectLocalFileKept(setup({}, text), `${text}NEW`);
	});

	it("an embed after properties and a code block is replaced", async () => {
		const before = "---\ntags: a\n---\n```js\ncode\n```\n";
		const t = setup({}, `${before}![[image.png]]`);
		await t.create();
		expect(t.shownText()).toBe(`${before}NEW`);
		expect(t.trashedPaths()).toEqual(["Assets/image.png"]);
	});

	it("a link to a file with the same name in another folder is not touched", async () => {
		const text = "![[Other/image.png]] ![[image.png]]";
		const t = setup({}, text);
		t.files.unshift(makeFile("Other/image.png"));
		await expectLocalFileKept(t, `${text}NEW`); // both links lead to the other file
	});

	it("only the link to the created file is removed among files with the same name", async () => {
		const t = setup({}, "![[Other/image.png]] ![[Assets/image.png]]");
		t.files.unshift(makeFile("Other/image.png"));
		await t.create();
		expect(t.shownText()).toBe("![[Other/image.png]] NEW");
		expect(t.trashedPaths()).toEqual(["Assets/image.png"]);
	});

	it("original is kept while the new file is not indexed", async () => {
		const t = setup();
		t.files.length = 0;
		await expectLocalFileKept(t, `${NOTE}NEW`);
	});

	it.each(["resolvedLinks", "unresolvedLinks"] as const)("original is kept when another note links to it: %s", async (key) => {
		const t = setup();
		t.metadataCache[key] = {
			"Notes/foo.md": { "Assets/image.png": 1 },
			"Notes/other.md": { [key === "resolvedLinks" ? "Assets/image.png" : "image.png"]: 1 },
		};
		await expectLocalFileKept(t, "before NEW after");
	});

	it("handles a long note with unclosed brackets quickly", async () => {
		const text = `${"![[a ".repeat(20_000)}${"![a](b".repeat(20_000)}${"`".repeat(20_001)} `;
		const start = performance.now();
		await setup({}, text).create();
		expect(performance.now() - start).toBeLessThan(2000);
	});
});

describe("auto-upload on create: position of the new link", () => {
	const LINES = "# Test\n\n![[one.png]]\n\n![](Assets/two.png)\n\n![[three.png]]\n\nAfter\n";
	const names = ["one", "two", "three"];
	const createAll = (t: ReturnType<typeof setup>) => Promise.all(names.map((name) => t.createAt(`Assets/${name}.png`)));
	/** The sequence numbers of the uploaded links, in the order they appear in the note. */
	const order = (t: ReturnType<typeof setup>) => Array.from(t.editor.text.matchAll(/\/(\d{4})_\d+\.png\)/g), (m) => m[1]);

	it.each(["before", "after"])("replaces the old link, not the cursor position, in one edit: cursor %s", async (side) => {
		const t = setup({}, "Before\n\n![[image.png]]\n\nAfter\n");
		const word = side === "before" ? "fore" : "ter";
		t.editor.cursor = t.editor.text.indexOf(word);
		await t.create();
		expect(t.shownText()).toBe("Before\n\nNEW\n\nAfter\n");
		expect(t.editor.text.slice(t.editor.cursor).startsWith(word)).toBe(true);
		expect(t.editor.transaction).toHaveBeenCalledTimes(1);
		expect(t.trashedPaths()).toEqual(["Assets/image.png"]);
	});

	it.each([[[0, 1, 2]], [[2, 1, 0]], [[1, 2, 0]]])("three images stay in place when uploads finish in order %j", async (finish) => {
		const pending = new Map<string, () => void>();
		requestUrl.mockImplementation(({ url }: { url: string }) => new Promise((resolve) => {
			pending.set(/\/(\d{4})_/.exec(url)?.[1] ?? "", () => resolve(OK));
		}));
		const t = setup({}, LINES);
		t.editor.cursor = t.editor.text.indexOf("\n\nAfter");
		const created = createAll(t);
		await vi.waitFor(() => expect(pending.size).toBe(3));
		for (const index of finish) {
			pending.get(`000${index}`)?.();
			await wait(10);
		}
		await created;
		expect(t.shownText()).toBe("# Test\n\nNEW\n\nNEW\n\nNEW\n\nAfter\n");
		expect(order(t)).toEqual(["0000", "0001", "0002"]);
		expect(t.trashedPaths().sort()).toEqual(["Assets/one.png", "Assets/three.png", "Assets/two.png"]);
	});

	it("three images finishing at the same time stay in place with localUpload", async () => {
		const t = setup({ localUpload: true, localUploadFolder: "copies" }, LINES);
		await createAll(t);
		expect(t.shownText()).toBe("# Test\n\nNEW\n\nNEW\n\nNEW\n\nAfter\n");
		expect(order(t)).toEqual(["0000", "0001", "0002"]);
		expect(t.trashFile).toHaveBeenCalledTimes(3);
	});

	it.each([
		["text added before the link", "new text before ![[image.png]] after", "new text before NEW after"],
		["text removed before the link", "![[image.png]] after", "NEW after"],
		["link moved and resized", "after\n![[Assets/image.png|300]] before", "after\nNEW before"],
		["link duplicated", "![[image.png]] ![[image.png]]", "NEW NEW"],
	])("uses the note as it is when the upload ends: %s", async (_name, edited, expected) => {
		const t = setup();
		requestUrl.mockImplementation(() => { t.editor.text = edited; return Promise.resolve(OK); });
		await t.create();
		expect(t.shownText()).toBe(expected);
	});

	it("without a link, uses the cursor as it is when the upload ends", async () => {
		const t = setup({}, "text");
		requestUrl.mockImplementation(() => {
			t.editor.text = "longer text";
			t.editor.cursor = 7;
			return Promise.resolve(OK);
		});
		await t.create();
		expect(t.shownText()).toBe("longer NEWtext");
		expect(t.trashFile).not.toHaveBeenCalled();
	});

	describe.each([["remote", {}], ["localUpload", { localUpload: true, localUploadFolder: "copies" }]])("Obsidian adds the link after the upload: %s", (_name, settings) => {
		it("waits for it instead of inserting a second image", async () => {
			const t = setup(settings, "a  b");
			const created = t.create();
			await wait(60);
			expect(t.editor.text).toBe("a  b");
			t.editor.text = "a ![[image.png]] b";
			await created;
			expect(t.shownText()).toBe("a NEW b");
			expect(t.trashedPaths()).toEqual(["Assets/image.png"]);
		});

		it("for three images", async () => {
			const t = setup(settings, "");
			const created = createAll(t);
			await wait(60);
			t.editor.text = LINES;
			await created;
			expect(t.shownText()).toBe("# Test\n\nNEW\n\nNEW\n\nNEW\n\nAfter\n");
			expect(order(t)).toEqual(["0000", "0001", "0002"]);
		});
	});

	it("does not edit another note opened while waiting for the link", async () => {
		const t = setup({}, "no link yet");
		const created = t.create();
		await wait(60);
		t.switchNoteInSameTab();
		await created;
		expect(t.editor.text).toBe(OTHER_NOTE);
		expect(t.trashFile).not.toHaveBeenCalled();
	});

	it("a failed upload does not wait for a link", async () => {
		requestUrl.mockRejectedValue(new Error("Request failed, status 403"));
		const t = setup({}, "no link");
		const start = performance.now();
		await t.create();
		expect(performance.now() - start).toBeLessThan(200);
		expect(t.editor.text).toBe("no link");
	});
});

describe("paste, drop and upload command", () => {
	const txt = new File(["x"], "notes.txt", { type: "text/plain" });
	const types = ["paste", "drop", "input"];

	it.each(types)("%s: a failed file is not reported as success", async (type) => {
		requestUrl.mockRejectedValue(new Error("Request failed, status 403"));
		const t = setup({ uploadOnDrag: true });
		await run(t, type, [png("a.png")]);
		expect(t.editor.text).toBe(`Upload failed: a.png${NOTE}`);
		expect(notices).not.toContain(SUCCESS);
		expect(notices.some((n) => n.includes("a.png"))).toBe(true);
	});

	it.each(types)("%s: a partly failed batch is not reported as success", async (type) => {
		requestUrl.mockResolvedValueOnce(OK).mockRejectedValue(new Error("Request failed, status 403"));
		const t = setup({ uploadOnDrag: true });
		await run(t, type, [png("a.png"), png("b.png")]);
		expect(t.editor.text).toMatch(/^!\[image\]\(\S+\)\nUpload failed: b\.pngbefore/);
		expect(notices).not.toContain(SUCCESS);
		expect(notices).toContain("Uploaded 1 of 2 files.");
	});

	it.each([
		["every file uploaded", 2],
		["some files uploaded", 1],
		["no file uploaded", 0],
	])("says so when the editor silently drops the links: %s", async (_name, uploaded) => {
		requestUrl.mockRejectedValue(new Error("Request failed, status 403"));
		for (let i = 0; i < uploaded; i++) requestUrl.mockResolvedValueOnce(OK);
		const t = setup();
		t.editor.transaction.mockImplementation(() => {});
		await run(t, "paste", [png("a.png"), png("b.png")]);
		expect(notices).toContain("Error: The note could not be edited, so nothing was inserted.");
		expect(notices).not.toContain(SUCCESS);
		expect(notices).not.toContain(`Uploaded ${uploaded} of 2 files.`);
	});

	it("an unsupported file in the batch is not reported as success", async () => {
		const t = setup();
		await run(t, "paste", [png("a.png"), txt]);
		expect(notices).not.toContain(SUCCESS);
		expect(notices).toContain("Uploaded 1 of 2 files.");
	});

	it("a lone unsupported file is not reported as success", async () => {
		const t = setup();
		await run(t, "paste", [txt]);
		expect(t.editor.text).toBe(NOTE);
		expect(notices).toEqual(["Uploading files...", "Uploaded 0 of 1 files."]);
	});

	it.each(types)("%s: a full success inserts every link", async (type) => {
		const t = setup({ uploadOnDrag: true });
		await run(t, type, [png("a.png"), png("b.png")]);
		expect(t.editor.text).toMatch(/^!\[image\]\(\S+\)\n!\[image\]\(\S+\)before/);
		expect(notices).toContain(SUCCESS);
	});

	it.each(types)("%s: does not edit another note opened in the same tab", async (type) => {
		const t = setup({ uploadOnDrag: true });
		requestUrl.mockImplementation(() => { t.switchNoteInSameTab(); return Promise.resolve(OK); });
		await run(t, type, [png("a.png")]);
		expect(t.editor.text).toBe(OTHER_NOTE);
		expect(notices).not.toContain(SUCCESS);
	});

	it.each(types)("%s: credentials in an error reach neither the note nor a notice", async (type) => {
		requestUrl.mockResolvedValueOnce(OK).mockRejectedValue(new Error(`InvalidAccessKeyId ${ACCESS_KEY} ${SECRET_KEY}`));
		const t = setup({ uploadOnDrag: true });
		await run(t, type, [png("a.png"), png("b.png")]);
		const visible = [t.editor.text, ...notices].join("\n");
		expect(visible).toContain("Upload failed: b.png");
		expect(visible).not.toContain(ACCESS_KEY);
		expect(visible).not.toContain(SECRET_KEY);
	});

	it("input: another note opened in the same tab while picking a file is not edited", async () => {
		const t = setup();
		await run(t, "input", [png("a.png")], t.switchNoteInSameTab);
		expect(requestUrl).not.toHaveBeenCalled();
		expect(t.editor.text).toBe(OTHER_NOTE);
		expect(notices).not.toContain(SUCCESS);
	});

	it("input: uses the note and cursor from before picking when another tab opens", async () => {
		const t = setup({ localUpload: true, localUploadFolder: "${basename}" });
		await run(t, "input", [png("a.png")], () => {
			t.openNoteInNewTab();
			t.editor.getCursor = () => ({ line: 0, ch: 6 });
		});
		expect(t.editor.text).toMatch(/^!\[image\]\(foo\/\S+\.png\)before/);
	});

	describe("editor outside a Markdown view", () => {
		it("inserts while its editor is unchanged", async () => {
			const t = setup();
			await run(t, "paste", [png("a.png")], undefined, { file: t.note, editor: t.editor });
			expect(t.editor.text).toMatch(/^!\[image\]/);
		});

		it.each([
			["another file", (t: ReturnType<typeof setup>) => ({ file: t.other })],
			["no editor", () => ({ editor: undefined })],
		])("does not insert once it has %s", async (_name, change) => {
			const t = setup();
			const info = { file: t.note, editor: t.editor };
			requestUrl.mockImplementation(() => { Object.assign(info, change(t)); return Promise.resolve(OK); });
			await run(t, "paste", [png("a.png")], undefined, info);
			expect(t.editor.text).toBe(NOTE);
			expect(notices).not.toContain(SUCCESS);
		});
	});
});

describe("localUpload: the plugin's own copies do not trigger auto-upload", () => {
	const local = { localUpload: true, localUploadFolder: "copies", uploadOnDrag: true };
	const MAX_EVENTS = 4; // stops the loop this guards against

	/** Makes each written file send a create event, as a vault does. */
	function echoCreate(t: ReturnType<typeof setup>, when: "before the write resolves" | "after the upload ends") {
		const events: Promise<void>[] = [];
		t.writeBinary.mockImplementation((path: string) => {
			if (events.length >= MAX_EVENTS) return Promise.resolve();
			const event = () => t.createAt(normalizePath(path));
			events.push(when === "before the write resolves" ? event() : wait(100).then(event));
			return Promise.resolve();
		});
		return async () => {
			for (const event of events) await event; // also covers events added while waiting
		};
	}
	const copyPath = (t: ReturnType<typeof setup>) => normalizePath(t.writeBinary.mock.calls[0][0] as string);

	describe.each(["before the write resolves", "after the upload ends"] as const)("create event %s", (when) => {
		it.each(["copies", "/copies//sub/", "Cop\u00A0ies"])("auto-upload to %j", async (localUploadFolder) => {
			const t = setup({ ...local, localUploadFolder });
			const settled = echoCreate(t, when);
			await t.create();
			await settled();
			expect.soft(t.writeBinary).toHaveBeenCalledTimes(1);
			expect.soft(t.trashedPaths()).toEqual(["Assets/image.png"]);
		});

		it.each(["paste", "drop", "input"])("%s", async (type) => {
			const t = setup(local);
			const settled = echoCreate(t, when);
			await run(t, type, [png("a.png"), png("b.png")]);
			await settled();
			expect.soft(t.writeBinary).toHaveBeenCalledTimes(2);
			expect.soft(t.trashedPaths()).toEqual([]);
		});
	});

	it("a file added later at the same path is uploaded", async () => {
		const t = setup(local);
		const settled = echoCreate(t, "before the write resolves");
		await run(t, "paste", [png("a.png")]);
		await settled();
		t.writeBinary.mockReset().mockResolvedValue(undefined);
		const path = "copies/" + (/copies\/(\S+?\.png)/.exec(t.editor.text)?.[1] ?? "");
		await t.createAt(path);
		expect(t.writeBinary).toHaveBeenCalledTimes(1);
	});

	it("a failed write does not block a later file at the same path", async () => {
		const t = setup(local);
		t.writeBinary.mockRejectedValueOnce(new Error("ENOSPC"));
		await run(t, "paste", [png("a.png")]);
		await t.createAt(copyPath(t));
		expect(t.writeBinary).toHaveBeenCalledTimes(2);
	});

	it("a copy whose create event never comes is forgotten after a while", async () => {
		const t = setup(local);
		await run(t, "paste", [png("a.png")]);
		vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 5 * 60_000 + 1 });
		await t.createAt(copyPath(t));
		expect(t.writeBinary).toHaveBeenCalledTimes(2);
	});
});
