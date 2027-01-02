# Tasks

Each numbered group is one PR to `main`, using `Refs #19`.

| PR | Depends on | Visible change | Commit type |
|---|---|---|---|
| Prerequisite: keep the original file when an auto-upload fails | Owner decision; separate fix outside this change, no issue yet | Original kept | Set by that fix |
| 1. Split the settings file | none | None | `chore` (no release) |
| 2. Six sections | 1 | Layout | `feat` |
| 3. Client lifecycle and refused uploads | 1 **and the prerequisite** | Message instead of an upload with outdated settings | `fix` |
| 4. Field saving and validation | 2, 3 | Saving per edit, errors and warnings | `feat` |
| 5. Connection status | 4 | Persistent result | `feat` |
| 6. Provider presets | 4; merge after 5 | Provider dropdown, hints | `feat` |
| 7. Final acceptance | 1 to 6 | None | `docs`, only if results lead to doc fixes |

PR 3 is the first that refuses uploads. It must not be merged before the prerequisite is on `main`; PRs 1 and 2 can be.

**Gate for every PR**, recorded in its description as PASS, FAIL, SKIP or NOT RUN:

- `pnpm run lint --max-warnings=0`, `pnpm run build` and `pnpm run test` (or `./init.sh --full`).
- The Obsidian check listed in the group, done on the PR's build before merge, because a merge can publish a release. Use a test vault and a throwaway bucket, and keep credentials out of screenshots.
- Reverting the PR, after any later PR that builds on it, leaves a working plugin and readable saved data.

**Request targets and request counts** are always verified with a stub transport, never by contacting AWS or another real service. Checks in Obsidian against a real bucket show that the feature works; they are no evidence that no request was sent.

## 1. Split the settings file

- [ ] 1.1 Add tests that fix the current defaults and the merge of a partial, full and unknown-key `data.json`; verify that they pass before the split
- [ ] 1.2 Move `src/settings.ts` to `src/settings/` as in design D7 without changing behavior; verify that imports of `./settings` are unchanged and the tests from 1.1 pass
- [ ] 1.3 Point the ESLint exemption at the new tab file only, and update the file table and diagram in `docs/architecture.md`; verify that lint reports zero warnings
- [ ] 1.4 Compare the tab before and after in Obsidian; verify that sections, labels, order and saved values are identical

## 2. Six sections

- [ ] 2.1 Regroup the controls as in design D1, with Debug in Advanced; verify with a test that the six sections are in order with only Storage expanded, that each mapped key has one control in the listed section, and that rendering saves nothing
- [ ] 2.2 Add the visible chevron, focus styles and 320px layout using Obsidian variables only; verify that the changed CSS contains no fixed colors
- [ ] 2.3 Turn the credential show/hide control into a button with a name and state; verify with a test that it has both, and with the keyboard that Enter and Space work
- [ ] 2.4 Update setting locations in `README.md`, `README.zh-TW.md` and both R2 setup guides; verify that each path named there exists in the tab
- [ ] 2.5 Check in Obsidian with an existing `data.json`: light and dark themes, 320px, keyboard only, and the credential button with a screen reader; verify that the file is unchanged after opening and closing settings, and that one image gets the same watermark and link as before

## 3. Client lifecycle and refused uploads

Start only when the prerequisite is on `main`.

- [ ] 3.1 Add the usable-setup rule and the client replacement from design D9, for load and for every connection setting; verify with table tests for each blank setting, `""`, `https://` and `http://`, and with a client constructor that throws, that the result is a client or none as specified and that loading writes nothing
- [ ] 3.2 Take client, bucket and link base together directly before sending, with the early check before processing; verify with a stub transport that a change during image processing uses the new destination for request and link, and that a request already sent is not affected
- [ ] 3.3 Refuse uploads without a client and show the message; verify with tests that it names each blank setting and no value, that nothing is inserted, and that no success notice appears
- [ ] 3.4 Add a sequence test on **one plugin instance**, never recreated between cases: upload with a valid AWS setup and count one request; then, in turn, turn the custom endpoint on and leave it blank, clear the region, clear the access key, clear the secret key. Verify after each that uploads are refused and the request count does not change, and that restoring the setting lets the next upload through. Repeat one case with a data file write that is pending and one that fails
- [ ] 3.5 Save `https://` when the user turns the custom endpoint on and the endpoint is `""` (design D3, rule 3). Verify on one plugin instance with a saved `""` and the custom endpoint on: opening and closing settings saves nothing and leaves the serialized data identical; the next upload goes to `s3.<region>.amazonaws.com`, with at most the bucket in front; after turning the custom endpoint off and on, uploads are refused with no further request
- [ ] 3.6 Verify with tests that local copies work with no connection setting, both globally and through frontmatter, and that frontmatter that turns local copying off is refused
- [ ] 3.7 Verify with a test of the real create handler that a refused auto-upload leaves the original file in place, does not call the trash function, and leaves the note's link unchanged
- [ ] 3.8 Describe the message, and the changed case of a blank key, in both READMEs, and the client lifecycle in `docs/architecture.md`; verify the wording against the interface
- [ ] 3.9 Check in Obsidian: clear the region, then paste and add an image to the vault, then restore the region; verify the message, that the added file is still in place, and that uploads work again without a restart

