import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MarkdownView, TFile } from "obsidian";
import R2UploaderPlugin from "../src/main";
import { createS3Client } from "../src/uploader";
import { DEFAULT_SETTINGS } from "../src/settings";

// Everything below the transport is real (handleFileCreate, pasteHandler, the
// S3 client). Only Obsidian's requestUrl is stubbed, so nothing reaches a network.
const { requestUrl } = vi.hoisted(() => ({ requestUrl: vi.fn() }));
vi.mock("obsidian", async (importOriginal) => ({
	...(await importOriginal<typeof import("obsidian")>()),
	requestUrl,
}));

interface PluginInternals {
	handleFileCreate(file: TFile): Promise<void>;
	runPasteHandler(ev: unknown, editor: unknown): Promise<void>;
}

function makeFile(path: string): TFile {
	const name = path.split("/").pop() ?? path;
	const [basename, extension] = name.split(".");
	return Object.assign(Object.create(TFile.prototype) as TFile, { path, name, basename, extension });
}

function setup(ignorePattern: string, notePath: string) {
	const note = makeFile(notePath);
	const editor = {
		getCursor: () => ({ line: 0, ch: 0 }),
		text: "![[image.png]]",
		getValue: () => editor.text,
		offsetToPos: (ch: number) => ({ line: 0, ch }),
		transaction: vi.fn(({ changes: [{ from, to = from, text }] }: { changes: { from: { ch: number }; to?: { ch: number }; text: string }[] }) => {
			editor.text = editor.text.slice(0, from.ch) + text + editor.text.slice(to.ch);
		}),
		replaceRange: vi.fn(),
	};
	const readBinary = vi.fn().mockResolvedValue(new Uint8Array([1, 2, 3]).buffer);
	const trashFile = vi.fn().mockResolvedValue(undefined);
	const saveData = vi.fn().mockResolvedValue(undefined);
	const settings = {
		...DEFAULT_SETTINGS,
		ignorePattern,
		accessKey: "fake",
		secretKey: "fake",
		region: "auto",
		bucket: "fake-bucket",
		useCustomEndpoint: true,
		customEndpoint: "http://127.0.0.1:9/",
		forcePathStyle: true,
		imageUrlPath: "http://127.0.0.1:9/fake-bucket/",
		convertToWebP: false,
	};
	const files: TFile[] = [];
	const leaf: { view?: MarkdownView } = {};
	const view = Object.assign(Object.create(MarkdownView.prototype) as MarkdownView, { editor, file: note, leaf });
	leaf.view = view;
	const plugin = Object.assign(Object.create(R2UploaderPlugin.prototype) as R2UploaderPlugin, {
		settings,
		s3: createS3Client(settings),
		saveData,
		app: {
			workspace: {
				getActiveFile: () => note,
				getActiveViewOfType: () => view,
				iterateAllLeaves: (callback: (leaf: unknown) => void) => callback(leaf),
			},
			vault: {
				adapter: {},
				readBinary,
				getConfig: () => false,
				getAbstractFileByPath: () => note,
			},
			metadataCache: {
				getFileCache: () => null,
				getFirstLinkpathDest: (linkpath: string) => files.find((f) => f.name === linkpath) ?? null,
				resolvedLinks: {},
				unresolvedLinks: {},
			},
			fileManager: { trashFile },
		},
	}) as unknown as PluginInternals;

	return {
		plugin,
		editor,
		create: (path: string) => {
			const file = makeFile(path);
			files.push(file);
			return plugin.handleFileCreate(file);
		},
		expectSkipped: () => {
			expect.soft(requestUrl).not.toHaveBeenCalled();
			expect.soft(trashFile).not.toHaveBeenCalled();
			expect.soft(readBinary).not.toHaveBeenCalled();
			expect.soft(editor.transaction).not.toHaveBeenCalled();
			expect.soft(editor.replaceRange).not.toHaveBeenCalled();
			expect.soft(saveData).not.toHaveBeenCalled();
		},
		expectUploaded: () => {
			expect(requestUrl).toHaveBeenCalledTimes(1);
			expect(requestUrl.mock.calls[0][0]).toMatchObject({ method: "PUT" });
			expect(editor.transaction).toHaveBeenCalledTimes(1);
			// The same edit inserts the new link and removes the old one
			expect(editor.text).toMatch(/^!\[image\]\(http:\/\/127\.0\.0\.1:9\/fake-bucket\/\S+\.png\)$/);
			expect(trashFile).toHaveBeenCalledTimes(1);
		},
	};
}

