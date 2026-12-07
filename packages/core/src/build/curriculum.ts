import type { Syllabus, Topic, CurriculumIssue } from "@myllabus/ai";
import { syllabusSchema } from "@myllabus/ai";
import { compileGraph } from "../skill-tree/plan.ts";
import { fitStudyTime } from "./session.ts";
import { dedupeIssues } from "./repair-scope.ts";
const unique = <T>(items: T[]) => [...new Set(items)];
/** Issue details travel in repair input and job records, both bounded to 300 characters. */
const clipDetail = (text: string) =>
  text.length <= 300 ? text : text.slice(0, 299) + "…";
const ranks = { foundation: 0, practice: 1, integration: 2, transfer: 3 };
const union = (a: string[], b: string[]) => unique([...a, ...b]);

/** Keep each capability's first introduction and turn later declarations into practice. */
function normalizeIntroductions(s: Syllabus): Syllabus {
  const introducers = new Map<string, string>();
  const duplicated = new Set<string>();
  const topics = s.topics.map((topic) => {
    const practice: string[] = [];
    for (const id of unique(topic.teachesCapabilityIds)) {
      if (introducers.has(id)) {
        duplicated.add(id);
        practice.push(id);
      } else {
        introducers.set(id, topic.key);
      }
    }
    return practice.length
      ? {
          ...topic,
          teachesCapabilityIds: topic.teachesCapabilityIds.filter(
            (id) => !practice.includes(id),
          ),
          practicesCapabilityIds: union(topic.practicesCapabilityIds, practice),
        }
      : topic;
  });
  if (!duplicated.size) return s;

  const original = new Map(s.topics.map((topic) => [topic.key, topic]));
  const prerequisiteClaims = s.prerequisiteClaims.flatMap((claim) => {
    const taught = original.get(claim.from)?.teachesCapabilityIds;
    const bySource = new Map<string, string[]>();
    for (const id of claim.capabilityIds) {
      const first =
        duplicated.has(id) && taught?.includes(id)
          ? introducers.get(id)
          : undefined;
      // A claim that sends the introducer back to its own capability is redundant.
      if (first === claim.to) continue;
      const source = first ?? claim.from;
      const ids = bySource.get(source);
      if (ids) ids.push(id);
      else bySource.set(source, [id]);
    }
    return [...bySource].map(([from, capabilityIds]) => ({
      ...claim,
      from,
      capabilityIds,
    }));
  });
  return {
    ...s,
    topics: topics.map((topic) => ({
      ...topic,
      requiresCapabilityIds: topic.requiresCapabilityIds.filter(
        (id) => !duplicated.has(id) || introducers.get(id) !== topic.key,
      ),
    })),
    prerequisiteClaims,
  };
}