## 4. Field saving and validation

- [ ] 4.1 Add the pure rules and URL normalization from design D4; verify with table tests for every row, including `http` with a host, the three blank forms, `""` as no error, `localhost:9000`, paths, user info, one half of a query string and `12abc`
- [ ] 4.2 Add the draft and commit path from design D4 for all covered fields; verify with tests that typing changes no setting, client or file, that an upload during typing uses the old endpoint, that blur and Enter each commit once, that Enter during input method composition does not commit, that a malformed value or image limit is not saved, and that no edit writes nothing
- [ ] 4.3 Commit on close through `hide()`; verify with tests that an acceptable draft is in use when `hide()` returns and is then written once, that a malformed draft leaves the old value and is gone when settings open again, and that blur followed by close saves once
- [ ] 4.4 Keep the exceptions: verify with tests that toggles, dropdowns and sliders save at once, that Watermark text inputs still update the preview while typing, that a cleared credential is saved as empty, that a cleared endpoint is saved as `https://`, and that typing and deleting in an already blank endpoint keeps `""`
- [ ] 4.5 Show messages with `aria-invalid`, `aria-describedby` and a live region; verify with tests that a new installation shows no error, that the attributes and live text are set and removed correctly, that an error disappears while typing without a save, that focus does not move, and that a message never contains the input
- [ ] 4.6 Document when fields are saved and which URL formats are accepted in both READMEs; verify that each example passes the rules
- [ ] 4.7 Check in Obsidian 1.6.6 and the current version: type a URL without losing the cursor, replace an endpoint while uploading, then close settings with an acceptable and with a malformed draft, by button, by Escape and by switching tab; verify the saved value each time
- [ ] 4.8 Check in Obsidian with a screen reader: leave a field with an error, then return to it; verify that the error is announced once, focus is not moved, and the field is read as invalid with its error

## 5. Connection status

- [ ] 5.1 Add the state calculation, snapshot, destination host and error categories from design D5 and D6; verify with tests for every state, each snapshot field, an unrelated field, a draft that is not committed, a restored value, a commit during a run, and every error row
- [ ] 5.2 Run the test with its own client, a run ID and a 15-second limit; verify with fake timers and a stub transport that a request that never answers times out, a second activation sends no second request, and a late reply after a timeout or unload changes nothing, including after a newer result
- [ ] 5.3 Verify the destination with the stub transport: the request host equals the displayed host, or that host with the bucket in front, for AWS without a custom endpoint, the compatible `""`, a custom endpoint with port and path, an IP address, and path-style on and off
- [ ] 5.4 Replace the temporary labels and popups with the status line, commit drafts and check the fields before a run; verify with tests that an acceptable draft is saved and tested, that invalid fields and a blocked `https://` endpoint send no request, focus moves to the first error, the previous state stays, and the live region contains the start and the result
- [ ] 5.5 Add a credential leak test with marker keys and an error that repeats them, debug mode on; verify that no message or console call contains a marker. Compare the serialized saved data after the commit of drafts has been written with the data after the run; verify that they are identical and that nothing was saved in between
- [ ] 5.6 Describe the states and what success does and does not prove in both READMEs; verify the wording against the interface
- [ ] 5.7 Check in Obsidian against a real bucket: success, wrong secret, wrong bucket, offline, edit after success, reopen settings, restart; verify each state from the spec, and that the console shows no credential. With a 100-character endpoint and a result visible, verify 320px, light and dark themes, and that errors and results are clear in grayscale
- [ ] 5.8 Check in Obsidian with a keyboard and a screen reader: run the test with two missing fields, then complete the Storage section and run it again; verify that focus is always visible, lands on the first error and its text is read, that start and result are announced, and that focus stays on the test control during a run

## 6. Provider presets

- [ ] 6.1 Add provider inference, preset rules and destination hints from design D2 and D3; verify with tests for every table row, every step of the hint order, every cell of the switching table, a blank region in H4 and H5, unknown saved values, and each provider applied to a blank, partial and complete setup
- [ ] 6.2 Add a test that no preset changes a non-blank user value, for every pair of providers; verify that it also covers switching back
- [ ] 6.3 Add the dropdown, examples, hints and the R2 public link warning; verify that opening settings does not save an inferred provider, that a custom domain with R2 or B2 is a hint and not an error, and that the hint changes from H5 to H6 when the custom endpoint is turned off and on
- [ ] 6.4 Extend the sequence test of 3.4 on one plugin instance: a saved setup with the custom endpoint on and `""` uploads to the AWS host; picking MinIO, R2, B2 or Other refuses uploads with no further request; picking AWS lets them through to AWS again. Also verify that a new setup with a preset and no endpoint sends nothing, and that a complete AWS setup with the custom endpoint off keeps uploading to AWS after an accidental selection and shows H4
- [ ] 6.5 Rewrite the quick setup in both READMEs and both R2 guides around the provider choice; verify by following the guide in a new vault without opening Advanced
- [ ] 6.6 Check in Obsidian: accidental switch on a complete AWS setup, R2 to B2 and back with the endpoint kept, and an existing R2 setup after upgrade; verify the results in the spec
- [ ] 6.7 Time a new R2 setup in an empty vault with someone who has not used the new tab. Prepare the bucket, public URL, R2 endpoint and key pair beforehand. Start when the plugin's settings open; stop when the test shows success and the public URL is saved. Verify that it takes under 3 minutes without opening Advanced, and record the time

