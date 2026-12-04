import { prompt as previous } from "./source-rank.v3.ts";
export const prompt =
  previous +
  " When a retrieval brief is supplied, check the verified excerpt for its mustCover performance, language, edition and desired evidence. Reject a version conflict, or a resource that covers only excluded neighboring topics.";
