import { getPaseoClient, useHosts } from "@getpaseo/plugin/client";
import { useEffect, useSyncExternalStore } from "react";
import { REVIEW_KEY } from "../shared/marks.ts";
import { type AgentData, agentKey, isBlank } from "./board-model.ts";
import type { AgentPage, PaseoAgent, PaseoApi } from "./paseo-types.ts";

/**
 * 所有在线主机的会话。插件自带的 useAgents 没有审批内容、出错原因和最后发话时间，
 * 所以这里直接读会话列表，再跟着 App 已有连接上的更新走。
 */

type HostState = { status: "loading" | "ready" | "error"; error: string | null };
export interface StoreSnapshot {
  agents: readonly AgentData[];
  hosts: Readonly<Record<string, HostState>>;
}

interface HostEntry extends HostState {
  agents: Map<string, AgentData>;
  /** 会话 → 它派出去还在跑的子 Agent（id → 叫什么）。 */
  subagents: Map<string, Map<string, string>>;
  dispose(): void;
}

const hosts = new Map<string, HostEntry>();
const listeners = new Set<() => void>();
let snapshot: StoreSnapshot = { agents: [], hosts: {} };
let timer: ReturnType<typeof setTimeout> | null = null;

/** 正在跑的会话更新很密，攒 200 毫秒再刷一次界面。 */
function changed(now = false) {
  if (now) flush();
  else timer ??= setTimeout(flush, 200);
}

function flush() {
  if (timer) clearTimeout(timer);
  timer = null;
  snapshot = {
    agents: [...hosts.values()].flatMap((host) => [...host.agents.values()].map((agent) => withSubagents(agent, host))),
    hosts: Object.fromEntries([...hosts].map(([id, { status, error }]) => [id, { status, error }])),
  };
  for (const listener of listeners) listener();
}

function withSubagents(agent: AgentData, host: HostEntry): AgentData {
  const running = host.subagents.get(agent.id);
  // 会话关了，它派出去的也跟着没了。
  return running?.size && agent.status !== "closed" ? { ...agent, subagents: [...running.values()] } : agent;
}

function connect(hostId: string) {
  const entry: HostEntry = { status: "loading", error: null, agents: new Map(), subagents: new Map(), dispose: () => {} };
  hosts.set(hostId, entry);
  let live = true;
  let release = () => {};
  let releaseSubagents = () => {};
  entry.dispose = () => {
    live = false;
    release();
    releaseSubagents();
  };
  const fail = (error: unknown) => {
    if (!live) return;
    entry.status = "error";
    entry.error = messageOf(error);
    changed(true);
  };

  // 列表分页读的时候先到的更新比列表新，读完以更新为准。
  let updates = new Map<string, AgentData | null>();
  const load = async (client: PaseoApi, first: AgentPage) => {
    const pending = (updates = new Map());
    const agents = new Map<string, AgentData>();
    for (let page = first; ; ) {
      for (const { agent } of page.entries) if (isShown(agent)) agents.set(agent.id, toAgentData(hostId, agent));
      const cursor = page.pageInfo.hasMore ? page.pageInfo.nextCursor : null;
      if (!cursor) break;
      page = await client.agents.list({ page: { limit: PAGE, cursor } });
      if (!live || pending !== updates) return;
    }
    for (const [id, agent] of pending) agent ? agents.set(id, agent) : agents.delete(id);
    entry.agents = agents;
    entry.status = "ready";
    entry.error = null;
    changed(true);
  };

  void (async () => {
    const client = getPaseoClient(hostId);
    const { subscription } = await client.agents.list({ page: { limit: PAGE }, subscribe: {} });
    release = () => void subscription.release().catch(() => {});
    if (!live) return release();
    // 断线重连后会再来一次 snapshot，整份重读。
    subscription.subscribe({
      snapshot: (page) => void load(client, page).catch(fail),
      update: (message) => {
        if (message.type !== "agent_update") return;
        const update = message.payload;
        const id = update.kind === "upsert" ? update.agent.id : update.agentId;
        const agent = update.kind === "upsert" && isShown(update.agent) ? toAgentData(hostId, update.agent) : null;
        updates.set(id, agent);
        agent ? entry.agents.set(id, agent) : entry.agents.delete(id);
        changed();
      },
      error: fail,
    });
  })().catch(fail);

  // 子 Agent 只有变化时的通知，没有现成的列表；在跑的每用一次工具都会再通知一次，所以中途连上也很快能知道。
  const subagents = getPaseoClient(hostId).observeEvents(["agent.provider_subagents.update"]);
  releaseSubagents = () => void subagents.release().catch(() => {});
  subagents.subscribe({
    // 断线的时候可能漏了「跑完」，重连后重新记。
    snapshot: () => {
      entry.subagents.clear();
      changed();
    },
    update: (message) => {
      if (message.type !== "agent.provider_subagents.update" || message.payload.kind === "timeline") return;
      const update = message.payload;
      const [parentId, id] =
        update.kind === "upsert" ? [update.subagent.parentAgentId, update.subagent.id] : [update.parentAgentId, update.subagentId];
      const running = entry.subagents.get(parentId) ?? new Map<string, string>();
      entry.subagents.set(parentId, running);
      if (update.kind === "upsert" && update.subagent.status === "running") {
        running.set(id, update.subagent.description || update.subagent.title || "没写名字");
      } else running.delete(id);
      changed();
    },
    error: () => {},
  });
}

