import { type ReactNode, useRef, useState } from "react";
import { PanResponder, View, type ViewStyle } from "react-native";
import { useColors } from "./ui-bits.tsx";

/** 浮层最窄多宽；最宽时看板左边至少还露出这么多。 */
const NARROWEST = 360;
const BOARD_LEFT = 160;

/**
 * 电脑上右侧聊天浮层的外框。按住左边缘左右拖调宽窄，松手记住（每台设备各记各的）；没拖过用默认的 58%。
 */
export function DrawerFrame({
  width,
  boardWidth,
  onWidth,
  children,
}: {
  /** 记住的宽度（像素），null 是默认。 */
  width: number | null;
  /** 整个看板多宽，用来限制浮层别把看板全盖住。 */
  boardWidth: number;
  onWidth(width: number): void;
  children: ReactNode;
}) {
  const colors = useColors();
  /** 浮层现在实际多宽，拖的起点。 */
  const current = useRef(0);
  const [dragged, setDragged] = useState<number | null>(null);
  const [hover, setHover] = useState(false);
  const latest = useRef({ onWidth, boardWidth });
  latest.current = { onWidth, boardWidth };
  const from = useRef(0);
  const clamp = (value: number) => Math.round(Math.max(NARROWEST, Math.min(value, latest.current.boardWidth - BOARD_LEFT)));
  const [pan] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        from.current = current.current;
        setDragged(current.current);
      },
      onPanResponderMove: (_event, { dx }) => setDragged(clamp(from.current - dx)),
      onPanResponderRelease: (_event, { dx }) => {
        setDragged(null);
        if (dx !== 0) latest.current.onWidth(clamp(from.current - dx));
      },
      onPanResponderTerminate: () => setDragged(null),
    }),
  );
  // 看板宽度还没量出来（0）时先照记住的来。
  const shown = dragged ?? (width === null ? null : boardWidth > 0 ? Math.min(width, Math.max(NARROWEST, boardWidth - BOARD_LEFT)) : width);
  const active = dragged !== null || hover;
  return (
    <View
      onLayout={(event) => {
        current.current = event.nativeEvent.layout.width;
      }}
      style={
        {
          position: "absolute",
          top: 0,
          right: 0,
          bottom: 0,
          ...(shown === null ? { width: "58%", minWidth: 420, maxWidth: 860 } : { width: shown }),
          borderLeftWidth: 1,
          borderColor: colors.border,
          boxShadow: "-8px 0 28px rgba(0, 0, 0, 0.18)",
          // 拖的时候别顺手选中聊天里的字。
          ...(dragged !== null ? { userSelect: "none" } : null),
        } as ViewStyle
      }
    >
      {children}
      <View
        {...pan.panHandlers}
        accessibilityLabel="拖动调整聊天浮层宽度"
        testID="board-drawer-resize"
        onPointerEnter={() => setHover(true)}
        onPointerLeave={() => setHover(false)}
        // 网页和桌面端的鼠标样式，RN 的类型里没有。
        style={{ position: "absolute", top: 0, bottom: 0, left: -5, width: 10, alignItems: "center", cursor: "col-resize", zIndex: 2 } as unknown as ViewStyle}
      >
        <View style={{ flex: 1, width: active ? 2 : 0, backgroundColor: colors.accent }} />
      </View>
    </View>
  );
}
