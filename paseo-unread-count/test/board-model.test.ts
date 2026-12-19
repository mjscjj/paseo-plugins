import assert from "node:assert/strict";
import { test } from "node:test";
import {
  agentIndicator,
  modelText,
  type AgentData,
  backgroundLines,
  buildCards,
  contextPercent,
  dragColumns,
  groupCards,
  groupDays,
  isRecent,
  matches,
  sidebarLabel,
  subagentsText,
  subAgentCalls,
  isLongRunning,
  tagColors,
  timeText,
  toBoard,
} from "../client/board-model.ts";
import type { TimelineItem } from "../client/paseo-types.ts";
import { projectRows, sumCounts, workspaceCounts } from "../client/session-counts.ts";
import { islandReport, unavailableHosts } from "../client/island-model.ts";
import { CONTEXT_KEY, REVIEW_KEY } from "../shared/marks.ts";

const T0 = "2026-12-10T08:00:00.000Z";
const T1 = "2026-12-10T09:00:00.000Z";
const NOW = Date.parse("2026-12-10T10:00:00.000Z");
const shell = { id: "r1", provider: "claude", name: "Bash", kind: "tool", detail: { type: "shell", command: "npm test\nls" } } as const;

function agent(id: string, patch: Partial<AgentData> = {}): AgentData {
  return {
    id, hostId: "h1", title: id, status: "idle", provider: "claude", model: "m", modeId: null, thinkingOptionId: null,
    workspaceId: "w", createdAt: T0, updatedAt: T0, lastUserMessageAt: T0, archivedAt: null, requiresAttention: false, attentionReason: null,
    attentionTimestamp: null, lastError: null, pendingPermissions: [], metadata: {}, usage: null, subagents: [], background: 0, parentKey: null, ...patch,
  };
}
const unseen = { requiresAttention: true, attentionReason: "finished" } as const;
const failed = { status: "error", requiresAttention: true, attentionReason: "error" } as const;
const waiting = (at: string, turn = T0) => ({ "auto-retry.waiting": { at, attempt: 1, max: 3, turn } });
const cardOf = (...agents: AgentData[]) => buildCards(agents, NOW)[0]!;
const columnOf = (...agents: AgentData[]) => cardOf(...agents)?.column;

test("目录和聊天只在执行时转动，审批和报错优先，跑完区分待验收和已完成", () => {
  const state = (patch: Partial<AgentData>) => agentIndicator(agent("a", patch));
  assert.equal(state({ status: "initializing" }), "running");
  assert.equal(state({ ...unseen, status: "running" }), "running");
  assert.equal(state({ subagents: ["测试"] }), "running");
  assert.equal(state({ status: "running", pendingPermissions: [shell] }), "needs_input");
  assert.equal(state({ ...failed, subagents: ["测试"] }), "failed");
  assert.equal(state(unseen), "attention");
  assert.equal(state({ metadata: { [REVIEW_KEY]: { turn: T0 } } }), "attention");
  assert.equal(state({}), "done");
});

test("目录和侧栏的统计按主机会话分开，搜索、折叠和子会话显示方式不重复计数", () => {
  const agents = [
    agent("a"), agent("b", { status: "initializing" }), agent("c", { status: "closed" }),
    agent("d", { subagents: ["还在工作"] }),
    agent("parent"), agent("child", { parentKey: "h1/parent", status: "running" }),
    agent("other", { hostId: "h2", ...unseen }),
    agent("empty", { title: null, lastUserMessageAt: null }),
    agent("unseen", unseen), agent("manual", { metadata: { [REVIEW_KEY]: { turn: T0 } } }),
    agent("archived", { archivedAt: T1 }), agent("error", { status: "error" }),
    agent("ask", { status: "running", pendingPermissions: [shell] }),
  ];
  for (const showChildren of [true, false]) {
    const cards = buildCards(agents, NOW, showChildren);
    const totals = workspaceCounts(cards);
    assert.deepEqual(totals.get("h1/w"), { running: 3, unseen: 1 });
    assert.deepEqual(totals.get("h2/w"), { running: 0, unseen: 1 });
    assert.deepEqual(sumCounts(totals.values()), { running: 3, unseen: 2 });
    assert.deepEqual(sumCounts(workspaceCounts(cards, new Set(["h1/a", "h1/b"])).values()), { running: 1, unseen: 0 });
  }
});

