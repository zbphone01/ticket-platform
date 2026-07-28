import type { User } from "@db/schema";
import { getUserFromToken } from "./lib/auth";

export interface TrpcContext {
  req: Request;
  resHeaders: Headers;
  user?: User;
}

export async function createContext(opts: { req: Request; resHeaders: Headers }): Promise<TrpcContext> {
  const cookie = opts.req.headers.get("cookie") || "";
  const tokenMatch = cookie.match(/session_token=([^;]+)/);
  const token = tokenMatch ? decodeURIComponent(tokenMatch[1]) : undefined;
  const user = token ? await getUserFromToken(token) : null;

  return {
    req: opts.req,
    resHeaders: opts.resHeaders,
    user: user?.isActive ? user : undefined,
  };
}
