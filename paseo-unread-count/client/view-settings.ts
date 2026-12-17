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
    widths: z.array(z.number()).default([1, 1, 1, 0, 1]),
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
  /** 四列卡片加「目录」的相对宽度，0 是收起；「已归档」默认收起。 */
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

const DEFAULT: View = { showChildren: false, grouped: false, widths: [1, 1, 1, 0, 1], highlight: ["host"], plain: [], excludedHosts: [], excludedProjects: [], projectOrder: [], workspaceOrder: [], drawerWidth: null };

export function useView(): [View, (patch: Partial<View>) => void] {
  const settings = useSettings(viewSettings);
  const [changed, setChanged] = useState<View | null>(null);
  const saved = settings.status === "ready" ? settings.values : DEFAULT;
  // 加「已归档」之前存的是三列，加「目录」之前是四列；后加的归档默认收起、目录默认摆出来。
  const view = changed ?? { ...saved, widths: padWidths(saved.widths) };
  return [
    view,
    (patch) => {
      const next = { ...view, ...patch };
      setChanged(next);
      if (settings.status === "ready") void settings.save(next, settings.revision);
    },
  ];
}

function padWidths(saved: readonly number[]): number[] {
  const widths = saved.slice(0, 5);
  if (widths.length < 4) widths.push(0);
  if (widths.length < 5) widths.push(1);
  return widths;
}