test("会话跑完才进入待看，打开后从统计消失，报错和重跑不重复算", () => {
  const count = (patch: Partial<AgentData>) => workspaceCounts([cardOf(agent("a", patch))]).get("h1/w");
  assert.deepEqual(count({ ...unseen, status: "running" }), { running: 1, unseen: 0 });
  assert.deepEqual(count({ ...unseen, status: "closed" }), { running: 0, unseen: 1 });
  assert.equal(count({ ...unseen, requiresAttention: false }), undefined);
  assert.equal(count(failed), undefined);
  assert.equal(count({ ...unseen, archivedAt: T1 }), undefined);
  assert.equal(count({ ...unseen, pendingPermissions: [shell] }), undefined);
});

test("原侧栏跨主机的同一项目合计，同一机器重复的项目键各自展示", () => {
  const project = { projectId: "p", projectKey: "repo" };
  assert.deepEqual(projectRows("h1", [project]), [['["h1","p"]', "repo"]]);
  assert.deepEqual(projectRows("h2", [project]), [['["h2","p"]', "repo"]]);
  const duplicates = projectRows("h1", [project, { ...project, projectId: "other" }, { projectId: "local" }]);
  for (const [id, row] of duplicates) assert.equal(row, id);
});

test("单个会话进哪一列", () => {
  assert.equal(columnOf(agent("a", unseen)), "review");
  assert.equal(columnOf(agent("a", { ...unseen, status: "closed" })), "review");
  assert.equal(columnOf(agent("a")), "done");
  // 会话自己开新一轮时，Paseo 会留着旧的未看标记
  assert.equal(columnOf(agent("a", { ...unseen, status: "running" })), "running");
  assert.equal(columnOf(agent("a", { title: null, lastUserMessageAt: null })), undefined);
});

test("等批准：在正在执行里，写清要批准什么", () => {
  const card = cardOf(agent("a", { status: "running", pendingPermissions: [shell] }));
  assert.equal(card.column, "running");
  assert.deepEqual(card.alert, { kind: "ask", text: "npm test", agentKey: "h1/a" });
  const question = { id: "q", provider: "claude", name: "AskUserQuestion", kind: "question", title: "Question", input: { questions: [{ question: "用哪个方案？" }] } } as const;
  assert.equal(cardOf(agent("a", { pendingPermissions: [question] })).alert?.text, "用哪个方案？");
});

test("出错：在等我验收里，写原因；看过就不再提醒", () => {
  const card = cardOf(agent("a", { ...failed, lastError: "401 没登录\n详情" }));
  assert.equal(card.column, "review");
  assert.equal(card.alert?.text, "401 没登录");
  const seen = cardOf(agent("a", { status: "error" }));
  assert.deepEqual([seen.column, seen.alert], ["done", null]);
});

test("等待重试：不当成出错；过点、又发过话、已经在跑都不算", () => {
  const soon = "2026-12-10T10:01:00.000Z";
  const card = cardOf(agent("a", { ...failed, metadata: waiting(soon) }));
  assert.equal(card.column, "running");
  assert.deepEqual([card.alert?.kind, card.alert?.text], ["retry", "第 1/3 次"]);
  assert.equal(cardOf(agent("a", { ...failed, metadata: waiting(T1) })).alert?.kind, "error");
  assert.equal(cardOf(agent("a", { ...failed, metadata: waiting(soon, T1) })).alert?.kind, "error");
  assert.equal(cardOf(agent("a", { status: "running", metadata: waiting(soon) })).alert, null);
});

test("子会话并进主会话的卡片，孙辈等批准也提醒，点开就是它", () => {
  const family = [
    agent("p"),
    agent("c", { parentKey: "h1/p", status: "running" }),
    agent("g", { parentKey: "h1/c", status: "running", pendingPermissions: [shell] }),
  ];
  const cards = buildCards(family, NOW);
  assert.equal(cards.length, 1);
  assert.equal(cards[0]!.children.length, 2);
  assert.equal(cards[0]!.alert?.agentKey, "h1/g");
  assert.equal(columnOf(...family.slice(0, 2)), "running");
});

test("自己停了，派出去的子 Agent 还在跑：不算完成", () => {
  const card = cardOf(agent("p", { ...unseen, subagents: ["查资料"] }), agent("c", { parentKey: "h1/p", status: "running" }));
  assert.equal(card.column, "running");
  assert.deepEqual(subagentsText(card, 3), { text: "子任务 4 个，2 个在跑：查资料、c", running: true });
  assert.equal(timeText(card, NOW, null), "2 小时");
  assert.equal(subagentsText(cardOf(agent("p", unseen)), 0), null);
  assert.deepEqual(subagentsText(cardOf(agent("p", unseen)), 2), { text: "子任务 2 个，都跑完了", running: false });
});

