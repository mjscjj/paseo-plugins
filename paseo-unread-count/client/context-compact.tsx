/// <reference lib="dom" />
import { type PluginChatFooterItemProps, useAgent } from "@getpaseo/plugin/client";
import { useLayoutEffect, useRef } from "react";
import { Text, View } from "react-native";
import { CONTEXT_KEY } from "../shared/marks.ts";
import { isActive } from "./board-model.ts";
import { CompactAgent, LABEL, useCompact } from "./compact.tsx";
import type { Colors } from "./ui-bits.tsx";

// 对话末尾的插件入口同时覆盖完整会话和看板浮层，且直接提供会话和主机。
export function ContextCompact({ agentId, host, theme, layout }: PluginChatFooterItemProps) {
  const agent = useAgent(agentId);
  if (!agent || agent.hostId !== host.id || (agent.provider !== "claude" && agent.provider !== "codex")) return null;
  const running = isActive(agent);
  const props = { hostId: host.id, agentId, running, colors: theme.colors };
  if (layout.platform === "web") return <WebCompact {...props} />;

  // 原生 App 的上下文面板没有插件插槽，把用量和按钮放在对话末尾。
  const usage = agent.metadata[CONTEXT_KEY] as { used?: number; max?: number } | undefined;
  const percent = usage?.max && usage.used != null ? Math.round(100 * usage.used / usage.max) : null;
  return (
    <View style={{ paddingHorizontal: 12, flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 12 }}>
      {percent != null ? <Text style={{ color: theme.colors.foregroundMuted }}>上下文 {percent}%</Text> : null}
      <CompactAgent {...props} labeled />
    </View>
  );
}

const METER = '[data-testid="context-window-meter"]';
const DETAILS = '[data-testid="context-window-details"]';
const SHEET = '[role="dialog"][aria-label="上下文窗口"],[role="dialog"][aria-label="Context window"]';

function WebCompact({ hostId, agentId, running, colors }: {
  hostId: string;
  agentId: string;
  running: boolean;
  colors: Colors;
}) {
  const anchor = useRef<View>(null);
  const action = useCompact(hostId, agentId, running);
  const button = useRef<HTMLButtonElement | null>(null);
  useLayoutEffect(() => {
    const root = anchor.current as unknown as HTMLElement;
    const pane = root.closest('[data-testid="board-chat"],[data-testid="workspace-pane-main"]');
    if (!pane) return;
    const doc = root.ownerDocument;
    const control = doc.createElement("button");
    button.current = control;
    control.type = "button";
    control.dataset.testid = "context-details-compact";
    control.style.cssText = "align-self:stretch;min-height:38px;border:1px solid;border-radius:9px;margin-top:5px;font:500 14px system-ui;";

    // 详情在独立浮层里。只接管本窗格的圆圈刚打开的面板，已有的浮层可能属于另一个分屏。
    let stop = () => {};
    const activate = (event: Event) => {
      const target = event.target as HTMLElement;
      const meter = target.closest(METER) ?? target.closest('[role="button"]')?.querySelector(METER);
      if (!meter || control.isConnected) return;
      // 鼠标可能从一个分屏直接划到另一个分屏。先取消上一次等待，再检查新的来源。
      stop();
      if (!pane.contains(meter) || pane.querySelectorAll(METER).length !== 1) return;
      const existing = new Set(Array.from(doc.querySelectorAll(DETAILS + "," + SHEET)));
      const observer = new MutationObserver(() => {
        if (!meter.isConnected) return stop();
        for (const panel of Array.from(doc.querySelectorAll(DETAILS + "," + SHEET))) {
          if (existing.has(panel)) continue;
          const body = panel.matches(DETAILS) ? panel : panel.lastElementChild;
          const summary = body?.firstElementChild;
          if (!summary) continue;
          stop();
          summary.append(control);
          return;
        }
      });
      observer.observe(doc.body, { childList: true, subtree: true });
      const timer = setTimeout(() => stop(), 1600);
      stop = () => {
        clearTimeout(timer);
        observer.disconnect();
      };
    };
    const triggers = ["pointerover", "focusin", "click"];
    for (const name of triggers) doc.addEventListener(name, activate, true);
    return () => {
      stop();
      for (const name of triggers) doc.removeEventListener(name, activate, true);
      control.remove();
      button.current = null;
    };
  }, [hostId, agentId]);
  useLayoutEffect(() => {
    const control = button.current;
    if (!control) return;
    control.disabled = action.disabled;
    control.onclick = action.compact;
    control.textContent = running ? "运行中，暂不能压缩" : action.disabled ? "正在发送…" : LABEL;
    Object.assign(control.style, {
      background: colors.surface1, borderColor: colors.border, color: colors.foreground,
      cursor: action.disabled ? "default" : "pointer", opacity: action.disabled ? "0.55" : "1",
    });
  });
  return <View ref={anchor} />;
}
