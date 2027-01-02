# Tasks

Each numbered group is one PR to `main`, using `Refs #19`.

| PR | Depends on | Visible change | Commit type |
|---|---|---|---|
| 1. Split the settings file | none | None | `chore` (no release) |
| 2. Six sections | 1 | Layout | `feat` |
| 3. Field saving and validation | 2 | Saving per edit, errors and warnings | `feat` |
| 4. Connection status | 3 | Persistent result | `feat` |
| 5. Provider presets | 3; merge after 4 | Provider dropdown | `feat` |
| 6. Final acceptance | 1 to 5 | None | `docs`, only if results lead to doc fixes |

**Gate for every PR**, recorded in its description as PASS, FAIL, SKIP or NOT RUN:

- `pnpm run lint --max-warnings=0`, `pnpm run build` and `pnpm run test` (or `./init.sh --full`).
- The Obsidian check listed in the group, done on the PR's build before merge, because a merge can publish a release. Use a test vault and a throwaway bucket, and keep credentials out of screenshots.
- Reverting the PR, after any later PR that builds on it, leaves a working plugin and readable saved data.

## 1. Split the settings file

- [ ] 1.1 Add tests that fix the current defaults and the merge of a partial, full and unknown-key `data.json`; verify that they pass before the split
- [ ] 1.2 Move `src/settings.ts` to `src/settings/` as in design D7 without changing behavior; verify that imports of `./settings` are unchanged and the tests from 1.1 pass
- [ ] 1.3 Point the ESLint exemption at the new tab file only, and update the file table and diagram in `docs/architecture.md`; verify that lint reports zero warnings
- [ ] 1.4 Compare the tab before and after in Obsidian; verify that sections, labels, order and saved values are identical

## 2. Six sections

- [ ] 2.1 Regroup the controls as in design D1, with Debug in Advanced; verify with a test that each mapped key has one control in the listed section and that rendering saves nothing
- [ ] 2.2 Add the visible chevron, focus styles and 320px layout using Obsidian variables only; verify that the changed CSS contains no fixed colors
- [ ] 2.3 Turn the credential show/hide control into a button with a name and state; verify with a test that it has both, and with the keyboard that Enter and Space work
- [ ] 2.4 Update setting locations in `README.md`, `README.zh-TW.md` and both R2 setup guides; verify that each path named there exists in the tab
- [ ] 2.5 Check in Obsidian with an existing `data.json`: light and dark themes, 320px, keyboard only; verify that the file is unchanged after opening and closing settings, and that one image gets the same watermark and link as before

## 3. Field saving and validation

- [ ] 3.1 Add the pure rules and URL normalization from design D4; verify with table tests for every row, including blank forms, `localhost:9000`, paths, user info and `12abc`
- [ ] 3.2 Add the draft and commit path from design D4 for all covered fields; verify with tests that typing changes no setting, client or file, that an upload during typing uses the old endpoint, that blur and Enter each commit once, that Enter during input method composition does not commit, and that no edit writes nothing
- [ ] 3.3 Commit on close through `hide()`; verify with tests that an acceptable draft is in use when `hide()` returns and is then written once, that a malformed draft leaves the old value, and that blur followed by close saves once
- [ ] 3.4 Keep the exceptions: verify with tests that toggles, dropdowns and sliders save at once, that Watermark text inputs still update the preview while typing, that a cleared credential is saved as empty, and that a cleared endpoint is saved as `https://`
- [ ] 3.5 Show messages with `aria-invalid`, `aria-describedby` and a live region; verify with tests that the attributes and live text are set and removed correctly, that focus does not move, and that a message never contains the input
- [ ] 3.6 Document when fields are saved and which URL formats are accepted in both READMEs; verify that each example passes the rules
- [ ] 3.7 Check in Obsidian 1.6.6 and the current version: replace an endpoint while uploading, then close settings with an acceptable and with a malformed draft, by button, by Escape and by switching tab; verify the saved value each time
- [ ] 3.8 Check in Obsidian with a screen reader: leave a field with an error, then return to it; verify that the error is announced once, focus is not moved, and the field is read as invalid with its error

## 4. Connection status

