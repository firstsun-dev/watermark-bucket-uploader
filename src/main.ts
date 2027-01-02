// Based on jvsteiner/s3-image-uploader (MIT License)
// Extended with WebP conversion, watermark with live preview, and collapsible settings UI.

import { Editor, EditorPosition, MarkdownFileInfo, MarkdownView, Notice, Plugin, TFile } from "obsidian";
import { S3Client } from "@aws-sdk/client-s3";
import { minimatch } from "minimatch";
import { R2UploaderSettings, DEFAULT_SETTINGS, R2UploaderSettingTab, PasteFunction } from "./settings";
import { createS3Client } from "./uploader";
import { AutoUpload, InsertedLinks, pasteHandler } from "./pasteHandler";
import { FileReferences, findReferences, isLinkedElsewhere } from "./localLinks";
import { consumeOwnWrite, trackOwnWrite } from "./ownWrites";

const AUTO_UPLOAD_DELAY = 50;
const EMBED_WAIT = 3000;
const IMAGE_EXT_REGEX = /\.(jpg|jpeg|png|gif|webp)$/i;

const delay = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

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
		if (matchesGlobPattern(file.path, this.settings.ignorePattern)) return;

		const target = this.captureTarget(activeView.editor, activeView);
		try {
			const fileContent = await this.app.vault.readBinary(file);
			const newFile = new File([fileContent], file.name, { type: `image/${file.extension}` });
			// Another note may have opened while the image was read
			if (this.app.workspace.getActiveFile() !== target.infoFile || !this.isTargetOpen(target)) {
				new Notice(`Kept ${file.name}: the note was closed or changed before the upload.`);
				return;
			}

			const links = await this.uploadTo(target, null, {
				file: newFile,
				waitForEmbed: () => this.waitForEmbed(file, target),
				findEmbeds: () => this.findReferencesInNote(file, target).embeds,
			});
			if (!links) return;

			// Leave time for an undo or another edit before removing the local file
			await delay(AUTO_UPLOAD_DELAY);
			if (!this.isTargetOpen(target) || !links.isInNote()) {
				new Notice(`Kept ${file.name}: its new link could not be confirmed in the note.`);
				return;
			}
			const keepReason = this.getKeepReason(file, target, links.replacedCount);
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

	private findReferencesInNote(file: TFile, { editor, infoFile }: UploadTarget): FileReferences {
		const notePath = infoFile?.path ?? "";
		return findReferences(editor.getValue(), file, (path) => this.app.metadataCache.getFirstLinkpathDest(path, notePath));
	}

	/**
	 * When a file is dropped or pasted, Obsidian may create it first and add its embed later.
	 * Waits for the embed for a limited time, because some files are never embedded.
	 */
	private async waitForEmbed(file: TFile, target: UploadTarget): Promise<void> {
		for (let waited = 0; waited < EMBED_WAIT; waited += AUTO_UPLOAD_DELAY) {
			if (!this.isTargetOpen(target) || this.findReferencesInNote(file, target).embeds.length > 0) return;
			await delay(AUTO_UPLOAD_DELAY);
		}
	}

	/** Returns why the local file must be kept, or undefined if its only reference was replaced. */
	private getKeepReason(file: TFile, target: UploadTarget, replacedCount: number): string | undefined {
		if (!target.infoFile) return "the open note is unknown.";
		if (replacedCount === 0) return "no embed of it was found in the note.";
		if (isLinkedElsewhere(file, target.infoFile.path, this.app.metadataCache)) return "another note links to it.";
		const { embeds, hasOther } = this.findReferencesInNote(file, target);
		if (replacedCount > 1 || hasOther || embeds.length > 0) return "the note had other references to it.";
		return undefined;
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
	): Promise<InsertedLinks | undefined> {
		return this.uploadTo(this.captureTarget(editor, info), ev);
	}

	private uploadTo(
		target: UploadTarget,
		ev: ClipboardEvent | DragEvent | Event | null,
		autoUpload?: AutoUpload,
	): Promise<InsertedLinks | undefined> {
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
			autoUpload,
		);
	}
}

function matchesGlobPattern(filePath: string, pattern: string): boolean {
	if (!pattern?.trim()) return false;
	return pattern.split(",").map((p) => p.trim()).some((p) => minimatch(filePath, p));
}
