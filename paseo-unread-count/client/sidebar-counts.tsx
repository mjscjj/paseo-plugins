/// <reference lib="dom" />
import { getPaseoClient, useHosts, useWorkspaces } from "@getpaseo/plugin/client";
import { useQueries } from "@tanstack/react-query";
import { useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { View } from "react-native";
import { agentKey, type Card } from "./board-model.ts";
import { CountIcons } from "./count-icons.tsx";
import { type Counts, projectRows, sumCounts, workspaceCounts } from "./session-counts.ts";

// 侧栏入口已经订阅全部会话。工作区徽标来自各主机的插件，只共享数字，不让每个工作区再订阅一次。
interface Shared {
  workspaces: ReadonlyMap<string, Counts>;
  listeners: Set<() => void>;
}
const key = Symbol.for("unread-count.workspace-counts");
const shared = ((globalThis as unknown as Record<symbol, Shared | undefined>)[key] ??= { workspaces: new Map(), listeners: new Set() });

function subscribe(listener: () => void) {
  shared.listeners.add(listener);
  return () => void shared.listeners.delete(listener);
}

export function useWorkspaceCounts(host: string, workspace: string) {
  const id = agentKey(host, workspace);
  return useSyncExternalStore(subscribe, () => shared.workspaces.get(id));
}

export function SidebarCounts({ cards, web }: { cards: readonly Card[]; web: boolean }) {
  const counts = useMemo(() => workspaceCounts(cards), [cards]);
  useLayoutEffect(() => {
    if (web) return;
    shared.workspaces = counts;
    for (const listener of shared.listeners) listener();
  }, [web, counts]);
  return web ? <ProjectCounts counts={counts} /> : null;
}

function ProjectCounts({ counts }: { counts: ReadonlyMap<string, Counts> }) {
  const online = useHosts().filter((host) => host.status === "online").map((host) => host.serverId);
  const groups = useWorkspaces({
    hosts: online,
    where: (item) => item.archivingAt == null && !item.background,
    groupBy: (item) => JSON.stringify([item.hostId, item.projectId]),
  });
  // 各机单独读项目键，一台慢或断线时，其他机器的项目照常显示。
  const projects = useQueries({
    queries: online.map((host) => ({
      queryKey: ["unread-count", "project-rows", host, groups.filter((g) => g.items[0]?.hostId === host).map((g) => g.key).sort()],
      queryFn: async () => projectRows(host, (await getPaseoClient(host).projects.list()).projects),
      staleTime: 60_000,
    })),
  });
  const keys = new Map(projects.flatMap((query) => query.data ?? []));
  const rows = new Map<string, Counts>();
  for (const group of groups) {
    const project = keys.get(group.key);
    for (const item of group.items) {
      const count = counts.get(agentKey(item.hostId, item.id));
      if (!count) continue;
      rows.set(`sidebar-workspace-title-${item.hostId}:${item.id}`, count);
      if (project) {
        const id = `sidebar-project-row-${project}`;
        rows.set(id, sumCounts([rows.get(id), count]));
      }
    }
  }
  return <SidebarSlots rows={rows} />;
}

// 原生项目行没有徽标接口。网页和桌面端把统计放在原名称旁边，不增加行高。
const selector = '[data-testid^="sidebar-project-row-"], [data-testid^="sidebar-workspace-title-"]';

function SidebarSlots({ rows }: { rows: ReadonlyMap<string, Counts> }) {
  const home = useRef<View>(null);
  const [targets, setTargets] = useState<HTMLElement[]>([]);
  useLayoutEffect(() => {
    const root = home.current as unknown as HTMLElement;
    const sidebar = root.closest('[data-testid="sidebar-project-workspace-list-scroll"]') ?? root.closest('[data-testid="sidebar-nav-scroll"]')?.parentElement;
    if (!sidebar) return;
    // 折叠、切换分组和拖动会替换行。只在行有变化时重新定位。
    const scan = () => setTargets(Array.from(sidebar.querySelectorAll<HTMLElement>(selector)));
    scan();
    const observer = new MutationObserver((changes) => {
      for (const change of changes) {
        if (change.type === "attributes" || [...Array.from(change.addedNodes), ...Array.from(change.removedNodes)].some(
          (node) => node instanceof Element && (node.matches(selector) || node.querySelector(selector)),
        )) return scan();
      }
    });
    observer.observe(sidebar, { childList: true, subtree: true, attributeFilter: ["data-testid"] });
    return () => observer.disconnect();
  }, []);
  return (
    <View ref={home} style={{ display: "none" }}>
      {targets.map((target) => {
        const id = target.dataset.testid!;
        const counts = rows.get(id);
        return counts ? <SidebarSlot key={id} target={target} counts={counts} /> : null;
      })}
    </View>
  );
}

function SidebarSlot({ target, counts }: { target: HTMLElement; counts: Counts }) {
  const ref = useRef<View>(null);
  useLayoutEffect(() => {
    const slot = ref.current as unknown as HTMLElement;
    const home = slot.parentElement!;
    if (target.dataset.testid?.startsWith("sidebar-project-row-")) target.lastElementChild?.before(slot);
    else target.after(slot);
    return () => { home.append(slot); };
  }, [target]);
  // 外壳留给 React 排序和卸载，只移动内层。
  return (
    <View>
      <View ref={ref} pointerEvents="none">
        <CountIcons counts={counts} />
      </View>
    </View>
  );
}
