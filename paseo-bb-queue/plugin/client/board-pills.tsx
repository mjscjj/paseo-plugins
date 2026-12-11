import type { PluginChatFooterItemProps, PluginClientContext } from "@getpaseo/plugin/client";
import { Icon, Modal } from "@getpaseo/plugin/client/ui";
import { type ComponentType, useState, useSyncExternalStore } from "react";
import { Pressable, Text, View } from "react-native";
import { formatPillLabel as ccLabel, formatSheetTitle as ccTitle } from "./cc-composer.tsx";
import { useQueueSummaries as useCcSummaries } from "./cc-hooks.ts";
import { QueueManagerView as CcManager } from "./cc-queue-manager.tsx";
import { formatPillLabel as bbLabel, formatSheetTitle as bbTitle } from "./composer.tsx";
import { useQueueSummaries as useBbSummaries } from "./hooks.ts";
import { type QueueManagerViewProps, QueueManagerView as BbManager } from "./queue-manager.tsx";

/**
 * 会话看板（unread-count 插件）的聊天浮层里，Paseo 不显示输入框上方的小按钮，所以把 BB、CC 两个补在对话末尾。
 * 看板把正开着的会话写在这里；原窗口里有原来的小按钮，不重复显示。
 */
interface OpenChat {
  key: string | null;
  listeners: Set<() => void>;
}
const SHARED = Symbol.for("unread-count.open-chat");
const openChat = ((globalThis as unknown as Record<symbol, OpenChat | undefined>)[SHARED] ??= {
  key: null,
  listeners: new Set(),
});

function subscribe(listener: () => void) {
  openChat.listeners.add(listener);
  return () => void openChat.listeners.delete(listener);
}

export function contributeBoardPills(client: PluginClientContext): () => void {
  // 0.20.3 才有；旧版 App（手机上常见）没有就不补，不然整个插件在那台设备上都加载不起来。
  if (typeof client.addChatFooterItem !== "function") return () => {};
  return client.addChatFooterItem({ id: "board-pills", Component: BoardPills });
}

function BoardPills(props: PluginChatFooterItemProps) {
  const open = useSyncExternalStore(subscribe, () => openChat.key);
  return open === `${props.host.id}/${props.agentId}` ? <Pills {...props} /> : null;
}

function Pills(props: PluginChatFooterItemProps) {
  const bb = useBbSummaries(5_000).data?.find((item) => item.agentId === props.agentId);
  const cc = useCcSummaries().data?.find((item) => item.agentId === props.agentId);
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, paddingHorizontal: 8, paddingTop: 10 }}>
      <Pill {...props} icon="ListOrdered" queue={bb} label={bbLabel(bb)} title={bbTitle(bb)} Manager={BbManager} />
      <Pill {...props} icon="Clock" queue={cc} label={ccLabel(cc)} title={ccTitle(cc)} Manager={CcManager} />
    </View>
  );
}

function Pill({
  agentId,
  theme,
  icon,
  queue,
  label,
  title,
  Manager,
}: PluginChatFooterItemProps & {
  icon: string;
  queue: { count: number; paused: boolean } | undefined;
  label: string;
  title: string;
  Manager: ComponentType<QueueManagerViewProps>;
}) {
  const [open, setOpen] = useState(false);
  // 弹窗开着时队列清空了，也等人自己关。
  if (!open && !(queue && (queue.count > 0 || queue.paused))) return null;
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={title}
        onPress={() => setOpen(true)}
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
          minHeight: 32,
          maxWidth: "100%",
          paddingHorizontal: 12,
          borderRadius: 16,
          borderWidth: 1,
          borderColor: theme.colors.border,
          backgroundColor: theme.colors.surface1,
        }}
      >
        <Icon name={queue?.paused ? "Pause" : icon} size={14} color={theme.colors.foregroundMuted} />
        <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 13, color: theme.colors.foreground }}>
          {label}
        </Text>
      </Pressable>
      <Modal title={title} open={open} onOpenChange={setOpen}>
        <Modal.Content contentContainerStyle={{ padding: 16 }}>
          <Manager agentId={agentId} theme={theme} compact surface="popover" />
        </Modal.Content>
      </Modal>
    </>
  );
}
