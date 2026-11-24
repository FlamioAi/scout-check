# Flamio Scout check — a CI/CD stage

Scout walks the flows a change touches on its deployed preview, like a visitor
would, and answers **go** or **no-go**. A broken flow fails the job, and the
pull request gets one comment with the verdict and a link to the run: the
recording, the path walked, the findings.

Full guide: [flamio.org/docs/scout/check-from-ci](https://flamio.org/docs/scout/check-from-ci).

## What Scout checks

Scout reads what the change is for, in this order:

1. The `tasks` you list.
2. Tasks the pull request names, on the trackers connected to the Flamio
   project: Jira keys (in the title, the branch, the commits), GitHub issues
   (`Fixes #12`, `owner/repo#12`, a `12-` or `#12-` branch), tracker links in
   the text.
3. With no task found, the pull request itself — its title, description and
   commit subjects.

Each task is planned into checks, and each check is walked from its own start
page. Something a screen cannot show (an email, a cron job) is listed as not
checked.

## GitHub Actions — a Vercel preview

```yaml
name: Scout
on: deployment_status
permissions:
  contents: read
  pull-requests: write
concurrency:
  group: scout-${{ github.event.deployment.ref }}
  cancel-in-progress: true
jobs:
  scout:
    if: github.event.deployment_status.state == 'success'
    runs-on: ubuntu-latest
    timeout-minutes: 40
    steps:
      - uses: flamioai/scout-check@v1
        with:
          api-key: ${{ secrets.FLAMIO_CI_KEY }}
          headers: |
            x-vercel-protection-bypass: ${{ secrets.VERCEL_AUTOMATION_BYPASS_SECRET }}
```

On `deployment_status` the step takes the deployment's address, finds the open
pull request whose head is the deployed commit, and reads its tasks. Vercel's
`repository_dispatch` events (`on: repository_dispatch` with `types:
[vercel.deployment.success]`) work the same way. Either way the step sends the
environment's name, so the check shows on that environment in Flamio's Delivery.
On `pull_request` or `push`, set `url` to the build's address.

## Any other CI

```bash
FLAMIO_CI_KEY=flmc_… npx @flamioai/cli scout check \
  --url "$PREVIEW_URL" \
  --header "x-vercel-protection-bypass: $BYPASS" \
  --report-file scout.md
```

GitLab and Bitbucket pipelines fill the repository, commit and branch on their
own; a GitLab merge request also its title and description. `flamio scout
check --help` lists every flag.

## The gate

| Exit | Means                                                                     | Fails the job by default |
| ---- | ------------------------------------------------------------------------- | ------------------------ |
| 0    | Go: every task works, or nothing in the change shows on a screen          | —                        |
| 1    | No-go: a task is broken (or a listed high finding, with `fail-on: high`)  | yes                      |
| 2    | Scout could not decide, the API could not be reached, or the wait ran out | yes                      |
| 3    | Not started: no tokens, or no room in the project's monthly Scout budget  | yes                      |
| 4    | The step is set up wrong                                                  | always                   |

`fail-on` picks what fails the job: `broken`, `inconclusive` (exits 2 and 3),
`high`, comma-separated, or `never`. `high` fails on a high or critical finding
the check lists: one Scout is sure enough of to send on its own. Candidates,
which the comment only counts, never fail it. Left unset, the project's merge rule
decides where it is on (**Delivery → Rules → Block merges**): the step waits
for the check's report and exits 1 when the rule blocks the merge, 2 when it
blocks a check that could not decide. A project without the rule, or with it in
dry run, gets `broken,inconclusive`.

A change that touches only the paths the project skips (**Delivery → Rules →
Skip docs-only changes**) is not checked: the step exits 0 and says why.

A wait that runs out never passes. The check goes on; re-running the job for
the same commit picks it up. A cancelled job (a newer push) stops its check.

## Delivery rules as code

`flamio config validate | plan | apply | pull` checks and applies the project's
`.flamio.yml` — every key is in the
[.flamio.yml reference](https://flamio.org/docs/scout/flamio-yml-reference).
`apply` needs a CI key created with **Can change delivery settings**: keep it
in a protected variable only the default branch reads.

## Cost and keys

- A check spends tokens like a Scout run: `budget-tokens` caps it (default 500
  plus 25 for each task the change names). A finished check spends what its
  checks need, not the cap.
- Pipeline checks count against the project's monthly Scout budget, with the
  release checks; a check that would go past it is not started (exit 3).
- The CI key (`flmc_…`) belongs to one project and can only start, read and
  stop that project's checks. Create it under **Settings → API & MCP → CI
  keys**.
- The key, the header values and the password are masked in the log. Headers
  go to the preview's own requests only, never to a third-party script.
