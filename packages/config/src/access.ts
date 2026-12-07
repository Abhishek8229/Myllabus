import { z } from "zod";

export const defaultDailyCourseGenerations = 2;

const limit = (value: number) =>
  z.coerce.number().int().positive().max(1000000).default(value);
const schema = z.object({
  LIMIT_AI_ARTIFACTS_PER_DAY: limit(40),
  CLIENT_IP_HEADER: z
    .string()
    .regex(/^[a-zA-Z0-9-]+$/)
    .default("x-forwarded-for"),
  TRUSTED_PROXY_COUNT: limit(1),
  LIMIT_ANON_REQUESTS_PER_MINUTE: limit(60),
  LIMIT_COURSE_GENERATIONS_PER_DAY: limit(defaultDailyCourseGenerations),
  LIMIT_GENERATIONS_PER_IP_PER_DAY: limit(30),
  LIMIT_TUTOR_MESSAGES_PER_DAY: limit(30),
  LIMIT_TUTOR_BURST_PER_MINUTE: limit(5),
  LIMIT_TUTOR_PER_IP_PER_DAY: limit(300),
  LIMIT_EDITS_PER_DAY: limit(300),
  LIMIT_EDITS_PER_IP_PER_DAY: limit(1500),
  LIMIT_ARTIFACTS_PER_IP_PER_DAY: limit(200),
  LIMIT_FORKS_PER_DAY: limit(20),
  LIMIT_FORKS_PER_IP_PER_DAY: limit(100),
  LIMIT_READS_PER_DAY: limit(3000),
  LIMIT_READS_PER_IP_PER_DAY: limit(10000),
  // Input guard: step-2 classifier calls (cache misses never exceed these), abuse cooldowns and
  // quiz attempts.
  LIMIT_INPUT_CHECKS_PER_DAY: limit(200),
  LIMIT_INPUT_CHECKS_PER_IP_PER_DAY: limit(1000),
  LIMIT_INPUT_CHECKS_PER_MINUTE: limit(20),
  ABUSE_FLAGS_BEFORE_COOLDOWN: limit(5),
  ABUSE_COOLDOWN_SECONDS: limit(86400),
  LIMIT_QUIZ_ATTEMPTS_PER_LESSON_PER_HOUR: limit(10),
});
export const accessConfig = () => schema.parse(process.env);
