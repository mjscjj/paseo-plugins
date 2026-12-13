import type { PluginWorkspaceSnapshot } from "@getpaseo/plugin";
import { useWorkspaces } from "@getpaseo/plugin/client";
import { Icon, ScrollView } from "@getpaseo/plugin/client/ui";
import { type ReactNode, useMemo, useState } from "react";
import { Pressable, View } from "react-native";
import { type AgentData, agentKey, agentKindText, agoText, type CardPlace, type Filter, isWorking, keyOf, titleOf } from "./board-model.ts";
import { buildTree, type TreeWorkspace, type WorkspaceInfo } from "./tree-model.ts";
import { Button, type Colors, Label, TinyButton, useColors } from "./ui-bits.tsx";

/** 一个工作区先列几个会话，多的点一下再出来。 */
const FIRST = 6;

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
}) {
  const colors = useColors();
  const infos = useWorkspaceInfos();
  const tree = useMemo(() => buildTree(infos, agents, places, filter), [infos, agents, places, filter]);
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
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 2, paddingBottom: 24, paddingHorizontal: bare ? 12 : 0 }}>
        {tree.map((project) => {
          const projectKey = `project:${project.name}`;
          const projectOpen = open[projectKey] ?? true;
          return (
            <View key={project.name} style={{ gap: 2, paddingBottom: 6 }}>
              <Row onPress={() => toggle(projectKey, projectOpen)} hint={projectOpen ? `收起${project.name}` : `展开${project.name}`}>
                <Icon name={projectOpen ? "ChevronDown" : "ChevronRight"} size={13} color={colors.foregroundMuted} />
                <Icon name="Folder" size={14} color={colors.foregroundMuted} />
                <Label size={13} weight="600" lines={1} style={{ flexShrink: 1 }}>
                  {project.name || "没有项目"}
                </Label>
                <Label size={12} color="foregroundMuted">
                  {project.workspaces.length}
                </Label>
              </Row>
              {projectOpen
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
        {tree.length === 0 ? (
          <Label color="foregroundMuted" style={{ paddingVertical: 16, textAlign: "center" }}>
            {infos.length === 0 ? "正在读工作区……" : "没有对得上的工作区"}
          </Label>
        ) : null}
      </ScrollView>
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
                    {`${agentKindText(agent)} · ${agoText(agent.updatedAt, now)}`}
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
