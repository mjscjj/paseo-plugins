import type { PluginClientContext } from "@getpaseo/plugin/client";
import { useEffect, useSyncExternalStore } from "react";
import { islandRpc } from "../shared/island.ts";
import { askMachineName, useMachines } from "./hosts.ts";
import { islandReport, unavailableHosts } from "./island-model.ts";
import { useNow } from "./ui-bits.tsx";
import { useBoard, usePlaces } from "./use-board.ts";
import { useView } from "./view-settings.ts";

// Paseo 侧栏跟着选中的机器切换。只让本机的插件写文件，不能把会话列表广播给远端。
interface Local {
  client: PluginClientContext | null;
  listeners: Set<() => void>;
}
const key = Symbol.for("unread-count.island.local");
const local = ((globalThis as unknown as Record<symbol, Local | undefined>)[key] ??= { client: null, listeners: new Set() });
function setClient(client: PluginClientContext | null) {
  local.client = client;
  for (const listener of local.listeners) listener();
}
function subscribe(listener: () => void) {
  local.listeners.add(listener);
  return () => void local.listeners.delete(listener);
}

interface Desktop {
  platform: string;
  invoke(command: string): Promise<{ serverId: string }>;
}

export function addIsland(client: PluginClientContext, machine: Promise<{ serverId: string } | null>) {
  const desktop = (globalThis as { paseoDesktop?: Desktop }).paseoDesktop;
  if (!desktop?.invoke || desktop.platform !== "darwin") return () => {};
  let disposed = false;
  // 用独立的侧栏条目，即使当前选中的机器还没有新版看板也能同步。
  const remove = client.addSidebarFooterItem({ id: "island", title: "同步到小黑条", Component: IslandSync });
  // 启动时任一端的身份可能还没就绪。确认是远端就停止，绝不把列表发给它。
  let retry: ReturnType<typeof setTimeout> | undefined;
  async function identify(identity: typeof machine) {
    try {
      const server = await identity;
      const status = await desktop!.invoke("desktop_daemon_status");
      if (disposed) return;
      if (server?.serverId && status?.serverId) {
        if (server.serverId === status.serverId) setClient(client);
        return;
      }
    } catch { /* 桌面端正在启动 */ }
    if (!disposed) retry = setTimeout(() => void identify(askMachineName(client)), 5_000);
  }
  void identify(machine);
  return () => {
    disposed = true;
    clearTimeout(retry);
    remove();
    if (local.client === client) setClient(null);
  };
}

function IslandSync() {
  const client = useSyncExternalStore(subscribe, () => local.client);
  const [view] = useView();
  const hosts = useMachines();
  const places = usePlaces(hosts, view);
  const { cards, hostStates } = useBoard(places, useNow(), view.showChildren);
  const report = client && islandReport(cards, places, unavailableHosts(hosts, view.excludedHosts, hostStates));
  const signature = JSON.stringify(report);
  useEffect(() => {
    if (!client || !report) return;
    const send = () => void client.rpc(islandRpc, report).catch(() => {});
    send();
    const timer = setInterval(send, 30_000);
    return () => clearInterval(timer);
  }, [client, signature]);
  return null;
}
