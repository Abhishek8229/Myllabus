// The progress screen and roadmap share this one-time handoff during client navigation.
let arrivingCourseId: string | undefined;

export function markRoadmapArrival(courseId: string) {
  arrivingCourseId = courseId;
}

export function consumeRoadmapArrival(courseId: string) {
  const arrived = arrivingCourseId === courseId;
  arrivingCourseId = undefined;
  return arrived;
}
