import { readFileSync, appendFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
class ShapeError extends Error {
  name = "ShapeError";
}
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function recordOf(value, where) {
  if (!isRecord(value)) throw new ShapeError(`${where}: not an object`);
  return value;
}
function listOf(value, where) {
  if (!Array.isArray(value)) throw new ShapeError(`${where}: not a list`);
  return value;
}
function stringAt(record, key, where) {
  const value = record[key];
  if (typeof value !== "string") {
    throw new ShapeError(`${where}.${key}: not a string`);
  }
  return value;
}
function optionalStringAt(record, key, where) {
  const value = record[key];
  if (value === void 0 || value === null) return void 0;
  if (typeof value !== "string") {
    throw new ShapeError(`${where}.${key}: not a string`);
  }
  return value;
}
function nullableStringAt(record, key, where) {
  return optionalStringAt(record, key, where) ?? null;
}
function numberAt(record, key, where) {
  const value = record[key];
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new ShapeError(`${where}.${key}: not a number`);
  }
  return value;
}
function nullableNumberAt(record, key, where) {
  const value = record[key];
  if (value === void 0 || value === null) return null;
  return numberAt(record, key, where);
}
function booleanAt(record, key, where) {
  const value = record[key];
  if (typeof value !== "boolean") {
    throw new ShapeError(`${where}.${key}: not a boolean`);
  }
  return value;
}
function optionalRecordAt(record, key, where) {
  const value = record[key];
  if (value === void 0 || value === null) return void 0;
  return recordOf(value, `${where}.${key}`);
}
function stringsAt(record, key, where) {
  const value = record[key];
  if (value === void 0 || value === null) return [];
  return listOf(value, `${where}.${key}`).map((item, i) => {
    if (typeof item !== "string") {
      throw new ShapeError(`${where}.${key}[${i}]: not a string`);
    }
    return item;
  });
}
function oneOfAt(record, key, values, where) {
  const value = stringAt(record, key, where);
  const known = Object.values(values).find((candidate) => candidate === value);
  if (known === void 0) {
    throw new ShapeError(
      `${where}.${key}: "${value}" is not one the CLI knows`
    );
  }
  return known;
}
const ScoutCheckVerdict = {
  running: "running",
  passed: "passed",
  failed: "failed",
  inconclusive: "inconclusive",
  reported: "reported",
  skipped: "skipped"
};
const ScoutCheckPhase = {
  queued: "queued",
  planning: "planning",
  testing: "testing",
  reporting: "reporting",
  done: "done"
};
const TaskOutcome = {
  works: "works",
  broken: "broken",
  unconfirmed: "unconfirmed",
  blocked: "blocked",
  unplanned: "unplanned",
  notChecked: "not_checked",
  notTestable: "not_testable"
};
const ExpectationVerdict = {
  holds: "holds",
  fails: "fails",
  undecidable: "undecidable"
};
const LiveIssueResult = {
  reproduced: "reproduced",
  notReproduced: "not_reproduced",
  notOnPage: "not_on_page",
  undecided: "undecided",
  notReached: "not_reached"
};
const CheckGateKind = {
  /** No rule decides: `fail-on` does. */
  none: "none",
  /** The rule waits for the check's report. */
  pending: "pending",
  decided: "decided"
};
const CHANGE_COMMITS_MAX = 50;
const CHANGE_PATHS_MAX = 300;
const CHANGE_TASKS_MAX = 50;
const CHANGE_PR_BODY_MAX = 65536;
function scoutCheckOf(value) {
  const where = "check";
  const check = recordOf(value, where);
  return {
    runId: stringAt(check, "runId", where),
    phase: oneOfAt(check, "phase", ScoutCheckPhase, where),
    verdict: oneOfAt(check, "verdict", ScoutCheckVerdict, where),
    runUrl: stringAt(check, "runUrl", where),
    error: nullableStringAt(check, "error", where),
    startNotes: stringsAt(check, "startNotes", where),
    tasks: listOf(check["tasks"], `${where}.tasks`).map(
      (task, i) => checkedTaskOf(task, `${where}.tasks[${i}]`)
    ),
    findings: listOf(check["findings"], `${where}.findings`).map(
      (finding, i) => findingOf(finding, `${where}.findings[${i}]`)
    ),
    candidates: nullableNumberAt(check, "candidates", where) ?? 0,
    liveIssues: check["liveIssues"] == null ? [] : listOf(check["liveIssues"], `${where}.liveIssues`).map(
      (issue, i) => liveIssueOf(issue, `${where}.liveIssues[${i}]`)
    ),
    changePages: check["changePages"] == null ? null : changePagesOf(check["changePages"], `${where}.changePages`),
    spentTokens: nullableNumberAt(check, "spentTokens", where),
    alreadyRunning: booleanAt(check, "alreadyRunning", where),
    gate: gateOf(optionalRecordAt(check, "gate", where), `${where}.gate`)
  };
}
function changePagesOf(value, where) {
  const change = recordOf(value, where);
  const unmapped = recordOf(change["unmapped"], `${where}.unmapped`);
  return {
    pages: listOf(change["pages"], `${where}.pages`).map((item, i) => {
      const at = `${where}.pages[${i}]`;
      const page = recordOf(item, at);
      return {
        url: stringAt(page, "url", at),
        known: booleanAt(page, "known", at),
        files: listOf(page["files"], `${at}.files`).map((entry, j) => {
          const fileAt = `${at}.files[${j}]`;
          const file = recordOf(entry, fileAt);
          return {
            path: stringAt(file, "path", fileAt),
            route: stringAt(file, "route", fileAt),
            scope: booleanAt(file, "scope", fileAt)
          };
        })
      };
    }),
    unmapped: Object.fromEntries(
      Object.keys(unmapped).map((kind) => [
        kind,
        numberAt(unmapped, kind, `${where}.unmapped`)
      ])
    )
  };
}
function checkStartOf(value) {
  const answer = recordOf(value, "check");
  if (answer["skippedBy"] === void 0) {
    return { kind: "check", check: scoutCheckOf(answer) };
  }
  return {
    kind: "skipped",
    skip: {
      skippedBy: stringAt(answer, "skippedBy", "skip"),
      reason: stringAt(answer, "reason", "skip")
    }
  };
}
function gateOf(gate, where) {
  if (!gate) return { kind: CheckGateKind.none };
  const kind = oneOfAt(gate, "kind", CheckGateKind, where);
  if (kind !== CheckGateKind.decided) return { kind };
  return {
    kind,
    blocks: booleanAt(gate, "blocks", where),
    reason: stringAt(gate, "reason", where)
  };
}
function checkedTaskOf(value, where) {
  const task = recordOf(value, where);
  return {
    key: stringAt(task, "key", where),
    url: nullableStringAt(task, "url", where),
    title: stringAt(task, "title", where),
    plan: task["plan"] == null ? null : planOf(task["plan"], `${where}.plan`),
    checks: listOf(task["checks"], `${where}.checks`).map(
      (check, i) => taskCheckOf(check, `${where}.checks[${i}]`)
    ),
    outcome: task["outcome"] == null ? null : oneOfAt(task, "outcome", TaskOutcome, where),
    because: nullableStringAt(task, "because", where)
  };
}
function planOf(value, where) {
  const plan = recordOf(value, where);
  return {
    checks: listOf(plan["checks"], `${where}.checks`).map((item, i) => {
      const check = recordOf(item, `${where}.checks[${i}]`);
      return {
        id: stringAt(check, "id", `${where}.checks[${i}]`),
        goal: stringAt(check, "goal", `${where}.checks[${i}]`),
        regression: check["regression"] === true
      };
    }),
    notChecked: listOf(plan["notChecked"], `${where}.notChecked`).map(
      (item, i) => {
        const skipped = recordOf(item, `${where}.notChecked[${i}]`);
        return {
          what: stringAt(skipped, "what", `${where}.notChecked[${i}]`),
          why: stringAt(skipped, "why", `${where}.notChecked[${i}]`)
        };
      }
    )
  };
}
function taskCheckOf(value, where) {
  const check = recordOf(value, where);
  return {
    id: stringAt(check, "id", where),
    outcome: checkOutcomeOf(check, where),
    because: stringAt(check, "because", where),
    expectations: listOf(check["expectations"], `${where}.expectations`).map(
      (item, i) => expectationOf(item, `${where}.expectations[${i}]`)
    ),
    pages: stringsAt(check, "pages", where)
  };
}
function checkOutcomeOf(check, where) {
  const outcome = oneOfAt(check, "outcome", TaskOutcome, where);
  if (outcome === TaskOutcome.notTestable) {
    throw new ShapeError(`${where}.outcome: a check is never "${outcome}"`);
  }
  return outcome;
}
function expectationOf(value, where) {
  const expectation = recordOf(value, where);
  return {
    text: stringAt(expectation, "text", where),
    verdict: oneOfAt(expectation, "verdict", ExpectationVerdict, where),
    because: stringAt(expectation, "because", where)
  };
}
function findingOf(value, where) {
  const finding = recordOf(value, where);
  return {
    title: stringAt(finding, "title", where),
    severity: stringAt(finding, "severity", where),
    page: stringAt(finding, "page", where),
    url: stringAt(finding, "url", where)
  };
}
function liveIssueOf(value, where) {
  const issue = recordOf(value, where);
  return {
    issueId: stringAt(issue, "issueId", where),
    title: stringAt(issue, "title", where),
    visitors: numberAt(issue, "visitors", where),
    url: stringAt(issue, "url", where),
    named: booleanAt(issue, "named", where),
    result: issue["result"] == null ? null : oneOfAt(issue, "result", LiveIssueResult, where)
  };
}
const DEFAULT_API_URL = "https://api.flamio.org/api";
const CI_KEY_PREFIX = "flmc_";
const REQUEST_TIMEOUT_MS$1 = 3e4;
const RETRY_DELAYS_MS = [2e3, 4e3, 8e3];
const TOO_MANY_REQUESTS = 429;
const SERVER_ERROR_MIN = 500;
class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
  name = "ApiError";
}
class ApiUnreachableError extends Error {
  name = "ApiUnreachableError";
}
const CHECKS_PATH = "/scout-checks";
const checkPath = (runId) => `${CHECKS_PATH}/${encodeURIComponent(runId)}`;
class ScoutChecksClient {
  api;
  constructor(options) {
    this.api = new FlamioApi(options);
  }
  /** The check, or a project rule's reason for not checking the change. */
  start(body) {
    return this.api.call("POST", CHECKS_PATH, checkStartOf, body);
  }
  status(runId) {
    return this.api.call("GET", checkPath(runId), scoutCheckOf);
  }
  stop(runId) {
    return this.api.call("POST", `${checkPath(runId)}/stop`, scoutCheckOf);
  }
}
class FlamioApi {
  constructor(options) {
    this.options = options;
    this.base = options.apiUrl.replace(/\/+$/, "");
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }
  base;
  fetchImpl;
  sleep;
  /** `path` starts with a slash, under the API's base URL. */
  async call(method, path, read, body) {
    const url = `${this.base}${path}`;
    let lastFailure = "";
    let lastAnswer = null;
    for (const delay of [0, ...RETRY_DELAYS_MS]) {
      if (delay > 0) await this.sleep(delay);
      let answer;
      try {
        answer = await this.fetchImpl(url, {
          method,
          headers: {
            authorization: `Bearer ${this.options.key}`,
            accept: "application/json",
            ...body === void 0 ? {} : { "content-type": "application/json" }
          },
          ...body === void 0 ? {} : { body: JSON.stringify(body) },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS$1)
        });
      } catch (err) {
        lastFailure = err instanceof Error ? err.message : String(err);
        lastAnswer = null;
        continue;
      }
      const envelope = await readEnvelope(answer);
      if (answer.ok && envelope?.response != null) {
        return read(envelope.response);
      }
      const message = envelope?.description || `${answer.status} ${answer.statusText}`;
      if (answer.status === TOO_MANY_REQUESTS || answer.status >= SERVER_ERROR_MIN) {
        lastFailure = `${answer.status}: ${message}`;
        lastAnswer = envelope?.description ? { status: answer.status, description: envelope.description } : null;
        continue;
      }
      throw new ApiError(answer.status, message);
    }
    const tries = RETRY_DELAYS_MS.length + 1;
    throw new ApiUnreachableError(
      lastAnswer ? `${lastAnswer.description} (Flamio API answered ${method} ${url} with ${lastAnswer.status}, ${tries} tries)` : `Flamio API did not answer ${method} ${url} after ${tries} tries: ${lastFailure}`
    );
  }
}
async function readEnvelope(answer) {
  const text = await answer.text();
  if (!text) return null;
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;
  const status = parsed["status"];
  const description = isRecord(status) ? status["description"] : void 0;
  return {
    response: parsed["response"],
    description: typeof description === "string" ? description : void 0
  };
}
const ExitCode = {
  /** Go: every task works, the build holds nothing a screen shows, or what
   *  went wrong is not in `fail-on`. */
  go: 0,
  /** No-go: a task is broken (or, with `fail-on: high`, a high finding the
   *  check lists). */
  broken: 1,
  /** No-go: Scout could not decide — the run failed, a task could not be
   *  checked, the board's tasks could not be read, the wait ran out, the API
   *  could not be reached. */
  undecided: 2,
  /** No-go: no check was started — the tokens or the project's monthly
   *  budget ran out. */
  notStarted: 3,
  /** The step is set up wrong: a key, a project, an argument. Whatever
   *  `fail-on` says. */
  usage: 4
};
const FailOnReason = {
  broken: "broken",
  inconclusive: "inconclusive",
  /** A high or critical finding the check lists: one Scout is sure enough
   *  of to send on its own (the push gate); candidates never fail it. */
  high: "high"
};
const DEFAULT_FAIL_ON = "broken,inconclusive";
const FAIL_ON_NEVER = "never";
const FAIL_ON_REASONS = Object.values(FailOnReason);
function parseFailOn(raw) {
  const words = raw.split(",").map((word) => word.trim().toLowerCase()).filter((word) => word.length > 0);
  if (words.length === 1 && words[0] === FAIL_ON_NEVER) return /* @__PURE__ */ new Set();
  const failOn = /* @__PURE__ */ new Set();
  for (const word of words) {
    if (!isFailOnReason(word)) {
      throw new UsageError(
        `fail-on takes ${FAIL_ON_REASONS.map((r) => `"${r}"`).join(
          ", "
        )} (comma-separated) or "${FAIL_ON_NEVER}", not "${word}"`
      );
    }
    failOn.add(word);
  }
  if (failOn.size === 0) {
    throw new UsageError(
      `fail-on is empty: say "${FAIL_ON_NEVER}" to never fail`
    );
  }
  return failOn;
}
function isFailOnReason(word) {
  return FAIL_ON_REASONS.includes(word);
}
const HIGH_SEVERITIES = /* @__PURE__ */ new Set(["high", "critical"]);
function exitCodeOf(input2, failOn) {
  if (input2.kind === "not_started") {
    return failOn.has(FailOnReason.inconclusive) ? ExitCode.notStarted : ExitCode.go;
  }
  if (input2.kind === "unreachable") {
    return failOn.has(FailOnReason.inconclusive) ? ExitCode.undecided : ExitCode.go;
  }
  const { phase, verdict, findings } = input2.check;
  if (verdict === ScoutCheckVerdict.failed && failOn.has(FailOnReason.broken)) {
    return ExitCode.broken;
  }
  if (failOn.has(FailOnReason.high) && findings.some((finding) => HIGH_SEVERITIES.has(finding.severity))) {
    return ExitCode.broken;
  }
  const findingsUnread = failOn.has(FailOnReason.high) && phase !== ScoutCheckPhase.done;
  if ((verdict === ScoutCheckVerdict.inconclusive || verdict === ScoutCheckVerdict.running || findingsUnread) && failOn.has(FailOnReason.inconclusive)) {
    return ExitCode.undecided;
  }
  return ExitCode.go;
}
function exitCodeOfGate(check) {
  switch (check.gate.kind) {
    case CheckGateKind.none:
      return null;
    case CheckGateKind.pending:
      return ExitCode.undecided;
    case CheckGateKind.decided:
      if (!check.gate.blocks) return ExitCode.go;
      return check.verdict === ScoutCheckVerdict.inconclusive ? ExitCode.undecided : ExitCode.broken;
  }
}
class UsageError extends Error {
  name = "UsageError";
}
const POLL_INTERVAL_MS = 2e4;
const DEFAULT_TIMEOUT_MINUTES = 30;
const CheckEnd = {
  /** The check has its verdict — and its report, when the step waits for
   *  one. */
  finished: "finished",
  /** The step stopped waiting; the run goes on, and the same build's next
   *  job re-attaches to it. */
  timedOut: "timed_out",
  /** The job was cancelled: the run was asked to stop. */
  cancelled: "cancelled",
  /** Started, not waited for (`--no-wait`). */
  started: "started"
};
async function runCheck(options) {
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? abortableSleep;
  const pollMs = options.pollMs ?? POLL_INTERVAL_MS;
  const deadline = now() + options.timeoutMs;
  const started = await options.client.start(options.body);
  if (started.kind === "skipped") return started;
  let check = started.check;
  options.onAnswer?.(check);
  const ran = (end) => ({ kind: "checked", end, check });
  if (!options.wait) return ran(CheckEnd.started);
  while (!settled(check, options)) {
    const left = deadline - now();
    if (left <= 0) return ran(CheckEnd.timedOut);
    await sleep(Math.min(pollMs, left), options.signal);
    if (options.signal?.aborted) {
      check = await options.client.stop(check.runId);
      return ran(CheckEnd.cancelled);
    }
    check = await options.client.status(check.runId);
    options.onAnswer?.(check);
  }
  return ran(CheckEnd.finished);
}
function settled(check, wants) {
  if (wants.waitForGate && check.gate.kind === CheckGateKind.pending) {
    return false;
  }
  if (check.liveIssues.some((issue) => issue.result === null)) return false;
  return wants.waitForReport ? check.phase === ScoutCheckPhase.done : check.verdict !== ScoutCheckVerdict.running;
}
function abortableSleep(ms, signal) {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const timer = setTimeout(done, ms);
    signal?.addEventListener("abort", done, { once: true });
    function done() {
      clearTimeout(timer);
      signal?.removeEventListener("abort", done);
      resolve();
    }
  });
}
const ReportHost = {
  github: "github"
};
const COMMENT_MARKER = "<!-- flamio-scout-check -->";
const BITBUCKET_COMMENT_MARKER = "[//]: # (flamio-scout-check)";
const MARKER = {
  github: COMMENT_MARKER,
  bitbucket: BITBUCKET_COMMENT_MARKER
};
const LINE_TEXT_MAX = 300;
const FINDINGS_SHOWN = 3;
const CHANGE_PAGES_SHOWN = 5;
const CHANGE_PAGE_FILES_SHOWN = 3;
const FILE_KIND_WORDS = {
  unmatched: "pages Scout has not walked",
  layout: "layouts with no walked page under them",
  site_wide: "site-wide",
  error_page: "error pages",
  api: "API routes",
  code: "components and code",
  style: "styles",
  test: "tests",
  asset: "assets",
  config: "config",
  docs: "docs"
};
const SHORT_SHA = 7;
const SECOND_MS = 1e3;
const MINUTE_MS = 6e4;
const CHECK_MARK = {
  works: "✅",
  broken: "❌",
  unconfirmed: "❔",
  blocked: "⛔",
  unplanned: "🚧",
  not_checked: "⬜"
};
const PENDING_MARK = "⏳";
const REGRESSION_CHECKS_HEADING = "Flows beside the task the change may break:";
const LIVE_RESULT = {
  reproduced: { mark: "❌", words: "happens on this build" },
  not_reproduced: { mark: "✅", words: "did not happen on this build" },
  not_on_page: {
    mark: "➖",
    words: "its control is not on the page on this build"
  },
  undecided: { mark: "❔", words: "Scout could not tell" },
  not_reached: { mark: "⬜", words: "not reached by this check" }
};
const OUTCOME_LABEL = {
  works: "Works",
  broken: "Broken",
  unconfirmed: "Could not confirm",
  blocked: "Could not check",
  unplanned: "Could not check",
  not_checked: "Not checked",
  not_testable: "Nothing on a screen"
};
function renderReport(input2, context) {
  const host = context.host ?? ReportHost.github;
  const lines2 = [
    MARKER[host],
    `### Flamio Scout: ${headline(input2, context.exit)}`,
    metaLine(input2, context),
    ""
  ];
  switch (input2.kind) {
    case "refused":
    case "unreachable":
      lines2.push(escapeText(input2.reason, Number.POSITIVE_INFINITY));
      break;
    case "skipped":
      lines2.push(
        `Not checked: ${escapeText(input2.reason, Number.POSITIVE_INFINITY)}.`
      );
      break;
    case "answered":
      lines2.push(...checkBody(input2.check, input2.end, host));
      break;
  }
  return lines2.join("\n").trimEnd() + "\n";
}
function headline(input2, exit) {
  if (input2.kind === "skipped") return "Go — not checked";
  if (input2.kind === "answered" && input2.end === CheckEnd.started) {
    return "checking";
  }
  if (input2.kind === "answered" && input2.check.verdict === ScoutCheckVerdict.running) {
    return exit === ExitCode.go ? "Go — still checking" : "No-go — still checking";
  }
  switch (exit) {
    case ExitCode.go:
      return "Go";
    case ExitCode.broken:
      return "No-go";
    case ExitCode.undecided:
      return "No-go — could not decide";
    case ExitCode.notStarted:
      return "No-go — not started";
    case ExitCode.usage:
      return "the step is set up wrong";
  }
}
function elapsedLabel(ms) {
  if (ms < MINUTE_MS) return `${Math.floor(ms / SECOND_MS)} s`;
  return `${Math.round(ms / MINUTE_MS)} min`;
}
function metaLine(input2, context) {
  const parts = [
    context.sha ? `\`${context.sha.slice(0, SHORT_SHA)}\`` : "",
    escapeText(context.url, Number.POSITIVE_INFINITY),
    elapsedLabel(context.elapsedMs),
    input2.kind === "answered" && input2.check.spentTokens !== null ? `${input2.check.spentTokens} tokens${input2.check.phase === ScoutCheckPhase.done ? "" : " so far"}` : "",
    `fail-on: ${context.failOn}`
  ];
  return parts.filter((part) => part.length > 0).join(" · ");
}
function checkBody(check, end, host) {
  const lines2 = [];
  if (end === CheckEnd.timedOut) {
    lines2.push(
      "The wait ran out; the check goes on. Re-running this job picks it up where it is.",
      ""
    );
  }
  if (end === CheckEnd.cancelled) {
    lines2.push("The job was cancelled, and the check was stopped.", "");
  }
  if (check.gate.kind === CheckGateKind.decided) {
    lines2.push(
      `**Merge rule:** ${check.gate.blocks ? "blocks the merge" : "lets the merge through"} — ${escapeText(check.gate.reason, Number.POSITIVE_INFINITY)}`,
      ""
    );
  }
  if (check.verdict === ScoutCheckVerdict.skipped) {
    lines2.push(
      "Nothing in this change shows on a screen, so nothing was walked.",
      ""
    );
  }
  lines2.push(...changePageLines(check.changePages));
  for (const task of check.tasks) {
    lines2.push(...taskLines(task, check.runUrl, host), "");
  }
  lines2.push(...liveLines(check.liveIssues));
  if (check.error) lines2.push(`The run: ${escapeText(check.error)}`, "");
  if (end === CheckEnd.finished && check.phase !== ScoutCheckPhase.done) {
    lines2.push(
      "Scout is still reading the pages it walked: the full report lists what it finds there.",
      ""
    );
  }
  lines2.push(...findingLines(check), link("Full report", check.runUrl));
  return lines2;
}
function taskLines(task, runUrl, host) {
  const name = task.url ? link(`${escapeText(task.key)} · ${escapeText(task.title)}`, task.url) : escapeText(task.title);
  const head = `**${name}** — ${task.outcome ? OUTCOME_LABEL[task.outcome] : "Checking"}`;
  if (!task.plan || task.plan.checks.length === 0) {
    const why = task.because ?? (task.plan ? "" : "Scout is planning what to check.");
    return [
      head,
      ...why ? [escapeText(why)] : [],
      ...notCheckedLines(task.plan)
    ];
  }
  const walked = new Map(task.checks.map((check) => [check.id, check]));
  const line = (planned) => checkLine(planned.goal, walked.get(planned.id), task.outcome !== null, {
    runUrl,
    host
  });
  const beside = task.plan.checks.filter((planned) => planned.regression);
  return [
    head,
    "",
    ...task.plan.checks.filter((planned) => !planned.regression).map(line),
    ...beside.length > 0 ? ["", REGRESSION_CHECKS_HEADING, "", ...beside.map(line)] : [],
    ...notCheckedLines(task.plan)
  ];
}
function checkLine(goal, check, taskDone, where) {
  const outcome = check?.outcome ?? (taskDone ? TaskOutcome.notChecked : null);
  const box = where.host === ReportHost.github ? outcome === TaskOutcome.works ? "- [x] " : "- [ ] " : "- ";
  const mark = outcome ? CHECK_MARK[outcome] : PENDING_MARK;
  const why = outcome === null || outcome === TaskOutcome.works ? "" : ` — ${escapeText(check ? whyOf(check) : "not reached")}`;
  const evidence = outcome === TaskOutcome.broken ? ` (${link("evidence", where.runUrl)})` : "";
  return `${box}${mark} ${escapeText(goal)}${why}${evidence}`;
}
function notCheckedLines(plan) {
  if (!plan || plan.notChecked.length === 0) return [];
  return [
    "",
    "Not checked:",
    "",
    ...plan.notChecked.map(
      (skip) => `- ${CHECK_MARK.not_checked} ${escapeText(skip.what)} — ${escapeText(
        skip.why
      )}`
    )
  ];
}
function changePageLines(change) {
  if (!change) return [];
  const rest = Object.entries(change.unmapped).flatMap(([kind, n]) => n && n > 0 ? [[kind, n]] : []).sort((a, b) => b[1] - a[1]);
  const restTotal = rest.reduce((sum, [, n]) => sum + n, 0);
  if (change.pages.length === 0 && restTotal === 0) return [];
  const shown = change.pages.slice(0, CHANGE_PAGES_SHOWN);
  const more = change.pages.length - shown.length;
  const restLine = restTotal > 0 ? [
    `${restTotal} changed file${restTotal === 1 ? "" : "s"} name no page by ${restTotal === 1 ? "its" : "their"} path: ${rest.map(
      ([kind, n]) => `${FILE_KIND_WORDS[kind] ?? escapeText(kind)} ${n}`
    ).join(", ")}.`
  ] : [];
  if (change.pages.length === 0) return [...restLine, ""];
  return [
    "**Pages this change touches** — listed first among the pages the checks may start on:",
    "",
    ...shown.map((page) => {
      const hidden = page.files.length - CHANGE_PAGE_FILES_SHOWN;
      const files = page.files.slice(0, CHANGE_PAGE_FILES_SHOWN).map(
        (file) => `${escapeText(file.path)}${file.scope ? ` (wraps every page under ${escapeText(file.route)})` : ""}`
      ).join(", ");
      return `- ${link(escapeText(pathOf(page.url)), page.url)} ← ${files}${hidden > 0 ? ` and ${hidden} more` : ""}${page.known ? "" : " · new: Scout had not walked it"}`;
    }),
    ...more > 0 ? [`- and ${more} more`] : [],
    ...restLine,
    ""
  ];
}
function pathOf(url) {
  try {
    return new URL(url).pathname;
  } catch {
    return url;
  }
}
function liveLines(issues) {
  if (issues.length === 0) return [];
  const unreached = (issue) => !issue.named && issue.result === LiveIssueResult.notReached;
  const shown = issues.filter((issue) => !unreached(issue));
  const more = issues.length - shown.length;
  return [
    "**Real visitors** — open problems they meet, done again on this build:",
    "",
    ...shown.map(liveLine),
    ...more > 0 ? [
      `- ${more} more ${more === 1 ? "was" : "were"} not done again on this build.`
    ] : [],
    ""
  ];
}
function liveLine(issue) {
  const { mark, words } = issue.result ? LIVE_RESULT[issue.result] : { mark: PENDING_MARK, words: "checking" };
  const visitors = `${issue.visitors} visitor${issue.visitors === 1 ? "" : "s"}`;
  return `- ${mark} ${link(escapeText(issue.title), issue.url)} — ${[
    visitors,
    ...issue.named ? ["named in this change"] : [],
    words
  ].join(" · ")}`;
}
function whyOf(check) {
  const failed = check.expectations.find(
    (expectation) => expectation.verdict === ExpectationVerdict.fails
  );
  return failed ? `Expected "${failed.text}": ${failed.because}` : check.because;
}
function findingLines(check) {
  const candidates = check.candidates > 0 ? [
    `${check.candidates} candidate${check.candidates === 1 ? "" : "s"} in the run: not yet sure enough to list here.`,
    ""
  ] : [];
  if (check.findings.length === 0) return candidates;
  const shown = check.findings.slice(0, FINDINGS_SHOWN).map(
    (finding) => `- ${escapeText(finding.severity)} — ${link(
      escapeText(finding.title),
      finding.url
    )} on ${escapeText(finding.page)}`
  );
  const more = check.findings.length - shown.length;
  return [
    "On the pages walked:",
    ...shown,
    ...more > 0 ? [`- and ${more} more in the report`] : [],
    "",
    ...candidates
  ];
}
function link(label, url) {
  let target;
  try {
    target = new URL(url);
  } catch {
    return label;
  }
  if (target.protocol !== "https:" && target.protocol !== "http:") {
    return label;
  }
  const safe = target.href.replace(
    /[()|\s<>]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`
  );
  return `[${label}](${safe})`;
}
function escapeText(text, max = LINE_TEXT_MAX) {
  const flat = text.replace(/\s+/g, " ").trim().replace(/[\\`*_[\]|<>]/g, (char) => `\\${char}`).replace(/@/g, "@‍");
  return flat.length <= max ? flat : `${flat.slice(0, max - 1)}…`;
}
function logLine(check) {
  const tasks = check.tasks.map((task) => `${task.key}: ${task.outcome ?? "checking"}`).join(", ");
  return [
    `Flamio Scout ${check.runId}: ${check.phase}, verdict ${check.verdict}`,
    tasks,
    check.spentTokens !== null ? `${check.spentTokens} tokens` : ""
  ].filter((part) => part.length > 0).join(" · ");
}
const DEFAULT_GITHUB_API_URL = "https://api.github.com";
const GITHUB_API_VERSION = "2022-11-28";
const PAGE_SIZE = 100;
const COMMENT_PAGES_MAX = 10;
const REQUEST_TIMEOUT_MS = 3e4;
const BRANCH_REF_PREFIX = "refs/heads/";
const VERCEL_DEPLOYMENT_EVENT_PREFIX = "vercel.deployment.";
const URL_SCHEME = /^https?:\/\//i;
class GitHubApi {
  constructor(token, apiUrl = DEFAULT_GITHUB_API_URL, fetchImpl = fetch) {
    this.token = token;
    this.fetchImpl = fetchImpl;
    this.base = apiUrl.replace(/\/+$/, "");
  }
  base;
  /** GitHub's answer, unread: each caller reads the fields it needs. */
  async request(method, path, body) {
    const answer = await this.fetchImpl(`${this.base}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${this.token}`,
        accept: "application/vnd.github+json",
        "x-github-api-version": GITHUB_API_VERSION,
        ...body === void 0 ? {} : { "content-type": "application/json" }
      },
      ...body === void 0 ? {} : { body: JSON.stringify(body) },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });
    if (!answer.ok) {
      throw new Error(
        `GitHub ${method} ${path}: ${answer.status} ${(await answer.text()).slice(0, 300)}`
      );
    }
    const text = await answer.text();
    return text ? JSON.parse(text) : null;
  }
}
function buildOfEvent(eventName, payload, fallback) {
  const event = eventOf(payload);
  const repo = event.repository?.full_name ?? fallback.repo;
  if (event.pull_request) {
    const pr = pullRequestOf(event.pull_request);
    return { repo, sha: pr.headSha, branch: pr.headRef, pr };
  }
  if (eventName === "deployment_status" && event.deployment) {
    return {
      repo,
      sha: event.deployment.sha,
      branch: event.deployment.ref,
      deployedUrl: event.deployment_status?.environment_url || event.deployment_status?.target_url || void 0,
      ...event.deployment.environment ? { environment: event.deployment.environment } : {}
    };
  }
  if (eventName === "repository_dispatch" && event.vercel_deployment) {
    const deployed = event.vercel_deployment;
    return {
      repo,
      sha: deployed.sha,
      ...deployed.ref ? { branch: deployed.ref } : {},
      deployedUrl: deployed.url,
      ...deployed.environment ? { environment: deployed.environment } : {}
    };
  }
  if (eventName === "push" && event.after) {
    return {
      repo,
      sha: event.after,
      branch: event.ref?.startsWith(BRANCH_REF_PREFIX) ? event.ref.slice(BRANCH_REF_PREFIX.length) : void 0,
      pushCommits: event.commits.map(({ id, message, paths }) => ({
        sha: id,
        message,
        paths
      }))
    };
  }
  return { repo, sha: fallback.sha, branch: fallback.refName };
}
async function pullRequestOfCommit(github, repo, sha) {
  const answer = await github.request(
    "GET",
    `/repos/${repo}/commits/${sha}/pulls`
  );
  const pulls = listOf(answer, "pulls").map(
    (pull, i) => gitHubPullRequestOf(pull, `pulls[${i}]`)
  );
  const open = pulls.find(
    (pull) => pull.state === "open" && pull.head.sha === sha
  );
  return open ? pullRequestOf(open) : null;
}
async function changeOfBuild(github, build, pr) {
  const change = baseChangeOf(build);
  if (pr) {
    const [commits, { paths: paths2, cut }] = await Promise.all([
      pullCommitsOf(github, build.repo, pr.number),
      changedPathsOf(github, build.repo, pr.number)
    ]);
    return {
      ...change,
      pr: {
        number: pr.number,
        title: pr.title,
        body: pr.body.slice(0, CHANGE_PR_BODY_MAX),
        url: pr.url
      },
      commits: commits.slice(-CHANGE_COMMITS_MAX),
      changedPaths: paths2,
      ...cut ? { changedPathsCut: true } : {}
    };
  }
  const all = build.pushCommits ?? [];
  const pushed = all.slice(-CHANGE_COMMITS_MAX);
  if (pushed.length === 0) return change;
  const paths = [...new Set(pushed.flatMap((c) => c.paths))];
  return {
    ...change,
    commits: pushed.map(({ sha, message }) => ({ sha, message })),
    changedPaths: paths.slice(0, CHANGE_PATHS_MAX),
    ...pushed.length < all.length || paths.length > CHANGE_PATHS_MAX ? { changedPathsCut: true } : {}
  };
}
function baseChangeOf(build) {
  return {
    repo: build.repo,
    sha: build.sha,
    ...build.branch ? { branch: build.branch } : {},
    ...build.environment ? { environment: { name: build.environment } } : {}
  };
}
async function pullCommitsOf(github, repo, pr) {
  const answer = await github.request(
    "GET",
    `/repos/${repo}/pulls/${pr}/commits?per_page=${CHANGE_COMMITS_MAX}`
  );
  return listOf(answer, "commits").map((item, i) => {
    const where = `commits[${i}]`;
    const commit = recordOf(item, where);
    return {
      sha: stringAt(commit, "sha", where),
      message: stringAt(
        recordOf(commit["commit"], `${where}.commit`),
        "message",
        `${where}.commit`
      )
    };
  });
}
async function changedPathsOf(github, repo, pr) {
  const paths = [];
  for (let page = 1; ; page += 1) {
    const answer = await github.request(
      "GET",
      `/repos/${repo}/pulls/${pr}/files?per_page=${PAGE_SIZE}&page=${page}`
    );
    const files = listOf(answer, "files").map(
      (file, i) => stringAt(recordOf(file, `files[${i}]`), "filename", `files[${i}]`)
    );
    paths.push(...files);
    if (files.length < PAGE_SIZE) return { paths, cut: false };
    if (paths.length >= CHANGE_PATHS_MAX) {
      return { paths: paths.slice(0, CHANGE_PATHS_MAX), cut: true };
    }
  }
}
async function upsertComment(github, repo, pr, body) {
  for (let page = 1; page <= COMMENT_PAGES_MAX; page += 1) {
    const answer = await github.request(
      "GET",
      `/repos/${repo}/issues/${pr}/comments?per_page=${PAGE_SIZE}&page=${page}`
    );
    const comments = listOf(answer, "comments").map((item, i) => {
      const comment = recordOf(item, `comments[${i}]`);
      return {
        id: numberAt(comment, "id", `comments[${i}]`),
        body: optionalStringAt(comment, "body", `comments[${i}]`)
      };
    });
    const own = comments.find(
      (comment) => comment.body?.startsWith(COMMENT_MARKER)
    );
    if (own) {
      await github.request(
        "PATCH",
        `/repos/${repo}/issues/comments/${own.id}`,
        {
          body
        }
      );
      return;
    }
    if (comments.length < PAGE_SIZE) break;
  }
  await github.request("POST", `/repos/${repo}/issues/${pr}/comments`, {
    body
  });
}
function pullRequestOf(pull) {
  return {
    number: pull.number,
    title: pull.title,
    body: pull.body ?? "",
    url: pull.html_url,
    headSha: pull.head.sha,
    headRef: pull.head.ref
  };
}
function gitHubPullRequestOf(value, where) {
  const pull = recordOf(value, where);
  const head = recordOf(pull["head"], `${where}.head`);
  return {
    number: numberAt(pull, "number", where),
    state: stringAt(pull, "state", where),
    title: stringAt(pull, "title", where),
    body: optionalStringAt(pull, "body", where),
    html_url: stringAt(pull, "html_url", where),
    head: {
      sha: stringAt(head, "sha", `${where}.head`),
      ref: stringAt(head, "ref", `${where}.head`)
    }
  };
}
function eventOf(payload) {
  const where = "event";
  const event = recordOf(payload, where);
  const repository = optionalRecordAt(event, "repository", where);
  const deployment = optionalRecordAt(event, "deployment", where);
  const status = optionalRecordAt(event, "deployment_status", where);
  const after = optionalStringAt(event, "after", where);
  const ref = optionalStringAt(event, "ref", where);
  return {
    ...repository ? {
      repository: {
        full_name: stringAt(repository, "full_name", `${where}.repository`)
      }
    } : {},
    ...event["pull_request"] == null ? {} : {
      pull_request: gitHubPullRequestOf(
        event["pull_request"],
        `${where}.pull_request`
      )
    },
    ...deployment ? {
      deployment: {
        sha: stringAt(deployment, "sha", `${where}.deployment`),
        ref: stringAt(deployment, "ref", `${where}.deployment`),
        environment: optionalStringAt(
          deployment,
          "environment",
          `${where}.deployment`
        )
      }
    } : {},
    ...vercelDeploymentOf(event, where),
    ...status ? { deployment_status: deploymentStatusOf(status) } : {},
    ...after ? { after } : {},
    ...ref ? { ref } : {},
    commits: pushCommitsOf(event, where)
  };
}
function vercelDeploymentOf(event, where) {
  const action = optionalStringAt(event, "action", where);
  if (!action?.startsWith(VERCEL_DEPLOYMENT_EVENT_PREFIX)) return {};
  const at = `${where}.client_payload`;
  const payload = recordOf(event["client_payload"], at);
  const git = recordOf(payload["git"], `${at}.git`);
  const url = stringAt(payload, "url", at);
  const ref = optionalStringAt(git, "ref", `${at}.git`);
  const environment = optionalStringAt(payload, "environment", at);
  return {
    vercel_deployment: {
      url: URL_SCHEME.test(url) ? url : `https://${url}`,
      sha: stringAt(git, "sha", `${at}.git`),
      ...ref ? { ref } : {},
      ...environment ? { environment } : {}
    }
  };
}
function deploymentStatusOf(status) {
  const where = "event.deployment_status";
  const environmentUrl = optionalStringAt(status, "environment_url", where);
  const targetUrl = optionalStringAt(status, "target_url", where);
  return {
    ...environmentUrl ? { environment_url: environmentUrl } : {},
    ...targetUrl ? { target_url: targetUrl } : {}
  };
}
function pushCommitsOf(event, where) {
  if (event["commits"] == null) return [];
  return listOf(event["commits"], `${where}.commits`).map((item, i) => {
    const at = `${where}.commits[${i}]`;
    const commit = recordOf(item, at);
    return {
      id: stringAt(commit, "id", at),
      message: stringAt(commit, "message", at),
      paths: [
        ...stringsAt(commit, "added", at),
        ...stringsAt(commit, "modified", at),
        ...stringsAt(commit, "removed", at)
      ]
    };
  });
}
const TIMEOUT_MINUTES_MAX = 360;
const WIDTHS = ["desktop", "mobile", "both"];
function parseHeaderLines(lines2) {
  const headers = {};
  for (const line of lines2.map((l) => l.trim()).filter((l) => l.length > 0)) {
    const colon = line.indexOf(":");
    if (colon <= 0) {
      throw new UsageError(
        `A header is "Name: value"; this line has no name: "${line.slice(
          0,
          40
        )}"`
      );
    }
    headers[line.slice(0, colon).trim()] = line.slice(colon + 1).trim();
  }
  return headers;
}
function parseTaskLines(lines2) {
  const tasks = lines2.flatMap((line) => line.split(/\s+/)).filter((word) => word.length > 0);
  if (tasks.length > CHANGE_TASKS_MAX) {
    throw new UsageError(`tasks takes at most ${CHANGE_TASKS_MAX} links`);
  }
  return tasks;
}
function parseTimeoutMinutes(raw) {
  if (!raw) return DEFAULT_TIMEOUT_MINUTES;
  const minutes = Number(raw);
  if (!Number.isFinite(minutes) || minutes < 1 || minutes > TIMEOUT_MINUTES_MAX) {
    throw new UsageError(
      `timeout-minutes is a number of minutes from 1 to ${TIMEOUT_MINUTES_MAX}, not "${raw}"`
    );
  }
  return minutes;
}
function parseBudgetTokens(raw) {
  if (!raw) return void 0;
  const tokens = Number(raw);
  if (!Number.isInteger(tokens) || tokens <= 0) {
    throw new UsageError(
      `budget-tokens is a whole number of tokens, not "${raw}"`
    );
  }
  return tokens;
}
function parseWidth(raw) {
  if (!raw) return "desktop";
  const width = WIDTHS.find((w) => w === raw.toLowerCase());
  if (!width) {
    throw new UsageError(`width is ${WIDTHS.join(", ")}, not "${raw}"`);
  }
  return width;
}
function credentialsOf(login, password, signInUrl) {
  if (!login && !password) {
    if (signInUrl) throw new UsageError("sign-in-url needs login and password");
    return void 0;
  }
  if (!login || !password) {
    throw new UsageError("A test account needs both login and password");
  }
  return { login, password, ...signInUrl ? { signInUrl } : {} };
}
function parseBoolean(raw, name, fallback) {
  if (!raw) return fallback;
  if (raw === "true") return true;
  if (raw === "false") return false;
  throw new UsageError(`${name} is true or false, not "${raw}"`);
}
const PAYMENT_REQUIRED = 402;
async function runStep(input2, io) {
  const now = io.now ?? Date.now;
  const startedAt = now();
  const client = new ScoutChecksClient({
    apiUrl: input2.apiUrl,
    key: input2.key,
    ...io.fetchImpl ? { fetchImpl: io.fetchImpl } : {}
  });
  const context = (exit2, host) => ({
    host,
    exit: exit2,
    url: input2.body.url,
    sha: input2.body.change?.sha,
    failOn: input2.failOnText,
    elapsedMs: now() - startedAt
  });
  let reported = Promise.resolve();
  let reportedState = null;
  const warned = /* @__PURE__ */ new Set();
  const ended = await runCheck({
    client,
    body: input2.body,
    wait: input2.wait,
    waitForReport: input2.failOn.has(FailOnReason.high),
    waitForGate: input2.followGate,
    timeoutMs: input2.timeoutMs,
    ...io.signal ? { signal: io.signal } : {},
    onAnswer: (check) => {
      io.log(logLine(check));
      for (const note of check.startNotes.filter((n) => !warned.has(n))) {
        warned.add(note);
        io.log(`Warning: ${note}`);
      }
      const report = io.report;
      const state = progressOf(check);
      if (!report || state === reportedState) return;
      reportedState = state;
      reported = reported.then(
        () => report(
          (host) => renderReport(
            { kind: "answered", end: CheckEnd.started, check },
            context(ExitCode.go, host)
          ),
          false
        )
      );
    }
  }).then(
    (run) => run.kind === "skipped" ? { kind: "skipped", reason: run.skip.reason } : { kind: "answered", end: run.end, check: run.check },
    (err) => failureOf(err)
  );
  const exit = exitOf(ended, input2);
  await reported;
  await io.report?.(
    (host) => renderReport(reportOf(ended), context(exit, host)),
    true
  );
  return {
    exit,
    check: ended.kind === "answered" ? ended.check : null,
    reason: ended.kind === "answered" ? null : ended.reason
  };
}
function progressOf(check) {
  return JSON.stringify([
    check.phase,
    check.verdict,
    check.error,
    check.gate,
    check.tasks,
    check.liveIssues,
    check.findings,
    check.candidates
  ]);
}
function exitOf(ended, { failOn, followGate }) {
  switch (ended.kind) {
    case "answered":
      if (ended.end === CheckEnd.started) return ExitCode.go;
      return (followGate ? exitCodeOfGate(ended.check) : null) ?? exitCodeOf({ kind: "answered", check: ended.check }, failOn);
    case "skipped":
      return ExitCode.go;
    case "usage":
      return ExitCode.usage;
    case "not_started":
    case "unreachable":
      return exitCodeOf({ kind: ended.kind }, failOn);
  }
}
function reportOf(ended) {
  switch (ended.kind) {
    case "answered":
      return { kind: "answered", end: ended.end, check: ended.check };
    case "skipped":
      return { kind: "skipped", reason: ended.reason };
    case "not_started":
    case "usage":
      return { kind: "refused", reason: ended.reason };
    case "unreachable":
      return { kind: "unreachable", reason: ended.reason };
  }
}
function failureOf(err) {
  if (err instanceof ApiError) {
    return err.status === PAYMENT_REQUIRED ? { kind: "not_started", reason: err.message } : { kind: "usage", reason: `${err.status}: ${err.message}` };
  }
  if (err instanceof ApiUnreachableError) {
    return { kind: "unreachable", reason: err.message };
  }
  if (err instanceof ShapeError) {
    return {
      kind: "unreachable",
      reason: `Flamio answered in a shape this version does not read (${err.message}): update the step.`
    };
  }
  if (err instanceof UsageError) return { kind: "usage", reason: err.message };
  throw err;
}
function brokenCount(check) {
  return (check?.tasks ?? []).filter(
    (task) => task.outcome === TaskOutcome.broken
  ).length;
}
const env = process.env;
function input(name) {
  return (env[`INPUT_${name.replace(/ /g, "_").toUpperCase()}`] ?? "").trim();
}
function lines(name) {
  return input(name).split(/\r?\n/);
}
function commandData(text) {
  return text.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
}
function mask(secret) {
  for (const part of secret.split(/\r?\n/).filter((p) => p.length > 0)) {
    process.stdout.write(`::add-mask::${commandData(part)}
`);
  }
}
function warn(message) {
  process.stdout.write(`::warning::${commandData(message)}
`);
}
function setOutput(name, value) {
  const file = env["GITHUB_OUTPUT"];
  if (!file) return;
  const delimiter = `flamio_${randomUUID()}`;
  appendFileSync(file, `${name}<<${delimiter}
${value}
${delimiter}
`);
}
function writeSummary(markdown) {
  const file = env["GITHUB_STEP_SUMMARY"];
  if (file) appendFileSync(file, markdown);
}
async function stepInput(github) {
  const key = input("api-key");
  if (!key.startsWith(CI_KEY_PREFIX)) {
    throw new UsageError(
      `api-key is a Flamio CI key (${CI_KEY_PREFIX}…): create one under Settings → API & MCP → CI keys`
    );
  }
  mask(key);
  const headers = parseHeaderLines(lines("headers"));
  Object.values(headers).forEach(mask);
  const password = input("password");
  if (password) mask(password);
  const event = JSON.parse(
    readFileSync(env["GITHUB_EVENT_PATH"] ?? "", "utf8")
  );
  const build = buildOfEvent(env["GITHUB_EVENT_NAME"] ?? "", event, {
    repo: env["GITHUB_REPOSITORY"] ?? "",
    sha: env["GITHUB_SHA"] ?? "",
    refName: env["GITHUB_REF_NAME"]
  });
  const url = input("url") || build.deployedUrl;
  if (!url) {
    throw new UsageError(
      "url is the deployed build to check: set it, or run on deployment_status or a Vercel repository_dispatch"
    );
  }
  const pr = build.pr ?? await pullRequestOfCommit(github, build.repo, build.sha).catch(
    (err) => {
      warn(`The pull request of ${build.sha} was not read: ${String(err)}`);
      return null;
    }
  );
  const change = await changeOfBuild(github, build, pr).catch(
    (err) => {
      warn(`What the build changes was not read: ${String(err)}`);
      return baseChangeOf(build);
    }
  );
  const tasks = parseTaskLines(lines("tasks"));
  const failOnText = input("fail-on") || DEFAULT_FAIL_ON;
  const budgetTokens = parseBudgetTokens(input("budget-tokens"));
  const credentials = credentialsOf(
    input("login"),
    password,
    input("sign-in-url")
  );
  return {
    pr,
    repo: build.repo,
    step: {
      apiUrl: input("api-url") || DEFAULT_API_URL,
      key,
      wait: true,
      timeoutMs: parseTimeoutMinutes(input("timeout-minutes")) * 6e4,
      failOn: parseFailOn(failOnText),
      failOnText,
      followGate: input("fail-on") === "",
      body: {
        url,
        change: { ...change, ...tasks.length > 0 ? { tasks } : {} },
        ...input("instruction") ? { instruction: input("instruction") } : {},
        ...parseBoolean(input("tracked-tasks"), "tracked-tasks", false) ? { trackedTasks: true } : {},
        ...Object.keys(headers).length > 0 ? { siteHeaders: headers } : {},
        ...credentials ? { siteCredentials: credentials } : {},
        ownershipAttested: parseBoolean(
          input("allow-destructive"),
          "allow-destructive",
          false
        ),
        ...budgetTokens !== void 0 ? { budgetTokens } : {},
        width: parseWidth(input("width"))
      }
    }
  };
}
async function main() {
  const github = new GitHubApi(input("github-token"), env["GITHUB_API_URL"]);
  const { step, pr, repo } = await stepInput(github);
  const comment = parseBoolean(input("comment"), "comment", true) && pr;
  const cancelled = new AbortController();
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.once(signal, () => cancelled.abort());
  }
  const result = await runStep(step, {
    log: (line) => process.stdout.write(`${line}
`),
    signal: cancelled.signal,
    report: async (render, final) => {
      const markdown = render(ReportHost.github);
      if (final) writeSummary(markdown);
      if (!comment) return;
      await upsertComment(github, repo, comment.number, markdown).catch(
        (err) => (
          // A fork's token cannot write: the job summary still has it.
          warn(`The pull request comment was not written: ${String(err)}`)
        )
      );
    }
  });
  setOutput("verdict", result.check?.verdict ?? "");
  setOutput("run-url", result.check?.runUrl ?? "");
  setOutput("spent-tokens", String(result.check?.spentTokens ?? ""));
  setOutput("broken-count", String(brokenCount(result.check)));
  setOutput("exit-reason", String(result.exit));
  if (result.exit !== ExitCode.go) {
    process.stdout.write(
      `::error::${commandData(
        result.reason ?? `Flamio Scout: ${result.check?.verdict ?? "no verdict"} — ${result.check?.runUrl ?? ""}`
      )}
`
    );
  } else if (result.reason) {
    warn(result.reason);
  }
  return result.exit;
}
main().then(
  (exit) => {
    process.exitCode = exit;
  },
  (err) => {
    process.stdout.write(`::error::${commandData(String(err))}
`);
    process.exitCode = err instanceof UsageError ? ExitCode.usage : ExitCode.undecided;
  }
);
