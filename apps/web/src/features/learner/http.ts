import { clientIp } from "@myllabus/core";
import type { AccessResult } from "@myllabus/core";
import {
  accessResponse,
  failure,
  requireActor,
  sessionActor,
} from "../auth/http.ts";

export function serve<T>(
  request: Request,
  mode: "member",
  operation: (actor: string, ip: string) => Promise<AccessResult<T>>,
): Promise<Response>;
export function serve<T>(
  request: Request,
  mode: "public",
  operation: (actor: string | null, ip: string) => Promise<AccessResult<T>>,
): Promise<Response>;
export async function serve<T>(
  request: Request,
  mode: "public" | "member",
  operation:
    | ((actor: string | null, ip: string) => Promise<AccessResult<T>>)
    | ((actor: string, ip: string) => Promise<AccessResult<T>>),
) {
  try {
    const ip = clientIp(request.headers);
    if (mode === "member")
      return accessResponse(await operation(await requireActor(request), ip));
    const read = operation as (
      actor: string | null,
      ip: string,
    ) => Promise<AccessResult<T>>;
    return accessResponse(await read(await sessionActor(request), ip));
  } catch (error) {
    return failure(error);
  }
}