const PAGE = 200;

function isShown(agent: PaseoAgent): boolean {
  return !agent.archivedAt && !agent.background;
}

function toAgentData(hostId: string, agent: PaseoAgent): AgentData {
  const { contextWindowUsedTokens: used, contextWindowMaxTokens: max } = agent.lastUsage ?? {};
  const parentId = agent.labels["paseo.parent-agent-id"];
  return {
    id: agent.id,
    hostId,
    title: agent.title,
    status: agent.status,
    provider: agent.provider,
    model: agent.model,
    modeId: agent.currentModeId,
    thinkingOptionId: agent.thinkingOptionId ?? null,
    workspaceId: agent.workspaceId ?? null,
    createdAt: agent.createdAt,
    updatedAt: agent.updatedAt,
    lastUserMessageAt: agent.lastUserMessageAt,
    archivedAt: agent.archivedAt ?? null,
    requiresAttention: agent.requiresAttention ?? false,
    attentionReason: agent.attentionReason ?? null,
    attentionTimestamp: agent.attentionTimestamp ?? null,
    lastError: agent.lastError ?? null,
    pendingPermissions: agent.pendingPermissions,
    metadata: agent.metadata ?? {},
    usage: used && max ? { used, max } : null,
    subagents: [],
    background: agent.backgroundWork?.count ?? 0,
    parentKey: parentId ? agentKey(agent.labels["paseo.parent-server-id"] ?? hostId, parentId) : null,
  };
}

function sync(online: readonly string[]) {
  let dirty = false;
  for (const [id, entry] of hosts) {
    if (online.includes(id)) continue;
    entry.dispose();
    hosts.delete(id);
    dirty = true;
  }
  for (const id of online) {
    if (hosts.has(id)) continue;
    connect(id);
    dirty = true;
  }
  if (dirty) changed(true);
}

/** 读取失败的主机再试一次。 */
export function retryHost(hostId: string) {
  hosts.get(hostId)?.dispose();
  connect(hostId);
  changed(true);
}

export function disposeStore() {
  sync([]);
}

