import {
  type PluginSidebarItemProps,
  type PluginWorkspaceRowBadgeItemProps,
  useAgents,
} from "@getpaseo/plugin/client";
import { SidebarRow, WorkspaceRowBadge } from "@getpaseo/plugin/client/ui";
import { useMachines } from "./hosts.ts";
import { useBoard, usePlaces } from "./use-board.ts";
import { BOARD_SCREEN_ID } from "./board-screen.tsx";
import { sidebarLabel } from "./board-model.ts";
import { agentUnreadKind } from "./rules.ts";
import { useNow } from "./ui-bits.tsx";
import { useView } from "./view-settings.ts";

/** 侧边栏最上面一行：看板入口，有要批准、出错、等待重试的就写在上面。 */
export function BoardSidebarItem({ currentScreen, openScreen }: PluginSidebarItemProps) {
  const [view] = useView();
  const { cards } = useBoard(usePlaces(useMachines(), view), useNow());
  return (
    <SidebarRow
      icon={cards.some((card) => card.alert) ? "BellRing" : "SquareKanban"}
      label={sidebarLabel(cards)}
      active={currentScreen?.screenId === BOARD_SCREEN_ID}
      onPress={() => openScreen({ screenId: BOARD_SCREEN_ID })}
    />
  );
}

/**
 * 工作区行上的「未看 N」。Paseo 只为插件所在主机的工作区渲染它，
 * 所以其他主机的工作区要在那台主机也装上插件才有。等审批 Paseo 本身已用状态点标出，这里只数完成和出错。
 */
export function UnreadWorkspaceBadge({ workspaceId, host }: PluginWorkspaceRowBadgeItemProps) {
  const errors = useAgents({
    hosts: [host.id],
    where: (a) => a.workspaceId === workspaceId && agentUnreadKind(a) === "error",
  }).length;
  const finished = useAgents({
    hosts: [host.id],
    where: (a) => a.workspaceId === workspaceId && agentUnreadKind(a) === "finished",
  }).length;
  const total = errors + finished;
  if (total === 0) return null;
  return (
    <WorkspaceRowBadge
      icon={errors > 0 ? "CircleAlert" : "Bell"}
      label={`未看 ${total}`}
      tone={errors > 0 ? "danger" : "info"}
      accessibilityLabel={`未看 ${total}（出错 ${errors}，完成 ${finished}）`}
    />
  );
}
