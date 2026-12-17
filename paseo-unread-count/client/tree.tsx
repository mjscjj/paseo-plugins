import type { PluginWorkspaceSnapshot } from "@getpaseo/plugin";
import { useWorkspaces } from "@getpaseo/plugin/client";
import { Icon, ScrollView } from "@getpaseo/plugin/client/ui";
import { type ReactNode, type RefObject, useMemo, useRef, useState } from "react";
import { PanResponder, Pressable, Text, View, type ViewStyle } from "react-native";
import { type AgentData, agentKey, agoText, type CardPlace, type Filter, isBlank, isWorking, keyOf, modelText, titleOf } from "./board-model.ts";
import { buildTree, moveInOrder, type TreeOrder, type TreeProject, type TreeWorkspace, type WorkspaceInfo } from "./tree-model.ts";
import { Button, type Colors, Label, TinyButton, useColors } from "./ui-bits.tsx";

/** 一个工作区先列几个会话，多的点一下再出来。 */
const FIRST = 6;
/** 项目名、工作区那一行大概多高。 */
const ROW = 28;

/** 离开看板再回来，哪些项目、工作区收着还记得。 */
let savedOpen: Readonly<Record<string, boolean>> = {};

/** 工作区快照里目录要的字段。useWorkspaces 只给引用，字段借分组标题带出来，省得每个工作区各挂一个钩子。 */
function useWorkspaceInfos(): WorkspaceInfo[] {
  const groups = useWorkspaces({
    where: (workspace) => workspace.archivingAt == null && !workspace.background,
    groupBy: (workspace) => ({ key: agentKey(workspace.hostId, workspace.id), title: JSON.stringify(toInfo(workspace)) }),
  });
  return useMemo(() => groups.map((group) => JSON.parse(group.title ?? "null") as WorkspaceInfo | null).filter((info) => info !== null), [groups]);
}

function toInfo(workspace: PluginWorkspaceSnapshot): WorkspaceInfo {
  return {
    hostId: workspace.hostId,
    id: workspace.id,
    project: workspace.projectDisplayName,
    name: workspace.title ?? workspace.name,
    branch: workspace.branch,
    indicator: workspace.indicator,
    additions: workspace.diffStat?.additions ?? 0,
    deletions: workspace.diffStat?.deletions ?? 0,
    pinned: workspace.pinnedAt !== null,
    lastAt: workspace.lastPromptAt ?? workspace.createdAt ?? "",
  };
}

/** 小圆点：在跑的浅黄，跑完的绿（用户 12-17 定）；等批准橙、出错红。浅黄主题里没有，直接写。 */
const RUNNING = "#fde047";
type Dot = keyof Colors | typeof RUNNING;

const INDICATOR_COLORS: Record<WorkspaceInfo["indicator"], Dot> = {
  needs_input: "statusWarning",
  failed: "statusDanger",
  running: RUNNING,
  attention: "statusSuccess",
  done: "statusSuccess",
};

function dotColor(colors: Colors, dot: Dot): string {
  return dot === RUNNING ? RUNNING : colors[dot];
}

function isUnseen(agent: AgentData): boolean {
  return agent.requiresAttention && agent.attentionReason === "finished";
}

function agentColor(agent: AgentData): Dot {
  if (agent.pendingPermissions.length > 0) return "statusWarning";
  if (agent.status === "error" || agent.attentionReason === "error") return "statusDanger";
  if (isWorking(agent)) return RUNNING;
  // 新建了还没说过话的，没什么可完成的。
  if (isBlank(agent)) return "border";
  return "statusSuccess";
}

interface Props {
  agents: readonly AgentData[];
  places: ReadonlyMap<string, CardPlace>;
  filter: Filter;
  now: number;
  selectedKey: string | null;
  bare?: boolean;
  onCollapse?: () => void;
  onOpen(agentKey: string): void;
  onOpenWorkspace: ((info: WorkspaceInfo) => void) | null;
  order: TreeOrder;
  onOrder(order: Partial<{ projects: string[]; workspaces: string[] }>): void;
}

