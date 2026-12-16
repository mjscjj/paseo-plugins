import type { PluginWorkspaceSnapshot } from "@getpaseo/plugin";
import { useWorkspaces } from "@getpaseo/plugin/client";
import { Icon, ScrollView } from "@getpaseo/plugin/client/ui";
import { type ReactNode, useMemo, useRef, useState } from "react";
import { PanResponder, Pressable, View, type ViewStyle } from "react-native";
import { type AgentData, agentKey, agoText, type CardPlace, type Filter, isWorking, keyOf, modelText, titleOf } from "./board-model.ts";
import { buildTree, moveProject, type TreeWorkspace, type WorkspaceInfo } from "./tree-model.ts";
import { Button, type Colors, Label, TinyButton, useColors } from "./ui-bits.tsx";

/** 一个工作区先列几个会话，多的点一下再出来。 */
const FIRST = 6;

/** 项目名那一行大概多高。 */
const HEADER = 28;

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

const INDICATOR_COLORS: Record<WorkspaceInfo["indicator"], keyof Colors> = {
  needs_input: "statusWarning",
  failed: "statusDanger",
  running: "accent",
  attention: "statusSuccess",
  done: "border",
};

function agentColor(agent: AgentData): keyof Colors {
  if (agent.pendingPermissions.length > 0) return "statusWarning";
  if (agent.status === "error" || agent.attentionReason === "error") return "statusDanger";
  if (isWorking(agent)) return "accent";
  if (agent.requiresAttention) return "statusSuccess";
  return "border";
}

/**
 * 看板最右边的「目录」：跟 Paseo 左边一样，项目 → 工作区，工作区下面再列出会话。
 * 点会话在右边浮层里聊；工作区右边的小箭头去 Paseo 完整窗口打开那个工作区（在那儿新开会话、看文件）。
 * 电脑上按住项目名上下拖能调项目顺序，记在这台设备上。
 */
export function TreeView({
  agents,
  places,
  filter,
  now,
  selectedKey,
  bare,
  onCollapse,
  onOpen,
  onOpenWorkspace,
  order,
  onOrder,
}: {
  agents: readonly AgentData[];
  places: ReadonlyMap<string, CardPlace>;
  filter: Filter;
  now: number;
  selectedKey: string | null;
  bare?: boolean;
  onCollapse?: () => void;
  onOpen(agentKey: string): void;
  onOpenWorkspace: ((info: WorkspaceInfo) => void) | null;
  order: readonly string[];
  onOrder(order: string[]): void;
}) {
  const colors = useColors();
  const infos = useWorkspaceInfos();
  const tree = useMemo(() => buildTree(infos, agents, places, filter, order), [infos, agents, places, filter, order]);
  const shown = tree.map((project) => project.name);

  // 拖项目。拖的时候所有项目临时收起，只剩项目名，展开着的大项目也能一下拖过去。
  // 位置在收起以后量（网页上块只挪了位置、没变大小时 onLayout 不报）；收起时被拖的那行会跳，offset 把它补回手指下面。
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
  const startDrag = (name: string) => {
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
  };
  /** 拖到第几个（按拖之前的位置算），和那儿画线的高度：项目名那一行越过别的项目名，就排到它那边。 */
  const dropAt = (name: string, dy: number): { to: number; lineY: number | null } => {
    const from = shown.indexOf(name);
    const box = blocks.current.get(name);
    if (!box) return { to: from, lineY: null };
    const header = box.y + dy + offset.current + HEADER / 2;
    const rest = shown.filter((item) => item !== name).map((item) => blocks.current.get(item)).filter((item) => item !== undefined);
    const above = rest.filter((item) => item.y < header).length;
    const lineY = above < rest.length ? rest[above]!.y : rest.length > 0 ? rest[rest.length - 1]!.y + rest[rest.length - 1]!.h : null;
    return { to: above >= from ? above + 1 : above, lineY };
  };
  const line = drag ? dropAt(drag.name, drag.dy).lineY : null;
  const [open, setOpen] = useState(savedOpen);
  const toggle = (key: string, current: boolean) => {
    savedOpen = { ...open, [key]: !current };
    setOpen(savedOpen);
  };
  const count = tree.reduce((sum, project) => sum + project.workspaces.length, 0);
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
        <View ref={list} collapsable={false} style={{ gap: 2 }}>
          {tree.map((project) => {
            const projectKey = `project:${project.name}`;
            const projectOpen = open[projectKey] ?? true;
            const dragging = drag?.name === project.name;
            return (
              <View
                key={project.name}
                testID={`board-tree-project-${project.name}`}
                collapsable={false}
                ref={(view) => {
                  if (view) views.current.set(project.name, view);
                  else views.current.delete(project.name);
                }}
                style={{
                  gap: 2,
                  paddingBottom: 6,
                  ...(dragging ? { transform: [{ translateY: drag.dy + offset.current }], zIndex: 1, borderRadius: 7, backgroundColor: colors.surface2 } : null),
                }}
              >
                <DragHeader
                  enabled={!bare}
                  onStart={() => startDrag(project.name)}
                  onMove={(dy) => setDrag({ name: project.name, dy })}
                  onEnd={(dy, drop) => {
                    const { to } = dropAt(project.name, dy);
                    setDrag(null);
                    if (drop && to !== shown.indexOf(project.name)) onOrder(moveProject(shown, order, project.name, to));
                  }}
                >
                  {(wasDragged) => (
                    <Row
                      onPress={() => {
                        if (!wasDragged()) toggle(projectKey, projectOpen);
                      }}
                      hint={projectOpen ? `收起${project.name}` : `展开${project.name}`}
                    >
                      <Icon name={projectOpen && !drag ? "ChevronDown" : "ChevronRight"} size={13} color={colors.foregroundMuted} />
                      <Icon name="Folder" size={14} color={colors.foregroundMuted} />
                      <Label size={13} weight="600" lines={1} style={{ flexShrink: 1 }}>
                        {project.name || "没有项目"}
                      </Label>
                      <Label size={12} color="foregroundMuted">
                        {project.workspaces.length}
                      </Label>
                    </Row>
                  )}
                </DragHeader>
                {projectOpen && !drag
                  ? project.workspaces.map((item) => (
                      <WorkspaceRows
                        key={item.key}
                        item={item}
                        open={open[item.key] ?? item.busy}
                        all={open[`all:${item.key}`] ?? false}
                        onToggle={toggle}
                        now={now}
                        selectedKey={selectedKey}
                        searching={filter.text.trim() !== ""}
                        onOpen={onOpen}
                        onOpenWorkspace={onOpenWorkspace}
                      />
                    ))
                  : null}
              </View>
            );
          })}
          {line !== null ? (
            <View pointerEvents="none" style={{ position: "absolute", left: 0, right: 0, top: line - 2, height: 2, borderRadius: 1, backgroundColor: colors.accent }} />
          ) : null}
        </View>
        {tree.length === 0 ? (
          <Label color="foregroundMuted" style={{ paddingVertical: 16, textAlign: "center" }}>
            {infos.length === 0 ? "正在读工作区……" : "没有对得上的工作区"}
          </Label>
        ) : null}
      </ScrollView>
    </View>
  );
}

