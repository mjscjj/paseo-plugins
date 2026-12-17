import { defineSettings } from "@getpaseo/plugin";
import { useSettings } from "@getpaseo/plugin/client";
import { useState } from "react";
import { z } from "zod";
import { PLACE_KINDS, type PlaceKind } from "./board-model.ts";

/** 看板怎么显示，每台设备各记各的。 */
const viewSettings = defineSettings({
  id: "board-view",
  scope: "device",
  version: 1,
  schema: z.object({
    showChildren: z.boolean().default(false),
    grouped: z.boolean().default(false),
    /** 老的列宽，按 正在执行、等我验收、已完成、已归档、目录 排；只用来换成 paneWidths。 */
    widths: z.array(z.number()).default([1, 1, 1, 0, 1]),
    /** 列宽，按看板上从左到右（PANE_IDS）排。 */
    paneWidths: z.array(z.number()).nullable().default(null),
    highlight: z.array(z.enum(PLACE_KINDS)).default(["host"]),
    plain: z.array(z.enum(PLACE_KINDS)).default([]),
    excludedHosts: z.array(z.string()).default([]),
    excludedProjects: z.array(z.string()).default([]),
    projectOrder: z.array(z.string()).default([]),
    workspaceOrder: z.array(z.string()).default([]),
    drawerWidth: z.number().nullable().default(null),
  }),
});
export interface View {
  showChildren: boolean;
  grouped: boolean;
  /** 看板上从左到右各列（PANE_IDS）的相对宽度，0 是收起；「已归档」默认收起。 */
  widths: number[];
  /** 名字前面突出哪几样。 */
  highlight: PlaceKind[];
  /** 其中不上颜色、用灰底的。 */
  plain: PlaceKind[];
  /** 排除的机器（serverId）和项目（名字），看板、侧边栏的数字和提醒都当它们不存在。 */
  excludedHosts: string[];
  excludedProjects: string[];
  /** 「目录」里项目从上到下的顺序，拖出来的。 */
  projectOrder: string[];
  /** 工作区（key）的顺序，各项目里分别拖，存在一起。 */
  workspaceOrder: string[];
  /** 电脑上聊天浮层拖出来的宽度（像素），null 是默认。 */
  drawerWidth: number | null;
}

type Saved = Omit<View, "widths"> & { widths: number[]; paneWidths: number[] | null };
const DEFAULT: Saved = { showChildren: false, grouped: false, widths: [1, 1, 1, 0, 1], paneWidths: null, highlight: ["host"], plain: [], excludedHosts: [], excludedProjects: [], projectOrder: [], workspaceOrder: [], drawerWidth: null };

export function useView(): [View, (patch: Partial<View>) => void] {
  const settings = useSettings(viewSettings);
  const [changed, setChanged] = useState<View | null>(null);
  const saved = settings.status === "ready" ? settings.values : DEFAULT;
  const { paneWidths, widths: old, ...rest } = saved;
  const view: View = changed ?? { ...rest, widths: paneWidths ?? fromOldOrder(old) };
  return [
    view,
    (patch) => {
      const next = { ...view, ...patch };
      setChanged(next);
      if (settings.status === "ready") void settings.save({ ...next, widths: old, paneWidths: next.widths }, settings.revision);
    },
  ];
}

/**
 * 12-17 起「目录」挪到「等我验收」和「已完成」中间（用户定），列宽换个名字按新顺序存；老的按原来的顺序换过来。
 * 老的里面：加「已归档」之前存的是三列，加「目录」之前是四列；后加的归档默认收起、目录默认摆出来。
 */
function fromOldOrder(saved: readonly number[]): number[] {
  const [running = 1, review = 1, done = 1, archived = 0, tree = 1] = saved;
  return [running, review, tree, done, archived];
}