/**
 * 看板上的「目录」（在「等我验收」和「已完成」中间）：跟 Paseo 左边一样，项目 → 工作区，工作区下面再列出会话。
 * 点会话在右边浮层里聊；工作区右边的小箭头去 Paseo 完整窗口打开那个工作区（在那儿新开会话、看文件）。
 * 跑完了还没看的会话，项目、工作区、会话三层都标出来。电脑上按住项目名、工作区上下拖能调顺序，记在这台设备上。
 */
export function TreeView({ agents, places, filter, now, selectedKey, bare, onCollapse, onOpen, onOpenWorkspace, order, onOrder }: Props) {
  const colors = useColors();
  const infos = useWorkspaceInfos();
  const tree = useMemo(() => buildTree(infos, agents, places, filter, order), [infos, agents, places, filter, order]);
  const names = tree.map((project) => project.name);
  const sort = useDragSort(names, (name, to) => onOrder({ projects: moveInOrder(names, order.projects, name, to) }));
  const [open, setOpen] = useState(savedOpen);
  const toggle = (key: string, current: boolean) => {
    savedOpen = { ...open, [key]: !current };
    setOpen(savedOpen);
  };
  const count = tree.reduce((sum, project) => sum + project.workspaces.length, 0);
  const shared = { open, toggle, now, selectedKey, searching: filter.text.trim() !== "", draggable: !bare, onOpen, onOpenWorkspace };
  return (
    <View style={{ flex: 1, minWidth: 0, minHeight: 0 }} testID="board-column-tree">
      {bare ? null : (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, minHeight: 26, marginBottom: 6 }}>
          <Icon name="FolderTree" size={14} color={colors.foregroundMuted} />
          <Label size={13} weight="600" lines={1} style={{ flexShrink: 1 }}>
            目录
          </Label>
          <Label size={12} color="foregroundMuted" style={{ flex: 1 }}>
            {count}
          </Label>
          {onCollapse ? <Button compact tone="ghost" icon="ChevronsRightLeft" hint="缩小目录" onPress={onCollapse} /> : null}
        </View>
      )}
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 24, paddingHorizontal: bare ? 12 : 0 }}>
        <SortList sort={sort}>
          {tree.map((project) => (
            <ProjectBlock
              key={project.name}
              project={project}
              sort={sort}
              collapsed={sort.dragging !== null}
              onWorkspaceOrder={(keys) => onOrder({ workspaces: keys })}
              workspaceOrder={order.workspaces}
              {...shared}
            />
          ))}
        </SortList>
        {tree.length === 0 ? (
          <Label color="foregroundMuted" style={{ paddingVertical: 16, textAlign: "center" }}>
            {infos.length === 0 ? "正在读工作区……" : "没有对得上的工作区"}
          </Label>
        ) : null}
      </ScrollView>
    </View>
  );
}

interface Shared {
  open: Readonly<Record<string, boolean>>;
  toggle(key: string, current: boolean): void;
  now: number;
  selectedKey: string | null;
  /** 搜索时对上的会话都摊开。 */
  searching: boolean;
  draggable: boolean;
  onOpen(agentKey: string): void;
  onOpenWorkspace: ((info: WorkspaceInfo) => void) | null;
}

