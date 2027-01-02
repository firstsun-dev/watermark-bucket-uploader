// Based on jvsteiner/s3-image-uploader (MIT License)
// Extended with WebP conversion, watermark with live preview, and collapsible settings UI.

import { Editor, MarkdownFileInfo, MarkdownView, Notice, Plugin, TFile } from "obsidian";
import { S3Client } from "@aws-sdk/client-s3";
import { minimatch } from "minimatch";
import { R2UploaderSettings, DEFAULT_SETTINGS, R2UploaderSettingTab, PasteFunction } from "./settings";
import { createS3Client } from "./uploader";
import { pasteHandler } from "./pasteHandler";

const AUTO_UPLOAD_DELAY = 50;
const IMAGE_EXT_REGEX = /\.(jpg|jpeg|png|gif|webp)$/i;

export default class R2UploaderPlugin extends Plugin {
	settings: R2UploaderSettings;
	s3: S3Client;
	pasteFunction: PasteFunction;

	log(...args: unknown[]): void {
		if (this.settings.debugMode) {
			console.debug("[R2Uploader]", ...args);
		}
	}

	shouldIgnoreCurrentFile(): boolean {
		const noteFile = this.app.workspace.getActiveFile();
		if (!noteFile || !this.settings.ignorePattern) return false;
		return matchesGlobPattern(noteFile.path, this.settings.ignorePattern);
	}

	createS3Client(): void {
		if (!this.settings.region) return;

		if (this.settings.useCustomImageUrl) {
			this.settings.imageUrlPath = this.settings.customImageUrl;
		} else {
			const baseUrl = this.settings.useCustomEndpoint
				? this.settings.customEndpoint
				: `https://s3.${this.settings.region}.amazonaws.com/`;
			this.settings.imageUrlPath = this.settings.forcePathStyle
				? `${baseUrl}${this.settings.bucket}/`
				: baseUrl.replace("://", `://${this.settings.bucket}.`);
		}

		this.s3 = createS3Client(this.settings);
	}

	async onload() {
		await this.loadSettings();
		this.addSettingTab(new R2UploaderSettingTab(this.app, this));
		this.createS3Client();

		this.addCommand({
			id: "upload-image",
			name: "Upload image",
			icon: "image-plus",
			mobileOnly: false,
			editorCallback: (editor, info) => {
				const input = createEl("input");
				input.type = "file";
				input.oninput = (event) => {
					if (event.target) void this.runPasteHandler(event, editor, info);
				};
				input.click();
				input.remove();
			},
		});

		this.pasteFunction = (event, editor, info) => { void this.runPasteHandler(event, editor, info); };
		this.registerEvent(this.app.workspace.on("editor-paste", this.pasteFunction));
		this.registerEvent(this.app.workspace.on("editor-drop", this.pasteFunction));

		this.registerAutoUploadOnCreate();
	}

	private registerAutoUploadOnCreate() {
		this.registerEvent(this.app.vault.on("create", (file) => {
			if (file instanceof TFile) void this.handleFileCreate(file);
		}));
	}

	private async handleFileCreate(file: TFile) {
		if (this.settings.disableAutoUploadOnCreate) return;
		if (!IMAGE_EXT_REGEX.test(file.path)) return;
		
		const activeView = this.app.workspace.getActiveViewOfType(MarkdownView);
		if (!activeView || this.shouldIgnoreCurrentFile()) return;

		const note = activeView.file;
		try {
			const fileContent = await this.app.vault.readBinary(file);
			const newFile = new File([fileContent], file.name, { type: `image/${file.extension}` });
			// Another note may have opened while the image was read
			if (this.app.workspace.getActiveFile() !== note || !this.isNoteOpen(activeView, note)) {
				new Notice(`Kept ${file.name}: the note was closed or changed before the upload.`);
				return;
			}

			const newLink = await this.runPasteHandler(null, activeView.editor, activeView, newFile);
			if (!newLink) return;
			
			// Wait for the editor to update with the new Obsidian link
			await new Promise((resolve) => window.setTimeout(resolve, AUTO_UPLOAD_DELAY));
			
			const content = activeView.editor.getValue();
			if (!this.isNoteOpen(activeView, note) || !content.includes(newLink)) {
				new Notice(`Kept ${file.name}: its new link could not be confirmed in the note.`);
				return;
			}
			const vaultWithConfig = this.app.vault as unknown as { getConfig(key: string): boolean };
			const useMarkdownLinks = vaultWithConfig.getConfig("useMarkdownLinks");
			
			const obsidianLink = useMarkdownLinks
				? `![](${file.name.split(" ").join("%20")})`
				: `![[${file.name}]]`;
				
			const position = content.indexOf(obsidianLink);
			if (position !== -1) {
				const from = activeView.editor.offsetToPos(position);
				const to = activeView.editor.offsetToPos(position + obsidianLink.length);
				activeView.editor.replaceRange("", from, to);
			} else {
				new Notice(`Failed to find: ${obsidianLink}`);
			}
			await this.app.fileManager.trashFile(file);
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			new Notice(`Error processing file: ${message}`);
		}
	}

	onunload() {}

	async loadSettings() {
		this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData()) as R2UploaderSettings;
	}

	async saveSettings() {
		await this.saveData(this.settings);
	}

	/**
	 * Obsidian reuses a view and its editor when another note opens in the same tab,
	 * and a closed view's editor is no longer saved. Check before editing after a wait.
	 */
	private isNoteOpen(info: MarkdownView | MarkdownFileInfo, note: TFile | null): boolean {
		if (info.file !== note) return false;
		if (!(info instanceof MarkdownView)) return true;
		let attached = false;
		this.app.workspace.iterateAllLeaves((leaf) => { if (leaf === info.leaf) attached = true; });
		return attached;
	}

	private runPasteHandler(
		ev: ClipboardEvent | DragEvent | Event | null,
		editor: Editor,
		info?: MarkdownView | MarkdownFileInfo,
		directFile?: File,
	): Promise<string | undefined> {
		const note = info?.file ?? null;
		const adapter = this.app.vault.adapter;
		const getFilePath = "getFilePath" in adapter
			? (path: string) => (adapter as unknown as { getFilePath(p: string): string }).getFilePath(path)
			: null;
		return pasteHandler(
			ev,
			editor,
			this.settings,
			this.s3,
			(path) => adapter.readBinary(path),
			(path, data) => adapter.writeBinary(path, new Uint8Array(data).buffer),
			getFilePath,
			() => {
				const f = this.app.workspace.getActiveFile();
				if (!f) return null;
				return { name: f.name, basename: f.basename, path: f.path };
			},
			(file) => {
				const tfile = this.app.vault.getAbstractFileByPath(file.path);
				if (!(tfile instanceof TFile)) return undefined;
				return this.app.metadataCache.getFileCache(tfile)?.frontmatter;
			},
			() => this.shouldIgnoreCurrentFile(),
			(...args) => this.log(...args),
			() => this.saveSettings(),
			() => !info || this.isNoteOpen(info, note),
			directFile,
		);
	}
}

function matchesGlobPattern(filePath: string, pattern: string): boolean {
	if (!pattern?.trim()) return false;
	return pattern.split(",").map((p) => p.trim()).some((p) => minimatch(filePath, p));
}
