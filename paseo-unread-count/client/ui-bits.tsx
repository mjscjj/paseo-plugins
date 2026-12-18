import type { PluginTheme } from "@getpaseo/plugin";
import { Icon, Modal } from "@getpaseo/plugin/client/ui";
import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, View, type StyleProp, Text, type TextStyle, type ViewStyle } from "react-native";

export type Colors = PluginTheme["colors"];
const ColorsContext = createContext<Colors | null>(null);
export const ColorsProvider = ColorsContext.Provider;
export function useColors(): Colors {
  const colors = useContext(ColorsContext);
  if (!colors) throw new Error("ColorsProvider is missing");
  return colors;
}

export function Label({
  children,
  size = 12,
  color = "foreground",
  weight = "400",
  lines,
  style,
}: {
  children: ReactNode;
  size?: number;
  color?: keyof Colors;
  weight?: TextStyle["fontWeight"];
  lines?: number;
  style?: StyleProp<TextStyle>;
}) {
  const colors = useColors();
  return (
    <Text
      numberOfLines={lines}
      style={[{ color: colors[color], fontSize: size, lineHeight: Math.round(size * 1.45), fontWeight: weight }, style]}
    >
      {children}
    </Text>
  );
}

/** 深浅主题都用亮黄底，转动交给系统，避免每帧刷新目录。 */
export function RunningIndicator({ labeled = false }: { labeled?: boolean }) {
  return (
    <View
      accessibilityLabel="运行中"
      style={{
        flexShrink: 0, height: labeled ? 22 : 18, width: labeled ? undefined : 18,
        flexDirection: "row", alignItems: "center", justifyContent: "center",
        backgroundColor: "#fde047", borderRadius: 11, paddingRight: labeled ? 7 : 0, paddingLeft: labeled ? 2 : 0,
      }}
    >
      <ActivityIndicator color="#422b00" size="small" style={{ transform: [{ scale: 0.7 }] }} />
      {labeled ? <Label size={11} weight="700" style={{ color: "#422b00" }}>运行中</Label> : null}
    </View>
  );
}

export function Button({
  label,
  icon,
  onPress,
  tone = "plain",
  disabled,
  hint,
  compact,
  style,
}: {
  label?: string;
  icon?: string;
  onPress(): void;
  tone?: "plain" | "ghost";
  disabled?: boolean;
  /** 只有图标时读屏用的名字。 */
  hint?: string;
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={hint ?? label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={compact ? 6 : 0}
      style={({ pressed }) => [
        {
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: 5,
          minHeight: compact ? 26 : 32,
          paddingHorizontal: label ? (compact ? 9 : 12) : 6,
          borderRadius: 7,
          borderWidth: tone === "ghost" ? 0 : 1,
          borderColor: colors.border,
          backgroundColor: tone === "ghost" ? "transparent" : colors.surface2,
          opacity: disabled ? 0.45 : pressed ? 0.7 : 1,
        },
        style,
      ]}
    >
      {icon ? <Icon name={icon} size={14} color={colors.foreground} /> : null}
      {label ? (
        <Text numberOfLines={1} style={{ flexShrink: 1, color: colors.foreground, fontSize: 12, fontWeight: "500" }}>
          {label}
        </Text>
      ) : null}
    </Pressable>
  );
}

/** 跟在文字后面的小图标按钮。 */
export function TinyButton({ icon, hint, onPress }: { icon: string; hint: string; onPress(): void }) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={hint}
      hitSlop={4}
      onPress={onPress}
      style={({ pressed }) => ({ padding: 4, opacity: pressed ? 1 : 0.6 })}
    >
      <Icon name={icon} size={11} color={colors.foregroundMuted} />
    </Pressable>
  );
}

/** 弹窗。手机上 Paseo 把弹窗内容挂到别处，外面的颜色传不进去，所以在里面再给一次。 */
export function Dialog({ title, open, onOpenChange, style, children }: {
  title: string;
  open: boolean;
  onOpenChange(open: boolean): void;
  style: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const colors = useColors();
  return (
    <Modal title={title} open={open} onOpenChange={onOpenChange}>
      <Modal.Content contentContainerStyle={style}>
        <ColorsProvider value={colors}>{children}</ColorsProvider>
      </Modal.Content>
    </Modal>
  );
}

export function useNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}

/** 防止同一个操作点两下发两次。 */
export function useBusy(): [boolean, (job: () => Promise<void>) => void] {
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  return [
    busy,
    (job) => {
      if (lock.current) return;
      lock.current = true;
      setBusy(true);
      void job().finally(() => {
        lock.current = false;
        setBusy(false);
      });
    },
  ];
}
