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
import { CountIcons } from "./count-icons.tsx";
import { SidebarCounts, useWorkspaceCounts } from "./sidebar-counts.tsx";
import { ColorsProvider, useNow } from "./ui-bits.tsx";
import { useView } from "./view-settings.ts";

/** 侧边栏最上面一行：看板入口，有要批准、出错、等待重试的就写在上面。 */
export function BoardSidebarItem({ currentScreen, openScreen, layout, theme }: PluginSidebarItemProps) {
  const [view] = useView();
  const { cards } = useBoard(usePlaces(useMachines(), view), useNow());
  return (
    <ColorsProvider value={theme.colors}>
      <SidebarCounts cards={cards} web={layout.platform === "web"} />
      <SidebarRow
        icon={cards.some((card) => card.alert) ? "BellRing" : "SquareKanban"}
        label={sidebarLabel(cards)}
        active={currentScreen?.screenId === BOARD_SCREEN_ID}
        onPress={() => openScreen({ screenId: BOARD_SCREEN_ID })}
      />
    </ColorsProvider>
  );
}

/**
 * 原生移动端的工作区统计和各端的「未看 N」。未看沿用 Paseo 标记，只数完成和出错。
 * Paseo 只为插件所在主机渲染这一行徽标。网页和桌面端的统计直接放在名称旁。
 */
export function UnreadWorkspaceBadge({ workspaceId, host, theme }: PluginWorkspaceRowBadgeItemProps) {
  const counts = useWorkspaceCounts(host.id, workspaceId);
  const errors = useAgents({
    hosts: [host.id],
    where: (a) => a.workspaceId === workspaceId && agentUnreadKind(a) === "error",
  }).length;
  const finished = useAgents({
    hosts: [host.id],
    where: (a) => a.workspaceId === workspaceId && agentUnreadKind(a) === "finished",
  }).length;
  const total = errors + finished;
  if (!counts && total === 0) return null;
  return (
    <ColorsProvider value={theme.colors}>
      <CountIcons counts={counts} />
      {total > 0 ? (
        <WorkspaceRowBadge
          icon={errors > 0 ? "CircleAlert" : "Bell"}
          label={`未看 ${total}`}
          tone={errors > 0 ? "danger" : "info"}
          accessibilityLabel={`未看 ${total}（出错 ${errors}，完成 ${finished}）`}
        />
      ) : null}
    </ColorsProvider>
  );
}
