import assert from "node:assert/strict";
import { test } from "node:test";
import { type AgentData, agentKey, agoText, type CardPlace } from "../client/board-model.ts";
import { buildTree, moveInOrder, type WorkspaceInfo, workspaceIndicator } from "../client/tree-model.ts";

const T0 = "2026-12-10T08:00:00.000Z";
const NO_FILTER = { text: "", hostId: null, project: null };

function agent(id: string, patch: Partial<AgentData> = {}): AgentData {
  return {
    id, hostId: "h1", title: id, status: "idle", provider: "codex", model: "m", modeId: null, thinkingOptionId: null,
    workspaceId: "w1", createdAt: T0, updatedAt: T0, lastUserMessageAt: T0, archivedAt: null, requiresAttention: false, attentionReason: null,
    attentionTimestamp: null, lastError: null, pendingPermissions: [], metadata: {}, usage: null, subagents: [], background: 0, parentKey: null, ...patch,
  };
}
function ws(id: string, patch: Partial<WorkspaceInfo> = {}): WorkspaceInfo {
  return { hostId: "h1", id, project: "yanling", name: id, indicator: "done", pinned: false, lastAt: T0, ...patch };
}
function placesOf(...items: WorkspaceInfo[]): Map<string, CardPlace> {
  return new Map(items.map((item) => [agentKey(item.hostId, item.id), { project: item.project, workspace: item.name, host: item.hostId === "h1" ? "dev1" : "mac2" }]));
}

test("工作区优先显示报错和运行状态，无会话时用 Paseo 的状态", () => {
  const info = ws("w1", { indicator: "running" });
  const state = (...agents: AgentData[]) => workspaceIndicator(buildTree([info], agents, placesOf(info), NO_FILTER)[0]!.workspaces[0]!);
  const running = agent("r", { status: "running" });
  const review = agent("v", { requiresAttention: true, attentionReason: "finished" });
  assert.equal(state(), "running");
  assert.equal(state(review, running), "running");
  assert.equal(state(running, agent("e", { status: "error" })), "failed");
  assert.equal(state(review), "attention");
  assert.equal(state(agent("d")), "done");
});

test("buildTree 按项目分组，工作区按最近动过排，置顶的在最前，子会话不单列", () => {
  const items = [
    ws("w1", { lastAt: "2026-12-10T08:00:00Z" }),
    ws("w2", { lastAt: "2026-12-10T09:00:00Z" }),
    ws("w3", { pinned: true, lastAt: "2026-12-01T00:00:00Z" }),
    ws("p1", { project: "paseo", hostId: "h2", lastAt: "2026-12-10T10:00:00Z" }),
  ];
  const agents = [
    agent("a", { updatedAt: "2026-12-10T07:00:00Z" }),
    agent("b", { updatedAt: "2026-12-10T08:30:00Z", status: "running" }),
    agent("child", { parentKey: agentKey("h1", "b") }),
  ];
  const tree = buildTree(items, agents, placesOf(...items), NO_FILTER);
  assert.deepEqual(tree.map((project) => project.name), ["paseo", "yanling"]);
  const yanling = tree[1]!;
  assert.deepEqual(yanling.workspaces.map((item) => item.info.id), ["w3", "w2", "w1"]);
  const w1 = yanling.workspaces[2]!;
  assert.deepEqual(w1.agents.map((item) => item.id), ["b", "a"]);
  assert.equal(w1.busy, true);
  assert.equal(w1.unseen, 0);
  const done = buildTree(items, [agent("c", { requiresAttention: true, attentionReason: "finished" })], placesOf(...items), NO_FILTER);
  const doneW1 = done[1]!.workspaces.find((item) => item.info.id === "w1")!;
  assert.deepEqual([doneW1.busy, doneW1.unseen], [false, 1]);
  assert.equal(tree[0]!.workspaces[0]!.host, "mac2");
});

