// Named colours are the only styling values accepted from the public DTO.
export const clientColors = {
  navy: { ink: "#172f50", paper: "#eaf0f8" },
  forest: { ink: "#244e41", paper: "#e8f1eb" },
  clay: { ink: "#873f32", paper: "#f6e8df" },
  plum: { ink: "#673c69", paper: "#f3eaf3" },
  sand: { ink: "#6f5227", paper: "#f6eedc" },
  cream: { ink: "#47382d", paper: "#faf6ed" },
} as const;

export function clientColor(value?: string | null) {
  return value && Object.hasOwn(clientColors, value) ? clientColors[value as keyof typeof clientColors] : null;
}
