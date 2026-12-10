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

export function Filters({
  filter,
  onChange,
  projects,
  hosts,
  view,
  onView,
  compact,
}: {
  filter: Filter;
  onChange(filter: Filter): void;
  projects: readonly Option[];
  hosts: readonly Option[];
  view: BoardView;
  onView(patch: Partial<BoardView>): void;
  compact: boolean;
}) {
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
      {projects.length > 1 || filter.project ? (
        <Picker title="项目" all="全部项目" icon="Folder" value={filter.project} options={projects} onChange={(project) => onChange({ ...filter, project })} />
      ) : null}
      {hosts.length > 1 || filter.hostId ? (
        <Picker title="机器" all="全部机器" icon="Server" value={filter.hostId} options={hosts} onChange={(hostId) => onChange({ ...filter, hostId })} />
      ) : null}
      <Toggle label="子 Agent" on={view.showChildren} onChange={(showChildren) => onView({ showChildren })} />
      <Highlight view={view} showHost={hosts.length > 1} onView={onView} />
      <Toggle label="按工作区分组" on={view.grouped} onChange={(grouped) => onView({ grouped })} />
    </View>
  );
}

function Toggle({ label, on, onChange }: { label: string; on: boolean; onChange(on: boolean): void }) {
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
      <Label color={on ? "foreground" : "foregroundMuted"}>{label}</Label>
    </Pressable>
  );
}

const PLACE_NAMES: Record<PlaceKind, string> = { host: "机器", project: "项目", workspace: "工作区" };

/** 选哪几样放在名字前面突出，每样能单独关掉颜色。 */
function Highlight({ view, showHost, onView }: { view: BoardView; showHost: boolean; onView(patch: Partial<BoardView>): void }) {
  const [open, setOpen] = useState(false);
  const flip = (kinds: readonly PlaceKind[], kind: PlaceKind) => PLACE_KINDS.filter((item) => kinds.includes(item) !== (item === kind));
  return (
    <>
      <Button icon="Palette" label="突出显示" onPress={() => setOpen(true)} />
      <Dialog title="名字前面突出显示" open={open} onOpenChange={setOpen} style={{ padding: 8, gap: 2 }}>
        {PLACE_KINDS.filter((kind) => kind !== "host" || showHost).map((kind) => (
          <OptionRow
              key={kind}
              label={PLACE_NAMES[kind]}
              selected={view.highlight.includes(kind)}
              onPress={() => onView({ highlight: flip(view.highlight, kind) })}
            >
              <Toggle label="颜色" on={!view.plain.includes(kind)} onChange={() => onView({ plain: flip(view.plain, kind) })} />
            </OptionRow>
        ))}
      </Dialog>
    </>
  );
}

/** children 是这一行自己的设置，选中了才显示。 */
function OptionRow({ label, selected, onPress, children }: { label: string; selected: boolean; onPress(): void; children?: ReactNode }) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        minHeight: 40,
        paddingHorizontal: 12,
        borderRadius: 8,
        backgroundColor: pressed || selected ? colors.surface2 : "transparent",
      })}
    >
      <Label size={14} lines={1} style={{ flex: 1 }}>
        {label}
      </Label>
      {selected ? children : null}
      {selected ? <Icon name="Check" size={16} color={colors.accent} /> : null}
    </Pressable>
  );
}

function Picker({
  title,
  all,
  icon,
  value,
  options,
  onChange,
}: {
  title: string;
  all: string;
  icon: string;
  value: string | null;
  options: readonly Option[];
  onChange(value: string | null): void;
}) {
  const colors = useColors();
  const [open, setOpen] = useState(false);
  const current = options.find((option) => option.value === value);
  const pick = (next: string | null) => {
    setOpen(false);
    onChange(next);
  };
  return (
    <>
      <Button icon={icon} label={current?.label ?? value ?? all} onPress={() => setOpen(true)} style={{ maxWidth: 170, ...(value ? { borderColor: colors.accent } : null) }} />
      <Dialog title={`按${title}筛选`} open={open} onOpenChange={setOpen} style={{ padding: 8, gap: 2 }}>
        {[{ value: null, label: all }, ...options].map((option) => (
          <OptionRow key={option.value ?? ""} label={option.label} selected={option.value === value} onPress={() => pick(option.value)} />
        ))}
      </Dialog>
    </>
  );
}
