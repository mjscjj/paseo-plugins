import { type PluginSurfaceProps, type SettingsState, useSettings } from "@getpaseo/plugin/client";
import {
  SettingsAction,
  SettingsCard,
  SettingsInput,
  SettingsSection,
  TextInput,
} from "@getpaseo/plugin/client/ui";
import { useRef, useState } from "react";
import { Text } from "react-native";
import { type Phrase, phraseSettings } from "../shared/phrases.ts";

type ReadySettings = Extract<SettingsState<typeof phraseSettings.schema>, { status: "ready" }>;

export function PhraseSettingsScreen({ theme }: PluginSurfaceProps) {
  const settings = useSettings(phraseSettings);
  const textStyle = { color: theme.colors.foregroundMuted, fontSize: 12 };

  if (settings.status === "loading") return <Text style={textStyle}>正在读取设置…</Text>;
  if (settings.status !== "ready") {
    return (
      <SettingsSection title="快捷短语">
        <Text style={textStyle}>{settings.error}</Text>
        <SettingsAction label="重新读取" actionLabel="重试" onPress={settings.reload} />
        {settings.status === "invalid" ? (
          <SettingsAction label="恢复默认短语" actionLabel="重置" onPress={settings.reset} />
        ) : null}
      </SettingsSection>
    );
  }
  return <PhraseEditor settings={settings} theme={theme} />;
}

function PhraseEditor({
  settings,
  theme,
}: {
  settings: ReadySettings;
  theme: PluginSurfaceProps["theme"];
}) {
  const nextId = useRef(0);
  const [rows, setRows] = useState(() =>
    settings.values.phrases.map((phrase) => ({ ...phrase, id: nextId.current++ })),
  );
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const change = (next: typeof rows) => {
    setRows(next);
    setDirty(true);
    setError(null);
  };
  const edit = (id: number, patch: Partial<Phrase>) =>
    change(rows.map((row) => (row.id === id ? { ...row, ...patch } : row)));

  const save = async () => {
    const parsed = phraseSettings.schema.safeParse({ phrases: rows });
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const index = issue?.path[1];
      setError(`${typeof index === "number" ? `第 ${index + 1} 条：` : ""}${issue?.message}`);
      return;
    }
    if (await settings.save(parsed.data, settings.revision)) setDirty(false);
  };

  return (
    <SettingsSection
      title="快捷短语"
      info="在输入框里只打短语（比如 bq）发送，就把对应内容放进 BB 队列，Agent 空闲时发出。后面空一格还能再补一句，会接在内容后面。只对这台机器上的会话生效。"
    >
      {rows.map((row) => (
        <SettingsCard key={row.id}>
          <SettingsInput
            label="短语"
            initialValue={row.key}
            placeholder="例如 bw"
            disabled={settings.saving}
            onChangeText={(key) => edit(row.id, { key })}
          />
          <TextInput
            accessibilityLabel="内容"
            value={row.text}
            placeholder="要排队发出的完整内容"
            placeholderTextColor={theme.colors.foregroundMuted}
            editable={!settings.saving}
            multiline
            onChangeText={(text) => edit(row.id, { text })}
            style={{
              margin: 16,
              padding: 12,
              minHeight: 64,
              borderRadius: 8,
              fontSize: 14,
              lineHeight: 20,
              textAlignVertical: "top",
              color: theme.colors.foreground,
              backgroundColor: theme.colors.surface2,
            }}
          />
          <SettingsAction
            label="删除这条"
            actionLabel="删除"
            disabled={settings.saving}
            onPress={() => change(rows.filter((item) => item.id !== row.id))}
          />
        </SettingsCard>
      ))}
      <SettingsCard>
        <SettingsAction
          label="再加一条"
          actionLabel="添加"
          disabled={settings.saving}
          onPress={() => change([...rows, { id: nextId.current++, key: "", text: "" }])}
        />
        <SettingsAction
          label="保存全部短语"
          error={error ?? settings.saveError}
          actionLabel={settings.saving ? "保存中…" : "保存"}
          disabled={settings.saving || !dirty}
          onPress={() => void save()}
        />
      </SettingsCard>
    </SettingsSection>
  );
}
