# Design

## Context

Facts about `main` at `69f0d15` that shape the approach:

- `src/settings.ts` (701 lines) holds the types, defaults and whole tab. `loadSettings()` merges `data.json` over the defaults; there is no migration step.
- Text fields save on every keystroke. The two URL fields also normalize on every keystroke, so typing `h` saves `https://h/`, and clearing the field saves `https://`. An upload during an edit can therefore go to a host that was never intended.
- The S3 client treats a blank endpoint as "use AWS". With `useCustomEndpoint` on, `customEndpoint: ""` sends requests to `s3.<region>.amazonaws.com`, while `https://` fails with `Invalid URL`. This was checked against the installed SDK.
- `createS3Client()` in `src/main.ts` returns early when the region is blank, so `plugin.s3` can be an older client than the settings on screen.
- Obsidian's `requestUrl` throws on HTTP 400 and above. Connection failures therefore often arrive as a plain error with a `status`, not as an SDK error.
- The connection test shows and logs the raw error.
- `SettingTab.hide()` can be overridden in both the 1.6.6 and the installed 1.14 type definitions. The current ones say that it runs when the user navigates away, switches tab or closes settings, and that it is "not guaranteed to run when the host window is destroyed". Nothing says that Obsidian waits for asynchronous work started in it.
- `minAppVersion` is 1.6.6, so the declarative settings API is unavailable. `eslint.config.mts` exempts only the path `src/settings.ts` from the rule that asks for it.
- Tests run in Node without a DOM.
- A merge to `main` that changes code triggers semantic-release. `feat`, `fix`, `perf` and `refactor` commits publish a version.

## Goals / Non-Goals

**Goals:** keep runtime upload code unchanged; put every rule in pure functions that can be tested without a DOM; make each implementation PR safe to release alone.

**Non-Goals:** see the proposal. In addition: no new dependency, no general form framework, no data migration.

## Decisions

### D1. Section mapping

Native `<details>`/`<summary>` stays, which gives keyboard and screen reader support for free. A visible chevron is added, because the current CSS hides the native marker and styles a `.r2-chevron` element that is never created. Storage starts expanded and the others collapsed. The tab navigation and status row of PR #26 are not adopted.

Labels and descriptions stay as they are unless listed under "Change".

| Setting(s) in `data.json` | Current place | New place | Change |
|---|---|---|---|
| `localUpload`, `localUploadFolder` | Upload settings | Storage | None. Connection fields stay visible when this is on, because a note can override it in frontmatter |
| `storageProvider` (new) | none | Storage | New dropdown |
| `useCustomEndpoint`, `customEndpoint` | Connection › Advanced | Storage | Example follows provider |
| `region` | Connection | Storage | Example follows provider |
| `bucket` | Connection | Storage | None |
| `accessKey`, `secretKey` | Connection | Storage | Show/hide control becomes a real button |
| `forcePathStyle` | Connection › Advanced | Storage | None |
| `folder` | Connection | Storage | None |
| Test connection (action) | Connection, first row | Storage, last row | Persistent status |
| `useCustomImageUrl`, `customImageUrl` | Connection › Advanced | Links | Validation |
| `queryStringKey`, `queryStringValue` | Connection › Advanced | Links | Warning |
| `uploadOnDrag`, `uploadVideo`, `uploadAudio`, `uploadPdf` | Upload settings | Upload behavior | None |
| `disableAutoUploadOnCreate`, `ignorePattern` | Upload settings | Upload behavior | None |
| `convertToWebP`, `webpQuality` | Image processing | Image optimization | None |
| `enableImageCompression`, `imageCompressionQuality` | Image processing | Image optimization | None |
| `maxImageCompressionSize`, `maxImageWidthOrHeight` | Image processing | Image optimization | Validation |
| `previewBackground`, `previewBackgroundColor`, `previewResolution`, `previewResolutionCustom` | Watermark | Watermark | None |
| `watermarkEnabled`, `watermarkText`, `watermarkFontFamily`, `watermarkFontSize`, `watermarkBold`, `watermarkItalic`, `watermarkColor`, `watermarkPosition`, `watermarkOffsetX`, `watermarkOffsetY` | Watermark | Watermark | None |
| `watermarkLogoEnabled`, `watermarkLogoPath`, `watermarkLogoSize`, `watermarkLogoOpacity`, `watermarkLogoPosition`, `watermarkLogoOffsetX`, `watermarkLogoOffsetY` | Watermark | Watermark | None |
| `bypassCors` | Connection › Advanced | Advanced | None. No code reads it today |
| `debugMode` | Debug | Advanced | None |
| `imageUrlPath`, `watermarkFont`, `uploadSeq` | no control | no control | Internal; kept as is |

