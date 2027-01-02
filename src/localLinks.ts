import { getLinkpath, MetadataCache, TFile } from "obsidian";

export interface Range {
	from: number;
	to: number;
}

export interface FileReferences {
	/** Embeds in normal text, which can be replaced without losing anything else. */
	embeds: Range[];
	/** Whether anything else refers, or may refer, to the file. */
	hasOther: boolean;
}

const WIKILINK = /(!?)\[\[([^[\]\n]+)\]\]/g;
// ![alt](path "title"); the path may contain balanced parentheses
const MARKDOWN_LINK = /(!?)\[[^[\]\n]*\]\(([^\s()<>]*(?:\([^\s()]*\)[^\s()<>]*)*)(?:[ \t]["'][^()\n]*)?\)/g;
// ![alt](<path> "title")
const WRAPPED_MARKDOWN_LINK = /(!?)\[[^[\]\n]*\]\(<([^<>\n]*)>[^()\n]*\)/g;
const WEB_URL = /^https?:/i;
const INLINE_CODE = /`[^`\n]+`/g;
const CODE_FENCE = /^[\s>*+\-\d.)]*(`{3,}|~{3,})/;

function decode(path: string): string {
	try { return decodeURIComponent(path); }
	catch { return path; }
}

function toRange(match: RegExpMatchArray): Range {
	const from = match.index ?? 0;
	return { from, to: from + match[0].length };
}

/** Properties and code, where link syntax is not a normal embed. */
function findLiteralRanges(content: string): Range[] {
	const ranges = Array.from(content.matchAll(INLINE_CODE), toRange);
	let from = 0;
	let closing = "";
	for (const line of content.split("\n")) {
		const to = from + line.length;
		const marker = from === 0 && line === "---" ? line : CODE_FENCE.exec(line)?.[1];
		if (closing) ranges.push({ from, to });
		if (!closing) closing = marker ?? "";
		else if (line === closing || marker?.startsWith(closing)) closing = "";
		from = to + 1;
	}
	return ranges;
}

/** Finds references to `file` in a note. A link counts only if Obsidian resolves it to that exact file. */
export function findReferences(content: string, file: TFile, resolve: (linkpath: string) => TFile | null): FileReferences {
	const literal = findLiteralRanges(content);
	const links = [
		// A pipe inside a table is written as \|
		...Array.from(content.matchAll(WIKILINK), (m) => ({ ...toRange(m), isEmbed: m[1] !== "", url: "", path: getLinkpath(m[2].split(/\\?\|/)[0]) })),
		...[MARKDOWN_LINK, WRAPPED_MARKDOWN_LINK].flatMap((pattern) => Array.from(content.matchAll(pattern), (m) => (
			{ ...toRange(m), isEmbed: m[1] !== "", url: m[2], path: decode(m[2].split("#")[0]) }
		))),
	].sort((a, b) => a.from - b.from);

	const embeds: Range[] = [];
	let hasOther = false;
	let rest = "";
	let position = 0;
	for (const { from, to, isEmbed, url, path } of links) {
		const isWeb = WEB_URL.test(url);
		const destination = isWeb || !path ? null : resolve(path);
		if (!isWeb && !destination) continue; // stays in `rest`, so an unresolved link to this name is noticed
		rest += content.slice(position, from) + "\n";
		position = to;
		if (destination !== file) continue;
		if (isEmbed && !literal.some((range) => from < range.to && to > range.from)) embeds.push({ from, to });
		else hasOther = true;
	}
	rest = (rest + content.slice(position)).toLowerCase();

	// Covers HTML, reference definitions, file URLs and links that Obsidian has not indexed yet
	const names = [file.name, encodeURI(file.name), encodeURIComponent(file.name)];
	return { embeds, hasOther: hasOther || names.some((name) => rest.includes(name.toLowerCase())) };
}

/** Whether Obsidian's index lists a link to `file` from any note other than `notePath`. */
export function isLinkedElsewhere(file: TFile, notePath: string, cache: MetadataCache): boolean {
	const name = file.name.toLowerCase();
	const isOtherNote = ([source]: [string, unknown]) => source !== notePath;
	return Object.entries(cache.resolvedLinks).filter(isOtherNote).some(([, links]) => file.path in links)
		// A link written before the file existed may not have been resolved again yet
		|| Object.entries(cache.unresolvedLinks).filter(isOtherNote).some(([source, links]) =>
			Object.keys(links).some((link) => link.toLowerCase().endsWith(name) && cache.getFirstLinkpathDest(link, source) === file));
}
