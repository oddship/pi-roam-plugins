import assert from "node:assert/strict";
import { test } from "node:test";
import { BACKGROUND_CONTEXT, type CallerKey, constant, type SessionId } from "@earendil-works/pi-roam/v1";
import { OwnerAccess, type ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { authorized } from "../server.ts";

test("lost ownership or Send blocks scheduled work", async () => {
  for (const [owner, send] of [
    [false, true],
    [true, false],
    [true, true],
  ]) {
    const root = {
      ...BACKGROUND_CONTEXT,
      get: async (type: unknown) =>
        type === OwnerAccess
          ? { owner: constant(owner) }
          : { answer: constant({ ticks: send ? ["send"] : [] }) },
    };
    const runtime = {
      host: { root: async (fn: (ctx: unknown) => Promise<void>) => fn(root) },
    } as unknown as ServerRuntime;
    let ran = false;
    const result = authorized(
      runtime,
      "example" as CallerKey,
      "example" as SessionId,
      BACKGROUND_CONTEXT,
      async () => {
        ran = true;
      },
    );
    if (owner && send) await result;
    else await assert.rejects(result);
    assert.equal(ran, owner && send);
  }
});
