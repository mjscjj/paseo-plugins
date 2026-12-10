import { defineSettings } from "@getpaseo/plugin";
import { useSettings } from "@getpaseo/plugin/client";
import { useState } from "react";
import { z } from "zod";

/** 看板怎么显示，每台设备各记各的。 */
const viewSettings = defineSettings({
  id: "board-view",
  scope: "device",
  version: 1,
  schema: z.object({ showChildren: z.boolean().default(false), grouped: z.boolean().default(false), widths: z.array(z.number()).length(3).default([1, 1, 1]) }),
});
export interface View {
  showChildren: boolean;
  grouped: boolean;
  /** 三列的相对宽度，0 是收起。 */
  widths: number[];
}

const DEFAULT: View = { showChildren: false, grouped: false, widths: [1, 1, 1] };

export function useView(): [View, (patch: Partial<View>) => void] {
  const settings = useSettings(viewSettings);
  const [changed, setChanged] = useState<View | null>(null);
  const view = changed ?? (settings.status === "ready" ? settings.values : DEFAULT);
  return [
    view,
    (patch) => {
      const next = { ...view, ...patch };
      setChanged(next);
      if (settings.status === "ready") void settings.save(next, settings.revision);
    },
  ];
}
