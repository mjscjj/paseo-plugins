import type { IslandReport } from "../shared/island.ts";
import { agentKey, ALERT_LABELS, type Card, type CardPlace, titleOf, toBoard } from "./board-model.ts";

export function islandReport(cards: readonly Card[], places: ReadonlyMap<string, CardPlace>): IslandReport {
  const { running, review, done } = toBoard(cards);
  const active = [...running, ...review].sort((a, b) => Number(!!b.alert) - Number(!!a.alert));
  return {
    running: running.length,
    review: review.length,
    done: done.length,
    alerts: active.filter((card) => card.alert).length,
    items: active.map(({ agent, alert, key, column }) => {
      const place = places.get(agentKey(agent.hostId, agent.workspaceId ?? ""));
      const [hostId, agentId] = (alert?.agentKey ?? key).split("/");
      return {
        title: titleOf(agent),
        where: place ? [place.host, place.project].filter(Boolean).join(" · ") : "",
        column: column === "running" ? "running" : "review",
        alert: alert ? ALERT_LABELS[alert.kind] : null,
        link: `paseo://h/${encodeURIComponent(hostId!)}/agent/${encodeURIComponent(agentId!)}`,
      };
    }),
  };
}