function ProjectBlock({
  project,
  sort,
  collapsed,
  workspaceOrder,
  onWorkspaceOrder,
  ...shared
}: Shared & {
  project: TreeProject;
  sort: DragSort;
  /** 正在拖项目：只剩项目名。 */
  collapsed: boolean;
  workspaceOrder: readonly string[];
  onWorkspaceOrder(keys: string[]): void;
}) {
  const colors = useColors();
  const { open, toggle } = shared;
  const projectKey = `project:${project.name}`;
  const projectOpen = open[projectKey] ?? true;
  const keys = project.workspaces.map((item) => item.key);
  const inner = useDragSort(keys, (key, to) => onWorkspaceOrder(moveInOrder(keys, workspaceOrder, key, to)));
  return (
    <SortItem sort={sort} name={project.name} testID={`board-tree-project-${project.name}`} style={{ gap: 2, paddingBottom: 6 }}>
      <DragHeader sort={sort} name={project.name} enabled={shared.draggable}>
        {(wasDragged) => (
          <Row
            onPress={() => {
              if (!wasDragged()) toggle(projectKey, projectOpen);
            }}
            hint={projectOpen ? `收起${project.name}` : `展开${project.name}`}
          >
            <Icon name={projectOpen && !collapsed ? "ChevronDown" : "ChevronRight"} size={13} color={colors.foregroundMuted} />
            <Icon name="Folder" size={14} color={colors.foregroundMuted} />
            <Label size={13} weight="600" lines={1} style={{ flexShrink: 1 }}>
              {project.name || "没有项目"}
            </Label>
            <Label size={12} color="foregroundMuted">
              {project.workspaces.length}
            </Label>
            {project.unseen > 0 ? <UnseenBadge count={project.unseen} /> : null}
          </Row>
        )}
      </DragHeader>
      {projectOpen && !collapsed ? (
        <SortList sort={inner}>
          {project.workspaces.map((item) => (
            <SortItem key={item.key} sort={inner} name={item.key} testID={`board-tree-workspace-${item.info.name}`}>
              <WorkspaceRows item={item} sort={inner} collapsed={inner.dragging !== null} {...shared} />
            </SortItem>
          ))}
        </SortList>
      ) : null}
    </SortItem>
  );
}

function WorkspaceRows({
  item,
  sort,
  collapsed,
  open,
  toggle,
  now,
  selectedKey,
  searching,
  draggable,
  onOpen,
  onOpenWorkspace,
}: Shared & {
  item: TreeWorkspace;
  sort: DragSort;
  /** 正在拖工作区：只剩工作区那一行。 */
  collapsed: boolean;
}) {
  const colors = useColors();
  const { info, agents } = item;
  const shown = (open[item.key] ?? item.busy) || searching;
  const list = open[`all:${item.key}`] || searching ? agents : agents.slice(0, FIRST);
  return (
    <>
      <DragHeader sort={sort} name={item.key} enabled={draggable}>
        {(wasDragged) => (
          <Row
            indent={16}
            onPress={() => {
              if (!wasDragged()) toggle(item.key, shown);
            }}
            hint={shown ? `收起${info.name}` : `展开${info.name}`}
            right={onOpenWorkspace ? <TinyButton icon="SquareArrowOutUpRight" hint={`在 Paseo 里打开${info.name}`} onPress={() => onOpenWorkspace(info)} /> : null}
          >
            <Icon name={agents.length === 0 ? "Dot" : shown && !collapsed ? "ChevronDown" : "ChevronRight"} size={12} color={colors.foregroundMuted} />
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: dotColor(colors, INDICATOR_COLORS[info.indicator]) }} />
            <Label size={13} weight={item.unseen > 0 ? "600" : "400"} lines={1} style={{ flexShrink: 1 }}>
              {info.name}
            </Label>
            {info.branch && info.branch !== info.name ? (
              <Label size={11} color="foregroundMuted" lines={1} style={{ flexShrink: 2 }}>
                {info.branch}
              </Label>
            ) : null}
            {info.additions + info.deletions > 0 ? (
              <Label size={11} color="foregroundMuted">
                <Label size={11} color="statusSuccess">{`+${info.additions}`}</Label> <Label size={11} color="statusDanger">{`-${info.deletions}`}</Label>
              </Label>
            ) : null}
            <View style={{ flex: 1 }} />
            {item.unseen > 0 ? <UnseenBadge count={item.unseen} /> : null}
            <Label size={11} color="foregroundMuted" lines={1} style={{ flexShrink: 0 }}>
              {shown || agents.length === 0 ? item.host : `${item.host} · ${agents.length}`}
            </Label>
          </Row>
        )}
      </DragHeader>
      {shown && !collapsed
        ? list.map((agent) => {
            const key = keyOf(agent);
            const unseen = isUnseen(agent);
            return (
              <Row key={key} indent={44} onPress={() => onOpen(key)} selected={key === selectedKey} hint={titleOf(agent)}>
                <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: dotColor(colors, agentColor(agent)) }} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Label size={12} weight={unseen ? "600" : "400"} lines={1}>
                    {unseen ? <UnseenTag /> : null}
                    {titleOf(agent)}
                  </Label>
                  <Label size={11} color="foregroundMuted" lines={1}>
                    {`${modelText(agent)} · ${agoText(agent.updatedAt, now)}`}
                  </Label>
                </View>
              </Row>
            );
          })
        : null}
      {shown && !collapsed && list.length < agents.length ? (
        <Row indent={44} onPress={() => toggle(`all:${item.key}`, false)} hint="显示全部会话">
          <Label size={11} color="foregroundMuted">{`还有 ${agents.length - list.length} 个会话`}</Label>
        </Row>
      ) : null}
    </>
  );
}

