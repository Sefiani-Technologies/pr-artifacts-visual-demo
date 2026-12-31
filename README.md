# Visual review with pull request artifacts

A small example on a design system button: screenshots that change in a pull request are collected into one HTML report
and attached to the pull request as an artifact. Reviewers open the Artifacts tab and compare
before and after, without leaving GitHub.

## How it works

1. `tests/*.vrt.test.ts` render a component in a real browser and call `toMatchScreenshot`
   (Vitest browser mode, Playwright provider).
2. On a pull request, `.github/workflows/visual-review.yml` runs those tests. A screenshot that
   no longer matches its reference fails the test and leaves the new image in `.vitest/attachments`.
3. `scripts/visual-report.mjs` pairs each new image with its reference and writes
   `visual-report.html`: one self-contained file with four views (swipe, side by side,
   difference, onion skin).
4. The workflow publishes that file with `gh pr-artifact publish` and leaves a comment that
   points to the Artifacts tab.
5. If the change is intended, run the "Update baselines" workflow on the branch. It recreates the
   references on the CI machine and commits them.

## Limits to know about

Pull request artifacts are in public preview. Each person enables them under
profile picture → Feature preview → Pull Request Artifacts.

- `<script>` blocks are reported not to run inside HTML artifacts. This report uses CSS for the
  view switch and inline handlers for the two sliders.
- External files are blocked, so screenshots are embedded as base64.
- A push made by the baseline workflow does not start other workflows, so the visual check does
  not run again by itself after an update.

## Run it locally

```sh
npm install
npx playwright install chromium --only-shell
npm run test:visual    # first run creates local references and fails; run it again
npm run report         # writes visual-report.html when something differs
```

Local references depend on your operating system and are ignored by git.
