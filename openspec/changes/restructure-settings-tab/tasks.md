# Tasks

Each numbered group is one PR to `main`, using `Refs #19`.

| PR | Depends on | Visible change | Commit type |
|---|---|---|---|
| 1. Split the settings file | none | None | `chore` (no release) |
| 2. Six sections | 1 | Layout | `feat` |
| 3. Field validation | 2 | Errors and warnings | `feat` |
| 4. Connection status | 3 | Persistent result | `feat` |
| 5. Provider presets | 3; merge after 4 | Provider dropdown | `feat` |
| 6. Final acceptance | 1 to 5 | None | `docs`, only if results lead to doc fixes |

**Gate for every PR**, recorded in its description as PASS, FAIL, SKIP or NOT RUN:

- `pnpm run lint --max-warnings=0`, `pnpm run build` and `pnpm run test` (or `./init.sh --full`).
- The Obsidian check listed in the group, done on the PR's build before merge, because a merge can publish a release. Use a test vault and a throwaway bucket, and keep credentials out of screenshots.
- A revert of the PR alone leaves a working plugin and readable saved data.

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

## 3. Field validation

- [ ] 3.1 Add the pure rules and URL normalization from design D4; verify with table tests for every row, including blank forms, `localhost:9000`, paths, user info and `12abc`
- [ ] 3.2 Connect the rules to the fields with the timing in D4; verify with tests that malformed input is not saved, credentials can be cleared, a cleared endpoint saves `https://`, and blur without an edit saves nothing
- [ ] 3.3 Show messages with `aria-invalid`, `aria-describedby` and a live region; verify with a test that a message never contains the input
- [ ] 3.4 Document the accepted URL formats in both READMEs; verify that each example passes the rules
- [ ] 3.5 Check in Obsidian: type a URL without losing the cursor, correct an error, close settings with a rejected draft, and hear one error in a screen reader; verify that uploads still use the last valid endpoint

## 4. Connection status

- [ ] 4.1 Add the state calculation, snapshot and error categories from design D5 and D6; verify with tests for every state, each snapshot field, an unrelated field, a restored value, an edit during a run, and every error row
- [ ] 4.2 Run the test with its own client and a 15-second limit, one at a time; verify with fake timers and a request that never answers
- [ ] 4.3 Replace the temporary labels and popups with the status line, and check the fields before a run; verify that invalid fields send no request, focus moves to the first error, and the previous state stays
- [ ] 4.4 Add a credential leak test with marker keys and an error that repeats them, debug mode on; verify that no message, console call or saved data contains a marker
- [ ] 4.5 Describe the states and what success does and does not prove in both READMEs; verify the wording against the interface
- [ ] 4.6 Check in Obsidian against a real bucket: success, wrong secret, wrong bucket, offline, edit after success, reopen settings, restart; verify each state from the spec, and that the console shows no credential

## 5. Provider presets

- [ ] 5.1 Add provider inference and preset rules from design D2 and D3; verify with tests for every table row, for unknown saved values, and for each provider applied to a blank, partial and complete setup
- [ ] 5.2 Add a test that no preset changes a non-blank user value, for every pair of providers; verify that it also covers switching back
- [ ] 5.3 Add the dropdown, examples and mismatch hints, including the R2 public link warning; verify that opening settings does not save an inferred provider
- [ ] 5.4 Test that a preset without an endpoint cannot reach AWS; verify with a stub transport that no request has an `amazonaws.com` host
- [ ] 5.5 Rewrite the quick setup in both READMEs and both R2 guides around the provider choice; verify by following the guide in a new vault without opening Advanced
- [ ] 5.6 Check in Obsidian: new R2 setup, accidental switch on a complete AWS setup, and an existing R2 setup after upgrade; verify the results in the spec

## 6. Final acceptance

- [ ] 6.1 On the build with PRs 1 to 5, upgrade a vault from 1.0.5 and go back again; verify that uploads work in both directions and no saved value is lost
- [ ] 6.2 In Obsidian with a real provider, run setup, connection test, paste, drag, command upload, auto-upload, WebP, compression and watermark; verify the object and its link, and record provider, Obsidian version and platform
- [ ] 6.3 Repeat setup and one upload on a phone; verify layout, touch targets and the credential button, or record NOT RUN with the reason
- [ ] 6.4 Record the results of 6.1 to 6.3 in #19; verify that every spec scenario is covered by a test or a recorded check

**Relation to #36.** That issue is the outstanding manual acceptance of features that already shipped. It is not a prerequisite for PRs 1 to 5, and it is not closed by them. Task 6.2 covers the same flow on the new build, so its evidence can be linked from #36. The Owner decides whether it satisfies #36. If #36 is run earlier, on 1.0.5, its results serve as the baseline for 2.5 and 6.1.

## Workflow follow-up

- Archive this OpenSpec change after the Owner accepts group 6.
- Plan the remaining #19 work (watermark interaction and the other non-goals) as a new change.
