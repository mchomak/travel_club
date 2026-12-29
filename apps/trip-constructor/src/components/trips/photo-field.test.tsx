import { nativeSelect } from "./brand-fields-test";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { PhotoField } from "./photo-field";
import { preparePhoto } from "./prepare-photo";

vi.mock("./prepare-photo", () => ({ preparePhoto: vi.fn(async () => new Blob(["jpeg"], { type: "image/jpeg" })) }));
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function setup() {
  const onChange = vi.fn();
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: vi.fn(() => "blob:preview"), revokeObjectURL: vi.fn() }));
  render(<PhotoField label="Фото" tripId="trip" value="tropical-coast" onChange={onChange} />);
  return { onChange, input: screen.getByLabelText("Загрузить фото (JPEG, PNG или WebP)") };
}
const file = () => new File(["data"], "photo.jpg", { type: "image/jpeg" });

test("applies only the confirmed upload id and releases preview", async () => {
  const { onChange, input } = setup();
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ id: "upload-" + "a".repeat(32) }) }));
  fireEvent.change(input, { target: { files: [file()] } });
  await waitFor(() => expect(onChange).toHaveBeenCalledWith("upload-" + "a".repeat(32)));
  expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:preview");
});

test("network failure retains the old selection and asks for retry", async () => {
  const { onChange, input } = setup();
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("network")));
  fireEvent.change(input, { target: { files: [file()] } });
  expect(await screen.findByRole("alert")).toHaveTextContent("повторите загрузку");
  expect(onChange).not.toHaveBeenCalled();
  expect(nativeSelect(screen.getByLabelText("Фото"))).toHaveValue("tropical-coast");
});

test("cancelled processing cannot upload or replace the photo", async () => {
  let finish!: (value: Blob) => void;
  vi.mocked(preparePhoto).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const { onChange, input } = setup();
  const fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock);
  fireEvent.change(input, { target: { files: [file()] } });
  fireEvent.click(screen.getByRole("button", { name: "Отменить загрузку" }));
  finish(new Blob(["jpeg"], { type: "image/jpeg" }));
  await waitFor(() => expect(URL.revokeObjectURL).toHaveBeenCalled());
  expect(fetchMock).not.toHaveBeenCalled();
  expect(onChange).not.toHaveBeenCalled();
});

test("a later replacement wins even if the first response arrives last", async () => {
  const { onChange, input } = setup();
  let first!: (response: unknown) => void;
  const firstResponse = new Promise(resolve => { first = resolve; });
  const fetchMock = vi.fn().mockReturnValueOnce(firstResponse).mockResolvedValueOnce({ ok: true, json: async () => ({ id: "upload-" + "b".repeat(32) }) });
  vi.stubGlobal("fetch", fetchMock);
  fireEvent.change(input, { target: { files: [file()] } });
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  fireEvent.change(input, { target: { files: [file()] } });
  await waitFor(() => expect(onChange).toHaveBeenCalledWith("upload-" + "b".repeat(32)));
  first({ ok: true, json: async () => ({ id: "upload-" + "a".repeat(32) }) });
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  expect(onChange).toHaveBeenCalledTimes(1);
});
