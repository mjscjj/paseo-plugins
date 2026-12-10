import { createContext, type ReactNode, type RefObject, useContext, useMemo, useRef, useState } from "react";
import { PanResponder, View, type ViewStyle } from "react-native";
import { type Card, type ColumnId, titleOf } from "./board-model.ts";
import { Label, useColors } from "./ui-bits.tsx";

/** 把卡片在「已完成」和「等我验收」之间拖。手机上一次只看得到一列，不用这个。 */
interface DragApi {
  start(card: Card, x: number, y: number): void;
  move(x: number, y: number): void;
  end(drop: boolean): void;
}
const DragContext = createContext<DragApi | null>(null);

type Box = { x: number; y: number; width: number };
type Ghost = { card: Card; x: number; y: number };

export function CardDragArea({
  columns,
  onOver,
  onDrop,
  children,
}: {
  /** 各列（或收起后的竖条）的界面元素，用来算拖到了哪一列。 */
  columns: RefObject<Partial<Record<ColumnId, View | null>>>;
  onOver(id: ColumnId | null): void;
  onDrop(card: Card, to: ColumnId): void;
  children: ReactNode;
}) {
  const root = useRef<View>(null);
  const boxes = useRef<{ root: Box; columns: [ColumnId, Box][] }>({ root: { x: 0, y: 0, width: 0 }, columns: [] });
  const over = useRef<ColumnId | null>(null);
  const dragging = useRef<Card | null>(null);
  const show = useRef<(ghost: Ghost | null) => void>(() => {});
  const latest = useRef({ onOver, onDrop });
  latest.current = { onOver, onDrop };

  const api = useMemo<DragApi>(() => {
    const setOver = (id: ColumnId | null) => {
      if (over.current === id) return;
      over.current = id;
      latest.current.onOver(id);
    };
    const move = (x: number, y: number) => {
      const card = dragging.current;
      if (!card) return;
      show.current({ card, x: x - boxes.current.root.x, y: y - boxes.current.root.y });
      const hit = boxes.current.columns.find(([, box]) => x >= box.x && x <= box.x + box.width)?.[0] ?? null;
      setOver(hit === card.column || (hit !== "review" && hit !== "done") ? null : hit);
    };
    return {
      start(card, x, y) {
        dragging.current = card;
        boxes.current.columns = [];
        root.current?.measureInWindow((left, top, width) => {
          boxes.current.root = { x: left, y: top, width };
        });
        for (const [id, view] of Object.entries(columns.current) as [ColumnId, View | null][]) {
          view?.measureInWindow((left, top, width) => boxes.current.columns.push([id, { x: left, y: top, width }]));
        }
        move(x, y);
      },
      move,
      end(drop) {
        const card = dragging.current;
        const to = over.current;
        dragging.current = null;
        show.current(null);
        setOver(null);
        if (drop && card && to) latest.current.onDrop(card, to);
      },
    };
  }, [columns]);

  return (
    <DragContext.Provider value={api}>
      <View
        ref={root}
        collapsable={false}
        // 不选中文字，不然会跟拖动打架；RN 的类型里没有这一项。
        style={{ flex: 1, minHeight: 0, userSelect: "none" } as unknown as ViewStyle}
      >
        {children}
        <GhostCard show={show} />
      </View>
    </DragContext.Provider>
  );
}

/** 跟着指针走的小卡片；状态放在这里，拖动时不用重画整个看板。 */
function GhostCard({ show }: { show: RefObject<(ghost: Ghost | null) => void> }) {
  const colors = useColors();
  const [ghost, setGhost] = useState<Ghost | null>(null);
  show.current = setGhost;
  if (!ghost) return null;
  return (
    <View
      pointerEvents="none"
      testID="board-ghost"
      style={{
        position: "absolute",
        left: ghost.x + 10,
        top: ghost.y + 6,
        width: 240,
        padding: 10,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: colors.accent,
        backgroundColor: colors.surface2,
        opacity: 0.95,
      }}
    >
      <Label size={13} weight="600" lines={1}>
        {titleOf(ghost.card.agent)}
      </Label>
    </View>
  );
}

/** 卡片用：返回手势，以及「这次点击其实是拖动」的判断。 */
export function useCardDrag(card: Card) {
  const drag = useContext(DragContext);
  const latest = useRef({ card, drag });
  latest.current = { card, drag };
  const moved = useRef(false);
  const [pan] = useState(() => {
    const end = (drop: boolean) => {
      latest.current.drag?.end(drop);
      // 松手后浏览器还会补一次点击，等它过去再放开。
      setTimeout(() => {
        moved.current = false;
      }, 0);
    };
    return PanResponder.create({
      // 横着拖才算，竖着是滚动。
      onMoveShouldSetPanResponderCapture: (_event, { dx, dy }) =>
        latest.current.drag !== null &&
        (latest.current.card.column === "review" || latest.current.card.column === "done") &&
        Math.abs(dx) > 8 &&
        Math.abs(dx) > Math.abs(dy),
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (_event, { moveX, moveY }) => {
        moved.current = true;
        latest.current.drag?.start(latest.current.card, moveX, moveY);
      },
      onPanResponderMove: (_event, { moveX, moveY }) => latest.current.drag?.move(moveX, moveY),
      onPanResponderRelease: () => end(true),
      onPanResponderTerminate: () => end(false),
    });
  });
  return { handlers: pan.panHandlers, wasDragged: () => moved.current };
}
