import assert from "node:assert/strict";
import { test } from "node:test";
import { agentUnreadKind } from "../client/rules.ts";

const base = {
  background: false,
  parentAgentId: null,
  parentAgent: null,
  requiresAttention: true,
  attentionReason: "finished" as const,
};

test("工作区行的未看数：完成和出错算，看过的、子会话、后台、在跑的不算", () => {
  assert.equal(agentUnreadKind(base), "finished");
  assert.equal(agentUnreadKind({ ...base, attentionReason: "error" }), "error");
  assert.equal(agentUnreadKind({ ...base, requiresAttention: false }), null);
  assert.equal(agentUnreadKind({ ...base, parentAgentId: "p1" }), null);
  assert.equal(agentUnreadKind({ ...base, background: true }), null);
  assert.equal(agentUnreadKind({ ...base, status: "running" }), null);
});
