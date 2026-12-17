import { CONTEXT_KEY, REVIEW_KEY } from "../shared/marks.ts";
import type { AgentPermissionRequest, BackgroundItem, TimelineItem } from "./paseo-types.ts";

/** 看板的全部判断都在这里，不碰界面，方便测。 */

export type ColumnId = "running" | "review" | "done" | "archived";
export const COLUMN_IDS: readonly ColumnId[] = ["running", "review", "done", "archived"];
/** 看板上并排的几块：四列卡片，最右边再加「目录」（项目 → 工作区 → 会话）。 */
export type PaneId = ColumnId | "tree";
export const PANE_IDS: readonly PaneId[] = [...COLUMN_IDS, "tree"];

/** Paseo 会话里看板用到的字段。 */
export interface AgentData {
  id: string;
  hostId: string;
  title: string | null;
  status: "initializing" | "idle" | "running" | "error" | "closed";
  provider: string;
  model: string | null;
  modeId: string | null;
  thinkingOptionId: string | null;
  workspaceId: string | null;
  createdAt: string;
  updatedAt: string;
  lastUserMessageAt: string | null;
  archivedAt: string | null;
  requiresAttention: boolean;
  attentionReason: "finished" | "error" | "permission" | null;
  attentionTimestamp: string | null;
  lastError: string | null;
  pendingPermissions: readonly AgentPermissionRequest[];
  metadata: Readonly<Record<string, unknown>>;
  /** 会话开着时 Paseo 给的上下文用量。 */
  usage: ContextUsage | null;
  /** 会话自己派出去、还在跑的子 Agent 叫什么。这种不是单独的 Paseo 会话，主会话停了它也可能还在跑。 */
  subagents: readonly string[];
  /** 会话留在后台的东西有几个：脚本、监视、定时任务。 */
  background: number;
  /** 父会话的 key；顶层会话为 null。 */
  parentKey: string | null;
}

export interface ContextUsage {
  used: number;
  max: number;
}

/** 要让人知道的事。 */
export interface Alert {
  kind: "ask" | "error" | "retry";
  text: string;
  /** 点开该看哪个会话：等批准的可能是子会话。 */
  agentKey: string;
}
export const ALERT_KINDS: readonly Alert["kind"][] = ["ask", "error", "retry"];

export interface Card {
  key: string;
  agent: AgentData;
  /** 并进这张卡的子会话（含孙辈），新的在前；子会话单独出卡时为空。 */
  children: readonly AgentData[];
  /** 子会话单独出卡时，它的主会话。 */
  parent: AgentData | null;
  /** 自己和名下所有子会话里，还没干完的。有一个没干完，这张卡就没干完，子会话单独出卡时也一样。 */
  working: readonly AgentData[];
  column: ColumnId;
  alert: Alert | null;
}

export type Board = Record<ColumnId, readonly Card[]>;

export function agentKey(hostId: string, id: string): string {
  return `${hostId}/${id}`;
}

export function keyOf(agent: Pick<AgentData, "hostId" | "id">): string {
  return agentKey(agent.hostId, agent.id);
}

export function isActive(agent: Pick<AgentData, "status">): boolean {
  return agent.status === "running" || agent.status === "initializing";
}

/** 自己停了，派出去的子 Agent 还在跑，也算没干完。 */
export function isWorking(agent: AgentData): boolean {
  return isActive(agent) || agent.subagents.length > 0;
}

/** 新建了但还没说过话的空会话。 */
export function isBlank(agent: AgentData): boolean {
  return agent.lastUserMessageAt === null && !agent.title && !isActive(agent);
}

export function titleOf(agent: AgentData): string {
  return agent.title?.trim() || (isBlank(agent) ? "新会话" : `会话 ${agent.id.slice(0, 8)}`);
}

const PROVIDER_NAMES: Record<string, string> = {
  claude: "Claude Code",
  codex: "Codex",
  traecli: "TRAE",
  traex: "TRAE",
  cursor: "Cursor",
  opencode: "OpenCode",
  antigravity: "Antigravity",
};

