// Based on jvsteiner/s3-image-uploader (MIT License)
// Extended with WebP conversion, watermark with live preview, and collapsible settings UI.

import { Editor, EditorPosition, MarkdownFileInfo, MarkdownView, Notice, Plugin, TFile } from "obsidian";
import { S3Client } from "@aws-sdk/client-s3";
import { minimatch } from "minimatch";
import { R2UploaderSettings, DEFAULT_SETTINGS, R2UploaderSettingTab, PasteFunction } from "./settings";
import { createS3Client } from "./uploader";
import { pasteHandler } from "./pasteHandler";
import { findReferences, isLinkedElsewhere } from "./localLinks";
import { consumeOwnWrite, trackOwnWrite } from "./ownWrites";

const AUTO_UPLOAD_DELAY = 50;
const IMAGE_EXT_REGEX = /\.(jpg|jpeg|png|gif|webp)$/i;

/** The note an upload was started in, captured before any wait. */
interface UploadTarget {
	editor: Editor;
	cursor: EditorPosition;
	activeFile: TFile | null;
	info?: MarkdownView | MarkdownFileInfo;
	infoFile?: TFile | null;
	infoEditor?: Editor;
}

export default class R2UploaderPlugin extends Plugin {
	settings: R2UploaderSettings;
	s3: S3Client;
	pasteFunction: PasteFunction;

	log(...args: unknown[]): void {
		if (this.settings.debugMode) {
			console.debug("[R2Uploader]", ...args);
		}
	}

	shouldIgnoreCurrentFile(noteFile = this.app.workspace.getActiveFile()): boolean {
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
				// Another note may open while the file picker is shown
				const target = this.captureTarget(editor, info);
				const input = createEl("input");
				input.type = "file";
				input.oninput = (event) => {
					if (event.target) void this.uploadTo(target, event);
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
		if (consumeOwnWrite(file.path)) return;
		if (this.settings.disableAutoUploadOnCreate) return;
		if (!IMAGE_EXT_REGEX.test(file.path)) return;
		
		const activeView = this.app.workspace.getActiveViewOfType(MarkdownView);
		if (!activeView || this.shouldIgnoreCurrentFile()) return;

		const target = this.captureTarget(activeView.editor, activeView);
		try {
			const fileContent = await this.app.vault.readBinary(file);
			const newFile = new File([fileContent], file.name, { type: `image/${file.extension}` });
			// Another note may have opened while the image was read
			if (this.app.workspace.getActiveFile() !== target.infoFile || !this.isTargetOpen(target)) {
				new Notice(`Kept ${file.name}: the note was closed or changed before the upload.`);
				return;
			}

			const isLinkInNote = await this.runPasteHandler(null, activeView.editor, activeView, newFile);
			if (!isLinkInNote) return;
			
			// Wait for the editor to update with the new Obsidian link
			await new Promise((resolve) => window.setTimeout(resolve, AUTO_UPLOAD_DELAY));
			
			if (!this.isTargetOpen(target) || !isLinkInNote()) {
				new Notice(`Kept ${file.name}: its new link could not be confirmed in the note.`);
				return;
			}
			const keepReason = this.removeOldLink(file, target);
			if (keepReason) {
				new Notice(`Uploaded ${file.name} but kept the local file: ${keepReason}`);
				return;
			}
			await this.app.fileManager.trashFile(file);
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			new Notice(`Error processing file: ${message}`);
		}
	}

	/**
	 * Removes the note's link to the uploaded file, only if it is the file's single reference.
	 * Returns why the local file must be kept, or undefined if nothing refers to it any more.
	 */
	private removeOldLink(file: TFile, { editor, infoFile }: UploadTarget): string | undefined {
		if (!infoFile) return "the open note is unknown.";
		const { metadataCache } = this.app;
		if (isLinkedElsewhere(file, infoFile.path, metadataCache)) return "another note links to it.";

		const find = () => findReferences(editor.getValue(), file, (path) => metadataCache.getFirstLinkpathDest(path, infoFile.path));
		const { embeds, hasOther } = find();
		if (hasOther || embeds.length > 1) return "the note has other references to it.";
		if (embeds.length === 0) return "no link to it was found in the note.";

		editor.replaceRange("", editor.offsetToPos(embeds[0].from), editor.offsetToPos(embeds[0].to));
		const left = find();
		return left.hasOther || left.embeds.length > 0 ? "its old link could not be removed." : undefined;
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
	private isTargetOpen({ info, infoFile, infoEditor }: UploadTarget): boolean {
		if (!info) return true;
		if (info.file !== infoFile || info.editor !== infoEditor) return false;
		// Other editors, such as canvas cards, have no leaf of their own
		if (!(info instanceof MarkdownView)) return true;
		let attached = false;
		this.app.workspace.iterateAllLeaves((leaf) => {
			if (leaf === info.leaf && leaf.view === info) attached = true;
		});
		return attached;
	}

	private captureTarget(editor: Editor, info?: MarkdownView | MarkdownFileInfo): UploadTarget {
		return {
			editor,
			cursor: editor.getCursor(),
			activeFile: this.app.workspace.getActiveFile(),
			info,
			infoFile: info?.file,
			infoEditor: info?.editor,
		};
	}

	private runPasteHandler(
		ev: ClipboardEvent | DragEvent | Event | null,
		editor: Editor,
		info?: MarkdownView | MarkdownFileInfo,
		directFile?: File,
	): Promise<(() => boolean) | undefined> {
		return this.uploadTo(this.captureTarget(editor, info), ev, directFile);
	}

	private uploadTo(
		target: UploadTarget,
		ev: ClipboardEvent | DragEvent | Event | null,
		directFile?: File,
	): Promise<(() => boolean) | undefined> {
		const adapter = this.app.vault.adapter;
		const getFilePath = "getFilePath" in adapter
			? (path: string) => (adapter as unknown as { getFilePath(p: string): string }).getFilePath(path)
			: null;
		return pasteHandler(
			ev,
			target.editor,
			target.cursor,
			this.settings,
			this.s3,
			(path) => adapter.readBinary(path),
			(path, data) => trackOwnWrite(path, (normalized) => adapter.writeBinary(normalized, new Uint8Array(data).buffer)),
			getFilePath,
			() => {
				const f = target.activeFile;
				if (!f) return null;
				return { name: f.name, basename: f.basename, path: f.path };
			},
			(file) => {
				const tfile = this.app.vault.getAbstractFileByPath(file.path);
				if (!(tfile instanceof TFile)) return undefined;
				return this.app.metadataCache.getFileCache(tfile)?.frontmatter;
			},
			() => this.shouldIgnoreCurrentFile(target.activeFile),
			(...args) => this.log(...args),
			() => this.saveSettings(),
			() => this.isTargetOpen(target),
			directFile,
		);
	}
}

function matchesGlobPattern(filePath: string, pattern: string): boolean {
	if (!pattern?.trim()) return false;
	return pattern.split(",").map((p) => p.trim()).some((p) => minimatch(filePath, p));
}
