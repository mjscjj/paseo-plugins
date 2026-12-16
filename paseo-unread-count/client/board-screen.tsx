import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { AgentChat, Icon, ScrollView, useToast } from "@getpaseo/plugin/client/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BackHandler, Pressable, View } from "react-native";
import { archiveAgent, messageOf, putBack, retryHost, type StoreSnapshot } from "./agent-store.ts";
import {
  ALERT_KINDS,
  ALERT_LABELS,
  alertsOf,
  agentKey,
  buildCards,
  type AgentData,
  type Board,
  type Card,
  type CardPlace,
  type ColumnId,
  type Filter,
  PANE_IDS,
  type PaneId,
  type PlaceKind,
  groupCards,
  groupDays,
  isActive,
  isPutBack,
  isRecent,
  isWorking,
  keyOf,
  matches,
  titleOf,
  toBoard,
} from "./board-model.ts";
import { ALERT_COLORS, CardView } from "./card.tsx";
import { CardDragArea } from "./card-drag.tsx";
import { ChatDrawer } from "./chat-drawer.tsx";
import { Columns } from "./columns.tsx";
import { Filters, type Option } from "./filters.tsx";
import { type Host, useMachines } from "./hosts.ts";
import { RenameDialog } from "./rename.tsx";
import { type Tag, tagger } from "./tags.tsx";
import { TreeView } from "./tree.tsx";
import { Button, ColorsProvider, Dialog, Label, useColors, useNow } from "./ui-bits.tsx";
import { useArchived, useBoard, usePlaces } from "./use-board.ts";
import { useView } from "./view-settings.ts";

export const BOARD_SCREEN_ID = "unread-overview";
const COLUMNS: Record<ColumnId, { title: string; icon: string; empty: string }> = {
  running: { title: "正在执行", icon: "LoaderCircle", empty: "没有在跑的" },
  review: { title: "等我验收", icon: "Eye", empty: "都看过了" },
  done: { title: "已完成", icon: "CircleCheck", empty: "看过的会到这里" },
  archived: { title: "已归档", icon: "Archive", empty: "没有归档的" },
};
const TREE = { title: "目录", icon: "FolderTree" };
const PAGE = 30;
const NO_PLACE: CardPlace = { project: "", workspace: "", host: "" };

/** 离开看板再回来，筛选还在。 */
let savedFilter: Filter = { text: "", hostId: null, project: null };
/** 去了完整窗口再回看板，还停在原来那个会话；从别处进看板则不自动打开。 */
let savedSelection: string | null = null;
function takeSavedSelection(): string | null {
  const saved = savedSelection;
  savedSelection = null;
  return saved;
}

