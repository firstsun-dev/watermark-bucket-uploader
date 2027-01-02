import { Editor, EditorPosition, Notice } from "obsidian";
import { filesize } from "filesize";
import { R2UploaderSettings } from "./settings";
import { compressImage, convertToWebP, applyWatermark } from "./imageProcessor";
import { uploadFile, formatTimestamp, wrapFileDependingOnType, resolveFolder } from "./uploader";
import type { Range } from "./localLinks";
import { S3Client } from "@aws-sdk/client-s3";

const TABLE_SURROUNDING_CHARS = 20;
const REFRESH_DELAY = 100;
const SEQ_PADDING = 4;

export async function replaceText(
	editor: Editor,
	target: string,
	replacement: string,
): Promise<void> {
	const content = editor.getValue();
	const position = content.indexOf(target);
	if (position === -1) return;

	const surroundingBefore = content.substring(Math.max(0, position - TABLE_SURROUNDING_CHARS), position);
	const surroundingAfter = content.substring(position + target.length,
		Math.min(content.length, position + target.length + TABLE_SURROUNDING_CHARS));
	const isInTable = surroundingBefore.includes("|") && surroundingAfter.includes("|");
	const from = editor.offsetToPos(position);
	const to = editor.offsetToPos(position + target.length);

	try {
		editor.transaction({ changes: [{ from, to, text: replacement }] });
		if (isInTable) window.setTimeout(() => { try { editor.refresh(); } catch { /* ignore */ } }, REFRESH_DELAY);
	} catch (e) {
		console.error("[R2Uploader] replaceText error:", e);
	}
}

export function detectFileType(file: File, settings: { uploadVideo: boolean; uploadAudio: boolean; uploadPdf: boolean }): string {
	const type = file.type.toLowerCase();
	if (type.includes("video") && settings.uploadVideo) return "video";
	if (type.includes("audio") && settings.uploadAudio) return "audio";
	if (type.includes("application/pdf") && settings.uploadPdf) return "pdf";
	if (type.includes("image")) return "image";
	if (type.includes("presentation") || type.includes("powerpoint")) return "ppt";
	return "";
}

async function processFile(
	file: File,
	thisType: string,
	settings: R2UploaderSettings,
	readBinary: (path: string) => Promise<ArrayBuffer>,
	log: (...args: unknown[]) => void,
): Promise<File> {
	if (thisType !== "image") return file;

	let processedFile = file;
	if (settings.convertToWebP) {
		try { processedFile = await convertToWebP(processedFile, settings, log); }
		catch (e) { console.warn("[R2Uploader] WebP conversion failed:", e); }
	} else {
		log("pipeline: WebP skipped");
	}

	if (settings.enableImageCompression) {
		processedFile = await compressImage(processedFile, settings, log);
	} else {
		log("pipeline: compression skipped");
	}

	if (settings.watermarkEnabled || settings.watermarkLogoEnabled) {
		try { processedFile = await applyWatermark(processedFile, settings, readBinary, log); }
		catch (e) { console.warn("[R2Uploader] Watermark failed:", e); }
	} else {
		log(`pipeline: watermark skipped (text=${settings.watermarkEnabled}, logo=${settings.watermarkLogoEnabled})`);
	}
	return processedFile;
}

interface UploadResult {
	ok: boolean;
	text: string;
}

async function handleFileUpload(
	file: File,
	fileIndex: number,
	startSeq: number,
	thisType: string,
	settings: R2UploaderSettings,
	s3: S3Client,
	localUpload: boolean,
	folder: string,
	noteBasename: string,
	readBinary: (path: string) => Promise<ArrayBuffer>,
	writeBinary: (path: string, data: Uint8Array) => Promise<void>,
	getFilePath: ((path: string) => string) | null,
	log: (...args: unknown[]) => void,
): Promise<UploadResult> {
	try {
		log(`pipeline: start — "${file.name}" (${filesize(file.size)}, type=${thisType})`);
		const processedFile = await processFile(file, thisType, settings, readBinary, log);

		const buf = await processedFile.arrayBuffer();
		const seq = startSeq + fileIndex;
		const seqStr = String(seq).padStart(SEQ_PADDING, "0");
		const ts = formatTimestamp(new Date());
		const ext = processedFile.name.split(".").pop() ?? "bin";
		const newFileName = `${seqStr}_${ts}.${ext}`;
		log(`pipeline: final — ${newFileName} (${filesize(buf.byteLength)})`);

		const keyFolder = resolveFolder(folder, noteBasename, new Date());
		const key = keyFolder ? `${keyFolder}/${newFileName}` : newFileName;
		const uploadableFile = new File([buf], newFileName, { type: processedFile.type });

		let url: string;
		if (!localUpload) {
			url = await uploadFile(s3, settings, uploadableFile, key);
		} else {
			await writeBinary(key, new Uint8Array(buf));
			url = getFilePath ? getFilePath(key) : key;
		}

		log(`pipeline: uploaded → ${url}`);
		return { ok: true, text: wrapFileDependingOnType(url, thisType, "") };
	} catch (error) {
		console.error("[R2Uploader]", error);
		// The notice and the note omit the error message, which could contain credentials.
		new Notice(`Failed to upload ${file.name}. Check your connection and upload settings.`);
		return { ok: false, text: `Upload failed: ${file.name}` };
	}
}

const countOccurrences = (content: string, text: string) => content.split(text).length - 1;

/** Auto-upload of a file that already exists in the vault, which the note may embed. */
export interface AutoUpload {
	file: File;
	/** Obsidian may add the embed only after the file is created. */
	waitForEmbed: () => Promise<void>;
	findEmbeds: () => Range[];
}

export interface InsertedLinks {
	/** How many embeds of the local file the new link replaced; 0 if it was inserted at the cursor. */
	replacedCount: number;
	isInNote: () => boolean;
}

