import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const islandRpc = defineRpc({
  name: "island",
  input: z.object({
    running: z.number(),
    review: z.number(),
    done: z.number(),
    alerts: z.number(),
    items: z.array(z.object({
      title: z.string(),
      where: z.string(),
      column: z.enum(["running", "review"]),
      alert: z.string().nullable(),
      link: z.string().startsWith("paseo://h/"),
    })),
  }),
  output: z.object({}),
});

export type IslandReport = z.infer<typeof islandRpc.input>;