/** 项目名那一行：电脑上按住上下拖（竖着动过 6 像素才算拖，免得跟点一下收起混）。手机上竖着滑是滚动，不接。 */
function DragHeader({
  enabled,
  onStart,
  onMove,
  onEnd,
  children,
}: {
  enabled: boolean;
  onStart(): void;
  onMove(dy: number): void;
  onEnd(dy: number, drop: boolean): void;
  children(wasDragged: () => boolean): ReactNode;
}) {
  const latest = useRef({ onStart, onMove, onEnd });
  latest.current = { onStart, onMove, onEnd };
  const moved = useRef(false);
  const [pan] = useState(() => {
    const end = (dy: number, drop: boolean) => {
      latest.current.onEnd(dy, drop);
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
        latest.current.onStart();
      },
      onPanResponderMove: (_event, { dy }) => latest.current.onMove(dy),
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

function WorkspaceRows({
  item,
  open,
  all,
  onToggle,
  now,
  selectedKey,
  searching,
  onOpen,
  onOpenWorkspace,
}: {
  item: TreeWorkspace;
  open: boolean;
  all: boolean;
  onToggle(key: string, current: boolean): void;
  now: number;
  selectedKey: string | null;
  /** 搜索时对上的会话都摊开。 */
  searching: boolean;
  onOpen(agentKey: string): void;
  onOpenWorkspace: ((info: WorkspaceInfo) => void) | null;
}) {
  const colors = useColors();
  const { info, agents } = item;
  const shown = open || searching;
  const list = all || searching ? agents : agents.slice(0, FIRST);
  return (
    <>
      <Row
        indent={16}
        onPress={() => onToggle(item.key, shown)}
        hint={shown ? `收起${info.name}` : `展开${info.name}`}
        right={onOpenWorkspace ? <TinyButton icon="SquareArrowOutUpRight" hint={`在 Paseo 里打开${info.name}`} onPress={() => onOpenWorkspace(info)} /> : null}
      >
        <Icon name={agents.length === 0 ? "Dot" : shown ? "ChevronDown" : "ChevronRight"} size={12} color={colors.foregroundMuted} />
        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors[INDICATOR_COLORS[info.indicator]] }} />
        <Label size={13} lines={1} style={{ flexShrink: 1 }}>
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
        {item.unseen > 0 ? (
          <Label size={11} color="accent" style={{ flexShrink: 0 }}>{`未看 ${item.unseen}`}</Label>
        ) : null}
        <Label size={11} color="foregroundMuted" lines={1} style={{ flexShrink: 0 }}>
          {shown || agents.length === 0 ? item.host : `${item.host} · ${agents.length}`}
        </Label>
      </Row>
      {shown
        ? list.map((agent) => {
            const key = keyOf(agent);
            return (
              <Row key={key} indent={44} onPress={() => onOpen(key)} selected={key === selectedKey} hint={titleOf(agent)}>
                <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: colors[agentColor(agent)] }} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Label size={12} lines={1}>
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
      {shown && list.length < agents.length ? (
        <Row indent={44} onPress={() => onToggle(`all:${item.key}`, false)} hint="显示全部会话">
          <Label size={11} color="foregroundMuted">{`还有 ${agents.length - list.length} 个会话`}</Label>
        </Row>
      ) : null}
    </>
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
          minHeight: 28,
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
