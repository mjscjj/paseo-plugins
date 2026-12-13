import { Icon } from "@getpaseo/plugin/client/ui";
import { Fragment, type ReactNode, type RefObject, useRef, useState } from "react";
import { PanResponder, Pressable, View, type ViewStyle } from "react-native";
import { type ColumnId, dragColumns, PANE_IDS, type PaneId, STRIP } from "./board-model.ts";
import { Label, useColors } from "./ui-bits.tsx";

const HANDLE = 12;

/** 并排的几列（最右边是目录），拖分隔线调宽窄；收起的列只剩一条竖条，点一下恢复。 */
export function Columns({
  widths,
  onChange,
  strip,
  columns,
  over,
  children,
}: {
  /** 各列的相对宽度，0 是收起。 */
  widths: readonly number[];
  onChange(widths: number[]): void;
  strip(id: PaneId): { icon: string; title: string; count: number | null };
  columns: RefObject<Partial<Record<ColumnId, View | null>>>;
  /** 正把卡片拖到哪一列上面。 */
  over: ColumnId | null;
  /** collapse 为 undefined 时不能再收了：至少留一列。 */
  children(id: PaneId, collapse?: () => void): ReactNode;
}) {
  const total = useRef(0);
  const [dragged, setDragged] = useState<number[] | null>(null);
  const colors = useColors();
  const current = dragged ?? widths;
  const open = current.filter((width) => width > 0);
  const average = open.reduce((sum, width) => sum + width, 0) / open.length;
  const set = (index: number, width: number) => onChange(widths.map((old, i) => (i === index ? width : old)));

  /** 现在每列实际多少像素。 */
  const pixels = () => {
    const free = total.current - HANDLE * (current.length - 1) - STRIP * (current.length - open.length);
    return current.map((width) => (width > 0 ? (width / (average * open.length)) * free : STRIP));
  };
  return (
    <View
      style={{ flex: 1, minHeight: 0, flexDirection: "row", marginHorizontal: 16 }}
      onLayout={(event) => {
        total.current = event.nativeEvent.layout.width;
      }}
    >
      {PANE_IDS.map((id, index) => (
        <Fragment key={id}>
          {index > 0 ? (
            <Handle
              start={pixels}
              onMove={(from, dx) => setDragged(dragColumns(from, index - 1, dx))}
              onEnd={(from, dx) => {
                setDragged(null);
                if (dx !== 0) onChange(dragColumns(from, index - 1, dx));
              }}
            />
          ) : null}
          <View
            ref={(view) => {
              // 卡片只能拖进卡片列，目录不收。
              if (id !== "tree") columns.current[id] = view;
            }}
            collapsable={false}
            style={{
              minHeight: 0,
              borderRadius: 10,
              ...(current[index]! > 0 ? { flexGrow: current[index]!, flexShrink: 1, flexBasis: 0, minWidth: 0 } : null),
              ...(over === id ? { backgroundColor: colors.surface2 } : null),
            }}
          >
            {current[index]! > 0 ? (
              children(id, open.length > 1 ? () => set(index, 0) : undefined)
            ) : (
              <Strip {...strip(id)} onPress={() => set(index, average)} />
            )}
          </View>
        </Fragment>
      ))}
    </View>
  );
}

function Handle(props: {
  start(): number[];
  onMove(from: number[], dx: number): void;
  onEnd(from: number[], dx: number): void;
}) {
  const colors = useColors();
  const [active, setActive] = useState(false);
  const latest = useRef(props);
  latest.current = props;
  const from = useRef<number[]>([]);
  const [pan] = useState(() => {
    const end = (dx: number) => {
      setActive(false);
      latest.current.onEnd(from.current, dx);
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        from.current = latest.current.start();
        setActive(true);
      },
      onPanResponderMove: (_event, { dx }) => latest.current.onMove(from.current, dx),
      onPanResponderRelease: (_event, { dx }) => end(dx),
      onPanResponderTerminate: (_event, { dx }) => end(dx),
    });
  });
  return (
    <View
      {...pan.panHandlers}
      accessibilityLabel="拖动调整列宽"
      testID="board-resize"
      // 网页和桌面端的鼠标样式，RN 的类型里没有。
      style={{ width: HANDLE, alignItems: "center", cursor: "col-resize" } as unknown as ViewStyle}
    >
      <View style={{ flex: 1, width: active ? 2 : 1, backgroundColor: active ? colors.accent : colors.border }} />
    </View>
  );
}

function Strip({ icon, title, count, onPress }: { icon: string; title: string; count: number | null; onPress(): void }) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`展开${title}`}
      onPress={onPress}
      style={{ flex: 1, width: STRIP, alignItems: "center", gap: 8, paddingVertical: 10, borderRadius: 10, backgroundColor: colors.surface1 }}
    >
      <Icon name={icon} size={14} color={colors.foregroundMuted} />
      <Label weight="600" color="foregroundMuted">
        {count}
      </Label>
      <Label weight="600" style={{ width: 13, textAlign: "center" }}>
        {title}
      </Label>
    </Pressable>
  );
}
