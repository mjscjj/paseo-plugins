import { useWorkspaces } from "@getpaseo/plugin/client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { type Archived, readArchived, type StoreSnapshot, useAgentStore } from "./agent-store.ts";
import { type AgentData, agentKey, buildCards, type Card, type CardPlace } from "./board-model.ts";
import type { Host } from "./hosts.ts";
import type { View } from "./view-settings.ts";

/** 还在的会话和它们的卡片（没筛选过）。侧边栏和看板页共用。 */
export function useBoard(places: ReadonlyMap<string, CardPlace>, now: number, showChildren = false): {
  agents: readonly AgentData[];
  cards: readonly Card[];
  hostStates: StoreSnapshot["hosts"];
} {
  const { agents: all, hosts: hostStates } = useAgentStore();
  // 工作区已经归档、会话却还留着的，不算。
  const agents = useMemo(
    () => all.filter((agent) => agent.workspaceId !== null && places.has(agentKey(agent.hostId, agent.workspaceId))),
    [all, places],
  );
  const cards = useMemo(() => buildCards(agents, now, showChildren), [agents, now, showChildren]);
  return { agents, cards, hostStates };
}

const NONE: Archived = { agents: [], places: new Map() };

/** 归档了的会话，展开那一列才读；在用的会话多了或少了就重读。 */
export function useArchived(hosts: readonly Host[], active: number, enabled: boolean): { archived: Archived; loading: boolean } {
  const online = hosts.filter((host) => host.status === "online").map((host) => host.serverId);
  const { data, isLoading } = useQuery({
    queryKey: ["archived", online, active],
    queryFn: () => readArchived(online),
    enabled,
    placeholderData: keepPreviousData,
  });
  return { archived: (enabled && data) || NONE, loading: isLoading };
}

/**
 * 没被排除的、还在的工作区 → 项目名、工作区名、机器名。不在这里面的会话，看板一律当它不存在。useWorkspaces 只给引用，
 * 名字借分组标题带出来，省得为每个工作区各挂一个钩子。
 */
export function usePlaces(hosts: readonly Host[], view: View): ReadonlyMap<string, CardPlace> {
  const groups = useWorkspaces({
    where: (workspace) => workspace.archivingAt == null,
    groupBy: (workspace) => ({
      key: agentKey(workspace.hostId, workspace.id),
      title: JSON.stringify([workspace.projectDisplayName, workspace.title ?? workspace.name]),
    }),
  });
  return useMemo(() => {
    const labels = new Map(hosts.filter((host) => !view.excludedHosts.includes(host.serverId)).map((host) => [host.serverId, host.label]));
    return new Map(
      groups.flatMap((group) => {
        const host = labels.get(group.items[0]?.hostId ?? "");
        const [project = "", workspace = ""] = JSON.parse(group.title ?? "[]") as string[];
        return host === undefined || view.excludedProjects.includes(project) ? [] : [[group.key, { project, workspace, host }]];
      }),
    );
  }, [groups, hosts, view.excludedHosts.join(), view.excludedProjects.join()]);
}
