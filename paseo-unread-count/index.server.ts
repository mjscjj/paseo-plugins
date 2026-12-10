import type { PluginServerContext } from "@getpaseo/plugin/server";
import { CONTEXT_KEY } from "./shared/marks.ts";

/** 每轮跑完，把上下文用量记到会话上。 */
export default function contribute(server: PluginServerContext) {
  return server.addHook("agent.turn.after", async ({ agent }, { paseo }) => {
    if (agent.background) return;
    const ref = paseo.agents.ref(agent.id);
    await ref.refresh();
    const { contextWindowUsedTokens: used, contextWindowMaxTokens: max } = ref.lastUsage ?? {};
    if (used && max) await ref.setMetadata({ [CONTEXT_KEY]: { used, max } });
  });
}
