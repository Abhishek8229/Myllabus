import { prismaAdapter } from "@better-auth/prisma-adapter";
import { getGoogleAuthConfig, accessConfig } from "@myllabus/config";
import { getDatabase } from "@myllabus/db";
import { getRedis, incrementWithExpiry } from "@myllabus/queue";
import { betterAuth } from "better-auth/minimal";

function createAuth(
  config: NonNullable<ReturnType<typeof getGoogleAuthConfig>>,
) {
  return betterAuth({
    secret: config.secret,
    baseURL: config.baseURL,
    database: prismaAdapter(getDatabase(), { provider: "postgresql" }),
    emailAndPassword: { enabled: false },
    socialProviders: {
      google: { clientId: config.clientId, clientSecret: config.clientSecret },
    },
    account: {
      accountLinking: { enabled: false },
      encryptOAuthTokens: true,
    },
    disabledPaths: ["/get-access-token", "/refresh-token"],
    advanced: {
      ipAddress: { ipAddressHeaders: [accessConfig().CLIENT_IP_HEADER] },
      useSecureCookies: new URL(config.baseURL).protocol === "https:",
      defaultCookieAttributes: { httpOnly: true, sameSite: "lax" },
    },
    user: {
      additionalFields: {
        username: { type: "string", required: false, input: false },
        role: {
          type: "string",
          required: false,
          defaultValue: "USER",
          input: false,
        },
        timezone: {
          type: "string",
          required: false,
          defaultValue: "UTC",
          input: false,
        },
      },
    },
    rateLimit: { enabled: true, storage: "secondary-storage" },
    session: { storeSessionInDatabase: true, cookieCache: { enabled: false } },
    secondaryStorage: {
      async get(key) {
        return getRedis().get(`auth:${key}`);
      },
      async getAndDelete(key) {
        return getRedis().getdel(`auth:${key}`);
      },
      async increment(key, ttl) {
        return incrementWithExpiry(`auth:${key}`, ttl);
      },
      async set(key, value, ttl) {
        if (ttl === undefined) {
          await getRedis().set(`auth:${key}`, value);
        } else {
          await getRedis().set(`auth:${key}`, value, "EX", ttl);
        }
      },
      async delete(key) {
        await getRedis().del(`auth:${key}`);
      },
    },
  });
}

let auth: ReturnType<typeof createAuth> | undefined;

export function getAuth() {
  const config = getGoogleAuthConfig();
  if (config) {
    auth ??= createAuth(config);
  }
  return auth;
}
