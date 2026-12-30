import { expect, test } from "vitest";
import { websiteOrigin } from "./website-origin";

test("standalone constructor uses the local gateway for Website links", () => {
  expect(websiteOrigin("http://127.0.0.1:3101")).toBe("http://127.0.0.1:3000");
  expect(websiteOrigin("http://localhost:3101")).toBe("http://localhost:3000");
  expect(websiteOrigin("http://localhost:3000")).toBe("http://localhost:3000");
  expect(websiteOrigin("https://admin.example.test")).toBe("https://admin.example.test");
  expect(websiteOrigin("http://localhost:3101", "https://site.example.test")).toBe("https://site.example.test");
});
