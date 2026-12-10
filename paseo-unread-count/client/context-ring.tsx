import { Icon } from "@getpaseo/plugin/client/ui";
import { View } from "react-native";
import { type Colors, Label, useColors } from "./ui-bits.tsx";

const SIZE = 32;
const LENGTH = 2 * Math.PI * 14;

/** 上下文用了多少：绿、黄、红的分界跟 Paseo 输入框旁边那个一样（70、90）。 */
export function ContextRing({ percent }: { percent: number }) {
  const colors = useColors();
  const tone: keyof Colors = percent > 90 ? "statusDanger" : percent >= 70 ? "statusWarning" : "statusSuccess";
  const circle = `cx="16" cy="16" r="14" fill="none" stroke="currentColor" stroke-width="2.5"`;
  const arc = `stroke-dasharray="${((percent / 100) * LENGTH).toFixed(1)} ${LENGTH.toFixed(1)}" transform="rotate(-90 16 16)"`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><circle ${circle} stroke-opacity="0.2"/><circle ${circle} ${arc}/></svg>`;
  return (
    <View
      accessibilityLabel={`上下文用了 ${percent}%`}
      style={{ width: SIZE, height: SIZE, alignItems: "center", justifyContent: "center" }}
    >
      <View style={{ position: "absolute" }}>
        <Icon icon={{ svg }} size={SIZE} color={colors[tone]} />
      </View>
      <Label size={9} weight="600" color={tone}>
        {`${percent}%`}
      </Label>
    </View>
  );
}