/** Fit the closure of the exit tasks first. Drop optional leaf topics, then co-teach adjacent steps. */
export function fitScope(input: Syllabus): Syllabus {
  const s = structuredClone(normalizeIntroductions(input));
  s.prerequisiteClaims = supportedPrerequisiteClaims(s);
  const assessed = new Set(s.assessmentSpecs.flatMap((a) => a.capabilityIds));
  const required = new Set(
    s.topics
      .filter(
        (t) =>
          t.role === "transfer" ||
          t.assessmentIds.length ||
          t.teachesCapabilityIds.some((c) => assessed.has(c)),
      )
      .map((t) => t.key),
  );
  for (let prev = -1; prev !== required.size;) {
    prev = required.size;
    const dependencies = new Set(
      s.topics
        .filter((t) => required.has(t.key))
        .flatMap((t) => [
          ...t.requiresCapabilityIds,
          ...t.practicesCapabilityIds,
        ]),
    );
    for (const t of s.topics)
      if (t.teachesCapabilityIds.some((c) => dependencies.has(c)))
        required.add(t.key);
    for (const e of s.prerequisiteClaims)
      if (e.kind === "required" && required.has(e.to)) required.add(e.from);
  }
  while (s.topics.length > s.maxTopics) {
    const optional = s.topics.findLast(
      (t) =>
        !required.has(t.key) &&
        !s.topics.some((u) =>
          u.requiresCapabilityIds.some((c) =>
            t.teachesCapabilityIds.includes(c),
          ),
        ) &&
        !s.prerequisiteClaims.some(
          (e) => e.kind === "required" && e.from === t.key,
        ),
    );
    if (optional) {
      s.deferredScope.push(optional.title);
      s.topics = s.topics.filter((t) => t !== optional);
      s.prerequisiteClaims = s.prerequisiteClaims.filter(
        (e) => e.from !== optional.key && e.to !== optional.key,
      );
      for (const t of s.topics)
        t.revisits = t.revisits.filter((k) => k !== optional.key);
      continue;
    }
    const pairs = s.topics
      .slice(1)
      .flatMap((b, i) => {
        const a = s.topics[i];
        if (
          !a ||
          union(a.objectives, b.objectives).length > 8 ||
          union(a.retrieval.mustCover, b.retrieval.mustCover).length > 12 ||
          a.estimatedMinutes + b.estimatedMinutes > 240 ||
          a.activities.length + b.activities.length > 24
        )
          return [];
        const related =
          b.requiresCapabilityIds.some((c) =>
            a.teachesCapabilityIds.includes(c),
          ) ||
          s.prerequisiteClaims.some((e) => e.from === a.key && e.to === b.key);
        if (!related) return [];
        return [
          {
            a,
            b,
            priority:
              Number(a.moduleId === b.moduleId) * 4 +
              Number(a.role !== "foundation") +
              Number(b.role !== "transfer"),
          },
        ];
      })
      .sort((a, b) => b.priority - a.priority);
    const pair = pairs[0];
    if (!pair) break;
    const { a, b } = pair;
    const taught = union(a.teachesCapabilityIds, b.teachesCapabilityIds);
    const key = b.role === "transfer" ? b.key : a.key;
    const remap = (k: string) => (k === a.key || k === b.key ? key : k);
    const retrieval = { ...b.retrieval };
    for (const field of [
      "mustCover",
      "desiredEvidence",
      "queryIntents",
      "canonicalTerms",
      "aliases",
      "preferredResourceKinds",
      "excludeWhenOnly",
    ] as const)
      retrieval[field] = union(a.retrieval[field], b.retrieval[field]).slice(
        0,
        12,
      );
    const merged: Topic = {
      ...b,
      key,
      activities: [...a.activities, ...b.activities],
      title: (a.title + " and " + b.title).slice(0, 180),
      moduleId: a.moduleId,
      objectives: union(a.objectives, b.objectives),
      estimatedMinutes: a.estimatedMinutes + b.estimatedMinutes,
      interactingIdeaLoad: Math.max(
        a.interactingIdeaLoad,
        b.interactingIdeaLoad,
      ),
      teachesCapabilityIds: taught,
      requiresCapabilityIds: union(
        a.requiresCapabilityIds,
        b.requiresCapabilityIds,
      ).filter((c) => !taught.includes(c)),
      practicesCapabilityIds: union(
        a.practicesCapabilityIds,
        b.practicesCapabilityIds,
      ),
      assessmentIds: union(a.assessmentIds, b.assessmentIds),
      evidenceRefs: union(a.evidenceRefs, b.evidenceRefs),
      revisits: union(a.revisits, b.revisits),
      retrieval,
    };
    s.topics = s.topics.flatMap((t) =>
      t === a ? [merged] : t === b ? [] : [t],
    );
    s.prerequisiteClaims = s.prerequisiteClaims
      .map((e) => ({ ...e, from: remap(e.from), to: remap(e.to) }))
      .filter((e) => e.from !== e.to);
    for (const t of s.topics)
      t.revisits = unique(t.revisits.map(remap)).filter((k) => k !== t.key);
  }
  s.modules = s.modules.filter((m) =>
    s.topics.some((t) => t.moduleId === m.id),
  );
  return s;
}

