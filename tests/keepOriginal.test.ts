import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MarkdownView, TFile } from "obsidian";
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

function makeEditor(initial: string) {
	const editor = {
		text: initial,
		getCursor: () => ({ line: 0, ch: 0 }),
		getValue: () => editor.text,
		offsetToPos: (ch: number) => ({ line: 0, ch }),
		replaceRange: vi.fn((text: string, from: { ch: number }, to: { ch: number }) => {
			editor.text = editor.text.slice(0, from.ch) + text + editor.text.slice(to.ch);
		}),
		transaction: vi.fn((tx: { changes: { from: { ch: number }; text: string }[] }) => {
			const { from, text } = tx.changes[0];
			editor.text = editor.text.slice(0, from.ch) + text + editor.text.slice(from.ch);
		}),
	};
	return editor;
}

function setup(overrides: Partial<R2UploaderSettings> = {}, noteText = NOTE) {
	const note = makeFile("Notes/foo.md");
	const other = makeFile("Notes/other.md");
	const image = makeFile("Assets/image.png");
	const editor = makeEditor(noteText);
	const leaf = {};
	const view = Object.assign(Object.create(MarkdownView.prototype) as MarkdownView, { editor, file: note, leaf });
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
			metadataCache: { getFileCache: () => null },
			fileManager: { trashFile },
		},
	}) as unknown as PluginInternals;

	return {
		plugin, editor, view, trashFile, writeBinary, readBinary,
		create: () => plugin.handleFileCreate(image),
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

const REMOTE_LINK = /^!\[image\]\(http:\/\/127\.0\.0\.1:9\/fake-bucket\/\S+\.png\)before {2}after$/;

beforeEach(() => {
	notices.length = 0;
	requestUrl.mockReset().mockResolvedValue(OK);
	vi.stubGlobal("window", globalThis);
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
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

	it("still trashes the original when the old link is not found", async () => {
		const t = setup({}, "no link here");
		await t.create();
		expect(t.trashFile).toHaveBeenCalledTimes(1);
		expect(notices).toContain("Failed to find: ![[image.png]]");
	});

	it("localUpload copies the file, then trashes the original", async () => {
		const t = setup({ localUpload: true, localUploadFolder: "copies" });
		await t.create();
		expect(t.writeBinary).toHaveBeenCalledTimes(1);
		expect(requestUrl).not.toHaveBeenCalled();
		t.expectReplaced(/^!\[image\]\(copies\/\S+\.png\)before {2}after$/);
	});
});

describe("paste, drop and upload command", () => {
	const png = (name: string) => new File([new Uint8Array([1])], name, { type: "image/png" });
	const txt = new File(["x"], "notes.txt", { type: "text/plain" });
	const makeEvent = (type: string, files: File[]) => ({
		type, preventDefault: vi.fn(),
		clipboardData: { files }, dataTransfer: { files }, target: { files },
	});
	// Goes through the handlers registered by onload, as Obsidian would.
	const run = async (t: ReturnType<typeof setup>, type: string, files: File[]) => {
		const handlers: Record<string, (...args: unknown[]) => void> = {};
		const on = (name: string, handler: (...args: unknown[]) => void) => { handlers[name] = handler; };
		const input = { click: () => {}, remove: () => {}, oninput: (_ev: unknown) => {} };
		vi.stubGlobal("createEl", () => input);
		const plugin = t.plugin as unknown as {
			app: { workspace: object; vault: object };
			settings: R2UploaderSettings;
			onload(): Promise<void>;
			runPasteHandler(...args: unknown[]): Promise<unknown>;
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
		const pasteRun = vi.spyOn(plugin, "runPasteHandler");
		await plugin.onload();
		const event = makeEvent(type, files);
		if (type === "input") {
			handlers.command(t.editor, t.view);
			input.oninput(event);
		} else {
			handlers[`editor-${type}`](event, t.editor, t.view);
		}
		await pasteRun.mock.results[0].value;
	};
	const types = ["paste", "drop", "input"];

	it.each(types)("%s: a failed file is not reported as success", async (type) => {
		requestUrl.mockRejectedValue(new Error("Request failed, status 403"));
		const t = setup({ uploadOnDrag: true });
		await run(t, type, [png("a.png")]);
		expect(t.editor.text).toBe(`Error uploading file: Request failed, status 403${NOTE}`);
		expect(notices).not.toContain(SUCCESS);
		expect(notices.some((n) => n.includes("a.png"))).toBe(true);
	});

	it.each(types)("%s: a partly failed batch is not reported as success", async (type) => {
		requestUrl.mockResolvedValueOnce(OK).mockRejectedValue(new Error("Request failed, status 403"));
		const t = setup({ uploadOnDrag: true });
		await run(t, type, [png("a.png"), png("b.png")]);
		expect(t.editor.text).toMatch(/^!\[image\]\(\S+\)\nError uploading file: /);
		expect(notices).not.toContain(SUCCESS);
		expect(notices).toContain("Uploaded 1 of 2 files.");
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
});