### D2. Saved data and compatibility

- The only new field is optional: `storageProvider?: "cloudflare-r2" | "aws-s3" | "minio" | "backblaze-b2" | "other"`. It is not in the defaults. Upload code never reads it.
- Nothing is written on load. When the field is missing or has an unknown value, the provider shown is inferred, in this order, and saved only when the user picks one:

| Saved configuration | Provider shown |
|---|---|
| Custom endpoint on, host is or ends in `.r2.cloudflarestorage.com` | Cloudflare R2 |
| Custom endpoint on, host ends in `.backblazeb2.com` | Backblaze B2 |
| Custom endpoint on, host ends in `.amazonaws.com` or `.amazonaws.com.cn` | AWS S3 |
| Custom endpoint on, any other endpoint | Other S3-compatible |
| Custom endpoint off, any of region, bucket, access key, secret key is filled | AWS S3 |
| Otherwise | "Choose a provider" |

- MinIO cannot be recognized from a host name, which is why the choice has to be saved at all.
- PR #26 also added `storageDestination` and `publicUrlMode`. Both duplicate existing booleans and could disagree with them, so they are left out.
- **Blank endpoint.** In this document an endpoint is blank when it is `""`, `https://` or `http://`. All three are shown as an empty field. Clearing the field and leaving it saves `https://`, as today, because that value makes uploads fail instead of falling back to AWS. An existing `""` with the custom endpoint on is left alone on load, because such a setup may work today through the AWS fallback. It changes to `https://` only when the user picks a provider other than AWS or turns the custom endpoint on (D3, rule 3). The same blank rule applies to `customImageUrl`.

### D3. Provider presets

A preset runs only when the user picks a provider, never on load. "Complete" means that, before the selection, access key, secret key, region and bucket are all non-blank, and so is the endpoint if the custom endpoint is on.

| Provider | Region, if blank | Custom endpoint | Path-style | Endpoint example |
|---|---|---|---|---|
| Cloudflare R2 | `auto` | Turn on, if not complete | Leave | `https://<account-id>.r2.cloudflarestorage.com/` |
| AWS S3 | Leave; example `us-east-1` | Turn off, only if the endpoint is blank | Leave | Not needed |
| MinIO | `us-east-1` | Turn on, if not complete | Turn on, if not complete | `https://minio.example.com:9000/` |
| Backblaze B2 | Leave; example `us-west-004` | Turn on, if not complete | Leave | `https://s3.<region>.backblazeb2.com/` |
| Other S3-compatible | Leave | Turn on, if not complete | Leave | `https://s3.example.com/` |

Rules:

1. Examples are placeholders in the input. They are never saved.
2. A non-blank region, endpoint, credential, bucket, folder or public URL is never changed, including a region that an earlier preset filled. The preset cannot tell the two apart, and validation catches the case that matters (`auto` with AWS).
3. After the user picks R2, MinIO, B2 or Other, if the custom endpoint is on and `customEndpoint` is `""`, it becomes `https://`. It does not matter whether the preset turned the custom endpoint on or it was on already. The same happens when the user turns the custom endpoint on by hand. Uploads then fail until an endpoint is entered, instead of going to AWS. Picking AWS afterwards turns the custom endpoint off, because the endpoint is blank, and AWS uploads work again.
4. Path-style is never turned off.
5. A mismatch between the provider and the real destination shows a hint, as described below.
6. AWS and B2 regions depend on the bucket, so a guess would look configured and then fail. They are left blank.
7. Drafts (D4) are committed before the preset runs. It works on saved values and updates the visible text of the fields it changes.

**Destination hints.** The hint is calculated from saved settings, so it appears after a provider change, after an endpoint edit and when settings open. It never blocks saving, testing or uploading. R2, B2 and AWS have known host patterns (D2). MinIO and Other have none, so any unknown host is normal for them.

