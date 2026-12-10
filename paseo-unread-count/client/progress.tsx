import { Icon } from "@getpaseo/plugin/client/ui";
import { View } from "react-native";
import type { AgentData, ProgressLine } from "./board-model.ts";
import { useProgress } from "./timeline.ts";
import { Label, useColors } from "./ui-bits.tsx";

const ICONS: Record<ProgressLine["kind"], string> = { think: "Brain", say: "MessageCircle", tool: "Wrench" };

/** 在跑的会话最近三步：想了什么、说了什么、动了什么工具。 */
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