export function BoardScreen({ theme, layout, navigation }: PluginScreenProps) {
  const { compact, platform } = layout;
  const [view, setView] = useView();
  const machines = useMachines();
  const hosts = useMemo(() => machines.filter((host) => !view.excludedHosts.includes(host.serverId)), [machines, view.excludedHosts.join()]);
  const places = usePlaces(machines, view);
  const now = useNow();
  const { agents, cards, hostStates } = useBoard(places, now, view.showChildren);
  const [tab, setTab] = useState<PaneId>("running");
  const { archived, loading: loadingArchived } = useArchived(hosts, agents.length, compact ? tab === "archived" : view.widths[3]! > 0);
  const archivedCards = useMemo(() => {
    // 刚被放回来的，归档列表还没来得及重读。
    const active = new Set(agents.map(keyOf));
    return buildCards(archived.agents.filter((item) => !active.has(keyOf(item)) && !view.excludedProjects.includes(archived.places.get(keyOf(item))?.project ?? "")), now, view.showChildren);
  }, [archived, agents, now, view.showChildren, view.excludedProjects.join()]);

  const [filter, setFilterState] = useState(savedFilter);
  const setFilter = (next: Filter) => {
    savedFilter = next;
    setFilterState(next);
  };
  const placeOf = useCallback(
    (agent: AgentData): CardPlace => {
      const names = archived.places.get(keyOf(agent));
      if (names) return { ...names, host: hosts.find((host) => host.serverId === agent.hostId)?.label ?? agent.hostId };
      return places.get(agentKey(agent.hostId, agent.workspaceId ?? "")) ?? NO_PLACE;
    },
    [places, archived, hosts],
  );
  const board = useMemo(
    () => toBoard([...cards, ...archivedCards].filter((card) => matches(card, placeOf(card.agent), filter))),
    [cards, archivedCards, placeOf, filter],
  );
  const showHost = hosts.length > 1;
  const highlight = view.highlight.filter((kind) => kind !== "host" || showHost);
  const tagsOf = useMemo(() => tagger([...places.values()], highlight, view.plain), [places, highlight.join(), view.plain.join()]);
  const projects = useMemo(() => toOptions([...cards.map((card) => placeOf(card.agent).project), ...view.excludedProjects]), [cards, placeOf, view.excludedProjects.join()]);

  // 选中哪个会话用页面内状态，不用 openScreen 的参数：每调一次 openScreen，App 就多叠一层看板页面。
  const [selected, setSelected] = useState(takeSavedSelection);
  const [toSee, setToSee] = useState<readonly string[]>([]);
  const select = useCallback(
    (key: string | null) => {
      if (selected !== null) setToSee((keys) => [...keys, selected]);
      setSelected(key);
    },
    [selected],
  );
  const isSelected = (item: AgentData) => keyOf(item) === selected;
  const agent = agents.find(isSelected) ?? archived.agents.find(isSelected) ?? null;
  const card = agent && ([...cards, ...archivedCards].find((item) => item.agent === agent || item.children.includes(agent)) ?? null);
  // 离开了浮层、或者拖进已完成，Paseo 的未看标记却还在的。
  const unseen = agents.filter(
    (item) => toSee.includes(keyOf(item)) && keyOf(item) !== selected && item.requiresAttention && !isActive(item),
  );
  // 清掉了就不再盯着它，不然它下次跑完会被直接当成看过。
  useEffect(() => {
    if (toSee.length > unseen.length) setToSee(unseen.map(keyOf));
  }, [toSee, unseen]);

  const [renaming, setRenaming] = useState<AgentData | null>(null);

  const toast = useToast();
  const archive = (target: AgentData) => {
    setArchiving(null);
    // 归档的正是浮层里这个，就换到旁边那个会话，没有就收起浮层。
    const next = agent === target ? tabsFor(agents, target, null).find((tab) => tab !== target) : agent;
    archiveAgent(target).then(
      () => {
        if (agent === target) select(next ? keyOf(next) : null);
        toast.show(`已归档「${titleOf(target)}」`);
      },
      (error) => toast.error(`没归档：${messageOf(error)}`),
    );
  };
  // 在跑的归档就停了，先问一句。
  const [archiving, setArchiving] = useState<AgentData | null>(null);
  const latest = useRef({ agents, archive });
  latest.current = { agents, archive };
  const onArchive = useCallback((target: AgentData) => {
    const running = latest.current.agents.some((item) => isWorking(item) && (item === target || item.parentKey === keyOf(target)));
    if (running) setArchiving(target);
    else latest.current.archive(target);
  }, []);
  const moveCard = (moving: Card, to: ColumnId) => {
    const marked = to === "review" || isPutBack(moving.agent) ? putBack(moving.agent, to === "review") : null;
    marked?.catch((error) => toast.error(`没放过去：${messageOf(error)}`));
    if (to === "done") setToSee((keys) => [...keys, moving.key]);
  };
  const holdCard = (held: Card) => {
    const to = held.column === "done" ? "review" : "done";
    moveCard(held, to);
    toast.show(`已放到「${COLUMNS[to].title}」`);
  };
  const columns = useRef<Partial<Record<ColumnId, View | null>>>({});
  const [over, setOver] = useState<ColumnId | null>(null);
  const showingChat = compact && agent !== null;
  useEffect(() => {
    if (!showingChat || platform !== "android") return;
    const listener = BackHandler.addEventListener("hardwareBackPress", () => {
      select(null);
      return true;
    });
    return () => listener.remove();
  }, [showingChat, platform, select]);

  const loading = hosts.some(
    (host) => host.status === "online" && (hostStates[host.serverId]?.status ?? "loading") === "loading",
  );
  const treeOrder = useMemo(() => ({ projects: view.projectOrder, workspaces: view.workspaceOrder }), [view.projectOrder, view.workspaceOrder]);
  const tree = (bare: boolean, onCollapse?: () => void) => (
    <TreeView
      agents={agents}
      places={places}
      filter={filter}
      now={now}
      selectedKey={selected}
      bare={bare}
      onCollapse={onCollapse}
      onOpen={select}
      onOpenWorkspace={navigation ? (info) => navigation.openWorkspace({ workspaceId: info.id, serverId: info.hostId }) : null}
      order={treeOrder}
      onOrder={({ projects, workspaces }) => setView({ ...(projects ? { projectOrder: projects } : null), ...(workspaces ? { workspaceOrder: workspaces } : null) })}
    />
  );
  const shared = { placeOf, tagsOf, highlight, now, grouped: view.grouped, showHost, onRename: setRenaming, onArchive, selectedKey: card?.key ?? null, loading: loading || loadingArchived, searching: filter.text.trim() !== "", onOpen: select };

  const drawer = agent ? (
    <ChatDrawer
      agent={agent}
      tabs={tabsFor(agents, agent, card)}
      place={placeOf(agent)}
      onOpenFull={
        navigation &&
        (() => {
          savedSelection = selected;
          navigation.openAgent({ agentId: agent.id, serverId: agent.hostId });
        })
      }
      onSelect={select}
      onArchive={onArchive}
    />
  ) : null;

  return (
    <ColorsProvider value={theme.colors}>
      <View style={{ flex: 1, backgroundColor: theme.colors.surface0 }} testID="board">
        {/* 浮层开着时，点看板的空白处就收回；卡片和按钮自己接住点击，不受影响。 */}
        <View
          style={{ flex: 1, minHeight: 0 }}
          onStartShouldSetResponder={() => agent !== null}
          onResponderRelease={() => select(null)}
        >
          <View style={{ padding: compact ? 12 : 16, paddingBottom: 10, gap: 10 }}>
            <AlertBar cards={cards} selected={selected} onOpen={select} />
            <Filters
              filter={filter}
              onChange={setFilter}
              projects={projects}
              hosts={machines.map((host) => ({ value: host.serverId, label: host.label }))}
              view={view}
              onView={setView}
              compact={compact}
              notices={<HostNotices hosts={hosts} states={hostStates} />}
            />
            {compact ? <Tabs board={board} current={tab} onPick={setTab} /> : null}
          </View>
          {compact ? (
            tab === "tree" ? (
              tree(true)
            ) : (
              <ColumnView key={tab} id={tab} cards={board[tab]} bare onHold={holdCard} {...shared} />
            )
          ) : (
            <CardDragArea columns={columns} onOver={setOver} onDrop={moveCard}>
              <Columns
                widths={view.widths}
                onChange={(widths) => setView({ widths })}
                strip={(id) => (id === "tree" ? { ...TREE, count: null } : { icon: COLUMNS[id].icon, title: COLUMNS[id].title, count: id === "archived" ? null : board[id].length })}
                columns={columns}
                over={over}
              >
                {(id, collapse) => (id === "tree" ? tree(false, collapse) : <ColumnView id={id} cards={board[id]} onCollapse={collapse} {...shared} />)}
              </Columns>
            </CardDragArea>
          )}
        </View>
        {renaming ? <RenameDialog key={keyOf(renaming)} agent={renaming} onClose={() => setRenaming(null)} /> : null}
        {archiving ? (
          <Dialog title="归档这个会话？" open onOpenChange={() => setArchiving(null)} style={{ padding: 16, gap: 12 }}>
            <Label size={13}>{`「${titleOf(archiving)}」还在跑，归档后就停了。`}</Label>
            <Button label="停下并归档" onPress={() => archive(archiving)} />
          </Dialog>
        ) : null}
        {unseen.map((item) => (
          <MarkSeen key={keyOf(item)} agent={item} />
        ))}
        {drawer ? (
          <View
            style={{
              position: "absolute",
              top: 0,
              right: 0,
              bottom: 0,
              ...(compact
                ? { left: 0 }
                : {
                    width: "58%",
                    minWidth: 420,
                    maxWidth: 860,
                    borderLeftWidth: 1,
                    borderColor: theme.colors.border,
                    boxShadow: "-8px 0 28px rgba(0, 0, 0, 0.18)",
                  }),
            }}
          >
            {drawer}
          </View>
        ) : null}
      </View>
    </ColorsProvider>
  );
}

