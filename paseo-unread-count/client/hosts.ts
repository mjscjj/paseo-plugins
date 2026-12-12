import { defineSettings } from "@getpaseo/plugin";
import { type PluginClientContext, type PluginHostSummary, useHosts, useSettings } from "@getpaseo/plugin/client";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { z } from "zod";
import { machineRpc } from "../shared/machine.ts";

/**
 * 机器的名字由那台机器自己报，所有设备看到的都一样；没报的用 App 里起的名字。
 * App 连着几台装了插件的机器，就有几份插件在跑，每份只问得到自己那台，所以问到的放在大家都看得到的地方。
 */
interface Shared {
  names: Readonly<Record<string, string>>;
  listeners: Set<() => void>;
}
const KEY = Symbol.for("unread-count.machines");
const shared = ((globalThis as unknown as Record<symbol, Shared | undefined>)[KEY] ??= { names: {}, listeners: new Set() });

export function askMachineName(client: PluginClientContext) {
  return client.rpc(machineRpc, {}).then(
    ({ serverId, name }) => {
      if (!name || shared.names[serverId] === name) return { serverId };
      shared.names = { ...shared.names, [serverId]: name };
      for (const listener of shared.listeners) listener();
      return { serverId };
    },
    () => null,
  );
}

/** 记住问到过的名字：没连上的机器、刚打开 App 的时候也用得上。 */
const savedNames = defineSettings({
  id: "machine-names",
  scope: "device",
  version: 1,
  schema: z.object({ names: z.record(z.string(), z.string()).default({}) }),
});

export type Host = PluginHostSummary;

export function useMachines(): readonly Host[] {
  const hosts = useHosts();
  const settings = useSettings(savedNames);
  const saved = settings.status === "ready" ? settings.values.names : null;
  const asked = useSyncExternalStore(subscribe, () => shared.names);
  const fresh = saved !== null && Object.entries(asked).some(([id, name]) => saved[id] !== name);
  useEffect(() => {
    if (fresh && settings.status === "ready") void settings.save({ names: { ...saved, ...asked } }, settings.revision);
  }, [fresh, asked]);
  return useMemo(
    () => hosts.map((host) => ({ ...host, label: asked[host.serverId] ?? saved?.[host.serverId] ?? host.label })),
    [hosts, saved, asked],
  );
}

function subscribe(listener: () => void) {
  shared.listeners.add(listener);
  return () => void shared.listeners.delete(listener);
}
