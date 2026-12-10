import { Text } from "react-native";
import { type CardPlace, PLACE_KINDS, type PlaceKind, tagColors } from "./board-model.ts";

/** 深浅主题下配白字都看得清。不用红色，免得跟出错混。 */
const PALETTE = ["#2563eb", "#15803d", "#c2410c", "#7c3aed", "#be185d", "#0f766e", "#92400e", "#a21caf", "#475569", "#4d7c0f"];

export interface Tag {
  text: string;
  color: string;
}

/** 给每个机器、项目、工作区的名字定颜色；返回某张卡片该突出哪几个。 */
export function tagger(places: readonly CardPlace[], kinds: readonly PlaceKind[]): (place: CardPlace) => Tag[] {
  const shown = PLACE_KINDS.filter((kind) => kinds.includes(kind)).map(
    (kind) => [kind, tagColors(places.map((place) => place[kind]), PALETTE.length)] as const,
  );
  return (place) =>
    shown.filter(([kind]) => place[kind]).map(([kind, colors]) => ({ text: place[kind], color: PALETTE[colors.get(place[kind]) ?? 0]! }));
}

/** 接在名字前面的彩色小块。写在同一段文字里，长名字换行时不会被挤窄。 */
export function TagText({ tag: { text, color } }: { tag: Tag }) {
  const short = text.length > 16 ? `${text.slice(0, 15)}…` : text;
  return (
    <>
      <Text style={{ backgroundColor: color, color: "#fff", fontSize: 11, fontWeight: "600", borderRadius: 4 }}>
        {` ${short.replaceAll(" ", " ")} `}
      </Text>{" "}
    </>
  );
}