/**
 * Paseo 只在打开会话那一刻清未看标记，开着浮层等它跑完不算看过；插件又没有清标记的接口。
 * 所以离开浮层时标记还在的话（或者没看就拖进已完成），在看不见的地方再打开一次，让 Paseo 自己清掉。
 */
function MarkSeen({ agent }: { agent: AgentData }) {
  return (
    <View
      pointerEvents="none"
      aria-hidden
      style={{ position: "absolute", width: 1, height: 1, opacity: 0, overflow: "hidden" }}
    >
      {typeof AgentChat === "function" ? <AgentChat agentId={agent.id} hostId={agent.hostId} /> : null}
    </View>
  );
}

/** 跟原窗口的标签栏一样，列出同一个工作区的会话；子会话只列当前这张卡名下的，免得一长串。 */
function tabsFor(agents: readonly AgentData[], current: AgentData, card: Card | null): AgentData[] {
  return (current.archivedAt ? [...agents, current] : agents)
    .filter((agent) => {
      if (agent === current || agent === card?.agent || card?.children.includes(agent)) return true;
      return agent.parentKey === null && agent.hostId === current.hostId && agent.workspaceId === current.workspaceId;
    })
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** 要批准、出错、等待重试，不管筛选成什么样都在最上面提醒；点一下打开一个，再点看下一个。 */
function AlertBar({
  cards,
  selected,
  onOpen,
}: {
  cards: readonly Card[];
  selected: string | null;
  onOpen(agentKey: string): void;
}) {
  const colors = useColors();
  if (!cards.some((card) => card.alert)) return null;
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }} testID="board-alerts">
      {ALERT_KINDS.map((kind) => {
        const keys = alertsOf(cards, kind).map((card) => card.alert!.agentKey);
        if (keys.length === 0) return null;
        const color = ALERT_COLORS[kind];
        return (
          <Pressable
            key={kind}
            accessibilityRole="button"
            onPress={() => onOpen(keys[(keys.indexOf(selected ?? "") + 1) % keys.length]!)}
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 6,
              minHeight: 32,
              paddingHorizontal: 12,
              borderRadius: 8,
              borderWidth: 1,
              borderColor: colors[color],
              backgroundColor: colors.surface1,
            }}
          >
            <Icon name={kind === "ask" ? "BellRing" : kind === "error" ? "CircleAlert" : "RotateCw"} size={14} color={colors[color]} />
            <Label size={13} weight="600" color={color}>
              {`${keys.length} 个${ALERT_LABELS[kind]}`}
            </Label>
          </Pressable>
        );
      })}
    </View>
  );
}