export function classifyPrerequisite(
  source: Topic,
  target: Topic,
  capabilities: string[],
) {
  if (
    !capabilities.length ||
    !capabilities.every((c) => source.teachesCapabilityIds.includes(c))
  )
    return "insufficient_evidence";
  if (
    capabilities.every(
      (c) =>
        target.requiresCapabilityIds.includes(c) ||
        (target.practicesCapabilityIds.includes(c) &&
          !target.teachesCapabilityIds.includes(c)),
    )
  )
    return "required";
  if (target.revisits.includes(source.key)) return "recommended";
  return "independent";
}

/** Keep justified parts of draft claims before they influence scope or the graph. */
function supportedPrerequisiteClaims(s: Syllabus) {
  const topics = new Map(s.topics.map((topic) => [topic.key, topic]));
  const entry = new Set(s.entryCapabilityIds);
  return s.prerequisiteClaims.flatMap((claim) => {
    const source = topics.get(claim.from);
    const target = topics.get(claim.to);
    if (!source || !target || source === target) return [];
    if (claim.kind === "recommended") return [claim];
    // Keep supported backward dependencies for the structural audit to flag.
    const capabilityIds = claim.capabilityIds.filter(
      (id) =>
        !entry.has(id) &&
        classifyPrerequisite(source, target, [id]) === "required",
    );
    return capabilityIds.length ? [{ ...claim, capabilityIds }] : [];
  });
}

/**
 * Per topic, in course order, the capabilities taught by that point or supplied at entry.
 * Requiring or practicing a capability does not introduce it.
 */
function assessable(s: Syllabus) {
  const taught = new Set(s.entryCapabilityIds);
  return s.topics.map((t) => {
    for (const c of t.teachesCapabilityIds) taught.add(c);
    return new Set(taught);
  });
}
/**
 * Runs each assessment where the learner can take it. The planner tags topics with assessment
 * IDs, but a task often names capabilities that are taught after the topics it was tagged on
 * (request 01a24cf9: the index assessment was tagged on the selection topic, one topic before
 * the cost topic it also assesses), and a design repair can add a capability to a task without
 * redrafting its module. A task with no tagged topic that can assess all its capabilities is
 * added to the first topic that can. Stale and premature tags are removed.
 * A capability no topic teaches still fails the audit.
 */
export function placeAssessments(input: Syllabus): Syllabus {
  const s = structuredClone(input);
  // A tag for a task the design no longer has points at nothing; a repaired design can drop a
  // task while a module draft that was not redrafted still names it.
  const tasks = new Map(s.assessmentSpecs.map((a) => [a.id, a]));
  const covered = assessable(s);
  for (const [i, t] of s.topics.entries())
    t.assessmentIds = t.assessmentIds.filter(
      (id) =>
        tasks.get(id)?.capabilityIds.every((c) => covered[i]?.has(c)) ?? false,
    );
  for (const a of s.assessmentSpecs) {
    const can = (i: number) =>
      a.capabilityIds.every((c) => covered[i]?.has(c) ?? false);
    if (s.topics.some((t) => t.assessmentIds.includes(a.id))) continue;
    const first = s.topics.find(
      (t, i) => t.assessmentIds.length < 80 && can(i),
    );
    first?.assessmentIds.push(a.id);
  }
  return s;
}

function plannedCapabilityIds(s: Syllabus) {
  return new Set([
    ...s.courseOutcomes.flatMap((o) => o.capabilityIds),
    ...s.assessmentSpecs.flatMap((a) => a.capabilityIds),
    ...s.topics.flatMap((t) => [
      ...t.teachesCapabilityIds,
      ...t.requiresCapabilityIds,
      ...t.practicesCapabilityIds,
    ]),
    ...s.prerequisiteClaims.flatMap((c) => c.capabilityIds),
  ]);
}

