import { memo } from "react";
import { Pressable, View } from "react-native";
import { type Alert, ALERT_LABELS, type Card, contextPercent, timeText, titleOf } from "./board-model.ts";
import { useCardDrag } from "./card-drag.tsx";
import { ContextRing } from "./context-ring.tsx";
import { Button, type Colors, Label, useColors } from "./ui-bits.tsx";

export const ALERT_COLORS: Record<Alert["kind"], keyof Colors> = {
  ask: "statusWarning",
  error: "statusDanger",
  retry: "statusWarning",
};

/** 一张卡：标题、一行状态、上下文用量、聊天按钮。要批准、出错、等待重试的多一行醒目的说明。 */
export const CardView = memo(function CardView({
  card,
  where,
  selected,
  now,
  onOpen,
  onHold,
}: {
  card: Card;
  /** 在哪个项目、工作区；分了组就不用再写。 */
  where: string;
  selected: boolean;
  now: number;
  onOpen(agentKey: string): void;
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
  const time = timeText(card, now);
  return (
    <View
      {...drag.handlers}
      testID={`board-card-${agent.id}`}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 2,
        paddingRight: 6,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: selected ? colors.accent : alert ? colors[ALERT_COLORS[alert.kind]] : colors.border,
        backgroundColor: selected ? colors.surface2 : colors.surface1,
      }}
    >
      <Pressable
        onPress={open}
        onLongPress={onHold && card.column !== "running" ? () => onHold(card) : undefined}
        style={{ flex: 1, minWidth: 0, gap: 3, paddingVertical: 10, paddingLeft: 12 }}>
        <Label size={13} weight="600" lines={2}>
          {titleOf(agent)}
        </Label>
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
        {where || time ? (
          <View style={{ flexDirection: "row", gap: 8 }}>
            {where ? (
              <Label size={11} color="foregroundMuted" lines={1} style={{ flexShrink: 1 }}>
                {where}
              </Label>
            ) : null}
            {time ? (
              <Label size={11} color="foregroundMuted" lines={1} style={{ flexShrink: 0 }}>
                {time}
              </Label>
            ) : null}
          </View>
        ) : null}
      </Pressable>
      {percent === null ? null : <ContextRing percent={percent} />}
      <Button tone="ghost" icon="MessageSquare" hint="打开聊天" onPress={open} />
    </View>
  );
});
