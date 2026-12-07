// Which parts of a syllabus a repair round rewrites (ARCHITECTURE.md section 5.2). Repairs stay
// on the modules an issue points at. The course design is revised only for a structural issue
// that no module draft can fix, and even then only the modules the revision changed are
// redrafted. Earlier rounds redesigned the whole course and redrafted every module whenever an
// issue named an outcome, an assessment or "course", even for an advisory review finding.
import type { Blueprint, CurriculumIssue, Syllabus } from "@myllabus/ai";

/** The modules an issue target points at: a module, a topic, or what carries an ID. */
export function modulesOf(s: Syllabus, target: string): string[] {
  if (s.modules.some((m) => m.id === target)) return [target];
  const topic = s.topics.find((t) => t.key === target);
  if (topic) return [topic.moduleId];
  const byTopics = (match: (t: Syllabus["topics"][number]) => boolean) => [
    ...new Set(s.topics.filter(match).map((t) => t.moduleId)),
  ];
  const byOutcomes = (outcomes: readonly string[]) =>
    s.modules
      .filter((m) => m.outcomeIds.some((o) => outcomes.includes(o)))
      .map((m) => m.id);
  const assessment = s.assessmentSpecs.find((a) => a.id === target);
  if (assessment) {
    const carrying = byTopics((t) => t.assessmentIds.includes(target));
    return carrying.length ? carrying : byOutcomes(assessment.outcomeIds);
  }
  if (s.courseOutcomes.some((o) => o.id === target))
    return byOutcomes([target]);
  if (s.capabilities.some((c) => c.id === target)) {
    const using = byTopics((t) =>
      [
        ...t.teachesCapabilityIds,
        ...t.practicesCapabilityIds,
        ...t.requiresCapabilityIds,
      ].includes(target),
    );
    return using.length
      ? using
      : byOutcomes(
          s.courseOutcomes
            .filter((o) => o.capabilityIds.includes(target))
            .map((o) => o.id),
        );
  }
  return [];
}

/** Prerequisite conflicts may need a coordinated change in the introducing and dependent modules. */
function modulesForIssue(s: Syllabus, issue: CurriculumIssue) {
  const modules = new Set(modulesOf(s, issue.target));
  if (
    issue.code === "MISSING_CAPABILITY" ||
    issue.code === "EDGE_DIRECTION_CONFLICT"
  ) {
    const topic = s.topics.find((t) => t.key === issue.target);
    if (topic) {
      const capabilities = new Set([
        ...topic.requiresCapabilityIds,
        ...topic.practicesCapabilityIds.filter(
          (id) => !topic.teachesCapabilityIds.includes(id),
        ),
        ...s.prerequisiteClaims
          .filter(
            (claim) => claim.to === topic.key && claim.kind === "required",
          )
          .flatMap((claim) => claim.capabilityIds),
      ]);
      for (const introducer of s.topics)
        for (const id of introducer.teachesCapabilityIds)
          if (capabilities.delete(id)) modules.add(introducer.moduleId);
    }
  }
  return modules;
}

/** True when a structural issue concerns the design itself: its outcomes or assessment tasks. */
function designLevel(s: Syllabus, issue: CurriculumIssue) {
  return (
    s.courseOutcomes.some((o) => o.id === issue.target) ||
    s.assessmentSpecs.some((a) => a.id === issue.target) ||
    (issue.code === "MISSING_CAPABILITY" &&
      [...s.courseOutcomes, ...s.assessmentSpecs].some((item) =>
        item.capabilityIds.includes(issue.target),
      )) ||
    modulesOf(s, issue.target).length === 0
  );
}

/** Aim missing introductions at an outcome's module early enough to serve its first consumer. */
function introductionModule(s: Syllabus, capability: string) {
  const outcomes = new Set([
    ...s.courseOutcomes
      .filter((o) => o.capabilityIds.includes(capability))
      .map((o) => o.id),
    ...s.assessmentSpecs
      .filter((a) => a.capabilityIds.includes(capability))
      .flatMap((a) => a.outcomeIds),
  ]);
  const firstConsumer = s.topics.find(
    (t) =>
      t.requiresCapabilityIds.includes(capability) ||
      t.practicesCapabilityIds.includes(capability),
  );
  const consumerIndex = s.modules.findIndex(
    (m) => m.id === firstConsumer?.moduleId,
  );
  const owner = s.modules.find(
    (m, i) =>
      (consumerIndex < 0 || i <= consumerIndex) &&
      m.outcomeIds.some((id) => outcomes.has(id)),
  );
  return owner?.id ?? firstConsumer?.moduleId;
}