/**
 * Last resort after targeted repairs. Defer whole promises whose teaching was never drafted.
 * Keep task and outcome prose intact and leave real lesson dependencies to the structural audit.
 */
function deferUncoveredOutcomes(s: Syllabus): Syllabus {
  const taught = assessable(s).at(-1);
  const neededByTopics = new Set([
    ...s.topics.flatMap((t) => [
      ...t.requiresCapabilityIds,
      ...t.practicesCapabilityIds,
    ]),
    ...s.prerequisiteClaims.flatMap((c) => c.capabilityIds),
  ]);
  const unsupported = new Set(
    s.capabilities
      .map((c) => c.id)
      .filter((id) => !taught?.has(id) && !neededByTopics.has(id)),
  );
  const deferred = s.courseOutcomes.filter((o) =>
    o.capabilityIds.some((id) => unsupported.has(id)),
  );
  const unsupportedTasks = s.assessmentSpecs.filter((a) =>
    a.capabilityIds.some((id) => unsupported.has(id)),
  );
  if (!deferred.length && !unsupportedTasks.length) return s;
  const courseOutcomes = s.courseOutcomes.filter((o) => !deferred.includes(o));
  const deferredIds = new Set(deferred.map((o) => o.id));
  const modules = s.modules.map((m) => ({
    ...m,
    outcomeIds: m.outcomeIds.filter((id) => !deferredIds.has(id)),
  }));
  const assessmentSpecs = s.assessmentSpecs
    .filter((a) => !unsupportedTasks.includes(a))
    .map((a) => ({
      ...a,
      outcomeIds: a.outcomeIds.filter((id) => !deferredIds.has(id)),
    }))
    .filter((a) => a.outcomeIds.length);
  const result = syllabusSchema.safeParse({
    ...s,
    courseOutcomes,
    modules,
    assessmentSpecs,
    deferredScope: unique([
      ...s.deferredScope,
      ...deferred.map((o) => o.performance),
      ...unsupportedTasks
        .filter((a) => a.outcomeIds.some((id) => !deferredIds.has(id)))
        .map((a) => a.task),
    ]),
  });
  return result.success ? placeAssessments(result.data) : s;
}

