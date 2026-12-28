import { afterEach, expect, test, vi } from "vitest";
import { preparePhoto } from "./prepare-photo";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

test.each([[4000, 2000, 2400, 1200], [600, 400, 600, 400]])(
  "orients, fits and compresses %s by %s without upscaling",
  async (width, height, expectedWidth, expectedHeight) => {
    const close = vi.fn();
    const bitmap = { width, height, close };
    const decode = vi.fn().mockResolvedValue(bitmap);
    vi.stubGlobal("createImageBitmap", decode);
    const drawImage = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ fillRect: vi.fn(), drawImage } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (this: HTMLCanvasElement, callback, type, quality) {
      expect(this.width).toBe(expectedWidth); expect(this.height).toBe(expectedHeight);
      expect(type).toBe("image/jpeg"); expect(quality).toBe(0.85);
      callback(new Blob(["jpeg"], { type: "image/jpeg" }));
    });
    const file = new File(["image"], "photo.jpg", { type: "image/jpeg" });
    expect((await preparePhoto(file)).type).toBe("image/jpeg");
    expect(decode).toHaveBeenCalledWith(file, { imageOrientation: "from-image" });
    expect(drawImage).toHaveBeenCalledWith(bitmap, 0, 0, expectedWidth, expectedHeight);
    expect(close).toHaveBeenCalled();
  },
);
