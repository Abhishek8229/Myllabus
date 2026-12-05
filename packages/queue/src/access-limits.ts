import { randomUUID, createHash } from "node:crypto";
import { getRedis } from "./index.ts";
import { accessConfig } from "@myllabus/config";
export class RateLimited extends Error {
  readonly retryAfter: number;
  constructor(seconds: number) {
    super("RATE_LIMITED");
    this.retryAfter = seconds;
  }
}
const script = `
local now=tonumber(redis.call('TIME')[1])
local retry=0
for i,k in ipairs(KEYS) do
 local window=tonumber(ARGV[2*i])
 redis.call('ZREMRANGEBYSCORE',k,'-inf',now-window)
 if not redis.call('ZSCORE',k,ARGV[1]) and redis.call('ZCARD',k)>=tonumber(ARGV[2*i+1]) then
  local oldest=redis.call('ZRANGE',k,0,0,'WITHSCORES')
  retry=math.max(retry,tonumber(oldest[2])+window-now)
 end
end
if retry>0 then return retry end
for i,k in ipairs(KEYS) do
 redis.call('ZADD',k,'NX',now,ARGV[1])
 redis.call('EXPIRE',k,tonumber(ARGV[2*i])+1)
end
if ARGV[2*#KEYS+2]=='gen' then redis.call('SET','gen:refund:'..ARGV[1],KEYS[1],'EX',86401) end
return 0`;
export async function admit(
  action: "gen" | "read" | "fork" | "tutor" | "artifact" | "edit" | "screen",
  actor: string | null,
  ip: string,
  member: string = randomUUID(),
) {
  const c = accessConfig();
  const limits = {
    gen: [
      c.LIMIT_COURSE_GENERATIONS_PER_DAY,
      c.LIMIT_GENERATIONS_PER_IP_PER_DAY,
    ],
    read: [c.LIMIT_READS_PER_DAY, c.LIMIT_READS_PER_IP_PER_DAY],
    fork: [c.LIMIT_FORKS_PER_DAY, c.LIMIT_FORKS_PER_IP_PER_DAY],
    tutor: [c.LIMIT_TUTOR_MESSAGES_PER_DAY, c.LIMIT_TUTOR_PER_IP_PER_DAY],
    artifact: [c.LIMIT_AI_ARTIFACTS_PER_DAY, c.LIMIT_ARTIFACTS_PER_IP_PER_DAY],
    edit: [c.LIMIT_EDITS_PER_DAY, c.LIMIT_EDITS_PER_IP_PER_DAY],
    screen: [c.LIMIT_INPUT_CHECKS_PER_DAY, c.LIMIT_INPUT_CHECKS_PER_IP_PER_DAY],
  } as const;
  const [userMax, ipMax] = limits[action];
  const ipKey = action + ":ip:" + createHash("sha256").update(ip).digest("hex");
  const keys = [ipKey],
    args: number[] = [86400, ipMax];
  if (actor) {
    keys.push(action + ":user:" + actor);
    args.push(86400, userMax);
  }
  if (
    action === "tutor" ||
    action === "screen" ||
    (!actor && action === "read")
  ) {
    keys.push(action + ":minute:" + (actor ?? ipKey));
    args.push(
      60,
      action === "screen"
        ? c.LIMIT_INPUT_CHECKS_PER_MINUTE
        : actor
          ? c.LIMIT_TUTOR_BURST_PER_MINUTE
          : c.LIMIT_ANON_REQUESTS_PER_MINUTE,
    );
  }
  const result = await getRedis().eval(
    script,
    keys.length,
    ...keys,
    member,
    ...args,
    action,
  );
  if (typeof result !== "number")
    throw new Error("Invalid rate limiter response");
  if (result > 0) throw new RateLimited(result);
  return ipKey;
}
