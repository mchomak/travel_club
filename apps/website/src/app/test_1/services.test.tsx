import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Services, validLocalPdf, exampleConfig } from "./services";
afterEach(() => { cleanup(); exampleConfig.visible = true; exampleConfig.pdfUrl = null; exampleConfig.previewUrl = null; });
it("offers four independent disclosures and the undecided path", () => {
  render(<Services />);
  expect(screen.getByRole("link", { name: /не знаю, что выбрать/i })).toHaveAttribute("href", "/start?format=undecided");
  const summaries = screen.getAllByText(/состав и условия/i);
  fireEvent.click(summaries[0]); fireEvent.click(summaries[1]);
  expect(summaries[0].closest("details")).toHaveAttribute("open");
  expect(summaries[1].closest("details")).toHaveAttribute("open");
  expect(screen.getByText(/пример в подготовке/i)).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: /скачать пример/i })).not.toBeInTheDocument();
});
it("can hide the unfinished example", () => {
  exampleConfig.visible = false; render(<Services />);
  expect(screen.queryByText(/пример индивидуального маршрута/i)).not.toBeInTheDocument();
});
it("shows a real local preview and download when both assets are available", () => {
  const dir = mkdtempSync(path.join(process.cwd(), "public", "services-test-"));
  try {
    writeFileSync(path.join(dir, "example.pdf"), "%PDF-1.7\n");
    exampleConfig.pdfUrl = `/${path.basename(dir)}/example.pdf`;
    exampleConfig.previewUrl = "/website/assets/photos/hero-table.jpg";
    const { container } = render(<Services />);
    expect(screen.getByRole("link", { name: /скачать пример pdf/i })).toHaveAttribute("href", exampleConfig.pdfUrl);
    expect(screen.queryByText(/условный макет/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/здесь появится пример/i)).not.toBeInTheDocument();
    expect(container.querySelector('[style*="hero-table.jpg"]')).toBeInTheDocument();
    expect(screen.queryByText(/пример в подготовке/i)).not.toBeInTheDocument();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
it("only accepts an existing local PDF with a PDF signature", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "tc-pdf-"));
  try {
    writeFileSync(path.join(dir, "valid.pdf"), "%PDF-1.7\n");
    writeFileSync(path.join(dir, "fake.pdf"), "not a pdf");
    expect(validLocalPdf("/valid.pdf", dir)).toBe(true);
    expect(validLocalPdf("/fake.pdf", dir)).toBe(false);
    expect(validLocalPdf("/missing.pdf", dir)).toBe(false);
    expect(validLocalPdf("https://example.com/a.pdf", dir)).toBe(false);
    expect(validLocalPdf("//valid.pdf", dir)).toBe(false);
    expect(validLocalPdf("/../valid.pdf", dir)).toBe(false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

it("leads with Travel Design in each alternative and keeps open conditions", () => {
  render(<Services />);
  const first = () => screen.getAllByRole("article")[0];
  expect(first()).toHaveTextContent("Travel Consult");
  const summary = screen.getByText(/состав и тарифы/i);
  fireEvent.click(summary);
  for (const name of ["Фото", "Карты", "Гибрид"]) {
    fireEvent.click(screen.getByRole("button", { name }));
    expect(first()).toHaveTextContent("Travel Design");
    expect(summary.closest("details")).toHaveAttribute("open");
  }
  fireEvent.click(screen.getByRole("button", { name: "Текущий" }));
  expect(first()).toHaveTextContent("Travel Consult");
});