test("buildTree 只要看板认的工作区，筛选机器、项目、关键字", () => {
  const items = [ws("w1", { name: "feat-login" }), ws("w2"), ws("gone"), ws("p1", { project: "paseo", hostId: "h2" })];
  const places = placesOf(items[0]!, items[1]!, items[3]!);
  const agents = [agent("修登录"), agent("写文档", { workspaceId: "w2" })];
  assert.equal(buildTree(items, agents, places, NO_FILTER).flatMap((project) => project.workspaces).length, 3);
  assert.deepEqual(buildTree(items, agents, places, { ...NO_FILTER, hostId: "h2" }).map((project) => project.name), ["paseo"]);
  assert.deepEqual(buildTree(items, agents, places, { ...NO_FILTER, project: "yanling" }).map((project) => project.name), ["yanling"]);
  // 对上工作区名：整个工作区留下；对上会话标题：只留那个会话。
  const byName = buildTree(items, agents, places, { ...NO_FILTER, text: "feat" });
  assert.deepEqual(byName.flatMap((project) => project.workspaces.map((item) => item.info.id)), ["w1"]);
  const byTitle = buildTree(items, [...agents, agent("别的", { workspaceId: "w2" })], places, { ...NO_FILTER, text: "文档" });
  assert.deepEqual(byTitle.flatMap((project) => project.workspaces.flatMap((item) => item.agents.map((one) => one.id))), ["写文档"]);
});

test("项目按拖出来的顺序排，没排过的新项目在最上面", () => {
  const items = [ws("a", { project: "A" }), ws("b", { project: "B", lastAt: "2026-12-10T09:00:00Z" }), ws("c", { project: "C" }), ws("n", { project: "New" })];
  const names = (projects: string[]) => buildTree(items, [], placesOf(...items), NO_FILTER, { projects, workspaces: [] }).map((project) => project.name);
  assert.deepEqual(names([]), ["B", "A", "C", "New"]);
  assert.deepEqual(names(["C", "A", "B"]), ["New", "C", "A", "B"]);
});

test("工作区按拖出来的顺序排，没排过的在最上面；项目上数出没看的", () => {
  const items = [ws("w1"), ws("w2"), ws("w3"), ws("w4", { lastAt: "2026-12-10T09:00:00Z" })];
  const order = { projects: [], workspaces: [agentKey("h1", "w3"), agentKey("h1", "w1"), agentKey("h1", "w2")] };
  const agents = [agent("x", { workspaceId: "w1", requiresAttention: true, attentionReason: "finished" }), agent("y", { workspaceId: "w2", requiresAttention: true, attentionReason: "finished" })];
  const [project] = buildTree(items, agents, placesOf(...items), NO_FILTER, order);
  assert.deepEqual(project!.workspaces.map((item) => item.info.id), ["w4", "w3", "w1", "w2"]);
  assert.equal(project!.unseen, 2);
});

test("moveInOrder 往下、往上拖，没显示的项目留着", () => {
  assert.deepEqual(moveInOrder(["A", "B", "C"], [], "A", 3), ["B", "C", "A"]);
  assert.deepEqual(moveInOrder(["A", "B", "C"], [], "A", 2), ["B", "A", "C"]);
  assert.deepEqual(moveInOrder(["A", "B", "C"], [], "C", 0), ["C", "A", "B"]);
  assert.deepEqual(moveInOrder(["A", "B", "C"], [], "B", 1), ["A", "B", "C"]);
  assert.deepEqual(moveInOrder(["A", "C"], ["A", "X", "C"], "C", 0), ["C", "A", "X"]);
});

test("agoText", () => {
  const now = Date.parse("2026-12-10T10:00:00Z");
  assert.equal(agoText("2026-12-10T09:59:30Z", now), "刚刚");
  assert.equal(agoText("2026-12-10T09:55:00Z", now), "5 分钟前");
  assert.equal(agoText("2026-12-10T07:30:00Z", now), "2 小时前");
  assert.equal(agoText("2026-12-07T10:00:00Z", now), "3 天前");
});