## 7. Final acceptance

- [ ] 7.1 On the build with PRs 1 to 6, upgrade a vault from 1.0.5 and go back again; verify that uploads work in both directions and no saved value is lost
- [ ] 7.2 In Obsidian with a real provider, run setup, connection test, paste, drag, command upload, auto-upload, WebP, compression and watermark; verify the object and its link, and record provider, Obsidian version and platform
- [ ] 7.3 Repeat setup and one upload on a phone; verify layout, touch targets and the credential button, or record NOT RUN with the reason
- [ ] 7.4 Record the results of 7.1 to 7.3 in #19; verify that every spec scenario is covered by the test or check listed below

**Relation to #36.** That issue is the outstanding manual acceptance of features that already shipped. It is not a prerequisite for PRs 1 to 6, and it is not closed by them. Task 7.2 covers the same flow on the new build, so its evidence can be linked from #36. The Owner decides whether it satisfies #36. If #36 is run earlier, on 1.0.5, its results serve as the baseline for 2.5 and 7.1.

**Automated and manual accessibility checks.** Tests without a real browser cover attributes, live region text and which control receives focus (4.5, 5.4). What a screen reader says, visible focus and layout are checked in Obsidian (2.5, 4.8, 5.7, 5.8). Record the screen reader and platform used.

## Scenario coverage

Scenarios are listed in the order of the spec. "M" marks a manual check in Obsidian; everything else is an automated test.

| Requirement | Scenarios → tasks |
|---|---|
| **settings-layout** | |
| Settings are grouped by user purpose | Opening, debug mode, no setting lost → 2.1 |
| Saved configuration is preserved | Upgrading → 3.1, 7.1 M; looking → 2.1, 2.5 M; earlier version → 7.1 M |
| Watermark behavior is unchanged | 2.5 M |
| Keyboard operation | Storage by keyboard → 5.8 M; revealing → 2.3 |
| Assistive technology support | Credential control → 2.3, 2.5 M; without color → 5.7 M |
| Narrow screen layout | 5.7 M, 7.3 M |
| Native theme | 2.2, 2.5 M, 5.7 M |
| **settings-validation** | |
| Text edits are saved as a whole | While typing, leaving, Enter → 4.2; both closing cases → 4.3, 4.7 M; no edit → 4.2 |
| Other controls save immediately | 4.4 |
| Malformed values are not saved | Endpoint → 4.2; credential → 4.4, 4.5; image limit → 4.1, 4.2 |
| URL normalization | Without a scheme → 4.1, 4.2; typing → 4.2, 4.7 M |
| URL format | 4.1, 4.5 |
| Error timing | 4.5 |
| Errors are tied to their field | 4.5, 4.8 M |
| Warnings do not block | Query string → 4.1; R2 public URL → 6.3 |
| **storage-connection** | |
| Provider choice | 6.1, 6.3 |
| Presets never overwrite user values | 6.1, 6.2 |
| Selecting a provider keeps a complete setup working | 6.1, 6.4, 6.6 M |
| No fallback to another provider | Before the endpoint, already on, back to AWS → 6.4; by hand → 3.4, 3.5 |
| Existing empty endpoint keeps working | Viewing → 3.5; hint → 6.1, 6.3; testing → 4.1, 5.3; off and on → 3.5, 5.4, 6.3 |
| Uploads use only the current connection settings | Unusable, usable again, slow file → 3.4; during processing → 3.2 |
| Uploads without a usable connection are refused | Missing settings → 3.3; startup → 3.1, 3.3; local and frontmatter → 3.6; original kept → 3.7, 3.9 M |
| Destination mismatch is visible | 6.1, 6.3, 6.6 M |
| Test checks required fields first | 5.4, 5.8 M |
| Connection result stays visible | Reopening, restarting → 5.7 M; host → 5.3; meaning → 5.6 |
| Changed settings require a retest | 5.1 |
| Test always finishes | 5.2 |
| Accessible connection status | 5.4, 5.8 M |
| Credentials are never exposed | 5.5, 5.7 M |

## Workflow follow-up

- Archive this OpenSpec change after the Owner accepts group 7.
- Plan the remaining #19 work (watermark interaction and the other non-goals) as a new change.