/** Inserts the results and reports them. Returns a value only on full success. */
function insertResults(
	results: (UploadResult | undefined)[],
	editor: Editor,
	cursorPos: EditorPosition,
	isNoteOpen: () => boolean,
	autoUpload?: AutoUpload,
): InsertedLinks | undefined {
	const uploadedCount = results.filter((r) => r?.ok).length;
	// Auto-upload keeps the original link on failure, so it inserts no failure text
	const insertable = results.filter((r): r is UploadResult => r !== undefined && (r.ok || !autoUpload));
	const text = insertable.map((r) => r.text).join("\n");
	let inserted: InsertedLinks | undefined;
	if (text) {
		if (!isNoteOpen()) {
			new Notice("The note was closed or changed during the upload, so no link was inserted.");
			return undefined;
		}
		inserted = insertText(text, editor, cursorPos, autoUpload);
	}
	if (uploadedCount === results.length) {
		new Notice("All files uploaded successfully");
		return inserted;
	}
	// A single failed file already has its own notice
	if (results.length > 1 || !results[0]) {
		new Notice(`Uploaded ${uploadedCount} of ${results.length} files.`);
	}
	return undefined;
}

/** Replaces the embeds of an auto-uploaded file, or inserts at the cursor. Runs without waiting, so positions stay valid. */
function insertText(text: string, editor: Editor, cursorPos: EditorPosition, autoUpload?: AutoUpload): InsertedLinks {
	const embeds = autoUpload?.findEmbeds() ?? [];
	const changes = embeds.length > 0
		? embeds.map(({ from, to }) => ({ from: editor.offsetToPos(from), to: editor.offsetToPos(to), text }))
		// The note may have been edited during an auto-upload
		: [{ from: autoUpload ? editor.getCursor() : cursorPos, text }];
	// The same text may already be in the note, so its presence alone proves nothing
	const expectedCount = countOccurrences(editor.getValue(), text) + changes.length;
	const isInNote = () => countOccurrences(editor.getValue(), text) >= expectedCount;

	editor.transaction({ changes });
	if (!isInNote()) throw new Error("The note could not be edited, so nothing was inserted.");
	return { replacedCount: embeds.length, isInNote };
}

/**
 * Uploads the event's files, or the file of an auto-upload, and inserts their links.
 * Returns a value only if every file was uploaded and inserted.
 */
export async function pasteHandler(
	ev: ClipboardEvent | DragEvent | Event | null,
	editor: Editor,
	cursorPos: EditorPosition,
	settings: R2UploaderSettings,
	s3: S3Client,
	readBinary: (path: string) => Promise<ArrayBuffer>,
	writeBinary: (path: string, data: Uint8Array) => Promise<void>,
	getFilePath: ((path: string) => string) | null,
	getActiveFile: () => { name: string; basename: string; path: string } | null,
	getFrontmatter: (file: { name: string; path: string }) => Record<string, unknown> | undefined,
	shouldIgnore: () => boolean,
	log: (...args: unknown[]) => void,
	saveSettings: () => Promise<void>,
	isNoteOpen: () => boolean,
	autoUpload?: AutoUpload,
): Promise<InsertedLinks | undefined> {
	if (ev?.defaultPrevented) return;

	const noteFile = getActiveFile();
	if (!noteFile?.name) return;

	const fm = getFrontmatter(noteFile) ?? {};
	const localUpload = (fm.localUpload as boolean | undefined) ?? settings.localUpload;
	const uploadVideo = (fm.uploadVideo as boolean | undefined) ?? settings.uploadVideo;
	const uploadAudio = (fm.uploadAudio as boolean | undefined) ?? settings.uploadAudio;
	const uploadPdf = (fm.uploadPdf as boolean | undefined) ?? settings.uploadPdf;

	let files: File[] = [];
	if (autoUpload) {
		files = [autoUpload.file];
	} else if (ev) {
		switch (ev.type) {
			case "paste":
				files = Array.from((ev as ClipboardEvent).clipboardData?.files || []);
				break;
			case "drop":
				if (!settings.uploadOnDrag && !(fm.uploadOnDrag)) return;
				files = Array.from((ev as DragEvent).dataTransfer?.files || []);
				break;
			case "input":
				files = Array.from((ev.target as HTMLInputElement).files || []);
				break;
		}
	}

	if (files.length === 0) return;
	if (shouldIgnore()) return;
	if (!isNoteOpen()) {
		new Notice("The note was closed or changed before the upload, so nothing was uploaded.");
		return;
	}
	if (ev) ev.preventDefault();
	new Notice("Uploading files...");

	const startSeq = settings.uploadSeq;
	settings.uploadSeq += files.length;
	await saveSettings();

	const folder = localUpload
		? ((fm.uploadFolder as string | undefined) ?? settings.localUploadFolder)
		: ((fm.uploadFolder as string | undefined) ?? settings.folder);

	const uploads = files.map((file, fileIndex) => {
		const thisType = detectFileType(file, { uploadVideo, uploadAudio, uploadPdf });
		if (!thisType) return Promise.resolve(undefined);

		return handleFileUpload(
			file, fileIndex, startSeq, thisType, settings, s3,
			localUpload, folder, noteFile.basename, readBinary, writeBinary,
			getFilePath, log,
		);
	});

	try {
		const results = await Promise.all(uploads);
		if (results.some((r) => r?.ok)) await autoUpload?.waitForEmbed();
		return insertResults(results, editor, cursorPos, isNoteOpen, autoUpload);
	} catch (error) {
		console.error("[R2Uploader] upload error:", error);
		const message = error instanceof Error ? error.message : String(error);
		new Notice(`Error: ${message}`);
	}
}
