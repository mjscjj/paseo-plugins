import { TextInput } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { messageOf, renameAgent } from "./agent-store.ts";
import { type AgentData, titleOf } from "./board-model.ts";
import { Button, Dialog, Label, useBusy, useColors } from "./ui-bits.tsx";

/** 改会话名字；改的是 Paseo 里的名字，侧边栏和标签也跟着变。 */
export function RenameDialog({ agent, onClose }: { agent: AgentData; onClose(): void }) {
  const colors = useColors();
  const [name, setName] = useState(titleOf(agent));
  const [error, setError] = useState<string | null>(null);
  const [busy, run] = useBusy();
  const save = () =>
    run(async () => {
      try {
        await renameAgent(agent, name.trim());
        onClose();
      } catch (reason) {
        setError(messageOf(reason));
      }
    });
  return (
    <Dialog title="改名字" open onOpenChange={(open) => (open ? undefined : onClose())} style={{ padding: 16, gap: 12 }}>
      <TextInput
        accessibilityLabel="新名字"
        autoFocus
        selectTextOnFocus
        value={name}
        onChangeText={setName}
        onSubmitEditing={() => (name.trim() ? save() : undefined)}
        style={{
          height: 40,
          paddingHorizontal: 12,
          borderRadius: 8,
          borderWidth: 1,
          borderColor: colors.border,
          backgroundColor: colors.surface1,
          color: colors.foreground,
          fontSize: 16,
        }}
      />
      {error ? <Label color="statusDanger">{error}</Label> : null}
      <Button label={busy ? "正在改……" : "保存"} disabled={busy || !name.trim()} onPress={save} />
    </Dialog>
  );
}
