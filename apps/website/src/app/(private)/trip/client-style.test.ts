import { describe, expect, it } from "vitest";
import { clientColors } from "./client-style";

function rgb(hex: string) {
  return [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16));
}

function luminance(channels: number[]) {
  const linear = channels.map(channel => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrast(foreground: number[], background: number[]) {
  const values = [luminance(foreground), luminance(background)].sort((a, b) => a - b);
  return (values[1] + 0.05) / (values[0] + 0.05);
}

describe("client colour contrast", () => {
  it("keeps each text colour readable on every allowed background and event card", () => {
    const paper = rgb("#f5f0dc"); // --tc-paper
    const blue = rgb("#172f50"); // --tc-blue
    const selectedCard = paper.map((channel, index) => channel * 0.96 + blue[index] * 0.04);
    const backgrounds = [...Object.values(clientColors).map(color => rgb(color.paper)), paper, selectedCard];
    for (const color of Object.values(clientColors)) {
      for (const background of backgrounds) {
        expect(contrast(rgb(color.ink), background)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
