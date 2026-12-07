import { reconcileModule } from "./course-plan.backward-repair.v1.ts";

export const reinforceEarlierCapabilities =
  reconcileModule +
  " Use the first topic in course order that teaches each capability as its introduction. Preserve that topic's key when repairing its module. Later topics put the capability in practicesCapabilityIds and point prerequisite claims for it to the introducing topic.";