beforeEach(() => {
	requestUrl.mockReset().mockResolvedValue({ headers: {}, status: 200, arrayBuffer: new ArrayBuffer(0) });
	vi.stubGlobal("window", globalThis);
});
afterEach(() => vi.unstubAllGlobals());

describe("auto-upload on create: ignore pattern", () => {
	it("skips an attachment in an ignored folder while another note is open (#41)", async () => {
		const t = setup("Private/**", "Notes/foo.md");
		await t.create("Private/image.png");
		t.expectSkipped();
	});

	it.each([
		["attachment in a nested subfolder", "Private/**", "Notes/foo.md", "Private/a/b/image.png"],
		["attachment matched by a later pattern", "Archive/**, **/drafts/**", "Notes/foo.md", "Work/drafts/image.png"],
		["attachment matched by file glob", "**/*.png", "Notes/foo.md", "Assets/image.png"],
		["open note is ignored", "Private/**", "Private/foo.md", "Assets/image.png"],
		["both paths are ignored", "Private/**", "Private/foo.md", "Private/image.png"],
	])("skips: %s", async (_name, pattern, notePath, filePath) => {
		const t = setup(pattern, notePath);
		await t.create(filePath);
		t.expectSkipped();
	});

	it.each([
		["neither path matches", "Private/**", "Notes/foo.md", "Assets/image.png"],
		["no pattern of several matches", "Private/**, Archive/**", "Notes/foo.md", "Assets/image.png"],
		["similarly named folder", "Private/**", "Notes/foo.md", "Private2/image.png"],
		["single star does not reach subfolders", "Private/*", "Notes/foo.md", "Private/a/image.png"],
		["pattern is empty", "", "Private/foo.md", "Private/image.png"],
		["pattern is blank", "  ", "Private/foo.md", "Private/image.png"],
	])("still uploads: %s", async (_name, pattern, notePath, filePath) => {
		const t = setup(pattern, notePath);
		await t.create(filePath);
		t.expectUploaded();
	});
});

describe("paste, drop and upload command: ignore pattern follows the open note", () => {
	const files = () => [new File([new Uint8Array([1])], "image.png", { type: "image/png" })];
	const events = [
		["paste", () => ({ type: "paste", clipboardData: { files: files() } })],
		["drop", () => ({ type: "drop", dataTransfer: { files: files() } })],
		["input", () => ({ type: "input", target: { files: files() } })],
	] as const;

	it.each(events)("%s into an ignored note is left to Obsidian", async (_type, makeEvent) => {
		const t = setup("Private/**", "Private/foo.md");
		const preventDefault = vi.fn();
		await t.plugin.runPasteHandler({ ...makeEvent(), preventDefault }, t.editor);
		expect(preventDefault).not.toHaveBeenCalled();
		t.expectSkipped();
	});

	it.each(events)("%s into another note uploads", async (_type, makeEvent) => {
		const t = setup("Private/**", "Notes/foo.md");
		const preventDefault = vi.fn();
		await t.plugin.runPasteHandler({ ...makeEvent(), preventDefault }, t.editor);
		expect(preventDefault).toHaveBeenCalledTimes(1);
		expect(requestUrl).toHaveBeenCalledTimes(1);
		expect(t.editor.transaction).toHaveBeenCalledTimes(1);
	});
});
