import { memo } from "react";
import { Pressable, View } from "react-native";
import { type Alert, ALERT_LABELS, type Card, type CardPlace, timeText, titleOf } from "./board-model.ts";
import { Button, type Colors, Label, useColors } from "./ui-bits.tsx";

export const ALERT_COLORS: Record<Alert["kind"], keyof Colors> = {
  ask: "statusWarning",
  error: "statusDanger",
  retry: "statusWarning",
};

/** 一张卡：标题、一行状态、聊天按钮。要批准、出错、等待重试的多一行醒目的说明。 */
export const CardView = memo(function CardView({
  card,
  place,
  showHost,
  selected,
  now,
  onOpen,
}: {
  card: Card;
  place: CardPlace;
  showHost: boolean;
  selected: boolean;
  now: number;
  onOpen(agentKey: string): void;
}) {
  const colors = useColors();
  const { agent, alert } = card;
  const open = () => onOpen(alert?.agentKey ?? card.key);
  const where = [place.project, place.workspace, showHost ? place.host : null].filter(Boolean).join(" · ");
  const time = timeText(card, now);
  return (
    <View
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
      <Pressable onPress={open} style={{ flex: 1, minWidth: 0, gap: 3, paddingVertical: 10, paddingLeft: 12 }}>
        <Label size={13} weight="600" lines={2}>
          {titleOf(agent)}
        </Label>
        {alert ? (
          <Label color={ALERT_COLORS[alert.kind]} lines={1}>
            {`${ALERT_LABELS[alert.kind]}：${alert.text}`}
          </Label>
        ) : null}
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Label size={11} color="foregroundMuted" lines={1} style={{ flexShrink: 1 }}>
            {where}
          </Label>
          {time ? (
            <Label size={11} color="foregroundMuted" lines={1} style={{ flexShrink: 0 }}>
              {time}
            </Label>
          ) : null}
        </View>
      </Pressable>
      <Button tone="ghost" icon="MessageSquare" hint="打开聊天" onPress={open} />
    </View>
  );
});
