import { agentIndicator, agentKey, type AgentData, type Card } from "./board-model.ts";

export interface Counts {
  running: number;
  unseen: number;
}

export function sumCounts(items: Iterable<Counts | undefined>): Counts {
  const total = { running: 0, unseen: 0 };
  for (const item of items) {
    if (!item) continue;
    total.running += item.running;
    total.unseen += item.unseen;
  }
  return total;
}

export function isUnseen(agent: AgentData): boolean {
  return agentIndicator(agent) === "attention" && agent.requiresAttention && agent.attentionReason === "finished";
}

/** 两边都数主会话，子会话还在干时归主会话一次。待看只数本轮跑完还没打开的会话。 */
export function workspaceCounts(cards: readonly Card[], visible?: ReadonlySet<string>): Map<string, Counts> {
  const counts = new Map<string, Counts>();
  for (const { key, agent, column, working, alert } of cards) {
    if (agent.parentKey || !agent.workspaceId || (visible && !visible.has(key))) continue;
    const running = column === "running" && working.length > 0 && !alert && agentIndicator(agent) !== "failed";
    const unseen = column === "review" && isUnseen(agent);
    if (!running && !unseen) continue;
    const id = agentKey(agent.hostId, agent.workspaceId);
    const item = counts.get(id) ?? { running: 0, unseen: 0 };
    item[running ? "running" : "unseen"]++;
    counts.set(id, item);
  }
  return counts;
}

/** Paseo 同一项目可能跨主机合并。同机有重名的项目键时，侧栏按主机和项目 ID 区分。 */
export function projectRows(host: string, projects: readonly { projectId: string; projectKey?: string }[]) {
  const seen = new Map<string, number>();
  for (const { projectKey } of projects) if (projectKey) seen.set(projectKey, (seen.get(projectKey) ?? 0) + 1);
  return projects.map(({ projectId, projectKey }) => {
    const id = JSON.stringify([host, projectId]);
    return [id, projectKey && seen.get(projectKey) === 1 ? projectKey : id] as const;
  });
}
