import { getPaseoClient } from "@getpaseo/plugin/client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useRef } from "react";
import { type AgentData, type BackgroundLine, backgroundLines, isActive, keyOf, type ProgressLine, progressLines } from "./board-model.ts";

/** 读卡片要用的几样东西。只读，不会改动会话。 */

/** 最后一条记录的时间，也就是这一轮跑到什么时候；在跑的不用读。 */
export function useEndedAt(agent: AgentData): string | null {
  const { data } = useQuery({
    queryKey: ["ended", keyOf(agent), agent.updatedAt],
    queryFn: async () => (await readTail(agent, 1)).entries.at(-1)?.timestamp ?? null,
    // 没有发话时间的（从别处导入的会话）算不出来，去读还会把它打开。
    enabled: !isActive(agent) && agent.lastUserMessageAt !== null,
    placeholderData: keepPreviousData,
    staleTime: Infinity,
    gcTime: Infinity,
  });
  return data ?? null;
}

/** 在跑的会话最近在干什么，每 3 秒看一次，会话没动静就不重读。 */
export function useProgress(agent: AgentData): ProgressLine[] {
  const last = useRef<{ at: string; lines: ProgressLine[] } | null>(null);
  const { data } = useQuery({
    queryKey: ["progress", keyOf(agent), agent.lastUserMessageAt],
    queryFn: async () => {
      if (last.current?.at !== agent.updatedAt) {
        const { entries, hasOlder } = await readTail(agent, 30);
        last.current = { at: agent.updatedAt, lines: progressLines(entries.map((entry) => entry.item), hasOlder) };
      }
      return last.current.lines;
    },
    refetchInterval: 3000,
  });
  return data ?? [];
}

/** 会话留在后台的脚本、监视、定时任务。 */
export function useBackground(agent: AgentData): BackgroundLine[] {
  const { data } = useQuery({
    queryKey: ["background", keyOf(agent), agent.background, agent.status],
    queryFn: async () => backgroundLines(await getPaseoClient(agent.hostId).agents.ref(agent.id).backgroundWork.list()),
    enabled: agent.background > 0,
    placeholderData: keepPreviousData,
  });
  return agent.background > 0 ? (data ?? []) : [];
}

function readTail(agent: AgentData, limit: number) {
  return getPaseoClient(agent.hostId).agents.ref(agent.id).timeline.refetch({ direction: "tail", limit });
}