function ColumnView({
  id,
  cards,
  bare,
  onCollapse,
  placeOf,
  tagsOf,
  highlight,
  now,
  grouped,
  showHost,
  selectedKey,
  loading,
  searching,
  onOpen,
  onRename,
  onArchive,
  onHold,
}: {
  id: ColumnId;
  cards: readonly Card[];
  /** 手机上列名已经在标签里，不再重复。 */
  bare?: boolean;
  onCollapse?: () => void;
  placeOf(agent: AgentData): CardPlace;
  tagsOf(place: CardPlace): Tag[];
  highlight: readonly PlaceKind[];
  now: number;
  grouped: boolean;
  showHost: boolean;
  selectedKey: string | null;
  loading: boolean;
  searching: boolean;
  onOpen(agentKey: string): void;
  onRename(agent: AgentData): void;
  onArchive(agent: AgentData): void;
  onHold?: (card: Card) => void;
}) {
  const colors = useColors();
  const [limit, setLimit] = useState(PAGE);
  // 已完成只摆最近 3 天的，更早的收起来；搜索时全都找。
  const [showOld, setShowOld] = useState(false);
  const shown = id === "done" && !showOld && !searching ? cards.filter((card) => isRecent(card, now)) : cards;
  const folded = cards.length - shown.length;
  let room = limit;
  const { title, icon, empty } = COLUMNS[id];
  const plain = (["project", "workspace", "host"] as const).filter((kind) => !highlight.includes(kind) && (kind !== "host" || showHost));
  const cardView = (card: Card) => {
    const place = placeOf(card.agent);
    return (
      <CardView
        key={card.key}
        card={card}
        place={place}
        tagsOf={tagsOf}
        where={grouped ? "" : plain.map((kind) => place[kind]).filter(Boolean).join(" · ")}
        selected={card.key === selectedKey}
        now={now}
        onOpen={onOpen}
        onRename={onRename}
        onArchive={onArchive}
        onHold={onHold}
      />
    );
  };
  return (
    <View style={{ flex: 1, minWidth: 0, minHeight: 0 }} testID={`board-column-${id}`}>
      {bare ? null : (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, minHeight: 26, marginBottom: 6 }}>
          <Icon name={icon} size={14} color={colors.foregroundMuted} />
          <Label size={13} weight="600" lines={1} style={{ flexShrink: 1 }}>
            {title}
          </Label>
          <Label size={12} color="foregroundMuted" style={{ flex: 1 }}>
            {cards.length}
          </Label>
          {onCollapse ? <Button compact tone="ghost" icon="ChevronsRightLeft" hint={`缩小${title}`} onPress={onCollapse} /> : null}
        </View>
      )}
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 8, paddingBottom: 24, paddingHorizontal: bare ? 12 : 0 }}>
        {groupDays(shown, now).map((day) => {
          const visible = day.cards.slice(0, room);
          room -= visible.length;
          return visible.length === 0 ? null : (
            <View key={day.label} style={{ gap: 8, paddingBottom: 16 }}>
              {grouped
                ? groupCards(visible, placeOf, showHost).map((group) => (
                    <View key={`${group.project}\n${group.where}`} style={{ gap: 6, paddingBottom: 4 }}>
                      <View style={{ flexDirection: "row", gap: 6 }}>
                        <Label lines={1} style={{ flexShrink: 0, maxWidth: "60%" }}>
                          {group.project}
                        </Label>
                        <Label color="foregroundMuted" lines={1} style={{ flexShrink: 1 }}>
                          {group.where}
                        </Label>
                      </View>
                      {group.cards.map(cardView)}
                    </View>
                  ))
                : visible.map(cardView)}
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Label size={13} weight="600">
                  {`${day.label} · ${day.cards.length}`}
                </Label>
                <View style={{ flex: 1, height: 1, backgroundColor: colors.border }} />
              </View>
            </View>
          );
        })}
        {shown.length > limit ? (
          <Button label={`还有 ${shown.length - limit} 个，再显示一些`} onPress={() => setLimit(limit + PAGE)} />
        ) : folded > 0 ? (
          <Button label={`显示更早的 ${folded} 个`} onPress={() => setShowOld(true)} />
        ) : null}
        {cards.length === 0 ? (
          <Label color="foregroundMuted" style={{ paddingVertical: 16, textAlign: "center" }}>
            {loading ? "正在读会话……" : empty}
          </Label>
        ) : null}
      </ScrollView>
    </View>
  );
}

