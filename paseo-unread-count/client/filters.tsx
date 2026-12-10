import { Icon, TextInput } from "@getpaseo/plugin/client/ui";
import { type ReactNode, useState } from "react";
import { Pressable, View } from "react-native";
import { type Filter, PLACE_KINDS, type PlaceKind } from "./board-model.ts";
import { Button, Dialog, Label, useColors } from "./ui-bits.tsx";
import type { View as BoardView } from "./view-settings.ts";

export interface Option {
  value: string;
  label: string;
}

interface SettingsProps {
  filter: Filter;
  onChange(filter: Filter): void;
  projects: readonly Option[];
  hosts: readonly Option[];
  view: BoardView;
  onView(patch: Partial<BoardView>): void;
}

/** 看板顶上一行：搜索、设置、有机器没连上时的小叹号。 */
export function Filters({
  filter,
  onChange,
  projects,
  hosts,
  view,
  onView,
  compact,
  notices,
}: SettingsProps & { compact: boolean; notices: ReactNode }) {
  const colors = useColors();
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
      <View
        // 自己接住点击，免得被当成点空白，把聊天浮层收掉。
        onStartShouldSetResponder={() => true}
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
          height: 32,
          paddingHorizontal: 10,
          borderRadius: 7,
          borderWidth: 1,
          borderColor: colors.border,
          backgroundColor: colors.surface1,
          ...(compact ? { flexGrow: 1, flexBasis: 150 } : { width: 220 }),
        }}
      >
        <Icon name="Search" size={14} color={colors.foregroundMuted} />
        <TextInput
          accessibilityLabel="搜索会话"
          placeholder={compact ? "搜会话" : "搜标题、项目、模型"}
          placeholderTextColor={colors.foregroundMuted}
          value={filter.text}
          onChangeText={(text) => onChange({ ...filter, text })}
          // 手机上小于 16 号字，浏览器会自动放大页面。
          style={{ flex: 1, minWidth: 0, padding: 0, fontSize: compact ? 16 : 13, color: colors.foreground }}
        />
        {filter.text ? <Button compact tone="ghost" icon="X" hint="清空搜索" onPress={() => onChange({ ...filter, text: "" })} /> : null}
      </View>
      <Settings filter={filter} onChange={onChange} projects={projects} hosts={hosts} view={view} onView={onView} />
      {notices}
    </View>
  );
}

/** bare：旁边已经写了名字，只画开关。 */
function Toggle({ label, bare, on, onChange }: { label: string; bare?: boolean; on: boolean; onChange(on: boolean): void }) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      aria-checked={on}
      onPress={() => onChange(!on)}
      style={{ flexDirection: "row", alignItems: "center", gap: 6, minHeight: 32, paddingHorizontal: 4 }}
    >
      <View
        style={{
          width: 28,
          height: 16,
          padding: 1,
          borderRadius: 8,
          alignItems: on ? "flex-end" : "flex-start",
          // 关着时加一圈边，不然在选中的行上看不见底。
          borderWidth: 1,
          borderColor: on ? colors.accent : colors.foregroundMuted,
          backgroundColor: on ? colors.accent : "transparent",
        }}
      >
        <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: on ? colors.accentForeground : colors.foregroundMuted }} />
      </View>
      {bare ? null : <Label color={on ? "foreground" : "foregroundMuted"}>{label}</Label>}
    </Pressable>
  );
}

const PLACE_NAMES: Record<PlaceKind, string> = { host: "机器", project: "项目", workspace: "工作区" };

