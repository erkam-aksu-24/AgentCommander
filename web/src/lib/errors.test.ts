import { describe, expect, it } from "vitest";
import { friendlyError, httpStatusMessage } from "./errors";

describe("friendlyError", () => {
  it("maps bare and prefixed status codes", () => {
    expect(friendlyError("500")).toEqual({ message: httpStatusMessage(500), detail: "HTTP 500" });
    expect(friendlyError(new Error("HTTP 404"))).toEqual({ message: "İstenen kayıt bulunamadı.", detail: "HTTP 404" });
  });
  it("maps network and timeout failures and keeps the raw text", () => {
    expect(friendlyError(new TypeError("Failed to fetch"))).toEqual({ message: "Sunucuya bağlanılamıyor.", detail: "Failed to fetch" });
    const t = new Error("signal timed out"); t.name = "TimeoutError";
    expect(friendlyError(t).message).toBe("İstek zaman aşımına uğradı.");
  });
  it("keeps server-written messages unchanged", () => {
    expect(friendlyError("Görev bulunamadı: 7", 404)).toEqual({ message: "Görev bulunamadı: 7" });
  });
  it("falls back to the status or a generic text when empty", () => {
    expect(friendlyError("", 502).detail).toBe("HTTP 502");
    expect(friendlyError(undefined).message).toBe("Bilinmeyen bir hata oluştu.");
  });
});
