import type { PluginClientContext } from "@getpaseo/plugin/client";
import { BB_INGEST_METHOD, BB_PLUGIN_ID } from "../shared/contracts.ts";
import { CC_INGEST_METHOD, CC_PREFIX_REGEX } from "../shared/cc-contracts.ts";
import { type Phrase, resolveBbText } from "../shared/phrases.ts";

interface SendOptions {
  messageId?: string;
  sourceAgentId?: string;
  sourceAgentServerId?: string;
  sessionMode?: string;
  images?: unknown[];
  attachments?: unknown[];
}

interface NativeClient {
  getLastServerInfoMessage(): { serverId: string } | null;
  sendAgentMessage(agentId: string, text: string, options?: SendOptions): Promise<unknown>;
  invokePluginRpc(plugin: string, method: string, input: unknown): Promise<{
    accepted: boolean;
    error?: string | null;
    deliveryStatus?: "queued";
  }>;
}

// Paseo 0.21's SDK forwards an unsubscribed list() via Reflect.get(client, "fetchAgents", client).
// Observe that one synchronous lookup only. Never keep a global hook across an await.
function resolveClient(paseo: PluginClientContext["paseo"]): NativeClient {
  const get = Reflect.get;
  let found: NativeClient | undefined;
  try {
    Reflect.get = function (target: object, key: PropertyKey, receiver = target) {
      if (key === "fetchAgents" && receiver === target) {
        found = target as NativeClient;
        Reflect.get = get;
      }
      return get(target, key, receiver);
    } as typeof Reflect.get;
    void paseo.agents.list({ scope: "active", page: { limit: 1 } }).catch((error) => {
      console.error("[bb-queue] agent listing failed", error);
    });
  } finally {
    Reflect.get = get;
  }
  if (!found || typeof found.invokePluginRpc !== "function") {
    throw new Error("BB/CC 无法识别当前 Paseo 的消息发送接口");
  }
  return found;
}

// One renderer may load this plugin from several hosts. Only route for hosts with a
// registered owner, including after reconnects that replace the connection object.
// v2 routes phrases too. It wraps the v1 bridge another host's older plugin may have installed.
const KEY = Symbol.for("bb-queue.native-send.v2");
interface Owner {
  serverId: string;
  phrases(): readonly Phrase[];
}
interface Bridge {
  hosts: Map<symbol, Owner>;
  uninstall(): void;
}

export function registerNativeQueue(
  paseo: PluginClientContext["paseo"],
  phrases: () => readonly Phrase[],
): () => void {
  if (!("queue" in paseo.agents.ref("bb-queue"))) return () => {};
  const client = resolveClient(paseo);
  const host = client.getLastServerInfoMessage()?.serverId;
  if (!host) throw new Error("BB/CC 无法确认当前 Paseo 主机");
  const proto: NativeClient & { [KEY]?: Bridge } = Object.getPrototypeOf(client);
  if (typeof proto.sendAgentMessage !== "function" || client.sendAgentMessage !== proto.sendAgentMessage) {
    throw new Error("BB/CC 无法接管当前 Paseo 连接的发送方法");
  }
  if (!proto[KEY]) {
    const original = proto.sendAgentMessage;
    const hosts = new Map<symbol, Owner>();
    const send: NativeClient["sendAgentMessage"] = async function (this: NativeClient, ...args) {
      const [agentId, text, options] = args;
      const serverId = this.getLastServerInfoMessage()?.serverId;
      const owners = Array.from(hosts.values()).filter((owner) => owner.serverId === serverId);
      const method = owners.some((owner) => resolveBbText(text, owner.phrases()) !== null)
        ? BB_INGEST_METHOD
        : CC_PREFIX_REGEX.test(text) ? CC_INGEST_METHOD : null;
      if (
        !method ||
        options?.sourceAgentId ||
        options?.sourceAgentServerId ||
        owners.length === 0
      ) {
        return original.apply(this, args);
      }
      const { messageId, sessionMode, images, attachments } = options ?? {};
      const result = await this.invokePluginRpc(BB_PLUGIN_ID, method, {
        agentId, text,
        ...(messageId !== undefined && { messageId }),
        ...(sessionMode !== undefined && { sessionMode }),
        ...(images !== undefined && { images }),
        ...(attachments !== undefined && { attachments }),
      });
      if (!result.accepted) throw new Error(result.error ?? "BB/CC 入队失败");
      return result.deliveryStatus === "queued" ? { deliveryStatus: "queued" } : {};
    };
    proto.sendAgentMessage = send;
    proto[KEY] = {
      hosts,
      uninstall() {
        if (proto.sendAgentMessage === send) proto.sendAgentMessage = original;
        delete proto[KEY];
      },
    };
  }
  const bridge = proto[KEY];
  const owner = Symbol();
  bridge.hosts.set(owner, { serverId: host, phrases });
  return () => {
    if (bridge.hosts.delete(owner) && bridge.hosts.size === 0) bridge.uninstall();
  };
}
