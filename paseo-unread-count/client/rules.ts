import type { PluginAgentSnapshot } from "@getpaseo/plugin";

/**
 * 工作区行上「未看 N」的口径：Paseo 自己的未看标记（打开会话后由 Paseo 清除）。
 * 子 agent、后台 helper 不算；正在跑的不算（Paseo 在会话自己开新一轮时会保留旧标记）。
 */
type AgentFields = Pick<
  PluginAgentSnapshot,
  "background" | "parentAgentId" | "parentAgent" | "requiresAttention" | "attentionReason"
> &
  Partial<Pick<PluginAgentSnapshot, "status">>;

export function agentUnreadKind(agent: AgentFields): "finished" | "error" | null {
  if (agent.background || agent.parentAgentId != null || agent.parentAgent != null) return null;
  if (!agent.requiresAttention) return null;
  if (agent.status === "running" || agent.status === "initializing") return null;
  return agent.attentionReason === "finished" || agent.attentionReason === "error" ? agent.attentionReason : null;
}