test("派子 Agent 的调用按 id 数；在跑满 30 分钟时间标红", () => {
  const call = (callId: string, type: string) => ({ type: "tool_call", callId, name: "Agent", status: "completed", error: null, detail: { type } }) as unknown as TimelineItem;
  assert.deepEqual(subAgentCalls([call("a", "sub_agent"), call("a", "sub_agent"), call("b", "shell"), call("c", "sub_agent")]), ["a", "c"]);
  const started = (minutes: number) => cardOf(agent("p", { status: "running", lastUserMessageAt: new Date(NOW - minutes * 60_000).toISOString() }));
  assert.equal(isLongRunning(started(29), NOW), false);
  assert.equal(isLongRunning(started(30), NOW), true);
  assert.equal(isLongRunning(cardOf(agent("p", unseen)), NOW), false);
});

test("后台脚本只做标记，不影响在哪一列；同一种写一行", () => {
  assert.equal(columnOf(agent("a", { ...unseen, background: 1 })), "review");
  const item = (kind: string, description: string | null, command?: string) => ({ id: kind + description, kind, description, command, startedAt: T0 });
  assert.deepEqual(
    backgroundLines([item("shell", "起预览"), item("heartbeat", "每天看一眼"), item("shell", null, "npm run dev\nx"), item("新的", null)]).map((line) => line.text),
    ["后台脚本 2 个：起预览、npm run dev", "定时任务：每天看一眼", "后台：没写名字"],
  );
});

test("主会话已归档：子会话在跑才露出来", () => {
  assert.equal(columnOf(agent("c", { parentKey: "h1/gone" })), undefined);
  assert.equal(columnOf(agent("c", { parentKey: "h1/gone", status: "running" })), "running");
});

test("打开「子 Agent」：各出各的卡，状态各算各的；跑完就算完成，不进等我验收", () => {
  const family = [
    agent("p"),
    agent("c", { ...unseen, parentKey: "h1/p" }),
    agent("g", { parentKey: "h1/c", status: "running", pendingPermissions: [shell] }),
    agent("orphan", { parentKey: "h1/gone" }),
  ];
  const cards = buildCards(family, NOW, true);
  assert.deepEqual(cards.map((card) => [card.key, card.column, card.parent?.id ?? null]), [
    ["h1/p", "running", null], // 底下还有在跑的，不算完成
    ["h1/c", "running", "p"],
    ["h1/g", "running", "c"],
  ]);
  assert.equal(cards[2]!.alert?.kind, "ask");
});

test("拖列宽：两列此消彼长，太窄就收起，收起的能拖开", () => {
  assert.deepEqual(dragColumns([300, 300, 300], 0, 100), [400, 200, 300]);
  assert.deepEqual(dragColumns([300, 300, 300], 1, -250), [300, 0, 550]);
  assert.deepEqual(dragColumns([300, 300, 300], 0, 9999), [600, 0, 300]);
  assert.deepEqual(dragColumns([40, 500, 300], 0, 20), [0, 480, 300]);
  assert.deepEqual(dragColumns([40, 500, 300], 0, 160), [200, 340, 300]);
  assert.deepEqual(dragColumns([70, 70, 70], 0, 5), [70, 70, 70]);
});

test("按天分：新的一天在前，同一天里有事的在前", () => {
  const at = (day: number, hour: number) => new Date(2026, 11, day, hour).toISOString();
  const now = new Date(2026, 11, 10, 12).getTime();
  const cards = buildCards(
    [
      agent("a", { ...unseen, lastUserMessageAt: at(9, 23) }),
      agent("b", { ...unseen, lastUserMessageAt: at(10, 9) }),
      agent("c", { ...failed, lastUserMessageAt: at(10, 1) }),
      agent("d", { ...failed, lastUserMessageAt: at(8, 5) }),
      agent("e", { ...unseen, lastUserMessageAt: new Date(2025, 11, 31, 5).toISOString() }),
    ],
    now,
  );
  assert.deepEqual(
    groupDays(toBoard(cards).review, now).map((day) => [day.label, day.cards.map((card) => card.agent.id).join("")]),
    [["今天", "cb"], ["昨天", "a"], ["12月8日 周二", "d"], ["2025年12月31日 周三", "e"]],
  );
});

