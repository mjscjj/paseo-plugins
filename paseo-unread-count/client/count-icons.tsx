import { Icon } from "@getpaseo/plugin/client/ui";
import { View } from "react-native";
import type { Counts } from "./session-counts.ts";
import { Label, RunningIndicator, useColors } from "./ui-bits.tsx";

export function CountIcons({ counts }: { counts?: Counts }) {
  const colors = useColors();
  if (!counts || !(counts.running || counts.unseen)) return null;
  const label = `运行中 ${counts.running}，待看 ${counts.unseen}`;
  return (
    <View
      accessibilityLabel={label}
      ref={(view) => (view as unknown as { setAttribute?(name: string, value: string): void } | null)?.setAttribute?.("title", label)}
      style={{ flexDirection: "row", alignItems: "center", flexShrink: 0, gap: 6 }}
    >
      {counts.running > 0 ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 1 }}>
          <RunningIndicator />
          <Label size={12} weight="600">{counts.running}</Label>
        </View>
      ) : null}
      {counts.unseen > 0 ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}>
          <Icon name="Eye" size={13} color={colors.statusSuccess} />
          <Label size={12} color="statusSuccess">{counts.unseen}</Label>
        </View>
      ) : null}
    </View>
  );
}
