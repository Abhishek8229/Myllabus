import {
  deepDesignPrompt as deepDesignV4,
  timeBoxedDesignPrompt as timeBoxedDesignV3,
} from "./course-plan.backward.v7.ts";

const prerequisites =
  " List in prerequisites only the knowledge or skills a learner needs before the first lesson and that the course assumes rather than teaches. Use up to four distinct phrases of at most 48 characters in the brief's language. Use an empty list when no background is needed. Exclude optional preparation, tools or accounts, and the individual learner's stated prior knowledge.";

export const timeBoxedDesignPrompt = timeBoxedDesignV3 + prerequisites;
export const deepDesignPrompt = deepDesignV4 + prerequisites;