/** 跑完了还没看的有几个：实心小块，比灰字显眼。 */
function UnseenBadge({ count }: { count: number }) {
  const colors = useColors();
  return (
    <View style={{ flexShrink: 0, paddingHorizontal: 6, borderRadius: 8, backgroundColor: colors.accent }}>
      <Label size={11} weight="600" style={{ color: colors.accentForeground }}>{`未看 ${count}`}</Label>
    </View>
  );
}

/** 会话标题前面的「未看」。跟标题写在同一段文字里，长标题截断时它还在。 */
function UnseenTag() {
  const colors = useColors();
  return (
    <>
      <Text style={{ backgroundColor: colors.accent, color: colors.accentForeground, fontSize: 10, fontWeight: "600", borderRadius: 4 }}>{" 未看 "}</Text>{" "}
    </>
  );
}

// ── 上下拖动排顺序 ────────────────────────────────────

/**
 * 一列能上下拖的块（项目，或者一个项目里的工作区）。拖的时候这一列的块都临时收起只剩一行，展开着的大块也能一下拖过去。
 * 位置在收起以后量（网页上块只挪了位置、没变大小时 onLayout 不报）；收起时被拖的那行会跳，offset 把它补回手指下面。
 */
interface DragSort {
  list: RefObject<View | null>;
  dragging: string | null;
  register(name: string): (view: View | null) => void;
  itemStyle(name: string): ViewStyle | null;
  lineY: number | null;
  start(name: string): void;
  move(name: string, dy: number): void;
  end(name: string, dy: number, drop: boolean): void;
}

function useDragSort(names: readonly string[], onDrop: (name: string, to: number) => void): DragSort {
  const colors = useColors();
  const list = useRef<View>(null);
  const views = useRef(new Map<string, View>());
  const blocks = useRef(new Map<string, { y: number; h: number; win: number }>());
  const offset = useRef(0);
  const [drag, setDrag] = useState<{ name: string; dy: number } | null>(null);
  const measure = (then: () => void) => {
    list.current?.measureInWindow((_left, top) => {
      let left = views.current.size;
      for (const [name, view] of views.current) {
        view.measureInWindow((_x, y, _width, h) => {
          blocks.current.set(name, { y: y - top, h, win: y });
          if (--left === 0) then();
        });
      }
    });
  };
  /** 拖到第几个（按拖之前的位置算），和那儿画线的高度：拖着的那一行越过别的块第一行的一半，就排到它那边。 */
  const dropAt = (name: string, dy: number): { to: number; lineY: number | null } => {
    const from = names.indexOf(name);
    const box = blocks.current.get(name);
    if (!box) return { to: from, lineY: null };
    const header = box.y + dy + offset.current + ROW / 2;
    const rest = names.filter((item) => item !== name).map((item) => blocks.current.get(item)).filter((item) => item !== undefined);
    const above = rest.filter((item) => item.y + ROW / 2 < header).length;
    const lineY = above < rest.length ? rest[above]!.y : rest.length > 0 ? rest[rest.length - 1]!.y + rest[rest.length - 1]!.h : null;
    return { to: above >= from ? above + 1 : above, lineY };
  };
  return {
    list,
    dragging: drag?.name ?? null,
    register: (name) => (view) => {
      if (view) views.current.set(name, view);
      else views.current.delete(name);
    },
    itemStyle: (name) =>
      drag?.name === name ? { transform: [{ translateY: drag.dy + offset.current }], zIndex: 1, borderRadius: 7, backgroundColor: colors.surface2 } : null,
    lineY: drag ? dropAt(drag.name, drag.dy).lineY : null,
    start: (name) => {
      views.current.get(name)?.measureInWindow((_x, before) => {
        offset.current = 0;
        setDrag({ name, dy: 0 });
        requestAnimationFrame(() =>
          requestAnimationFrame(() =>
            measure(() => {
              offset.current = before - (blocks.current.get(name)?.win ?? before);
              setDrag((current) => current && { ...current });
            }),
          ),
        );
      });
    },
    move: (name, dy) => setDrag({ name, dy }),
    end: (name, dy, drop) => {
      const { to } = dropAt(name, dy);
      setDrag(null);
      if (drop && to !== names.indexOf(name)) onDrop(name, to);
    },
  };
}

