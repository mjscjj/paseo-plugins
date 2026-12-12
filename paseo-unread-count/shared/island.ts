import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

const entries = z.array(z.object({
  title: z.string(),
  where: z.string(),
  alert: z.string().nullable(),
  link: z.string().startsWith("paseo://h/"),
}));

export const islandRpc = defineRpc({
  name: "island",
  input: z.object({
    running: entries,
    review: entries,
    done: entries,
    unavailable: z.array(z.string()),
  }),
  output: z.object({}),
});

export type IslandReport = z.infer<typeof islandRpc.input>;