test("手动放回等我验收：看过也留着，又发话就作废，在跑的不算", () => {
  const back = { metadata: { [REVIEW_KEY]: { turn: T0 } } };
  assert.equal(columnOf(agent("a", back)), "review");
  assert.equal(columnOf(agent("a", { ...back, lastUserMessageAt: T1 })), "done");
  assert.equal(columnOf(agent("a", { ...back, status: "running" })), "running");
  assert.equal(columnOf(agent("a", { metadata: { [REVIEW_KEY]: null } })), "done");
});

test("上下文用量：先用实时的，没有就用记下的", () => {
  const saved = { metadata: { [CONTEXT_KEY]: { used: 920, max: 1000 } } };
  assert.equal(contextPercent(agent("a", saved)), 92);
  assert.equal(contextPercent(agent("a", { ...saved, usage: { used: 331, max: 1000 } })), 33);
  assert.equal(contextPercent(agent("a", { usage: { used: 1, max: 1000 } })), 1);
  assert.equal(contextPercent(agent("a")), null);
});

test("分组：同项目挨着，先后跟着卡片顺序", () => {
  const cards = buildCards(["a", "b", "c", "d"].map((id) => agent(id, { workspaceId: id })), NOW);
  const places: Record<string, [string, string]> = { a: ["web", "开发"], b: ["docs", "main"], c: ["web", "杂活"], d: ["web", "开发"] };
  const placeOf = (item: AgentData) => ({ project: places[item.id]![0], workspace: places[item.id]![1], host: "dev1" });
  assert.deepEqual(
    groupCards(cards, placeOf, true).map((group) => [group.project, group.where, group.cards.map((card) => card.agent.id).join("")]),
    [["web", "开发 · dev1", "ad"], ["web", "杂活 · dev1", "c"], ["docs", "main · dev1", "b"]],
  );
});

test("不同主机上编号相同的会话不会混", () => {
  assert.equal(buildCards([agent("a"), agent("a", { hostId: "h2" })], NOW).length, 2);
});

test("有事的排最上面，其余新的在前", () => {
  const cards = buildCards(
    [agent("old", unseen), agent("new", { ...unseen, lastUserMessageAt: T1 }), agent("bad", failed), agent("seen")],
    NOW,
  );
  assert.deepEqual(toBoard(cards).review.map((card) => card.agent.id), ["bad", "new", "old"]);
  assert.equal(sidebarLabel(cards), "看板 · 出错 1");
  assert.equal(sidebarLabel(cards.filter((card) => !card.alert)), "看板 · 等验收 2");
  assert.equal(sidebarLabel([]), "看板");
});

test("跑了多久：在跑的算到现在，跑完的算到最后一条记录", () => {
  const running = agent("a", { status: "running" });
  const at = (ms: number) => new Date(ms).toISOString();
  assert.equal(timeText(cardOf(running), NOW, null), "2 小时");
  assert.equal(timeText(cardOf(running), Date.parse(T0) + 59_000, null), "刚开始");
  assert.equal(timeText(cardOf(running), Date.parse(T0) + 110 * 60_000, null), "1 小时 50 分");
  assert.equal(timeText(cardOf(running), Date.parse(T0) + 3 * 86_400_000, null), "3 天");
  assert.equal(timeText(cardOf(agent("a")), NOW, null), "");
  assert.equal(timeText(cardOf(agent("a")), NOW, T1), "1 小时");
  assert.equal(timeText(cardOf(agent("a")), NOW, at(Date.parse(T0) + 5000)), "5 秒");
  assert.equal(timeText(cardOf(agent("a", { lastUserMessageAt: null })), NOW, T1), "");
  assert.equal(timeText(cardOf(agent("a", { ...unseen, attentionTimestamp: T1 })), NOW, T1), "1 小时 · 1 小时前");
  assert.equal(timeText(cardOf(agent("a", { ...unseen, attentionTimestamp: at(NOW - 5000) })), NOW, null), "刚刚");
  assert.equal(timeText(cardOf(agent("a", { pendingPermissions: [shell] })), NOW, T1), "1 小时");
});

test("已归档：不管原来什么状态，按归档时间排", () => {
  assert.equal(columnOf(agent("a", { ...unseen, archivedAt: T1 })), "archived");
  const board = toBoard(buildCards([agent("a", { archivedAt: T0, lastUserMessageAt: T1 }), agent("b", { archivedAt: T1 })], NOW));
  assert.deepEqual(board.archived.map((card) => card.agent.id), ["b", "a"]);
});

