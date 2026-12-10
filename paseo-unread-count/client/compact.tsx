import { getPaseoClient, type PluginComposerItemProps, useAgents, useComposer } from "@getpaseo/plugin/client";
import { Icon, useToast } from "@getpaseo/plugin/client/ui";
import { useEffect } from "react";
import { Pressable, Text } from "react-native";
import { SELF_KEY } from "../shared/marks.ts";
import { messageOf } from "./agent-store.ts";
import { useBusy } from "./ui-bits.tsx";

const LABEL = "压缩上下文";

/** 输入框里的「压缩上下文」：点一下给这个会话发 /compact。只有 Claude 的会话有，在跑时不能点。 */
export function CompactButton({ theme, host, layout }: PluginComposerItemProps) {
  const composer = useComposer();
  const { colors } = theme;
  const toast = useToast();
  const [busy, run] = useBusy();

  // Paseo 不告诉输入框里的按钮它在哪个会话，只给会话的 metadata。所以往里写一个独有的记号，再凭它找到会话。
  const shown = composer.context === "agent" && composer.agent.provider === "claude";
  const mark = composer.agent.metadata[SELF_KEY];
  const found = useAgents({
    hosts: [host.id],
    where: (agent) => mark !== undefined && agent.metadata[SELF_KEY] === mark,
    groupBy: (agent) => ({ key: agent.id, title: agent.status }),
  });
  // 记号跟着 metadata 被复制到了别的会话，也重写一个，免得发错。
  const unmarked = shown && (mark === undefined || found.length > 1);
  useEffect(() => {
    if (unmarked) void composer.setMetadata({ [SELF_KEY]: `${Date.now()}-${Math.random()}` }).catch(() => {});
  }, [unmarked]);

  if (!shown) return null;
  const agent = found.length === 1 ? found[0]! : null;
  const disabled = busy || !agent || agent.title === "running" || agent.title === "initializing";
  const compact = () =>
    run(async () => {
      try {
        await getPaseoClient(host.id).agents.ref(agent!.key).send("/compact");
      } catch (error) {
        toast.error(`没压缩：${messageOf(error)}`);
      }
    });
  return (
    <Pressable
      // 网页和桌面端鼠标停上去的提示。
      ref={(view) => (view as unknown as { setAttribute?(name: string, value: string): void } | null)?.setAttribute?.("title", LABEL)}
      accessibilityRole="button"
      accessibilityLabel={LABEL}
      accessibilityState={{ disabled }}
      testID="compact-context"
      disabled={disabled}
      hitSlop={4}
      onPress={compact}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 8,
        minWidth: 28,
        height: layout.compact ? 40 : 28,
        borderRadius: 6,
        opacity: disabled ? 0.35 : pressed ? 0.6 : 1,
      })}
    >
      <Icon name="FoldVertical" size={16} color={colors.foregroundMuted} />
      {/* 手机上 Paseo 把这些按钮收进一张菜单，光一个图标看不懂。 */}
      {layout.compact ? <Text style={{ color: colors.foreground, fontSize: 14 }}>{LABEL}</Text> : null}
    </Pressable>
  );
}
