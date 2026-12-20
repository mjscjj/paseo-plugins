/// <reference lib="dom" />
import { getPaseoClient, type PluginComposerItemProps, useAgents, useComposer } from "@getpaseo/plugin/client";
import { Icon, useToast } from "@getpaseo/plugin/client/ui";
import { type ReactNode, useEffect, useLayoutEffect, useRef } from "react";
import { Pressable, Text, View } from "react-native";
import { SELF_KEY } from "../shared/marks.ts";
import { messageOf } from "./agent-store.ts";
import { type Colors, useBusy } from "./ui-bits.tsx";

export const LABEL = "压缩上下文";

/** 输入框里的「压缩上下文」：点一下给这个会话发 /compact。只有 Claude 的会话有，在跑时不能点。 */
export function CompactButton({ theme, host, layout }: PluginComposerItemProps) {
  const composer = useComposer();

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
  const button = (
    <CompactAgent
      hostId={host.id}
      agentId={agent?.key ?? null}
      running={!agent || agent.title === "running" || agent.title === "initializing"}
      colors={theme.colors}
      // 手机上 Paseo 把这些按钮收进一张菜单，光一个图标看不懂。
      labeled={layout.compact}
    />
  );
  return layout.compact ? button : <BesideRing>{button}</BesideRing>;
}

export function useCompact(hostId: string, agentId: string | null, running: boolean) {
  const toast = useToast();
  const [busy, run] = useBusy();
  const disabled = busy || running || agentId === null;
  const compact = () => {
    if (disabled || !agentId) return;
    run(async () => {
      try {
        await getPaseoClient(hostId).agents.ref(agentId).send("/compact", { activeTurnBehavior: "queue" });
        toast.show("已发送压缩请求");
      } catch (error) {
        toast.error(`没压缩：${messageOf(error)}`);
      }
    });
  };
  return { disabled, compact };
}

/** 给一个会话发 /compact 的图标按钮，在跑时不能点。输入框和看板卡片共用。 */
export function CompactAgent({ hostId, agentId, running, colors, labeled }: {
  hostId: string;
  agentId: string | null;
  running: boolean;
  colors: Colors;
  labeled?: boolean;
}) {
  const { disabled, compact } = useCompact(hostId, agentId, running);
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
        height: labeled ? 40 : 28,
        borderRadius: 6,
        opacity: disabled ? 0.35 : pressed ? 0.6 : 1,
      })}
    >
      <Icon name="FoldVertical" size={16} color={colors.foregroundMuted} />
      {labeled ? <Text style={{ color: colors.foreground, fontSize: 14 }}>{LABEL}</Text> : null}
    </Pressable>
  );
}

/**
 * Paseo 只让插件把按钮放在输入框左边那排，所以在网页和桌面端把它挪到右边上下文圆圈的左边。
 * 只挪里面那一层，外面那层留在原处，React 照常更新和卸载。找不到圆圈就留在左边。
 */
function BesideRing({ children }: { children: ReactNode }) {
  const home = useRef<View>(null);
  const slot = useRef<View>(null);
  useLayoutEffect(() => {
    const from = home.current as unknown as HTMLElement;
    const moved = slot.current as unknown as HTMLElement;
    const composer = from.closest?.('[data-testid="message-input-root"]');
    if (!composer) return;
    const place = () => {
      let ring = composer.querySelector('[data-testid="context-window-meter"]');
      // 圆圈外面包了几层只有它自己的壳，找到跟麦克风、发送并排的那一层。
      while (ring?.parentElement?.childElementCount === 1) ring = ring.parentElement;
      if (ring) {
        if (ring.previousElementSibling !== moved) ring.before(moved);
      } else if (!moved.isConnected) from.append(moved);
    };
    place();
    const observer = new MutationObserver(place);
    observer.observe(composer, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      from.append(moved);
    };
  }, []);
  return (
    <View ref={home}>
      <View ref={slot}>{children}</View>
    </View>
  );
}