test("颜色：够用时不重样，加了新名字旧的基本不变", () => {
  const names = ["dev1", "dev2", "dev3", "dev4", "mac1", "mac2", "150"];
  const colors = tagColors([...names, "dev1"], 10);
  assert.equal(new Set(colors.values()).size, names.length);
  assert.equal(tagColors(Array.from({ length: 25 }, (_, i) => `w${i}`), 10).size, 25);
});

test("最近 3 天动过的才算新，子会话动过也算", () => {
  const old = { updatedAt: "2026-12-07T09:00:00.000Z" };
  assert.ok(isRecent(cardOf(agent("a")), NOW));
  assert.ok(!isRecent(cardOf(agent("a", old)), NOW));
  assert.ok(isRecent(cardOf(agent("a", old), agent("c", { parentKey: "h1/a" })), NOW));
});

test("筛选：标题、子会话标题、项目、机器都能搜", () => {
  const card = cardOf(agent("登录页"), agent("写测试", { parentKey: "h1/登录页" }));
  const place = { project: "web", workspace: "main", host: "dev1" };
  const filter = { text: "", hostId: null, project: null };
  for (const text of ["登录", "写测试", "WEB dev1"]) assert.ok(matches(card, place, { ...filter, text }));
  assert.ok(!matches(card, place, { ...filter, text: "登录 别的" }));
  assert.ok(!matches(card, place, { ...filter, project: "okr" }));
  assert.ok(!matches(card, place, { ...filter, hostId: "h2" }));
});

test("卡片写用的是哪家哪个模型：去掉 Harbor 前缀，没登记的照原名", () => {
  assert.equal(modelText({ provider: "codex", model: "harbor-subscription-f12816529a/gpt-6.2-astra" }), "gpt-6.2-astra");
  assert.equal(modelText({ provider: "claude", model: "claude-opus-5-5" }), "claude-opus-5-5");
  assert.equal(modelText({ provider: "traecli", model: "gpt-5.6-sol/high" }), "gpt-5.6-sol/high");
  assert.equal(modelText({ provider: "codex", model: null }), "Codex");
  assert.equal(modelText({ provider: "newthing", model: null }), "newthing");
});

test("小黑条数量按看板分列，归档不计，提醒置顶并跳转到要批准的子会话", () => {
  const cards = buildCards([
    agent("parent"),
    agent("child", { parentKey: "h1/parent", hostId: "other", pendingPermissions: [shell] }),
    agent("finished"), agent("archived", { archivedAt: T1 }),
    ...Array.from({ length: 15 }, (_, i) => agent(String(i), unseen)),
  ], NOW);
  const places = new Map([["h1/w", { host: "Mac", project: "项目", workspace: "main" }]]);
  const report = islandReport(cards, places, []);
  assert.equal(report.review.length, 15);
  assert.deepEqual(report.running.map((item) => item.title), ["parent"]);
  assert.deepEqual(report.done.map((item) => item.title), ["finished"]);
  assert.equal(report.running[0]?.link, "paseo://h/other/agent/child");
  assert.equal(report.running[0]?.where, "Mac · 项目");
  assert.ok(!JSON.stringify(report).includes("npm test"));
});

test("小黑条按会话当前列移动，三个列表互不重复，归档后不再出现", () => {
  for (const [patch, counts] of [
    [{ status: "running" }, [1, 0, 0]],
    [unseen, [0, 1, 0]],
    [{}, [0, 0, 1]],
    [{ archivedAt: T1 }, [0, 0, 0]],
  ] as const) {
    const { running, review, done } = islandReport(buildCards([agent("a", patch)], NOW), new Map(), []);
    assert.deepEqual([running.length, review.length, done.length], counts);
  }
});

test("小黑条提示断线和读取失败，排除的机器不提醒，恢复后自动消失", () => {
  const hosts = ["a", "b", "c", "d"].map((serverId) => ({ serverId, label: serverId.toUpperCase(), status: "online" as const }));
  const ready = { status: "ready", error: null } as const;
  const states = { a: ready, b: ready, c: { status: "error", error: "failed" } } as const;
  assert.deepEqual(unavailableHosts([{ ...hosts[0]!, status: "offline" }, ...hosts.slice(1)], ["d"], states), ["A", "C"]);
  assert.deepEqual(unavailableHosts(hosts, ["d"], { ...states, c: ready }), []);
});
