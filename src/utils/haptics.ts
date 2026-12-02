export type HapticStyle = "light" | "medium" | "success" | "warning" | "selection";

const HAPTIC_PATTERNS: Record<HapticStyle, number | number[]> = {
  light: 10,
  selection: 8,
  medium: 18,
  success: [12, 35, 18],
  warning: [22, 40, 22],
};

export function triggerHaptic(style: HapticStyle = "light", enabled = true): void {
  if (!enabled) return;
  if (typeof window === "undefined") return;

  try {
    if ("vibrate" in navigator && typeof navigator.vibrate === "function") {
      navigator.vibrate(HAPTIC_PATTERNS[style]);
    }
  } catch {
    // Gracefully ignore when browser blocks vibration without prior gesture
  }
}