| Hint | Condition | Meaning of the text |
|---|---|---|
| H1 | Custom endpoint on; its host belongs to a known provider other than the selected one | Requests go to `<host>`, which belongs to `<that provider>`. Change the endpoint or the provider |
| H2 | R2 or B2 selected; custom endpoint on; host is unknown | Requests go to `<host>`. This is not a standard address of `<selected provider>`; ignore this if it is your own domain or proxy |
| H3 | AWS selected; custom endpoint on; host is unknown | Requests go to `<host>`, not directly to AWS. Turn off the custom endpoint to use AWS |
| H4 | R2, MinIO, B2 or Other selected; custom endpoint off | Requests go to `s3.<region>.amazonaws.com`. Turn on the custom endpoint |
| H5 | R2, MinIO, B2 or Other selected; custom endpoint on and blank | Uploads fail until an endpoint is entered |

At most one hint applies. A malformed saved endpoint shows no hint, because the field check reports it. For AWS with a known R2 or B2 host, H1 also says how to turn the custom endpoint off.

Result of switching a complete setup, where nothing but the recorded provider changes:

| Current setup ↓ / selected → | R2 | AWS S3 | MinIO | B2 | Other |
|---|---|---|---|---|---|
| R2 endpoint | none | H1 | H1 | H1 | H1 |
| AWS, custom endpoint off | H4 | none | H4 | H4 | H4 |
| AWS host as custom endpoint | H1 | none | H1 | H1 | H1 |
| MinIO on its own host | H2 | H3 | none | H2 | none |
| B2 endpoint | H1 | H1 | H1 | none | H1 |
| Other on an unknown host | H2 | H3 | none | H2 | none |

*Alternative:* PR #26 replaced region, endpoint and path-style on every switch. That keeps the label and runtime consistent but discards user values, which this batch forbids.

### D4. Validation

Three outcomes, decided by pure functions that return a code, not a message containing the input:

| Outcome | Saved? | Blocks the test? |
|---|---|---|
| Malformed | No, last saved value stays in use | Yes, while the rejected draft is in the field |
| Required or inconsistent | Yes | Yes |
| Warning | Yes | No |

| Field | Malformed | Required or inconsistent | Warning |
|---|---|---|---|
| Endpoint | Not an `http(s)` URL with a host; has user info, query or fragment | Blank while the custom endpoint is on | `http` |
| Region | Contains whitespace or `/` | Blank; `auto` with AWS S3 and no custom endpoint | |
| Bucket | Contains whitespace or `/` | Blank | |
| Access key, secret key | | Blank | |
| Custom image URL | As for endpoint | Blank while in use | Not in use with Cloudflare R2 |
| Query string key and value | | | Only one is set |
| Max size (MB) | Not a number above 0 | | |
| Max width / height | Not a whole number above 0 | | |

Errors in Links and Image optimization never block the connection test; only the connection fields do.

**One commit per edit.** Typing changes only an in-memory draft. A commit checks the complete draft once and, if accepted, updates the setting, rebuilds the S3 client where the field needs it, and saves once.

| Moment | What happens |
|---|---|
| Open settings | No error. Destination hints and warnings may show, as they describe saved state. No draft exists |
| Typing | Update the draft only: no setting, client or file changes. Clear an error that no longer applies to the draft. Show no new error |
| Leaving the field, or Enter | If edited, commit. Accepted: show the saved form. Malformed: keep the draft visible with an error, and keep the old saved value. If not edited, check and show only |
| Picking a provider | Commit all drafts, then apply the preset |
| Run test | Commit all drafts, check all connection fields, show all errors, focus the first |
| Closing settings | Commit every accepted draft, discard the malformed ones |
| Load | Nothing is checked or changed |

- **Why not per keystroke.** While `https://old.example.com` is being replaced, `https://a` is already a valid URL. Saving it would overwrite the old value and could send an upload to the wrong host. Validity at each step does not help; only the end of the edit shows what the user meant. A timer has the same flaw when the user pauses.
- **Fields covered:** every text and number input in Storage, Links, Upload behavior and Image optimization, including credentials, folders and the ignore pattern. Toggles, dropdowns, sliders and color pickers still save at once.
- **Exception:** text inputs in the Watermark section (text, font family, color, logo path, custom preview resolution) keep saving on each keystroke, because the live preview depends on it. Existing watermark behavior is unchanged.
- **No write without a change.** A field that was not edited, or whose accepted value equals the saved one, writes nothing. Enter followed by blur, or blur followed by close, therefore saves once. Enter that confirms an input method composition does not commit.
- **Blank values** are accepted, so clearing a credential and leaving the field removes it from the saved data. The "required" error shows after that.
- **Closing.** The tab overrides `hide()`, calls the parent method, and commits from the in-memory drafts, not from inputs that may already be detached. The setting and client change before `hide()` returns, so an upload right after closing uses the new value. Writing `data.json` continues in the background, because Obsidian does not wait for it. Closing with Escape counts as closing and also commits.
- **Known limitation.** If Obsidian reloads, crashes or destroys the window before `hide()` runs or the write finishes, the draft can be lost. The last saved value remains.
- A malformed draft is discarded on close. The error says "Not saved" so this is not a surprise. A saved value that is already malformed is reported on blur without "Not saved", and is not modified.
- Error text is linked with `aria-describedby`, and the input gets `aria-invalid`. Messages sit in a polite live region that exists before the message does.

