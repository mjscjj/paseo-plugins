import { Icon } from "@getpaseo/plugin/client/ui";
import { View } from "react-native";
import type { AgentData, BackgroundLine } from "./board-model.ts";
import { useBackground } from "./timeline.ts";
import { Label, useColors } from "./ui-bits.tsx";

const ICON_OF: Record<string, string> = { agent: "Bot", monitor: "Radar", heartbeat: "AlarmClock" };

/** 会话自己停了也还在的东西，一样一行，带颜色；已经没在跑的（比如子任务都跑完了）用灰色。 */
export function StillThere({ kind, text, muted }: BackgroundLine & { muted?: boolean }) {
  const colors = useColors();
  const color = muted ? "foregroundMuted" : "statusSuccess";
  return (
    <View testID={`board-${kind}`} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
      <Icon name={ICON_OF[kind] ?? "Terminal"} size={11} color={colors[color]} />
      <Label size={11} color={color} lines={1} style={{ flex: 1 }}>
        {text}
      </Label>
    </View>
  );
}

/** 留在后台的脚本、监视、定时任务。 */
export function Background({ agent }: { agent: AgentData }) {
  return useBackground(agent).map((line) => <StillThere key={line.kind} {...line} />);
}
