import { Icon } from "@getpaseo/plugin/client/ui";
import { memo } from "react";
import { Pressable, View } from "react-native";
import { type AgentData, modelText, type Alert, ALERT_LABELS, type Card, type CardPlace, contextPercent, isActive, isLongRunning, isWorking, subagentsText, timeText, titleOf } from "./board-model.ts";
import { useCardDrag } from "./card-drag.tsx";
import { CompactAgent } from "./compact.tsx";
import { ContextRing } from "./context-ring.tsx";
import { Background, Progress, StillThere } from "./progress.tsx";
import { type Tag, TagText } from "./tags.tsx";
import { useEndedAt, useSpawned } from "./timeline.ts";
import { type Colors, Label, TinyButton, useColors } from "./ui-bits.tsx";

export const ALERT_COLORS: Record<Alert["kind"], keyof Colors> = {
  ask: "statusWarning",
  error: "statusDanger",
  retry: "statusWarning",
};

/** 一张卡：名字、在哪、用的哪家哪个模型、跑了多久、上下文用量；点哪里都是打开聊天。要批准、出错、等待重试的多一行醒目的说明；在跑的多三行过程。 */
export const CardView = memo(function CardView({
  card,
  place,
  tagsOf,
  where,
  selected,
  now,
  onOpen,
  onRename,
  onArchive,
  onHold,
}: {
  card: Card;
  place: CardPlace;
  /** 名字前面突出显示哪几样。 */
  tagsOf(place: CardPlace): Tag[];
  /** 没突出显示的写在名字下面；分了组就不用再写。 */
  where: string;
  selected: boolean;
  now: number;
  onOpen(agentKey: string): void;
  onRename(agent: AgentData): void;
  onArchive(agent: AgentData): void;
  /** 手机上没法拖，长按代替。 */
  onHold?: (card: Card) => void;
}) {
  const colors = useColors();
  const { agent, alert, parent } = card;
  const drag = useCardDrag(card);
  const percent = contextPercent(agent);
  const open = () => {
    if (!drag.wasDragged()) onOpen(alert?.agentKey ?? card.key);
  };
  const time = timeText(card, now, useEndedAt(agent));
  const family = [agent, ...card.children];
  const working = family.find(isActive) ?? family.find(isWorking);
  const subagents = subagentsText(card, useSpawned(agent));
  const long = isLongRunning(card, now);
  return (
    <View
      {...drag.handlers}
      testID={`board-card-${agent.id}`}
      style={{
        borderRadius: 10,
        borderWidth: 1,
        borderColor: selected ? colors.accent : alert ? colors[ALERT_COLORS[alert.kind]] : colors.border,
        backgroundColor: selected ? colors.surface2 : colors.surface1,
      }}
    >
      <Pressable
        onPress={open}
        onLongPress={onHold && (card.column === "review" || card.column === "done") ? () => onHold(card) : undefined}
        style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 10, paddingHorizontal: 12 }}
      >
        <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
          <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 2 }}>
            <Label size={13} weight="600" lines={1} style={{ flexShrink: 1, minWidth: 0 }}>
              {tagsOf(place).map((tag, index) => (
                <TagText key={index} tag={tag} />
              ))}
              {titleOf(agent)}
            </Label>
            {agent.archivedAt ? null : (
              <>
                <TinyButton icon="Pencil" hint="改名字" onPress={() => onRename(agent)} />
                <TinyButton icon="Archive" hint="归档" onPress={() => onArchive(agent)} />
              </>
            )}
          </View>
          {alert ? (
            <Label color={ALERT_COLORS[alert.kind]} lines={1}>
              {`${ALERT_LABELS[alert.kind]}：${alert.text}`}
            </Label>
          ) : null}
          {parent ? (
            <Label size={11} color="foregroundMuted" lines={1}>
              {`↳ 子 Agent，主会话：${titleOf(parent)}`}
            </Label>
          ) : null}
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Label size={11} color="foregroundMuted" lines={1} style={{ flexShrink: 1 }}>
              {where ? `${where} · ${modelText(agent)}` : modelText(agent)}
            </Label>
            {time ? (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 3, flexShrink: 0 }}>
                <Icon name="Clock" size={11} color={long ? colors.statusDanger : colors.foregroundMuted} />
                <Label size={11} color={long ? "statusDanger" : "foregroundMuted"} weight={long ? "600" : "400"} lines={1}>
                  {time}
                </Label>
              </View>
            ) : null}
          </View>
          {working ? <Progress agent={working} /> : null}
          {subagents ? <StillThere kind="agent" text={subagents.text} muted={!subagents.running} /> : null}
          {family.map((item) => (item.background > 0 ? <Background key={item.id} agent={item} /> : null))}
        </View>
        {percent === null ? null : (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            {agent.provider === "claude" && !agent.archivedAt ? (
              <CompactAgent hostId={agent.hostId} agentId={agent.id} running={isActive(agent)} colors={colors} />
            ) : null}
            <ContextRing percent={percent} />
          </View>
        )}
      </Pressable>
    </View>
  );
});
