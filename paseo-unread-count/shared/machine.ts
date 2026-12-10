import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

/** 这台机器自己叫什么。App 里给机器起的名字每台设备各记各的，手机和电脑会不一样。 */
export const machineRpc = defineRpc({
  name: "machine",
  input: z.object({}),
  output: z.object({ serverId: z.string(), name: z.string().nullable() }),
});
