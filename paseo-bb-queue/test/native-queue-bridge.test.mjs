import assert from "node:assert/strict";
import test from "node:test";
import { registerNativeQueue } from "../plugin/client/native-queue-bridge.ts";

class Connection {
  calls = [];
  constructor(serverId) {
    this.serverId = serverId;
  }
  getLastServerInfoMessage() {
    return { serverId: this.serverId };
  }
  async fetchAgents() {
    return { entries: [] };
  }
  async sendAgentMessage(...args) {
    this.calls.push(["native", ...args]);
    return { messageId: "native-id" };
  }
  async invokePluginRpc(...args) {
    this.calls.push(args);
    return { accepted: true, deliveryStatus: "queued" };
  }
}

// Model the SDK's server channel, including its synchronous proxy lookup.
function attach(connection, phrases = []) {
  const channel = new Proxy({}, {
    get(_, key) {
      return (...args) => Reflect.apply(Reflect.get(connection, key, connection), connection, args);
    },
  });
  return registerNativeQueue({
    agents: { ref: () => ({ queue: {} }), list: (options) => channel.fetchAgents(options) },
  }, () => phrases);
}

test("native queue: busy BB and timed CC bypass native send and keep wire attachments", async (t) => {
  const client = new Connection("mac");
  const get = Reflect.get;
  t.after(attach(client));
  assert.equal(Reflect.get, get);
  const payload = {
    messageId: "msg_1", sessionMode: "mode",
    images: [{ data: "YQ==", mimeType: "image/png" }],
    attachments: [{ type: "text", text: "file" }],
  };
  const text = "bb 跑完后再检查一次";
  assert.deepEqual(await client.sendAgentMessage("a", text, { ...payload, activeTurnBehavior: "queue" }),
    { deliveryStatus: "queued" });
  await client.sendAgentMessage("a", "Cc　定时");
  assert.deepEqual(client.calls, [
    ["bb-queue", "bb.ingest", { agentId: "a", text, ...payload }],
    ["bb-queue", "cc.ingest", { agentId: "a", text: "Cc　定时" }],
  ]);
});

test("native queue: leave ordinary messages, agent sends and other hosts alone", async (t) => {
  const client = new Connection("mac");
  const remote = new Connection("remote");
  t.after(attach(client));
  const messages = [["hello"], ["ccache"], ["bb"], ["bb child", { sourceAgentId: "p" }]];
  for (const [text, options] of messages) await client.sendAgentMessage("a", text, options);
  assert.deepEqual(client.calls, messages.map(([text, options]) => ["native", "a", text, options]));
  await remote.sendAgentMessage("a", "bb remote");
  assert.equal(remote.calls[0][0], "native");
});

test("native queue: a phrase routes only on the host that defines it", async (t) => {
  const mac = new Connection("mac");
  const dev = new Connection("dev");
  t.after(attach(mac, [{ key: "bq", text: "review" }]));
  t.after(attach(dev));
  await mac.sendAgentMessage("a", "BQ");
  await mac.sendAgentMessage("a", "bqueue 清一下");
  await dev.sendAgentMessage("a", "bq");
  assert.deepEqual(mac.calls, [
    ["bb-queue", "bb.ingest", { agentId: "a", text: "BQ" }],
    ["native", "a", "bqueue 清一下"],
  ]);
  assert.equal(dev.calls[0][0], "native");
});

test("native queue: reconnect, overlapping reload, cleanup and no double delivery", async () => {
  const original = Connection.prototype.sendAgentMessage;
  const first = attach(new Connection("mac"));
  const second = attach(new Connection("mac"));
  const other = attach(new Connection("dev"));
  first();
  first();
  const reconnected = new Connection("mac");
  await reconnected.sendAgentMessage("a", "bb once");
  second();
  await reconnected.sendAgentMessage("a", "bb disabled");
  assert.deepEqual(reconnected.calls.map((c) => c[0]), ["bb-queue", "native"]);
  other();
  assert.equal(Connection.prototype.sendAgentMessage, original);
});

test("native queue: error is surfaced without resending the original text", async (t) => {
  const client = new Connection("mac");
  t.after(attach(client));
  client.invokePluginRpc = async () => ({ accepted: false, error: "empty" });
  await assert.rejects(client.sendAgentMessage("a", "bb   "), /empty/);
  client.invokePluginRpc = async () => { throw new Error("offline"); };
  await assert.rejects(client.sendAgentMessage("a", "cc later"), /offline/);
  assert.deepEqual(client.calls, []);
});

test("native queue: immediate BB is acknowledged without a pending queue item", async (t) => {
  const client = new Connection("mac");
  t.after(attach(client));
  client.invokePluginRpc = async () => ({ accepted: true });
  assert.deepEqual(await client.sendAgentMessage("a", "bb 现在处理"), {});
  assert.equal(client.calls.length, 0);
});

test("native queue: restore Reflect.get even if discovery fails synchronously", () => {
  const get = Reflect.get;
  assert.throws(() => registerNativeQueue({
    agents: { ref: () => ({ queue: {} }), list() { throw new Error("disconnected"); } },
  }, () => []), /disconnected/);
  assert.equal(Reflect.get, get);
});