function SortList({ sort, children }: { sort: DragSort; children: ReactNode }) {
  const colors = useColors();
  return (
    <View ref={sort.list} collapsable={false} style={{ gap: 2 }}>
      {children}
      {sort.lineY !== null ? (
        <View pointerEvents="none" style={{ position: "absolute", left: 0, right: 0, top: sort.lineY - 2, height: 2, borderRadius: 1, backgroundColor: colors.accent }} />
      ) : null}
    </View>
  );
}

function SortItem({ sort, name, testID, style, children }: { sort: DragSort; name: string; testID: string; style?: ViewStyle; children: ReactNode }) {
  return (
    <View ref={sort.register(name)} collapsable={false} testID={testID} style={[style, sort.itemStyle(name)]}>
      {children}
    </View>
  );
}

/** 能拖的那一行：电脑上按住上下拖（竖着动过 6 像素才算拖，免得跟点一下收起混）。手机上竖着滑是滚动，不接。 */
function DragHeader({ sort, name, enabled, children }: { sort: DragSort; name: string; enabled: boolean; children(wasDragged: () => boolean): ReactNode }) {
  const latest = useRef({ sort, name });
  latest.current = { sort, name };
  const moved = useRef(false);
  const [pan] = useState(() => {
    const end = (dy: number, drop: boolean) => {
      latest.current.sort.end(latest.current.name, dy, drop);
      // 松手后浏览器还会补一次点击，等它过去再放开。
      setTimeout(() => {
        moved.current = false;
      }, 0);
    };
    return PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_event, { dx, dy }) => Math.abs(dy) > 6 && Math.abs(dy) > Math.abs(dx),
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        moved.current = true;
        latest.current.sort.start(latest.current.name);
      },
      onPanResponderMove: (_event, { dy }) => latest.current.sort.move(latest.current.name, dy),
      onPanResponderRelease: (_event, { dy }) => end(dy, true),
      onPanResponderTerminate: (_event, { dy }) => end(dy, false),
    });
  });
  const wasDragged = () => moved.current;
  if (!enabled) return <>{children(wasDragged)}</>;
  // 不选中文字、鼠标显示成能抓的手；RN 的类型里没有这两项。
  return (
    <View {...pan.panHandlers} style={{ cursor: "grab", userSelect: "none" } as unknown as ViewStyle}>
      {children(wasDragged)}
    </View>
  );
}

function Row({
  indent = 0,
  selected,
  hint,
  onPress,
  right,
  children,
}: {
  indent?: number;
  selected?: boolean;
  hint: string;
  onPress(): void;
  right?: ReactNode;
  children: ReactNode;
}) {
  const colors = useColors();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", borderRadius: 7, backgroundColor: selected ? colors.surface2 : "transparent" }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={hint}
        onPress={onPress}
        style={({ pressed }) => ({
          flex: 1,
          minWidth: 0,
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
          minHeight: ROW,
          paddingVertical: 3,
          paddingLeft: 4 + indent,
          paddingRight: 4,
          borderRadius: 7,
          backgroundColor: pressed ? colors.surface1 : "transparent",
        })}
      >
        {children}
      </Pressable>
      {right}
    </View>
  );
}
