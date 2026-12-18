import { type AgentData, type AgentIndicator, agentIndicator, agentKey, type CardPlace, type Filter, isWorking, titleOf } from "./board-model.ts";

/** 目录里一个工作区要用到的字段，从 Paseo 的工作区快照里取。 */
export interface WorkspaceInfo {
  hostId: string;
  id: string;
  project: string;
  name: string;
  indicator: AgentIndicator;
  pinned: boolean;
  /** 最后一次发话的时间，没有就用创建时间；都没有是空串。 */
  lastAt: string;
}

export interface TreeWorkspace {
  key: string;
  info: WorkspaceInfo;
  host: string;
  /** 这个工作区里的顶层会话，最近动过的在前。 */
  agents: readonly AgentData[];
  /** 有在跑、等批准或出错的会话：默认展开。 */
  busy: boolean;
  /** 跑完了还没看的会话有几个。 */
  unseen: number;
  lastMs: number;
}

const PRIORITY: readonly AgentIndicator[] = ["needs_input", "failed", "running", "attention", "done"];

export function workspaceIndicator(item: TreeWorkspace): AgentIndicator {
  if (item.agents.length === 0) return item.info.indicator;
  const states = item.agents.map(agentIndicator);
  return PRIORITY.find((state) => states.includes(state)) ?? "done";
}

export interface TreeProject {
  name: string;
  workspaces: readonly TreeWorkspace[];
  /** 名下跑完了还没看的会话一共几个。 */
  unseen: number;
  lastMs: number;
}

/** 拖出来的顺序：项目按名字，工作区按 key。 */
export interface TreeOrder {
  projects: readonly string[];
  workspaces: readonly string[];
}

/**
 * 跟 Paseo 左边一样按项目分组，项目下面是工作区，工作区下面是会话。同名项目在几台机器上的合成一组，工作区上写是哪台机器。
 * 只算看板认的工作区（places 里有的：没归档、没被排除）。筛选跟卡片一样：机器、项目、关键字；
 * 关键字对上项目、工作区、机器名就整个工作区留下，否则只留标题对上的会话。
 */
export function buildTree(
  workspaces: readonly WorkspaceInfo[],
  agents: readonly AgentData[],
  places: ReadonlyMap<string, CardPlace>,
  filter: Filter,
  /** 拖出来的顺序；没排过的新项目、新工作区摆在最上面，按（置顶、）最近动过排。 */
  order: TreeOrder = { projects: [], workspaces: [] },
): TreeProject[] {
  const byWorkspace = new Map<string, AgentData[]>();
  for (const agent of agents) {
    if (agent.parentKey !== null || agent.workspaceId === null) continue;
    const key = agentKey(agent.hostId, agent.workspaceId);
    byWorkspace.set(key, [...(byWorkspace.get(key) ?? []), agent]);
  }
  const words = filter.text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const hits = (text: string) => words.every((word) => text.toLowerCase().includes(word));

  const projects = new Map<string, TreeWorkspace[]>();
  for (const info of workspaces) {
    const key = agentKey(info.hostId, info.id);
    const place = places.get(key);
    if (!place) continue;
    if (filter.hostId && info.hostId !== filter.hostId) continue;
    if (filter.project && info.project !== filter.project) continue;
    const where = [info.project, info.name, place.host].join(" ");
    let list = (byWorkspace.get(key) ?? []).slice().sort((a, b) => millis(b.updatedAt) - millis(a.updatedAt));
    if (!hits(where)) {
      list = list.filter((agent) => hits(`${where} ${titleOf(agent)} ${agent.provider} ${agent.model ?? ""}`));
      if (list.length === 0) continue;
    }
    const lastMs = Math.max(millis(info.lastAt), ...list.map((agent) => millis(agent.updatedAt)));
    const busy = list.some((agent) => isWorking(agent) || agent.pendingPermissions.length > 0 || agent.attentionReason === "error");
    const unseen = list.filter((agent) => agent.requiresAttention && agent.attentionReason === "finished").length;
    projects.set(info.project, [...(projects.get(info.project) ?? []), { key, info, host: place.host, agents: list, busy, unseen, lastMs }]);
  }
  return [...projects]
    .map(([name, list]) => ({
      name,
      workspaces: list.sort(
        (a, b) => rank(order.workspaces, a.key) - rank(order.workspaces, b.key) || Number(b.info.pinned) - Number(a.info.pinned) || b.lastMs - a.lastMs,
      ),
      unseen: list.reduce((sum, item) => sum + item.unseen, 0),
      lastMs: Math.max(...list.map((item) => item.lastMs)),
    }))
    .sort((a, b) => rank(order.projects, a.name) - rank(order.projects, b.name) || b.lastMs - a.lastMs);
}

function rank(order: readonly string[], name: string): number {
  return order.indexOf(name);
}

/**
 * 把正显示着的一项（项目名或工作区 key）拖到第 to 个（按拖之前的位置算，0 是最上面）。返回要存的完整顺序：显示着的照新顺序，
 * 筛选掉、暂时没显示的（包括别的项目里的工作区）保留在原来记的顺序后面。
 */
export function moveInOrder(shown: readonly string[], saved: readonly string[], name: string, to: number): string[] {
  const rest = shown.filter((item) => item !== name);
  const at = Math.max(0, Math.min(to > shown.indexOf(name) ? to - 1 : to, rest.length));
  const next = [...rest.slice(0, at), name, ...rest.slice(at)];
  return [...next, ...saved.filter((item) => !next.includes(item))];
}

function millis(iso: string): number {
  const value = Date.parse(iso);
  return Number.isNaN(value) ? 0 : value;
}
