import type { PluginClientContext } from "@getpaseo/plugin/client";
import { disposeStore } from "./client/agent-store.ts";
import { BOARD_SCREEN_ID, BoardScreen } from "./client/board-screen.tsx";
import { CompactButton } from "./client/compact.tsx";
import { ContextCompact } from "./client/context-compact.tsx";
import { askMachineName } from "./client/hosts.ts";
import { addIsland } from "./client/island.ts";
import { BoardSidebarItem, UnreadWorkspaceBadge } from "./client/sidebar.tsx";

export default function contribute(client: PluginClientContext) {
  const machine = askMachineName(client);
  const removers = [
    addIsland(client, machine),
    client.addScreen({ id: BOARD_SCREEN_ID, title: "会话看板", Component: BoardScreen }),
    client.addSidebarHeaderItem({ id: "unread-count", title: "会话看板", Component: BoardSidebarItem }),
    client.addWorkspaceRowBadgeItem({
      id: "unread-count-badge",
      title: "未看数",
      icon: "Bell",
      Component: UnreadWorkspaceBadge,
    }),
    client.addComposerItem({ id: "compact-context", Component: CompactButton }),
    client.addChatFooterItem?.({ id: "context-details", Component: ContextCompact }) ?? (() => {}),
    client.addCommandCenterItem({
      id: "open-unread-overview",
      title: "打开会话看板",
      icon: "SquareKanban",
      keywords: ["board", "kanban", "看板", "未看", "验收", "审批"],
      context: "global",
      onSelect: ({ openScreen }) => openScreen({ screenId: BOARD_SCREEN_ID }),
    }),
  ];
  return () => {
    for (const remove of removers.reverse()) remove();
    disposeStore();
  };
}