export function auditCurriculum(input: Syllabus) {
  const s = normalizeIntroductions(input);
  const issues: CurriculumIssue[] = [];
  // Learning-path quality issues drive repairs but never reject a syllabus on their own: a
  // missing activity label, a heavy topic or two topics with the same objectives still make a
  // buildable course. Everything else is blocking.
  const quality = new Set<CurriculumIssue>();
  const issue = (
    code: CurriculumIssue["code"],
    target: string,
    detail: string,
    severity: "blocking" | "quality" = "blocking",
  ) => {
    const found = { code, target, detail };
    issues.push(found);
    if (severity === "quality") quality.add(found);
  };
  const claims = supportedPrerequisiteClaims(s);
  const keys = s.topics.map((t) => t.key);
  for (const records of [
    keys,
    s.modules.map((m) => m.id),
    s.capabilities.map((c) => c.id),
    s.assessmentSpecs.map((a) => a.id),
    s.courseOutcomes.map((o) => o.id),
  ])
    if (new Set(records).size !== records.length)
      issue(
        "MISSING_CAPABILITY",
        "course",
        "Identifiers must be unique within a collection",
      );
  if (keys.length > s.maxTopics)
    issue(
      "SCOPE_EXCEEDED",
      "course",
      "Reduce or merge prerequisite-complete performances to fit the frozen cap",
    );
  const entry = new Set(s.entryCapabilityIds),
    caps = new Set(s.capabilities.map((c) => c.id));
  const outcomes = new Set(s.courseOutcomes.map((o) => o.id));
  const known = (c: string) => entry.has(c) || caps.has(c);
  for (const m of s.modules)
    if (m.outcomeIds.some((id) => !outcomes.has(id)))
      issue("ASSESSMENT_ALIGNMENT", m.id, "Unknown module outcome");
  const covered = assessable(s);
  const taught = covered.at(-1);
  const promised = new Set([
    ...s.courseOutcomes.flatMap((o) => o.capabilityIds),
    ...s.assessmentSpecs.flatMap((a) => a.capabilityIds),
  ]);
  for (const c of caps) {
    if (taught?.has(c)) continue;
    const consumer = s.topics.find(
      (t) =>
        t.requiresCapabilityIds.includes(c) ||
        t.practicesCapabilityIds.includes(c),
    );
    if (consumer || promised.has(c))
      issue(
        "MISSING_CAPABILITY",
        c,
        "No topic introduces " +
          c +
          (consumer
            ? " before it is needed by " + consumer.key
            : " for the promised outcome or assessment"),
      );
  }
  for (const a of s.assessmentSpecs) {
    if (
      !a.capabilityIds.every(known) ||
      !a.outcomeIds.every((o) => outcomes.has(o)) ||
      !s.topics.some(
        (t, i) =>
          t.assessmentIds.includes(a.id) &&
          a.capabilityIds.every((c) => covered[i]?.has(c)),
      )
    )
      issue(
        "ASSESSMENT_ALIGNMENT",
        a.id,
        "Task must run in a topic after every capability it names is taught",
      );
  }
  for (const o of s.courseOutcomes)
    if (
      !s.modules.some(
        (m) =>
          m.outcomeIds.includes(o.id) &&
          s.topics.some((t) => t.moduleId === m.id),
      ) ||
      !o.capabilityIds.every(
        (c) =>
          known(c) &&
          s.assessmentSpecs.some(
            (a) => a.outcomeIds.includes(o.id) && a.capabilityIds.includes(c),
          ),
      )
    )
      issue(
        "ASSESSMENT_ALIGNMENT",
        o.id,
        "Exit performance needs a module with lessons and an aligned assessment",
      );
  const publishedOrder = s.modules.flatMap((m) =>
    s.topics.filter((t) => t.moduleId === m.id).map((t) => t.key),
  );
  if (keys.some((k, i) => publishedOrder[i] !== k))
    issue(
      "EDGE_DIRECTION_CONFLICT",
      "course",
      "Topics must follow their materialized module order",
    );
  const activities = new Set(
    s.topics.flatMap((t) => t.activities.map((a) => a.role)),
  );
  const missing = [
    !activities.has("foundation") && !s.entryCapabilityIds.length
      ? "foundation"
      : undefined,
    !activities.has("practice") ? "practice" : undefined,
    !activities.has("integration") && s.capabilities.length > 2
      ? "integration"
      : undefined,
    !activities.has("transfer") ? "transfer" : undefined,
  ].filter((role) => role !== undefined);
  if (missing.length) {
    // Name the stage and the module to fix. Request 01a24d1e reported only "preserve the path"
    // against "course": no repair knew which stage was missing (integration), each one
    // redesigned the whole course, and the build was rejected after three rounds.
    const integrator =
      s.topics.find(
        (t) =>
          unique([
            ...t.requiresCapabilityIds,
            ...t.practicesCapabilityIds,
          ]).filter((c) => !t.teachesCapabilityIds.includes(c)).length >= 2,
      ) ??
      s.topics.find((t) => t.activities.some((a) => a.role === "transfer")) ??
      s.topics.at(-1);
    const combined = integrator
      ? unique([
          ...integrator.requiresCapabilityIds,
          ...integrator.practicesCapabilityIds.filter(
            (c) => !integrator.teachesCapabilityIds.includes(c),
          ),
          ...integrator.teachesCapabilityIds,
        ]).slice(0, 4)
      : [];
    issue(
      "ASSESSMENT_ALIGNMENT",
      integrator?.moduleId ?? "course",
      clipDetail(
        "The course has no activity with role " +
          missing.join(", ") +
          ". Add one in topic " +
          (integrator?.key ?? "the final topic") +
          (missing.includes("integration") && combined.length
            ? ": an integration activity that combines " +
              combined.join(", ") +
              " before its transfer task"
            : ""),
      ),
      "quality",
    );
  }
  const names = new Map<string, Topic>();
  for (const [index, t] of s.topics.entries()) {
    if (
      !s.modules.some((m) => m.id === t.moduleId) ||
      t.assessmentIds.some((a) => !s.assessmentSpecs.some((v) => v.id === a)) ||
      ![
        ...t.requiresCapabilityIds,
        ...t.teachesCapabilityIds,
        ...t.practicesCapabilityIds,
      ].every(known)
    )
      issue(
        "MISSING_CAPABILITY",
        t.key,
        "Resolve dangling module, assessment or capability IDs",
      );
    for (const c of unique([
      ...t.requiresCapabilityIds,
      ...t.practicesCapabilityIds.filter(
        (c) => !t.teachesCapabilityIds.includes(c),
      ),
    ])) {
      if (entry.has(c)) continue;
      const teachers = s.topics.filter(
        (u) => u !== t && u.teachesCapabilityIds.includes(c),
      );
      if (!teachers.length && caps.has(c) && !taught?.has(c)) continue;
      if (teachers.length !== 1) {
        issue(
          "MISSING_CAPABILITY",
          t.key,
          "Name one introducing topic for " + c,
        );
        continue;
      }
      const teacher = teachers[0];
      if (
        teacher &&
        !claims.some(
          (e) =>
            e.from === teacher.key &&
            e.to === t.key &&
            e.kind === "required" &&
            e.capabilityIds.includes(c),
        )
      )
        claims.push({
          from: teacher.key,
          to: t.key,
          kind: "required",
          capabilityIds: [c],
          rationale: "Introduces required capability " + c,
        });
    }
    if (t.interactingIdeaLoad > 5 && !t.requiresCapabilityIds.length)
      issue(
        "COGNITIVE_LOAD",
        t.key,
        "Scaffold interacting ideas before independent performance",
        "quality",
      );
    for (const k of t.revisits)
      if (!s.topics.slice(0, index).some((u) => u.key === k))
        issue(
          "EDGE_DIRECTION_CONFLICT",
          t.key,
          "A revisit must name an earlier performance",
        );
    const name = t.objectives
      .join(" ")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
    const other = names.get(name);
    if (
      other &&
      !(t.revisits.includes(other.key) && ranks[t.role] > ranks[other.role])
    )
      issue(
        "DUPLICATE_PERFORMANCE",
        t.key,
        "Duplicates " + other.key,
        "quality",
      );
    names.set(name, t);
    const refs = s.evidenceRefs.filter((e) =>
      t.evidenceRefs.includes(e.evidenceId),
    );
    if (
      refs.length !== unique(t.evidenceRefs).length ||
      (s.intent.requestedEdition &&
        (!refs.some((e) => e.edition === s.intent.requestedEdition) ||
          t.retrieval.targetVersion !== s.intent.requestedEdition))
    )
      issue(
        "UNSUPPORTED_VERSION",
        t.key,
        "Ground edition and terminology in an attributable passage",
      );
    if (
      t.retrieval.language !== s.intent.language ||
      !t.retrieval.queryIntents.some((q) => q.trim()) ||
      !t.retrieval.mustCover.length
    )
      issue(
        "NO_PLAUSIBLE_PRIMARY",
        t.key,
        "Supply a discriminating search intent in the requested language",
      );
  }
  const graph = compileGraph(
    keys,
    claims.filter((e) => e.kind === "required"),
  );
  for (const component of graph.cycles)
    issue(
      "EDGE_DIRECTION_CONFLICT",
      component[0] ?? "course",
      "Prerequisite cycle: " + component.join(", "),
    );
  for (const e of graph.reducedHardEdges)
    if (keys.indexOf(e.from) >= keys.indexOf(e.to))
      issue(
        "EDGE_DIRECTION_CONFLICT",
        e.to,
        "Prerequisite must be taught before this topic: " + e.from,
      );
  return {
    issues,
    /** Issues that reject the syllabus once its repairs are spent. */
    blocking: issues.filter((i) => !quality.has(i)),
    syllabus: {
      ...s,
      prerequisiteClaims: claims,
      reducedHardEdges: graph.reducedHardEdges,
    },
  };
}
export class CurriculumRejected extends Error {
  readonly issues: CurriculumIssue[];
  constructor(issues: CurriculumIssue[]) {
    super("SYLLABUS_" + (issues[0]?.code ?? "INVALID"));
    this.issues = issues;
  }
}
/** What a repair round acts on: the deterministic audit's issues and the reviewer's findings. */
export interface RepairInput {
  structural: CurriculumIssue[];
  findings: CurriculumIssue[];
}
/**
 * Approves a syllabus. Blocking structural issues (broken references, cycles, unassessed
 * outcomes, missing search intents, unsupported editions) get up to two targeted repairs.
 * Before rejecting a syllabus, try deferring unsupported exit scope and recheck the result.
 * Everything else is advisory: learning-path quality issues and the
 * module reviewer's findings get at most one repair, and whatever is left is logged through
 * `onFindings` and the syllabus is approved. Review findings that repeat a structural issue or
 * each other (same code and target) are dropped before anything acts on them.
 */
