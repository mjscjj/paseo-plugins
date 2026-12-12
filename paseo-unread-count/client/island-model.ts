import type { IslandReport } from "../shared/island.ts";
import type { StoreSnapshot } from "./agent-store.ts";
import type { Host } from "./hosts.ts";
import { agentKey, ALERT_LABELS, type Card, type CardPlace, titleOf, toBoard } from "./board-model.ts";

export function unavailableHosts(hosts: readonly Host[], excluded: readonly string[], states: StoreSnapshot["hosts"]) {
  return hosts
    .filter(({ serverId, status }) => !excluded.includes(serverId) &&
      (status !== "online" || states[serverId]?.status !== "ready"))
    .map((host) => host.label);
}

export function islandReport(cards: readonly Card[], places: ReadonlyMap<string, CardPlace>, unavailable: string[]): IslandReport {
  const { running, review, done } = toBoard(cards);
  const entry = ({ agent, alert, key }: Card) => {
    const place = places.get(agentKey(agent.hostId, agent.workspaceId ?? ""));
    const [hostId, agentId] = (alert?.agentKey ?? key).split("/");
    return {
      title: titleOf(agent),
      where: place ? [place.host, place.project].filter(Boolean).join(" · ") : "",
      alert: alert ? ALERT_LABELS[alert.kind] : null,
      link: `paseo://h/${encodeURIComponent(hostId!)}/agent/${encodeURIComponent(agentId!)}`,
    };
  };
  const alertsFirst = (a: Card, b: Card) => Number(!!b.alert) - Number(!!a.alert);
  return {
    running: running.slice().sort(alertsFirst).map(entry),
    review: review.slice().sort(alertsFirst).map(entry),
    done: done.map(entry),
    unavailable,
  };
}
