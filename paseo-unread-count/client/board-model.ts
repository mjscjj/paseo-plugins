import { CONTEXT_KEY, REVIEW_KEY } from "../shared/marks.ts";
import type { AgentPermissionRequest } from "./paseo-types.ts";

/** 看板的全部判断都在这里，不碰界面，方便测。 */

export type ColumnId = "running" | "review" | "done";
export const COLUMN_IDS: readonly ColumnId[] = ["running", "review", "done"];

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
  requiresAttention: boolean;
  attentionReason: "finished" | "error" | "permission" | null;
  attentionTimestamp: string | null;
  lastError: string | null;
  pendingPermissions: readonly AgentPermissionRequest[];
  metadata: Readonly<Record<string, unknown>>;
  /** 会话开着时 Paseo 给的上下文用量。 */
  usage: ContextUsage | null;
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

/** 新建了但还没说过话的空会话。 */
export function isBlank(agent: AgentData): boolean {
  return agent.lastUserMessageAt === null && !agent.title && !isActive(agent);
}

export function titleOf(agent: AgentData): string {
  return agent.title?.trim() || (isBlank(agent) ? "新会话" : `会话 ${agent.id.slice(0, 8)}`);
}

/** 子会话默认并进主会话的卡片；showChildren 时各出各的卡，状态也各算各的。 */
export function buildCards(agents: readonly AgentData[], now: number, showChildren = false): Card[] {
  const byKey = new Map(agents.map((agent) => [keyOf(agent), agent]));
  const childrenOf = new Map<AgentData, AgentData[]>();
  for (const agent of agents) {
    const root = showChildren ? agent : rootOf(agent, byKey);
    const children = childrenOf.get(root) ?? [];
    if (root !== agent) children.push(agent);
    childrenOf.set(root, children);
  }
  const cards: Card[] = [];
  for (const [agent, children] of childrenOf) {
    if (isBlank(agent)) continue;
    children.sort((a, b) => millis(b.createdAt) - millis(a.createdAt));
    const parent = agent.parentKey === null ? null : (byKey.get(agent.parentKey) ?? null);
    const card = toCard(agent, children, parent, now);
    // 父会话已经归档的子会话：还在跑（含等批准）才值得露出来，否则是没人管的旧记录。
    if (agent.parentKey === null || parent || card.column === "running") cards.push(card);
  }
  return cards;
}

function toCard(agent: AgentData, children: readonly AgentData[], parent: AgentData | null, now: number): Card {
  const key = keyOf(agent);
  const active = isActive(agent) || children.some(isActive);
  const asking = [agent, ...children].find((owner) => owner.pendingPermissions.length > 0);
  const retry = active ? null : retryText(agent, now);
  const failed = agent.status === "error" || agent.attentionReason === "error";

  // 验收就是看没看，直接用 Paseo 自己的未看标记：打开会话后由 Paseo 清掉。
  // 子会话的结果归主会话收，没人会逐个点开，跑完就算完成。
  const unseen = agent.requiresAttention && agent.parentKey === null;
  let column: ColumnId = active ? "running" : unseen || isPutBack(agent) ? "review" : "done";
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
  return { key, agent, children, parent, column, alert };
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
  const board: Record<ColumnId, Card[]> = { running: [], review: [], done: [] };
  for (const card of cards) board[card.column].push(card);
  for (const id of COLUMN_IDS) {
    board[id].sort((a, b) => dayOf(b) - dayOf(a) || alertRank(a) - alertRank(b) || startedMs(b) - startedMs(a));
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

function startedMs(card: Card): number {
  return millis(startedAt(card.agent));
}

/** 最后发话那天的零点，按看的人所在的时区。 */
function dayOf(card: Card): number {
  return new Date(startedMs(card)).setHours(0, 0, 0, 0);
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
  const detail = request.detail as Record<string, unknown> | undefined;
  for (const key of ["command", "filePath", "url", "query"]) {
    const value = detail?.[key];
    if (typeof value === "string" && value.trim()) return firstLine(value);
  }
  const questions = (request.input as { questions?: { question?: unknown }[] } | undefined)?.questions;
  const question = questions?.[0]?.question;
  return firstLine(typeof question === "string" ? question : (request.title ?? request.description ?? request.name));
}

function firstLine(text: string | null): string {
  return text?.trim().split("\n")[0] ?? "";
}

// ── 筛选 ────────────────────────────────────────────

export interface Filter {
  text: string;
  hostId: string | null;
  project: string | null;
}

export interface CardPlace {
  project: string;
  workspace: string;
  host: string;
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

/** 卡片上的时间：在跑的写跑了多久；没看的写什么时候跑完（看过以后 Paseo 就不留这个时间了）。 */
export function timeText(card: Card, now: number): string {
  if (card.alert) return "";
  if (card.column === "running") {
    const working = [card.agent, ...card.children].filter(isActive).map((agent) => millis(startedAt(agent)));
    const from = Math.min(...working);
    return now - from < 60_000 ? "刚开始" : `跑了 ${formatDuration(from, now)}`;
  }
  const at = card.agent.attentionTimestamp;
  if (!at) return "";
  const passed = now - millis(at);
  return passed < 60_000 ? "刚刚" : `${formatDuration(millis(at), now)}前`;
}

function formatDuration(from: number, now: number): string {
  const minutes = Math.floor((now - from) / 60_000);
  if (minutes < 60) return `${minutes} 分钟`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours} 小时` : `${Math.floor(hours / 24)} 天`;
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

function rootOf(agent: AgentData, byKey: ReadonlyMap<string, AgentData>): AgentData {
  const seen = new Set<AgentData>([agent]);
  let current = agent;
  while (current.parentKey !== null) {
    const parent = byKey.get(current.parentKey);
    if (!parent || seen.has(parent)) break;
    seen.add(parent);
    current = parent;
  }
  return current;
}

function millis(iso: string): number {
  const value = Date.parse(iso);
  return Number.isNaN(value) ? 0 : value;
}
