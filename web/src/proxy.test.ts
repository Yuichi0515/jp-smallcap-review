import { readFileSync } from "node:fs";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

type Cookie = { name: string; value: string; options: Record<string, unknown> };
const state = vi.hoisted(() => ({
  claims: { data: null, error: null } as { data: unknown; error: unknown },
  newCookies: [] as { name: string; value: string; options: Record<string, unknown> }[],
  getUser: vi.fn(),
  getSession: vi.fn(),
}));

vi.mock("@supabase/ssr", () => ({
  createServerClient: (
    _url: string,
    _key: string,
    opts: { cookies: { setAll: (c: Cookie[]) => void } },
  ) => ({
    auth: {
      getClaims: async () => {
        if (state.newCookies.length > 0) opts.cookies.setAll(state.newCookies);
        return state.claims;
      },
      getUser: state.getUser,
      getSession: state.getSession,
    },
  }),
}));

vi.mock("@/lib/supabase/env", () => ({
  readSupabasePublicEnv: () => ({ url: "http://localhost", key: "sb_publishable_x" }),
}));

import { proxy } from "./proxy";

beforeEach(() => {
  state.claims = { data: null, error: null };
  state.newCookies = [];
  state.getUser.mockClear();
  state.getSession.mockClear();
});

const loggedInClaims = { data: { claims: { sub: "u1" } }, error: null };

describe("vercel.json", () => {
  it("regions が東京（hnd1）だけである", () => {
    const json = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8"));
    expect(json.regions).toEqual(["hnd1"]);
    expect(json.$schema).toBe("https://openapi.vercel.sh/vercel.json");
  });
});

describe("proxy", () => {
  it("未ログイン（data が null）で /candidates を開くと /login?next=%2Fcandidates に送られる", async () => {
    const res = await proxy(new NextRequest("http://localhost/candidates"));
    expect(res.status).toBe(307);
    expect(new URL(res.headers.get("location")!).pathname + new URL(res.headers.get("location")!).search).toBe(
      "/login?next=%2Fcandidates",
    );
  });

  it("error があるときも未ログインとして扱う", async () => {
    state.claims = { data: { claims: { sub: "u1" } }, error: new Error("bad jwt") };
    const res = await proxy(new NextRequest("http://localhost/candidates"));
    expect(res.status).toBe(307);
  });

  it("ログイン済みなら送られない", async () => {
    state.claims = loggedInClaims;
    const res = await proxy(new NextRequest("http://localhost/candidates"));
    expect(res.status).toBe(200);
    expect(res.headers.get("location")).toBeNull();
  });

  it("判定に getUser と getSession を使わない", async () => {
    state.claims = loggedInClaims;
    await proxy(new NextRequest("http://localhost/candidates"));
    expect(state.getUser).not.toHaveBeenCalled();
    expect(state.getSession).not.toHaveBeenCalled();
  });

  it("セッションが更新されたとき、新しい cookie が応答に付く", async () => {
    state.claims = loggedInClaims;
    state.newCookies = [{ name: "sb-token", value: "new", options: { path: "/" } }];
    const res = await proxy(new NextRequest("http://localhost/candidates"));
    expect(res.cookies.get("sb-token")?.value).toBe("new");
  });

  it("転送するときも新しい cookie が付く", async () => {
    state.newCookies = [{ name: "sb-token", value: "new", options: { path: "/" } }];
    const res = await proxy(new NextRequest("http://localhost/candidates"));
    expect(res.status).toBe(307);
    expect(res.cookies.get("sb-token")?.value).toBe("new");
  });
});