### D5. Connection test states

The plugin instance keeps two in-memory values: the current run with its run ID, and the last finished result with the settings snapshot it used. The state is calculated, not stored:

| State | Condition (first match wins) |
|---|---|
| Testing | A run is in progress |
| Not tested | No finished result |
| Needs retest | Snapshot differs from the saved settings |
| Successful / Failed | Snapshot equals the saved settings |

```text
not tested ──run──▶ testing ──end, saved settings same──▶ successful | failed
                       │                                       │        ▲
                       └──end, saved settings differ──▶ needs ◀┘ commit │
                                                        retest ─────────┘
                                                          commit of the tested values
successful | failed | needs retest ──run──▶ testing
```

"End" is a reply or the time limit. "Commit" includes toggles, which save at once.

- **Snapshot:** access key, secret key, region, bucket, path-style, custom endpoint on/off, and the endpoint when it is on. It is taken from the saved settings after drafts are committed. Comparing values means no field handler can forget to reset the state, and commits during a test are covered. Typing alone does not change the state, because uploads still use the tested values; "needs retest" appears when the edit is committed.
- **Not kept across restarts.** A saved result would need a copy or hash of the credentials in `data.json`, would sync to devices with a different network, and could claim success for a key that was revoked since. Closing and reopening settings keeps it, because it belongs to the plugin and not to the tab.
- The run builds its own client from the snapshot with the existing `createS3Client(settings)`, because `plugin.s3` can be outdated. It sends the same `HeadBucket` request as today, with a 15-second abort signal and no change to the upload transport.
- **Order of a run:** ignore the request if a run is in progress; commit all drafts; check the connection fields; take the snapshot and a new run ID; send. Everything before sending happens without waiting, so a second click cannot slip in between.
- **One at a time.** The control uses `aria-disabled` and ignores activation during a run. A real `disabled` attribute would drop keyboard focus.
- **Late replies.** Obsidian's `requestUrl` cannot be cancelled, so a reply can arrive after the time limit. The end of a run, by reply or time limit, clears the current run ID, and unloading the plugin does too. A reply whose ID is not current is dropped: it changes no result, interface or log.
- **Destination host.** Both success and failure show the bucket and the service host: the host of the custom endpoint, with its port if it is not the default, or `s3.<region>.amazonaws.com` when the custom endpoint is off. User info, path and query are never shown. With path-style off, the SDK usually puts the bucket in front of this host, but not for an IP address or for names that cannot be a host label. The status shows the host without that prefix, since the bucket is shown next to it. Tests compare it with the host of the request that the stub transport receives, allowing exactly the `<bucket>.` prefix.
- A run that fails the field check never starts, so the previous state stays.
- "Needs retest" also states the earlier result and its time. Success reads "Bucket reached", because `HeadBucket` proves neither write permission nor public access.
- The temporary button labels and the two `Notice` popups are removed. The status line replaces them.

### D6. Credential safety

Errors are reduced to a category before anything displays or logs them. Raw messages are never used: S3 error bodies can repeat the access key ID and the string to sign.

| Signal (`status` or SDK HTTP status) | Message |
|---|---|
| 401, 403 | Access denied. Check the access key, secret key and bucket permissions. |
| 404 | Bucket not found. Check the bucket name and endpoint. |
| 301, 307, 400 | The request was not accepted. Check the region and endpoint. |
| 5xx | The storage service had a problem. Try again later. |
| Timeout | No response within 15 seconds. Check the endpoint and your network. |
| No status | Could not reach the endpoint. Check the URL and your network. |
| Other | Connection failed (HTTP status). |

