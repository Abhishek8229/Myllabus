// The progress screen and roadmap share this one-time handoff during client navigation.
let arrival: { courseId: string; postBuild: boolean } | undefined;

export function markRoadmapArrival(courseId: string, postBuild: boolean) {
  arrival = { courseId, postBuild };
}

export function consumeRoadmapArrival(courseId: string) {
  const arrived = arrival?.courseId === courseId ? arrival : undefined;
  arrival = undefined;
  return arrived;
}