/** 看板的设置都收在这一个按钮里；筛掉了东西就写在按钮上，免得忘了。 */
function Settings({ filter, onChange, projects, hosts, view, onView }: SettingsProps) {
  const [open, setOpen] = useState(false);
  const colors = useColors();
  // 已经从 Paseo 里删掉的机器不算。
  const excludedHosts = view.excludedHosts.filter((id) => hosts.some((host) => host.value === id));
  const excluded = excludedHosts.length + view.excludedProjects.length;
  const notes = [
    hosts.find((host) => host.value === filter.hostId)?.label,
    filter.project,
    excluded > 0 ? `排除 ${excluded}` : null,
  ].filter(Boolean);
  return (
    <>
      <Button
        icon="SlidersHorizontal"
        hint="看板设置"
        label={["设置", ...notes].join(" · ")}
        onPress={() => setOpen(true)}
        style={{ maxWidth: 260, ...(notes.length > 0 ? { borderColor: colors.accent } : null) }}
      />
      <Dialog title="看板设置" open={open} onOpenChange={setOpen} style={{ padding: 12, gap: 16 }}>
        <Section title="显示">
          <Row label="子 Agent 单独出卡">
            <Toggle label="子 Agent 单独出卡" bare on={view.showChildren} onChange={(showChildren) => onView({ showChildren })} />
          </Row>
          <Row label="按工作区分组">
            <Toggle label="按工作区分组" bare on={view.grouped} onChange={(grouped) => onView({ grouped })} />
          </Row>
        </Section>
        <Section title="名字前面突出显示">
          {PLACE_KINDS.filter((kind) => kind !== "host" || hosts.length - excludedHosts.length > 1).map((kind) => (
            <Row key={kind} label={PLACE_NAMES[kind]}>
              {view.highlight.includes(kind) ? (
                <Toggle label="颜色" on={!view.plain.includes(kind)} onChange={() => onView({ plain: flip(view.plain, kind) })} />
              ) : null}
              <Toggle label={`突出${PLACE_NAMES[kind]}`} bare on={view.highlight.includes(kind)} onChange={() => onView({ highlight: flip(view.highlight, kind) })} />
            </Row>
          ))}
        </Section>
        {hosts.length > 1 ? (
          <Pick
            title="机器"
            options={hosts}
            only={filter.hostId}
            onOnly={(hostId) => onChange({ ...filter, hostId })}
            excluded={excludedHosts}
            onExclude={(ids) => onView({ excludedHosts: ids })}
          />
        ) : null}
        {projects.length > 1 ? (
          <Pick
            title="项目"
            options={projects}
            only={filter.project}
            onOnly={(project) => onChange({ ...filter, project })}
            excluded={view.excludedProjects}
            onExclude={(names) => onView({ excludedProjects: names })}
          />
        ) : null}
      </Dialog>
    </>
  );
}

function flip(kinds: readonly PlaceKind[], kind: PlaceKind): PlaceKind[] {
  return PLACE_KINDS.filter((item) => kinds.includes(item) !== (item === kind));
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ gap: 2 }}>
      <Label size={12} color="foregroundMuted" style={{ paddingHorizontal: 8, paddingBottom: 2 }}>
        {title}
      </Label>
      {children}
    </View>
  );
}

function Row({ label, muted, selected, onPress, children }: {
  label: string;
  muted?: boolean;
  selected?: boolean;
  /** 点名字做什么；不给就只有后面的开关能点。 */
  onPress?(): void;
  children: ReactNode;
}) {
  const colors = useColors();
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        minHeight: 38,
        paddingHorizontal: 8,
        borderRadius: 8,
        backgroundColor: selected ? colors.surface2 : "transparent",
      }}
    >
      <Pressable
        accessibilityRole={onPress ? "button" : undefined}
        accessibilityState={{ selected }}
        disabled={!onPress}
        onPress={onPress}
        style={{ flex: 1, minWidth: 0, minHeight: 38, flexDirection: "row", alignItems: "center", gap: 6 }}
      >
        <Label size={14} color={muted ? "foregroundMuted" : "foreground"} lines={1} style={{ flexShrink: 1 }}>
          {label}
        </Label>
        {selected ? <Icon name="Check" size={14} color={colors.accent} /> : null}
      </Pressable>
      {children}
    </View>
  );
}

/** 机器或项目：点名字只看它，再点一下恢复；后面的开关是排除。 */
function Pick({ title, options, only, onOnly, excluded, onExclude }: {
  title: string;
  options: readonly Option[];
  only: string | null;
  onOnly(value: string | null): void;
  excluded: readonly string[];
  onExclude(values: string[]): void;
}) {
  return (
    <Section title={`${title}（点名字只看它）`}>
      {options.map(({ value, label }) => {
        const out = excluded.includes(value);
        const selected = only === value;
        return (
          <Row key={value} label={label} muted={out} selected={selected} onPress={out ? undefined : () => onOnly(selected ? null : value)}>
            <Toggle
              label="排除"
              on={out}
              onChange={() => {
                onExclude(out ? excluded.filter((item) => item !== value) : [...excluded, value]);
                if (selected) onOnly(null);
              }}
            />
          </Row>
        );
      })}
    </Section>
  );
}
