import { Icon } from "@getpaseo/plugin/client/ui";
import { View } from "react-native";
import type { AgentData, BackgroundLine, ProgressLine } from "./board-model.ts";
import { useBackground, useProgress } from "./timeline.ts";
import { Label, useColors } from "./ui-bits.tsx";

const ICONS: Record<ProgressLine["kind"], string> = { say: "MessageCircle", tool: "Wrench" };

/** 在跑的会话最近说的三句话，再加正在动的工具。 */
export function Progress({ agent }: { agent: AgentData }) {
  const colors = useColors();
  const lines = useProgress(agent);
  if (lines.length === 0) return null;
  return (
    <View testID="board-progress" style={{ gap: 2, paddingTop: 3 }}>
      {lines.map((line, index) => (
        <View key={index} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Icon name={ICONS[line.kind]} size={11} color={colors.foregroundMuted} />
          <Label size={12} color={line.kind === "say" ? "foreground" : "foregroundMuted"} lines={1} style={{ flex: 1 }}>
            {line.text}
          </Label>
        </View>
      ))}
    </View>
  );
}

const ICON_OF: Record<string, string> = { agent: "Bot", monitor: "Radar", heartbeat: "AlarmClock" };

/** 会话自己停了也还在的东西，一样一行，带颜色。 */
export function StillThere({ kind, text }: BackgroundLine) {
  const colors = useColors();
  return (
    <View testID={`board-${kind}`} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
      <Icon name={ICON_OF[kind] ?? "Terminal"} size={11} color={colors.statusSuccess} />
      <Label size={11} color="statusSuccess" lines={1} style={{ flex: 1 }}>
        {text}
      </Label>
    </View>
  );
}

/** 留在后台的脚本、监视、定时任务。 */
export function Background({ agent }: { agent: AgentData }) {
  return useBackground(agent).map((line) => <StillThere key={line.kind} {...line} />);
}