- [ ] 4.1 Add the state calculation, snapshot, destination host and error categories from design D5 and D6; verify with tests for every state, each snapshot field, an unrelated field, a draft that is not committed, a restored value, a commit during a run, and every error row
- [ ] 4.2 Run the test with its own client, a run ID and a 15-second limit; verify with fake timers and a stub transport that a request that never answers times out, a second activation sends no second request, and a late reply after a timeout or unload changes nothing, including after a newer result
- [ ] 4.3 Verify the destination with the stub transport: the request host equals the displayed host, or that host with the bucket in front, for AWS without a custom endpoint, a custom endpoint with port and path, an IP address, and path-style on and off
- [ ] 4.4 Replace the temporary labels and popups with the status line, commit drafts and check the fields before a run; verify with tests that invalid fields send no request, focus moves to the first error, the previous state stays, and the live region contains the start and the result
- [ ] 4.5 Add a credential leak test with marker keys and an error that repeats them, debug mode on; verify that no message or console call contains a marker. Compare the serialized saved data after the commit of drafts has been written with the data after the run; verify that they are identical and that nothing was saved in between
- [ ] 4.6 Describe the states and what success does and does not prove in both READMEs; verify the wording against the interface
- [ ] 4.7 Check in Obsidian against a real bucket: success, wrong secret, wrong bucket, offline, edit after success, reopen settings, restart; verify each state from the spec, and that the console shows no credential
- [ ] 4.8 Check in Obsidian with a keyboard and a screen reader: run the test with two missing fields, then with a valid setup; verify that focus lands on the first error and its text is read, that start and result are announced, and that focus stays on the test control during a run

## 5. Provider presets

- [ ] 5.1 Add provider inference, preset rules and destination hints from design D2 and D3; verify with tests for every table row, including every cell of the switching table, for unknown saved values, and for each provider applied to a blank, partial and complete setup
- [ ] 5.2 Add a test that no preset changes a non-blank user value, for every pair of providers; verify that it also covers switching back
- [ ] 5.3 Add the dropdown, examples, hints and the R2 public link warning; verify that opening settings does not save an inferred provider, and that a custom domain with R2 or B2 is a hint and not an error
- [ ] 5.4 Save `https://` for an empty endpoint as in design D3 rule 3; verify with a stub transport that uploads send no request to an `amazonaws.com` host when the preset turns the custom endpoint on, when a saved setup already has it on with `""` and the user picks MinIO, R2, B2 or Other, and when the user turns it on by hand. Also verify that picking AWS afterwards sends uploads to AWS again, and that loading alone keeps `""`
- [ ] 5.5 Rewrite the quick setup in both READMEs and both R2 guides around the provider choice; verify by following the guide in a new vault without opening Advanced
- [ ] 5.6 Check in Obsidian: accidental switch on a complete AWS setup, R2 to B2 and back with the endpoint kept, and an existing R2 setup after upgrade; verify the results in the spec
- [ ] 5.7 Time a new R2 setup in an empty vault with someone who has not used the new tab. Prepare the bucket, public URL, R2 endpoint and key pair beforehand. Start when the plugin's settings open; stop when the test shows success and the public URL is saved. Verify that it takes under 3 minutes without opening Advanced, and record the time

## 6. Final acceptance

- [ ] 6.1 On the build with PRs 1 to 5, upgrade a vault from 1.0.5 and go back again; verify that uploads work in both directions and no saved value is lost
- [ ] 6.2 In Obsidian with a real provider, run setup, connection test, paste, drag, command upload, auto-upload, WebP, compression and watermark; verify the object and its link, and record provider, Obsidian version and platform
- [ ] 6.3 Repeat setup and one upload on a phone; verify layout, touch targets and the credential button, or record NOT RUN with the reason
- [ ] 6.4 Record the results of 6.1 to 6.3 in #19; verify that every spec scenario is covered by a test or a recorded check

**Relation to #36.** That issue is the outstanding manual acceptance of features that already shipped. It is not a prerequisite for PRs 1 to 5, and it is not closed by them. Task 6.2 covers the same flow on the new build, so its evidence can be linked from #36. The Owner decides whether it satisfies #36. If #36 is run earlier, on 1.0.5, its results serve as the baseline for 2.5 and 6.1.

**Automated and manual accessibility checks.** Tests without a real browser cover attributes, live region text and which control receives focus (3.5, 4.4). What a screen reader says, visible focus and layout are checked in Obsidian (2.5, 3.8, 4.8). Record the screen reader and platform used.

## Workflow follow-up

- Archive this OpenSpec change after the Owner accepts group 6.
- Plan the remaining #19 work (watermark interaction and the other non-goals) as a new change.
