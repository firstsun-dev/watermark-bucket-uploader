# Proposal

Refs #19 (first batch). Baseline: `main` at `69f0d15a362682f095b3317401aff56f80f77086`.

## Why

The settings tab is grouped by implementation area, gives no help with provider-specific values, accepts malformed input silently, and shows a connection result for three seconds only. First-time setup is therefore trial and error, and a user cannot tell whether the current credentials have been tested.

## What Changes

- Regroup the existing settings into six sections, in this order: Storage, Links, Upload behavior, Image optimization, Watermark, Advanced. Debug moves into Advanced. The grouping is the one approved from PR #26; no code is taken from that branch.
- Add a storage provider choice (Cloudflare R2, AWS S3, MinIO, Backblaze B2, Other S3-compatible) that fills blanks with known values and never overwrites a value the user entered.
- Save text and number fields once per edit instead of on every keystroke: on leaving the field, on Enter, or when settings close. Half-typed values never reach uploads.
- Validate the whole edit and show the error at the field. A malformed value is not saved, so the last working value stays in use.
- Show which host requests really go to when it does not match the chosen provider.
- Stop using the previous connection as soon as a connection setting is saved. When required settings are missing, refuse uploads before anything is sent and say what to fix.
- Keep the connection test result visible with its bucket and host, and mark it "needs retest" when a saved connection setting changes.
- Meet accessibility, keyboard, 320px and Obsidian theme requirements for everything this batch touches.

No setting is removed or renamed in `data.json`, and nothing is rewritten when the plugin loads. Existing working setups keep their destination, including those that reach AWS through an empty custom endpoint. One rare case changes: a setup with a blank access or secret key is refused instead of sending requests signed with an empty key (design D9).

## Non-goals

These stay in #19 for later changes, or in their own issues:

- Watermark interaction: Text/Logo tabs, nine-position picker, watermark presets, preview toolbar. Existing watermark settings only change place.
- Upload HTTP metadata (#18) and the auto-upload folder whitelist (#23). The design only reserves where they will go.
- The ignore-pattern defect that PR #27 fixed on another branch. It has its own fix (#41).
- A setup status card, link outcome preview, renamed or inverted upload toggles, folder suggestions, and timed (debounced) saving.
- Keeping the original file when an auto-upload fails. This needs a separate fix, which must be merged before this change starts refusing uploads (see the design).
- Other changes to upload, image processing or link generation. The only upload changes here are which client is used and the check before sending.

## Capabilities

### New Capabilities

- `settings-layout`: how settings are grouped, kept compatible with saved data, and made usable by keyboard, screen reader and narrow screens.
- `settings-validation`: which values are accepted, when errors appear, and what happens to rejected input.
- `storage-connection`: provider presets, destination hints, when uploads may use the connection, and the connection test with its states and credential safety.

### Modified Capabilities

None. This is the first OpenSpec change in the repository.

## Impact

- Code, in later PRs: `src/settings.ts` is split into `src/settings/`; `src/main.ts` manages the client and holds the in-memory test result; `src/pasteHandler.ts` and `src/uploader.ts` check the client before sending; `styles.css`; and the file path in the `eslint.config.mts` settings exemption.
- Saved data: one optional new field, `storageProvider`.
- Docs, in later PRs: `README.md`, `README.zh-TW.md`, both R2 setup guides and `docs/architecture.md`.
- Dependencies: none added. Network: no new destinations; the test still sends one `HeadBucket` request to the configured endpoint.