export async function approveCurriculum(
  initial: Syllabus,
  audit: (s: Syllabus) => Promise<CurriculumIssue[]>,
  repair: (
    s: Syllabus,
    issues: CurriculumIssue[],
    input: RepairInput,
  ) => Promise<Syllabus>,
  onFindings: (findings: CurriculumIssue[]) => Promise<void> | void = () =>
    undefined,
) {
  let draft = initial;
  for (let round = 0; ; round++) {
    const parsed = placeAssessments(syllabusSchema.parse(draft));
    const original = auditCurriculum(parsed);
    // Merging two nodes of a cycle would erase the conflicting claims before the review sees them.
    let checked =
      parsed.topics.length <= parsed.maxTopics ||
      original.issues.some((issue) => issue.code === "EDGE_DIRECTION_CONFLICT")
        ? original
        : auditCurriculum(fitScope(parsed));
    if (round === 2 && checked.blocking.length) {
      const reconciled = deferUncoveredOutcomes(checked.syllabus);
      if (reconciled !== checked.syllabus) {
        const rechecked = auditCurriculum(reconciled);
        if (!rechecked.blocking.length) checked = rechecked;
      }
    }
    const findings = dedupeIssues(
      await audit(checked.syllabus),
      checked.issues,
    );
    const issues = [...checked.issues, ...findings];
    const approved = () => {
      const s = checked.syllabus;
      const planned = plannedCapabilityIds(s);
      const capabilities = s.capabilities.filter((c) => planned.has(c.id));
      return fitStudyTime(
        syllabusSchema.parse({
          ...s,
          capabilities: capabilities.length ? capabilities : s.capabilities,
        }),
      );
    };
    if (!issues.length) return approved();
    const blocking = checked.blocking.length > 0;
    if (round === 2 || (!blocking && round >= 1)) {
      const open = issues.filter((i) => !checked.blocking.includes(i));
      // Blocking issues first, so the rejection code names one of them.
      if (blocking)
        throw new CurriculumRejected([...checked.blocking, ...open]);
      await onFindings(open);
      return approved();
    }
    draft = await repair(checked.syllabus, issues, {
      structural: checked.issues,
      findings,
    });
  }
}