export function useAgentStore(): StoreSnapshot {
  const online = useHosts()
    .filter((host) => host.status === "online")
    .map((host) => host.serverId)
    .sort()
    .join("\n");
  useEffect(() => sync(online ? online.split("\n") : []), [online]);
  return useSyncExternalStore(subscribe, getSnapshot);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

function getSnapshot() {
  return snapshot;
}

// ── 操作 ────────────────────────────────────────────

/** 手动放回等我验收，或者撤掉。先改界面再发请求；失败就改回去，并把错误抛给调用的地方提示。 */
export async function putBack(agent: AgentData, on: boolean) {
  const mark = on ? { turn: agent.lastUserMessageAt } : null;
  const before = agent.metadata[REVIEW_KEY] ?? null;
  patchMark(agent, mark);
  try {
    await getPaseoClient(agent.hostId).agents.ref(agent.id).setMetadata({ [REVIEW_KEY]: mark });
  } catch (error) {
    patchMark(agent, before);
    throw error;
  }
}

export interface Archived {
  agents: AgentData[];
  /** 会话 key → 项目名和工作区名。工作区可能也归档了，名字要从这里拿。 */
  places: Map<string, { project: string; workspace: string }>;
}

/** 每台机器最近归档的会话。 */
export async function readArchived(hostIds: readonly string[]): Promise<Archived> {
  const pages = await Promise.allSettled(
    hostIds.map(async (hostId) => {
      const page = await getPaseoClient(hostId).agents.list({
        filter: { includeArchived: true },
        sort: [{ key: "updated_at", direction: "desc" }],
        page: { limit: 100 },
      });
      return page.entries.filter(({ agent }) => agent.archivedAt && !agent.background).map((entry) => ({ hostId, ...entry }));
    }),
  );
  const entries = pages.flatMap((page) => (page.status === "fulfilled" ? page.value : []));
  return {
    agents: entries.map(({ hostId, agent }) => toAgentData(hostId, agent)),
    places: new Map(
      entries.map(({ hostId, agent, project }) => [
        agentKey(hostId, agent.id),
        { project: project.projectName, workspace: project.workspaceName ?? "" },
      ]),
    ),
  };
}

/** 归档会话，子会话由 Paseo 一起归档，在跑的会停下。 */
export async function archiveAgent(agent: AgentData) {
  await getPaseoClient(agent.hostId).agents.ref(agent.id).archive();
}

/**
 * 插件接口不能改会话名字，所以在会话那台机器上开个临时终端，跑一下 Paseo 自己的改名命令，跑完终端自己就关。
 * 等到新名字传回来才算改好。
 */
export async function renameAgent(agent: AgentData, name: string) {
  const renamed = () => findAgent(agentKey(agent.hostId, agent.id))?.title === name;
  if (renamed()) return;
  if (!agent.workspaceId) throw new Error("这个会话没有工作区");
  await getPaseoClient(agent.hostId).terminals.create({
    workspaceId: agent.workspaceId,
    name: "改名字",
    command: "paseo",
    args: ["agent", "update", agent.id, `--name=${name}`],
  });
  for (let i = 0; i < 100 && !renamed(); i++) await new Promise<void>((resolve) => setTimeout(resolve, 100));
  if (!renamed()) throw new Error("没改成：那台机器没有回应");
}

function patchMark(agent: AgentData, mark: unknown) {
  const agents = hosts.get(agent.hostId)?.agents;
  const current = agents?.get(agent.id);
  if (!agents || !current) return;
  agents.set(agent.id, { ...current, metadata: { ...current.metadata, [REVIEW_KEY]: mark } });
  changed(true);
}

/** 在同一个工作区里再开一个会话，模型和权限模式跟着现在这个走。返回新会话的 key。 */
export async function createSibling(agent: AgentData): Promise<string> {
  if (!agent.workspaceId) throw new Error("这个会话没有工作区");
  const created = await getPaseoClient(agent.hostId)
    .workspaces.ref(agent.workspaceId)
    .agents.create({
      config: {
        provider: agent.model ? `${agent.provider}/${agent.model}` : agent.provider,
        ...(agent.modeId ? { modeId: agent.modeId } : {}),
        ...(agent.thinkingOptionId ? { thinkingOptionId: agent.thinkingOptionId } : {}),
      },
    });
  const key = agentKey(agent.hostId, created.id);
  // 等它进了列表再返回，不然界面上找不到这个会话。
  for (let i = 0; i < 50 && !findAgent(key); i++) await new Promise<void>((resolve) => setTimeout(resolve, 100));
  if (!findAgent(key)) throw new Error("会话建好了，但列表还没更新");
  return key;
}

/** 新开的会话一句话都没说就关了，顺手归档。等几秒再看，免得刚发出第一句就关掉时误收。 */
export function discardIfBlank(key: string) {
  setTimeout(() => {
    const agent = findAgent(key);
    if (!agent || !isBlank(agent)) return;
    void getPaseoClient(agent.hostId).agents.ref(agent.id).archive().catch(() => {});
  }, 5000);
}

function findAgent(key: string): AgentData | undefined {
  return snapshot.agents.find((item) => agentKey(item.hostId, item.id) === key);
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
