import { readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import { islandRpc } from "./shared/island.ts";
import { machineRpc } from "./shared/machine.ts";
import { CONTEXT_KEY } from "./shared/marks.ts";

export default function contribute(server: PluginServerContext) {
  // 名字用这台机器在机群里登记的那个（dev1、mac2）；没进机群的就不报。
  server.handle(machineRpc, async () => {
    const serverId = await readFile(join(process.env.PASEO_HOME ?? join(homedir(), ".paseo"), "server-id"), "utf8");
    const node = await readFile(join(homedir(), ".config/fleet/node.json"), "utf8").then(JSON.parse, () => null);
    return { serverId: serverId.trim(), name: typeof node?.name === "string" ? node.name : null };
  });

  // 串行替换，避免快速切换会话时旧数据盖住新数据。
  let writing = Promise.resolve();
  server.handle(islandRpc, async (state) => {
    const file = join(process.env.PASEO_HOME ?? join(homedir(), ".paseo"), "board-island.json");
    writing = writing.catch(() => {}).then(async () => {
      await writeFile(`${file}.tmp`, JSON.stringify({ ...state, at: new Date().toISOString() }), { mode: 0o600 });
      await rename(`${file}.tmp`, file);
    });
    await writing;
    return {};
  });

  // 每轮跑完，把上下文用量记到会话上。
  return server.addHook("agent.turn.after", async ({ agent }, { paseo }) => {
    if (agent.background) return;
    const ref = paseo.agents.ref(agent.id);
    await ref.refresh();
    const { contextWindowUsedTokens: used, contextWindowMaxTokens: max } = ref.lastUsage ?? {};
    if (used && max) await ref.setMetadata({ [CONTEXT_KEY]: { used, max } });
  });
}