/** 卡片上写用的哪个模型：「gpt-6.3-astra」，不写哪家（用户 12-16 定）。Harbor 给模型加的 `harbor-…/` 前缀去掉；Paseo 没给模型时才写哪家。 */
export function modelText(agent: Pick<AgentData, "provider" | "model">): string {
  const model = agent.model?.replace(/^harbor-[^/]*\//, "").trim();
  return model || (PROVIDER_NAMES[agent.provider] ?? agent.provider);
}

/** 子会话默认并进主会话的卡片；showChildren 时各出各的卡，状态也各算各的。 */
export function buildCards(agents: readonly AgentData[], now: number, showChildren = false): Card[] {
  const byKey = new Map(agents.map((agent) => [keyOf(agent), agent]));
  const childrenOf = new Map<AgentData, AgentData[]>();
  const workingOf = new Map<AgentData, AgentData[]>();
  for (const agent of agents) {
    const line = lineOf(agent, byKey);
    const root = showChildren ? agent : line.at(-1)!;
    const children = childrenOf.get(root) ?? [];
    if (root !== agent) children.push(agent);
    childrenOf.set(root, children);
    if (isWorking(agent)) for (const above of line) workingOf.set(above, [...(workingOf.get(above) ?? []), agent]);
  }
  const cards: Card[] = [];
  for (const [agent, children] of childrenOf) {
    if (isBlank(agent)) continue;
    children.sort((a, b) => millis(b.createdAt) - millis(a.createdAt));
    const parent = agent.parentKey === null ? null : (byKey.get(agent.parentKey) ?? null);
    const card = toCard(agent, children, workingOf.get(agent) ?? [], parent, now);
    // 父会话已经归档的子会话：还在跑（含等批准）才值得露出来，否则是没人管的旧记录。
    if (agent.parentKey === null || parent || card.column === "running") cards.push(card);
  }
  return cards;
}

function toCard(agent: AgentData, children: readonly AgentData[], working: readonly AgentData[], parent: AgentData | null, now: number): Card {
  const key = keyOf(agent);
  if (agent.archivedAt) return { key, agent, children, parent, working, column: "archived", alert: null };
  const asking = [agent, ...children].find((owner) => owner.pendingPermissions.length > 0);
  const retry = working.length > 0 ? null : retryText(agent, now);
  const failed = agent.status === "error" || agent.attentionReason === "error";

  // 验收就是看没看，直接用 Paseo 自己的未看标记：打开会话后由 Paseo 清掉。
  // 子会话的结果归主会话收，没人会逐个点开，跑完就算完成。
  const unseen = agent.requiresAttention && agent.parentKey === null;
  let column: ColumnId = working.length > 0 ? "running" : unseen || isPutBack(agent) ? "review" : "done";
  let alert: Alert | null = null;
  if (asking) {
    column = "running";
    alert = { kind: "ask", text: askText(asking.pendingPermissions[0]!), agentKey: keyOf(asking) };
  } else if (retry) {
    column = "running";
    alert = { kind: "retry", text: retry, agentKey: key };
  } else if (column === "review" && failed) {
    alert = { kind: "error", text: firstLine(agent.lastError) || "会话停下了", agentKey: key };
  }
  return { key, agent, children, parent, working, column, alert };
}

/** 手动放回等我验收的；之后又发了话就不算了。 */
export function isPutBack(agent: AgentData): boolean {
  const mark = agent.metadata[REVIEW_KEY] as { turn?: unknown } | null | undefined;
  return mark?.turn === agent.lastUserMessageAt;
}

/** 上下文用了百分之几；没跑过的、Paseo 没给数的是 null。 */
export function contextPercent(agent: AgentData): number | null {
  const usage = agent.usage ?? (agent.metadata[CONTEXT_KEY] as Partial<ContextUsage> | null | undefined);
  if (!usage?.used || !usage.max) return null;
  return Math.min(100, Math.max(1, Math.round((usage.used / usage.max) * 100)));
}

/** 新的一天在前；同一天里有事的在前，再看发话时间。不看 updatedAt，点开看一眼它就会变。 */
export function toBoard(cards: readonly Card[]): Board {
  const board: Record<ColumnId, Card[]> = { running: [], review: [], done: [], archived: [] };
  for (const card of cards) board[card.column].push(card);
  for (const id of COLUMN_IDS) {
    board[id].sort((a, b) => dayOf(b) - dayOf(a) || alertRank(a) - alertRank(b) || sortMs(b) - sortMs(a));
  }
  return board;
}

export interface DayGroup {
  label: string;
  cards: Card[];
}

/** 按天分开；传进来的卡片已经按天排好。 */
export function groupDays(cards: readonly Card[], now: number): DayGroup[] {
  const days = new Map<number, DayGroup>();
  for (const card of cards) {
    const day = dayOf(card);
    const group = days.get(day) ?? { label: dayLabel(day, now), cards: [] };
    days.set(day, group);
    group.cards.push(card);
  }
  return [...days.values()];
}

function dayLabel(day: number, now: number): string {
  const ago = Math.round((new Date(now).setHours(0, 0, 0, 0) - day) / 86_400_000);
  if (ago <= 0) return "今天";
  if (ago === 1) return "昨天";
  const date = new Date(day);
  const year = date.getFullYear() === new Date(now).getFullYear() ? "" : `${date.getFullYear()}年`;
  return `${year}${date.getMonth() + 1}月${date.getDate()}日 周${"日一二三四五六"[date.getDay()]}`;
}

export interface CardGroup {
  project: string;
  /** 工作区名，有几台机器时带上机器名。 */
  where: string;
  cards: Card[];
}

/** 按项目、工作区分组。组的先后跟着卡片原来的顺序，同一个项目的挨在一起。 */
export function groupCards(cards: readonly Card[], placeOf: (agent: AgentData) => CardPlace, showHost: boolean): CardGroup[] {
  const projects = new Map<string, Map<string, CardGroup>>();
  for (const card of cards) {
    const { project, workspace, host } = placeOf(card.agent);
    const where = [workspace, showHost ? host : ""].filter(Boolean).join(" · ");
    const groups = projects.get(project) ?? new Map<string, CardGroup>();
    projects.set(project, groups);
    const group = groups.get(where) ?? { project, where, cards: [] };
    groups.set(where, group);
    group.cards.push(card);
  }
  return [...projects.values()].flatMap((groups) => [...groups.values()]);
}

const RECENT_MS = 3 * 86_400_000;

/** 最近 3 天动过。看一眼也算动过，所以刚看完的旧会话不会马上被收起来。 */
export function isRecent(card: Card, now: number): boolean {
  return [card.agent, ...card.children].some((agent) => now - millis(agent.updatedAt) < RECENT_MS);
}

export function alertsOf(cards: readonly Card[], kind: Alert["kind"]): Card[] {
  return cards.filter((card) => card.alert?.kind === kind);
}

function alertRank(card: Card): number {
  return card.alert ? ALERT_KINDS.indexOf(card.alert.kind) : ALERT_KINDS.length;
}

/** 排序、按天分用的时间：最后发话；归档了的看什么时候归档。 */
function sortMs(card: Card): number {
  return millis(card.agent.archivedAt ?? startedAt(card.agent));
}

/** 那天的零点，按看的人所在的时区。 */
function dayOf(card: Card): number {
  return new Date(sortMs(card)).setHours(0, 0, 0, 0);
}

function startedAt(agent: AgentData): string {
  return agent.lastUserMessageAt ?? agent.createdAt;
}

/** auto-retry 插件安排了自动重试时，在会话 metadata 里记的一笔。过点一分钟还没动静就当它没了。 */
function retryText(agent: AgentData, now: number): string | null {
  const waiting = agent.metadata["auto-retry.waiting"] as
    | { at?: unknown; attempt?: unknown; max?: unknown; turn?: unknown }
    | null
    | undefined;
  if (typeof waiting?.at !== "string" || waiting.turn !== agent.lastUserMessageAt) return null;
  return millis(waiting.at) + 60_000 > now ? `第 ${waiting.attempt}/${waiting.max} 次` : null;
}

function askText(request: AgentPermissionRequest): string {
  const detail = detailText(request.detail);
  if (detail) return detail;
  const questions = (request.input as { questions?: { question?: unknown }[] } | undefined)?.questions;
  const question = questions?.[0]?.question;
  return firstLine(typeof question === "string" ? question : (request.title ?? request.description ?? request.name));
}

/** 工具这次在动什么：命令、文件、网址或搜索词。 */
function detailText(detail: object | undefined): string {
  for (const key of ["command", "filePath", "url", "query"]) {
    const value = (detail as Record<string, unknown> | undefined)?.[key];
    if (typeof value === "string" && value.trim()) return firstLine(value);
  }
  return "";
}

function firstLine(text: string | null): string {
  return text?.trim().split("\n")[0] ?? "";
}

// ── 在跑的过程 ──────────────────────────────────────

export interface ProgressLine {
  kind: "say" | "tool";
  text: string;
}

const TOOL_TEXT: Record<string, (count: string) => string> = {
  shell: (count) => `运行了 ${count} 个命令`,
  read: (count) => `读了 ${count} 个文件`,
  edit: (count) => `改了 ${count} 处文件`,
  search: (count) => `搜了 ${count} 次`,
  other: (count) => `用了 ${count} 次其他工具`,
};

/** 这一轮最近说的三句话，再加最后一句之后动的工具。truncated：前面还有没读进来的。 */
export function progressLines(items: readonly TimelineItem[], truncated: boolean): ProgressLine[] {
  const said: string[] = [];
  let tools: Tool[] = [];
  for (const item of items) {
    if (item.type === "user_message") {
      said.length = 0;
      tools = [];
      truncated = false;
    } else if (item.type === "tool_call" && item.name !== "task_notification") {
      tools.push(item);
    } else if (item.type === "assistant_message") {
      const text = item.text.replace(/!\[[^\]]*\]\([^)]*\)|[*`#]/g, "").replace(/\s+/g, " ").trim().slice(0, 300);
      if (!text) continue;
      said.push(text);
      tools = [];
    }
  }
  const lines: ProgressLine[] = said.slice(-3).map((text) => ({ kind: "say", text }));
  if (tools.length > 0) lines.push({ kind: "tool", text: toolsText(tools, truncated && said.length === 0) });
  return lines;
}

type Tool = Extract<TimelineItem, { type: "tool_call" }>;

function toolsText(tools: readonly Tool[], more: boolean): string {
  const current = tools.at(-1)!;
  if (current.status === "running") {
    return `${current.detail.type === "shell" ? "正在运行" : `正在用 ${current.name}`} ${detailText(current.detail)}`.trim();
  }
  const counts = new Map<string, number>();
  for (const { detail } of tools) {
    const kind = detail.type === "write" ? "edit" : detail.type in TOOL_TEXT ? detail.type : "other";
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  return [...counts].map(([kind, count]) => TOOL_TEXT[kind]!(`${count}${more ? "+" : ""}`)).join("，");
}

// ── 后台还留着什么 ──────────────────────────────────

const BACKGROUND_TEXT: Record<string, string> = { shell: "后台脚本", monitor: "监视", heartbeat: "定时任务", other: "后台" };

export interface BackgroundLine {
  kind: string;
  text: string;
}

/** 这张卡底下还在跑的子 Agent；没有就是 null。 */
/**
 * 这个会话派出去过几个子任务、还有哪些在跑。spawned 是它的记录里「派子 Agent」调了几次；Paseo 里它名下的子会话也算。
 * 都没有就不写。
 */
export function subagentsText(card: Card, spawned: number): { text: string; running: boolean } | null {
  const names = card.working.flatMap((agent) => [...(agent !== card.agent && isActive(agent) ? [titleOf(agent)] : []), ...agent.subagents]);
  const total = Math.max(spawned + card.children.length, names.length);
  if (total === 0) return null;
  return names.length > 0
    ? { text: `子任务 ${total} 个，${names.length} 个在跑：${names.join("、")}`, running: true }
    : { text: `子任务 ${total} 个，都跑完了`, running: false };
}

/** 记录里派子 Agent 的那几次调用（按调用 id 去重）。 */
export function subAgentCalls(items: readonly TimelineItem[]): string[] {
  return [...new Set(items.flatMap((item) => (item.type === "tool_call" && item.detail.type === "sub_agent" ? [item.callId] : [])))];
}

/** 这一轮跑了 30 分钟以上还没完（用户 12-17 定）：卡片上的时间标红。 */
export const LONG_RUN_MS = 30 * 60_000;
export function isLongRunning(card: Card, now: number): boolean {
  if (card.working.length === 0) return false;
  return now - Math.min(...card.working.map((agent) => millis(startedAt(agent)))) >= LONG_RUN_MS;
}

/** 同一种的写在一行里。 */
export function backgroundLines(items: readonly BackgroundItem[]): BackgroundLine[] {
  const names = new Map<string, string[]>();
  for (const item of items) {
    const kind = item.kind in BACKGROUND_TEXT ? item.kind : "other";
    names.set(kind, [...(names.get(kind) ?? []), firstLine(item.description) || firstLine(item.command ?? null) || "没写名字"]);
  }
  return [...names].map(([kind, list]) => ({
    kind,
    text: `${BACKGROUND_TEXT[kind]}${list.length > 1 ? ` ${list.length} 个` : ""}：${list.join("、")}`,
  }));
}

// ── 筛选 ────────────────────────────────────────────

export interface Filter {
  text: string;
  hostId: string | null;
  project: string | null;
}

export type PlaceKind = "host" | "project" | "workspace";
export const PLACE_KINDS: readonly PlaceKind[] = ["host", "project", "workspace"];
export type CardPlace = Record<PlaceKind, string>;

/** 每个名字用第几种颜色。同一个名字颜色基本不变，颜色够用时不重样。 */
export function tagColors(names: readonly string[], size: number): Map<string, number> {
  const colors = new Map<string, number>();
  const used = new Set<number>();
  for (const name of [...new Set(names)].sort()) {
    let color = [...name].reduce((hash, char) => (hash * 31 + char.codePointAt(0)!) % 9973, 7) % size;
    if (used.size === size) used.clear();
    while (used.has(color)) color = (color + 1) % size;
    used.add(color);
    colors.set(name, color);
  }
  return colors;
}

export function matches(card: Card, place: CardPlace, filter: Filter): boolean {
  if (filter.hostId && card.agent.hostId !== filter.hostId) return false;
  if (filter.project && place.project !== filter.project) return false;
  const words = filter.text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const haystack = [card.agent, ...card.children]
    .map(titleOf)
    .concat(place.project, place.workspace, place.host, card.agent.provider, card.agent.model ?? "")
    .join(" ")
    .toLowerCase();
  return words.every((word) => haystack.includes(word));
}

// ── 列宽 ────────────────────────────────────────────

/** 收起的列占多宽（像素）。 */
export const STRIP = 40;
/** 拖到比这还窄就收起。 */
const NARROWEST = 80;

/** 把第 index 列和它右边那列之间的分隔线拖动 dx；收进传出都是像素宽，传出的 0 是收起。 */
export function dragColumns(pixels: readonly number[], index: number, dx: number): number[] {
  const sum = pixels[index]! + pixels[index + 1]!;
  const left = Math.min(Math.max(pixels[index]! + dx, 0), sum);
  const widths = pixels.map((width, i) => {
    const next = i === index ? left : i === index + 1 ? sum - left : width;
    return next < NARROWEST ? 0 : Math.round(next);
  });
  return widths.some((width) => width > 0) ? widths : [...pixels];
}

// ── 文字 ────────────────────────────────────────────

/**
 * 卡片上的时间：从最后一次发话算，跑了多久；没看的再写什么时候跑完（看过以后 Paseo 就不留这个时间了）。
 * endedAt 是会话最后一条记录的时间，在跑的用不着。
 */
export function timeText(card: Card, now: number, endedAt: string | null): string {
  if (card.working.length > 0) {
    const from = Math.min(...card.working.map((agent) => millis(startedAt(agent))));
    return now - from < 60_000 ? "刚开始" : formatDuration(from, now);
  }
  const { lastUserMessageAt: from, attentionTimestamp: at } = card.agent;
  const parts: string[] = [];
  if (from && endedAt) parts.push(formatDuration(millis(from), millis(endedAt)));
  if (at && card.column === "review") parts.push(now - millis(at) < 60_000 ? "刚刚" : `${formatDuration(millis(at), now)}前`);
  return parts.join(" · ");
}

/** 「3 分钟前」；一分钟内是「刚刚」。 */
export function agoText(iso: string, now: number): string {
  const at = millis(iso);
  return now - at < 60_000 ? "刚刚" : `${formatDuration(at, now).replace(/ \d+ 分$/, "")}前`;
}

function formatDuration(from: number, now: number): string {
  const seconds = Math.max(1, Math.round((now - from) / 1000));
  if (seconds < 60) return `${seconds} 秒`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} 分钟`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return hours < 24 ? `${hours} 小时${rest ? ` ${rest} 分` : ""}` : `${Math.floor(hours / 24)} 天`;
}

export const ALERT_LABELS: Record<Alert["kind"], string> = { ask: "等你批准", error: "出错", retry: "等待重试" };

/** 侧边栏那一行：有事先说事，没事才写等验收的数量。 */
export function sidebarLabel(cards: readonly Card[]): string {
  const alerts = ALERT_KINDS.map((kind) => [ALERT_LABELS[kind], alertsOf(cards, kind).length] as const).filter(
    ([, count]) => count > 0,
  );
  const review = cards.filter((card) => card.column === "review").length;
  const parts = alerts.length > 0 ? alerts : review > 0 ? [["等验收", review] as const] : [];
  return ["看板", ...parts.map(([label, count]) => `${label} ${count}`)].join(" · ");
}

/** 从自己一路往上到最顶层的会话。 */
function lineOf(agent: AgentData, byKey: ReadonlyMap<string, AgentData>): AgentData[] {
  const seen = new Set<AgentData>([agent]);
  let current = agent;
  while (current.parentKey !== null) {
    const parent = byKey.get(current.parentKey);
    if (!parent || seen.has(parent)) break;
    seen.add(parent);
    current = parent;
  }
  return [...seen];
}

function millis(iso: string): number {
  const value = Date.parse(iso);
  return Number.isNaN(value) ? 0 : value;
}
