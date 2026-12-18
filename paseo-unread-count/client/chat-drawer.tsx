import { AgentChat, Icon, ScrollView, useToast } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef } from "react";
import { Pressable, View } from "react-native";
import { createSibling, discardIfBlank, messageOf } from "./agent-store.ts";
import { type AgentData, agentIndicator, type CardPlace, keyOf, titleOf } from "./board-model.ts";
import { useOpenChat } from "./open-chat.ts";
import { Button, Label, RunningIndicator, TinyButton, useBusy, useColors } from "./ui-bits.tsx";

/**
 * 右侧浮层。聊天用 Paseo 自己的 AgentChat，跟会话标签页里是同一个组件，
 * 输入、插话、排队、停止、附件、审批都是原来的；它不带的标签栏（切会话、开新会话）在这里补上。
 */
export function ChatDrawer({
  agent,
  tabs,
  place,
  onOpenFull,
  onSelect,
  onArchive,
}: {
  agent: AgentData;
  /** 同一个工作区里的会话。 */
  tabs: readonly AgentData[];
  place: CardPlace;
  /** 旧版 App 没有跳转能力时为 undefined。 */
  onOpenFull?: () => void;
  onSelect(agentKey: string | null): void;
  onArchive(agent: AgentData): void;
}) {
  const colors = useColors();
  const toast = useToast();
  const [busy, run] = useBusy();
  const current = keyOf(agent);
  useOpenChat(current);

  // 在这里新开的会话，到关掉浮层都没说过话就收掉；切标签不收，草稿可能还没写完。
  const created = useRef(new Set<string>());
  useEffect(() => () => created.current.forEach(discardIfBlank), []);
  const openFull =
    onOpenFull &&
    (() => {
      created.current.delete(current);
      onOpenFull();
    });

  const addSession = () =>
    run(async () => {
      try {
        const key = await createSibling(agent);
        created.current.add(key);
        onSelect(key);
      } catch (error) {
        toast.error(`没开成新会话：${messageOf(error)}`);
      }
    });

  return (
    <View style={{ flex: 1, minWidth: 0, backgroundColor: colors.surface0 }} testID="board-chat">
      <View style={{ flexDirection: "row", alignItems: "center", gap: 4, paddingLeft: 14, paddingRight: 6, paddingTop: 2 }}>
        <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 8 }}>
          {agentIndicator(agent) === "running" ? <RunningIndicator labeled /> : null}
          <Label size={14} weight="600" lines={1} style={{ flexShrink: 1 }}>
            {titleOf(agent)}
          </Label>
          <Label size={11} color="foregroundMuted" lines={1} style={{ flexShrink: 1 }}>
            {[place.project, place.workspace, place.host].filter(Boolean).join(" · ")}
          </Label>
        </View>
        {openFull ? <Button tone="ghost" icon="Maximize2" hint="打开完整窗口" onPress={openFull} /> : null}
        <Button tone="ghost" icon="X" hint="关闭聊天" onPress={() => onSelect(null)} />
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingBottom: 4, borderBottomWidth: 1, borderColor: colors.border }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, flexShrink: 1 }} contentContainerStyle={{ gap: 4 }}>
          {tabs.map((tab) => (
            <Tab key={keyOf(tab)} agent={tab} selected={keyOf(tab) === current} onPress={() => onSelect(keyOf(tab))} onArchive={() => onArchive(tab)} />
          ))}
        </ScrollView>
        <Button tone="ghost" icon="Plus" hint="新会话" disabled={busy} onPress={addSession} />
      </View>
      <View style={{ flex: 1, minHeight: 0 }}>
        {typeof AgentChat === "function" ? (
          <AgentChat key={current} agentId={agent.id} hostId={agent.hostId} />
        ) : (
          <View style={{ padding: 20, gap: 12, alignItems: "flex-start" }}>
            <Label>这个版本的 App 不能在看板里显示聊天，更新 App 后就有了。</Label>
            {openFull ? <Button label="打开完整窗口" onPress={openFull} /> : null}
          </View>
        )}
      </View>
    </View>
  );
}

function Tab({ agent, selected, onPress, onArchive }: { agent: AgentData; selected: boolean; onPress(): void; onArchive(): void }) {
  const colors = useColors();
  const state = agentIndicator(agent);
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 5,
        maxWidth: 200,
        minHeight: 30,
        paddingLeft: 10,
        paddingRight: 5,
        borderRadius: 7,
        backgroundColor: selected ? colors.surface2 : "transparent",
      }}
    >
      {state === "running" ? (
        <RunningIndicator />
      ) : state === "needs_input" ? (
        <Icon name="BellRing" size={13} color={colors.statusWarning} />
      ) : state === "failed" ? (
        <Icon name="CircleAlert" size={13} color={colors.statusDanger} />
      ) : (
        <Icon name="Bot" size={13} color={colors.foregroundMuted} />
      )}
      <Label lines={1} color={selected ? "foreground" : "foregroundMuted"} style={{ flexShrink: 1 }}>
        {titleOf(agent)}
      </Label>
      {agent.archivedAt ? null : <TinyButton icon="Archive" hint="归档" onPress={onArchive} />}
    </Pressable>
  );
}