Debug mode adds only the category and status to the console. Snapshots are never logged or saved. Validation messages do not repeat input, and URLs with user info are rejected. Tests use marker credentials and assert that they appear in no message or console call.

The saved settings themselves contain the credentials, so searching them for a marker proves nothing. Instead, the test compares the serialized saved data from two moments: after the save caused by committing drafts has finished, and after the run has ended. Both must be identical, and no save may happen in between. This shows that no result, copy or hash was added. The commit before the run is outside the comparison.

Raw upload errors in `src/pasteHandler.ts` are logged and inserted into the note. That is upload behavior and out of scope; see "Related findings".

### D7. Code structure

`src/settings.ts` becomes `src/settings/` with `index.ts` keeping the current exports, so imports of `./settings` still work. Types and defaults, the tab, one file per section, and shared controls are separate files. `provider.ts`, `validation.ts` and `connection.ts` are pure, apart from the injected request function in the last. `drafts.ts` holds the one commit path of D4, used by blur, Enter, close, provider choice and the connection test. The ESLint exemption moves to the new tab file and is not widened.

### D8. Connection points for #18 and #23

- **#18:** a cache policy field belongs in Advanced; correct `Content-Type` needs no setting. Neither is part of the connection snapshot, so editing them does not ask for a retest.
- **#23:** the folder whitelist belongs in Upload behavior, next to the ignore pattern. An empty list must keep today's behavior. Fix the ignore-pattern defect first, because both need the path of the created file.
- Both can add a row to one section file and a rule to `validation.ts`. This batch adds no field, placeholder or extension mechanism for them.

## Risks / Trade-offs

- [Each code merge to `main` can publish a release] → Every PR is complete on its own and passes its Obsidian check before merge. None depends on a later PR to be safe.
- [Users do not find a moved setting] → Labels are unchanged, and the docs are updated in the same PR.
- [Splitting the file hides a behavior change] → The split is its own PR with no visible change, checked against a list of controls and keys.
- [Provider label and real endpoint disagree, since presets do not overwrite] → The hint names the real destination host, and the test result shows the host and bucket used.
- [A draft is lost if Obsidian crashes, reloads or destroys the window before it is committed and written] → Known limitation. The previous saved value stays valid. Leaving the field or pressing Enter commits it earlier.
- [Related fields commit one by one, so an upload between two edits uses a mix, such as a new endpoint with the old key] → Same as today, but each value is now complete. Such an upload fails at the service; the state shows "needs retest".
- [A limited token can upload but not run `HeadBucket`] → This limitation exists today. The message points to permissions, and a failed test never blocks uploads.
- [A small DOM stub misses real behavior] → Logic is tested without a DOM; focus, screen reader and layout are checked in Obsidian.
- [The sentence-case lint rule distorts product names] → Configure its brand and acronym lists for the new strings. Do not disable the rule.

## Migration Plan

1. Merge the PRs in `tasks.md` in order. No data step is needed.
2. To roll back, revert the affected PR after any later PR that builds on it. Reverting PR 3 brings back saving on every keystroke, and PRs 4 and 5 must be reverted first because they use its commit path.
3. Saved data needs no rollback. Earlier versions ignore and keep `storageProvider`, and every other value has a form that they already write, including `https://` for a blank endpoint.
4. Values a preset filled, such as region `auto`, stay after a rollback. They are ordinary settings that the user can edit.

## Related findings

These are not part of this change and need their own issues:

- **Ignore pattern on auto-upload.** `handleFileCreate` checks only the active note (`src/main.ts:25-29` and `:87`), not the created file. With pattern `Private/**` and `Notes/foo.md` open, a new `Private/image.png` is uploaded and then moved to trash. Fix it before #23.
- **Raw upload errors** are written to the console and into the note (`src/pasteHandler.ts`, end of `handleFileUpload`).
- **`bypassCors` does nothing.** No code reads it. Decide whether to remove it.

## Open Questions

None blocks the work. Each has a default that applies unless the Owner says otherwise.

| Question | Default |
|---|---|
| Should sections other than Storage start expanded? | No. It keeps first-time setup short; changing it later is one line |
| Publish after each PR, or collect them on an integration branch? | After each PR. Small releases are easier to revert |
| Keep showing `bypassCors` although it has no effect? | Yes, unchanged in Advanced, until its own issue decides |
