# Design

## Context

Facts about `main` at `69f0d15` that shape the approach:

- `src/settings.ts` (701 lines) holds the types, defaults and whole tab. `loadSettings()` merges `data.json` over the defaults; there is no migration step.
- Text fields save on every keystroke. The two URL fields also normalize on every keystroke, so typing `h` saves `https://h/`, and clearing the field saves `https://`.
- The S3 client treats a blank endpoint as "use AWS". With `useCustomEndpoint` on, `customEndpoint: ""` sends requests to `s3.<region>.amazonaws.com`, while `https://` fails with `Invalid URL`. This was checked against the installed SDK.
- `createS3Client()` in `src/main.ts` returns early when the region is blank, so `plugin.s3` can be an older client than the settings on screen.
- Obsidian's `requestUrl` throws on HTTP 400 and above. Connection failures therefore often arrive as a plain error with a `status`, not as an SDK error.
- The connection test shows and logs the raw error.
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
| Custom endpoint on, host ends in `.amazonaws.com` | AWS S3 |
| Custom endpoint on, any other endpoint | Other S3-compatible |
| Custom endpoint off, any of region, bucket, access key, secret key is filled | AWS S3 |
| Otherwise | "Choose a provider" |

- MinIO cannot be recognized from a host name, which is why the choice has to be saved at all.
- PR #26 also added `storageDestination` and `publicUrlMode`. Both duplicate existing booleans and could disagree with them, so they are left out.
- **Blank endpoint.** In this document an endpoint is blank when it is `""`, `https://` or `http://`. All three are shown as an empty field. Clearing the field keeps saving `https://`, as today, because that value makes uploads fail instead of falling back to AWS. An existing `""` with the custom endpoint on is left alone: such a setup may work today through the AWS fallback. The same blank rule applies to `customImageUrl`.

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
3. When a preset turns the custom endpoint on and `customEndpoint` is `""`, it saves `https://` so that uploads fail until an endpoint is entered (D2).
4. Path-style is never turned off.
5. When the selection leaves a mismatch, a hint under the provider says what to change: R2, MinIO, B2 or Other with the custom endpoint off; or AWS with a custom endpoint on.
6. AWS and B2 regions depend on the bucket, so a guess would look configured and then fail. They are left blank.

*Alternative:* PR #26 replaced region, endpoint and path-style on every switch. That keeps the label and runtime consistent but discards user values, which this batch forbids.

### D4. Validation

Three outcomes, decided by pure functions that return a code, not a message containing the input:

| Outcome | Saved? | Blocks the test? |
|---|---|---|
| Malformed | No, last value stays in use | Yes, while shown |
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

| Moment | What happens |
|---|---|
| Open settings | No error. Provider hints and warnings may show, as they describe saved state |
| Typing | Save at once if not malformed (URLs normalized in the saved value only). Clear an error that no longer applies. Show no new error |
| Leaving the field | Check and show. Rewrite the visible URL to its saved form, only if it was edited and accepted |
| Run test | Check all connection fields, show all errors, focus the first |
| Load | Nothing is checked or changed |

- Saving stays per keystroke, so closing the settings window cannot lose an accepted edit. This needs no flush on close. Issue #19 suggests normalizing only on blur; the visible text follows that, while the saved value must stay valid at every step because uploads can happen at any time.
- A rejected draft is discarded when settings close. The error says "Not saved" so this is not a surprise. A saved value that is already malformed is reported as such on blur, without "Not saved", and is not modified.
- Error text is linked with `aria-describedby`, and the input gets `aria-invalid`. Messages sit in a polite live region that exists before the message does.

### D5. Connection test states

The plugin instance keeps two in-memory values: the run in progress, and the last finished result with the settings snapshot it used. The state is calculated, not stored:

| State | Condition (first match wins) |
|---|---|
| Testing | A run is in progress |
| Not tested | No finished result |
| Needs retest | Snapshot differs from current settings |
| Successful / Failed | Snapshot equals current settings |

```text
not tested ──run──▶ testing ──reply, settings unchanged──▶ successful | failed
                       │                                        │      ▲
                       └──reply, settings changed──▶ needs ◀──edit──   │
                                                     retest ──restore──┘
successful | failed | needs retest ──run──▶ testing
```

- **Snapshot:** access key, secret key, region, bucket, path-style, custom endpoint on/off, and the endpoint when it is on. Comparing values means no field handler can forget to reset the state, and edits during a test are covered.
- **Not kept across restarts.** A saved result would need a copy or hash of the credentials in `data.json`, would sync to devices with a different network, and could claim success for a key that was revoked since. Closing and reopening settings keeps it, because it belongs to the plugin and not to the tab.
- The run builds its own client from the snapshot with the existing `createS3Client(settings)`, because `plugin.s3` can be outdated. It sends the same `HeadBucket` request as today, with a 15-second abort signal and no change to the upload transport.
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

Debug mode adds only the category and status to the console. Snapshots are never logged or saved. Validation messages do not repeat input, and URLs with user info are rejected. Tests use marker credentials and assert that they appear in no message, console call or saved data.

Raw upload errors in `src/pasteHandler.ts` are logged and inserted into the note. That is upload behavior and out of scope; see "Related findings".

### D7. Code structure

`src/settings.ts` becomes `src/settings/` with `index.ts` keeping the current exports, so imports of `./settings` still work. Types and defaults, the tab, one file per section, and shared controls are separate files. `provider.ts`, `validation.ts` and `connection.ts` are pure, apart from the injected request function in the last. The ESLint exemption moves to the new tab file and is not widened.

### D8. Connection points for #18 and #23

- **#18:** a cache policy field belongs in Advanced; correct `Content-Type` needs no setting. Neither is part of the connection snapshot, so editing them does not ask for a retest.
- **#23:** the folder whitelist belongs in Upload behavior, next to the ignore pattern. An empty list must keep today's behavior. Fix the ignore-pattern defect first, because both need the path of the created file.
- Both can add a row to one section file and a rule to `validation.ts`. This batch adds no field, placeholder or extension mechanism for them.

## Risks / Trade-offs

- [Each code merge to `main` can publish a release] → Every PR is complete on its own and passes its Obsidian check before merge. None depends on a later PR to be safe.
- [Users do not find a moved setting] → Labels are unchanged, and the docs are updated in the same PR.
- [Splitting the file hides a behavior change] → The split is its own PR with no visible change, checked against a list of controls and keys.
- [Provider label and real endpoint disagree, since presets do not overwrite] → The hint names the mismatch, and the test result shows the bucket actually reached.
- [A limited token can upload but not run `HeadBucket`] → This limitation exists today. The message points to permissions, and a failed test never blocks uploads.
- [A small DOM stub misses real behavior] → Logic is tested without a DOM; focus, screen reader and layout are checked in Obsidian.
- [The sentence-case lint rule distorts product names] → Configure its brand and acronym lists for the new strings. Do not disable the rule.

## Migration Plan

1. Merge the PRs in `tasks.md` in order. No data step is needed.
2. To roll back, revert the affected PR, newest first. The split can only be reverted after the PRs built on it.
3. Saved data needs no rollback. Earlier versions ignore and keep `storageProvider`, and every other value has a form that they already write.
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