function Tabs({ board, current, onPick }: { board: Board; current: PaneId; onPick(id: PaneId): void }) {
  const colors = useColors();
  return (
    <View style={{ flexDirection: "row", padding: 3, gap: 2, borderRadius: 9, backgroundColor: colors.surface1 }}>
      {PANE_IDS.map((id) => {
        const selected = id === current;
        return (
          <Pressable
            key={id}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            testID={`board-tab-${id}`}
            onPress={() => onPick(id)}
            style={{
              flex: 1,
              minHeight: 36,
              alignItems: "center",
              justifyContent: "center",
              borderRadius: 7,
              backgroundColor: selected ? colors.surface2 : "transparent",
            }}
          >
            <Label size={12} lines={1} weight={selected ? "600" : "400"} color={selected ? "foreground" : "foregroundMuted"}>
              {id === "tree" ? TREE.title : id === "archived" ? COLUMNS[id].title : `${COLUMNS[id].title} ${board[id].length}`}
            </Label>
          </Pressable>
        );
      })}
    </View>
  );
}

/** 没连上、没读出来的机器，收在一个小叹号里，点开看是哪几台。 */
function HostNotices({ hosts, states }: { hosts: readonly Host[]; states: StoreSnapshot["hosts"] }) {
  const colors = useColors();
  const [open, setOpen] = useState(false);
  const offline = hosts.filter((host) => host.status !== "online");
  const failed = hosts.filter((host) => states[host.serverId]?.status === "error");
  if (offline.length + failed.length === 0) return null;
  return (
    <>
      <Pressable accessibilityRole="button" accessibilityLabel="有机器没连上" hitSlop={6} onPress={() => setOpen(true)} style={{ padding: 6 }}>
        <Icon name="CircleAlert" size={16} color={colors[failed.length > 0 ? "statusDanger" : "statusWarning"]} />
      </Pressable>
      <Dialog title="这些机器的会话没显示" open={open} onOpenChange={setOpen} style={{ padding: 16, gap: 10 }}>
        {offline.map((host) => (
          <Label key={host.serverId} size={13}>{`${host.label}：没连上`}</Label>
        ))}
        {failed.map((host) => (
          <View key={host.serverId} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Label size={13} color="statusDanger" style={{ flexShrink: 1 }}>
              {`${host.label}：没读出来，${states[host.serverId]?.error}`}
            </Label>
            <Button compact label="重试" onPress={() => retryHost(host.serverId)} />
          </View>
        ))}
      </Dialog>
    </>
  );
}

function toOptions(names: readonly string[]): Option[] {
  return [...new Set(names)].filter(Boolean).sort().map((name) => ({ value: name, label: name }));
}
