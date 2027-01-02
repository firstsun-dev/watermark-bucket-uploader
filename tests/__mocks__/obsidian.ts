// Minimal stub so uploader.ts can be imported in the test environment
export const requestUrl = () => Promise.resolve({ headers: {}, status: 200, arrayBuffer: new ArrayBuffer(0) });
export type RequestUrlParam = unknown;
export class Notice { constructor(_msg: string) {} }
export class Plugin {}
export class PluginSettingTab {}
export class Setting {}
export class TextComponent {}
export const setIcon = () => {};
export class TFile {}
export class MarkdownView {}
export class Editor {}
export const normalizePath = (path: string) =>
	path.replace(/[\\/]+/g, "/").replace(/^\/|\/$/g, "").replace(/[\u00A0\u202F]/g, " ").normalize("NFC") || "/";
export const getLinkpath = (linktext: string) => linktext.split("#")[0].replace(/[\u00A0\u202F]/g, " ").trim().normalize("NFC");