export interface RepairScope {
  /** Revise the course design (outcomes, assessments, capabilities, modules) first. */
  redesign: boolean;
  /** Structural issues the design revision receives. */
  designIssues: CurriculumIssue[];
  /** Modules to redraft before any design revision, each with its own issues first. */
  modules: Map<string, CurriculumIssue[]>;
}

/**
 * Plans one repair round. Structural issues and review findings both go to the modules they
 * point at. A structural issue on an outcome, an assessment task, one of their capabilities
 * or the whole course revises the design. A review finding that names no module is advisory.
 */
export function repairScope(
  s: Syllabus,
  structural: readonly CurriculumIssue[],
  findings: readonly CurriculumIssue[],
): RepairScope {
  const designIssues: CurriculumIssue[] = [];
  const modules = new Map<string, CurriculumIssue[]>();
  const add = (id: string, issue: CurriculumIssue) =>
    modules.set(id, [...(modules.get(id) ?? []), issue]);
  for (const issue of structural) {
    const owner =
      issue.code === "MISSING_CAPABILITY" &&
      s.capabilities.some((c) => c.id === issue.target) &&
      !s.topics.some((t) => t.teachesCapabilityIds.includes(issue.target))
        ? introductionModule(s, issue.target)
        : undefined;
    const assigned = owner
      ? {
          ...issue,
          detail:
            issue.detail +
            ". Introduce it in module " +
            owner +
            " if retained.",
        }
      : issue;
    if (designLevel(s, issue)) designIssues.push(assigned);
    for (const id of owner ? [owner] : modulesForIssue(s, issue))
      add(id, assigned);
  }
  for (const issue of findings)
    for (const id of modulesForIssue(s, issue)) add(id, issue);
  // Course-wide structural issues follow each module's own issues, for context.
  for (const [id, issues] of modules)
    modules.set(id, [
      ...issues,
      ...designIssues.filter((i) => !issues.includes(i)),
    ]);
  return { redesign: designIssues.length > 0, designIssues, modules };
}

/**
 * After a design revision, the modules to redraft: the targeted ones, new or changed modules,
 * and modules whose topics name a capability or assessment the revision no longer has.
 */
export function modulesToRedraft(
  s: Syllabus,
  revised: Pick<Blueprint, "modules" | "capabilities" | "assessmentSpecs">,
  targeted: ReadonlySet<string>,
) {
  const capabilities = new Set([
    ...s.entryCapabilityIds,
    ...revised.capabilities.map((c) => c.id),
  ]);
  const assessments = new Set(revised.assessmentSpecs.map((a) => a.id));
  return revised.modules
    .filter((m) => {
      if (targeted.has(m.id)) return true;
      const before = s.modules.find((p) => p.id === m.id);
      if (!before || JSON.stringify(before) !== JSON.stringify(m)) return true;
      const topics = s.topics.filter((t) => t.moduleId === m.id);
      return (
        !topics.length ||
        topics.some(
          (t) =>
            [
              ...t.teachesCapabilityIds,
              ...t.practicesCapabilityIds,
              ...t.requiresCapabilityIds,
            ].some((c) => !capabilities.has(c)) ||
            t.assessmentIds.some((a) => !assessments.has(a)),
        )
      );
    })
    .map((m) => m.id);
}

/** One copy per code and target, first occurrence kept, skipping anything in `known`. */
export function dedupeIssues(
  issues: readonly CurriculumIssue[],
  known: readonly CurriculumIssue[] = [],
) {
  const seen = new Set(known.map((i) => i.code + " " + i.target));
  return issues.filter((i) => {
    const key = i.code + " " + i.target;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
