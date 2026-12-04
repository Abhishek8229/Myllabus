import type { Syllabus, Topic, CurriculumIssue } from "@myllabus/ai";
import { syllabusSchema } from "@myllabus/ai";
import { compileGraph } from "../skill-tree/plan.ts";
import { fitStudyTime } from "./session.ts";
const unique = <T>(items: T[]) => [...new Set(items)];
const ranks = { foundation: 0, practice: 1, integration: 2, transfer: 3 };
const union = (a: string[], b: string[]) => unique([...a, ...b]);

/** Fit the closure of the exit tasks first. Drop optional leaf topics, then co-teach adjacent steps. */
export function fitScope(input: Syllabus): Syllabus {
  const s = structuredClone(input);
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

export function auditCurriculum(s: Syllabus) {
  const issues: CurriculumIssue[] = [];
  const issue = (
    code: CurriculumIssue["code"],
    target: string,
    detail: string,
  ) => {
    issues.push({ code, target, detail });
  };
  const claims = [...s.prerequisiteClaims];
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
  for (const a of s.assessmentSpecs) {
    if (
      !a.capabilityIds.every(known) ||
      !a.outcomeIds.every((o) => outcomes.has(o)) ||
      !s.topics.some(
        (t) =>
          t.assessmentIds.includes(a.id) &&
          a.capabilityIds.every((c) =>
            [
              ...t.practicesCapabilityIds,
              ...t.requiresCapabilityIds,
              ...t.teachesCapabilityIds,
            ].includes(c),
          ),
      )
    )
      issue(
        "ASSESSMENT_ALIGNMENT",
        a.id,
        "Task must assess its named capabilities in a topic",
      );
  }
  for (const o of s.courseOutcomes)
    if (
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
        "Exit performance needs an aligned assessment",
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
  if (
    !activities.has("transfer") ||
    !activities.has("practice") ||
    (!activities.has("foundation") && !s.entryCapabilityIds.length) ||
    (!activities.has("integration") && s.capabilities.length > 2)
  )
    issue(
      "ASSESSMENT_ALIGNMENT",
      "course",
      "Preserve the worked foundation, guided practice, integration and assessed transfer path within the available topics",
    );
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
      issue("DUPLICATE_PERFORMANCE", t.key, "Duplicates " + other.key);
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
  for (const e of claims) {
    const a = s.topics.find((t) => t.key === e.from),
      b = s.topics.find((t) => t.key === e.to);
    if (
      !a ||
      !b ||
      e.from === e.to ||
      (e.kind === "required" &&
        classifyPrerequisite(a, b, e.capabilityIds) !== "required")
    )
      issue(
        "EDGE_DIRECTION_CONFLICT",
        e.to,
        "Insufficient evidence for " + e.from + " -> " + e.to,
      );
  }
  const graph = compileGraph(
    keys,
    claims.filter(
      (e) =>
        e.kind === "required" && keys.includes(e.from) && keys.includes(e.to),
    ),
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
export async function approveCurriculum(
  initial: Syllabus,
  audit: (s: Syllabus) => Promise<CurriculumIssue[]>,
  repair: (s: Syllabus, issues: CurriculumIssue[]) => Promise<Syllabus>,
) {
  let draft = initial;
  for (let round = 0; ; round++) {
    const parsed = syllabusSchema.parse(draft);
    const original = auditCurriculum(parsed);
    // Merging two nodes of a cycle would erase the conflicting claims before the critic sees them.
    const checked =
      parsed.topics.length <= parsed.maxTopics ||
      original.issues.some((issue) => issue.code === "EDGE_DIRECTION_CONFLICT")
        ? original
        : auditCurriculum(fitScope(parsed));
    const issues = [...checked.issues, ...(await audit(checked.syllabus))];
    if (!issues.length)
      return fitStudyTime(syllabusSchema.parse(checked.syllabus));
    if (round === 2) throw new CurriculumRejected(issues);
    draft = await repair(checked.syllabus, issues);
  }
}
