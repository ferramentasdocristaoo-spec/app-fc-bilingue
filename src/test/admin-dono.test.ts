import { describe, it, expect } from "vitest";
import { emailEDoDono } from "@/hooks/use-is-admin";

describe("botão Admin do dono", () => {
  it("não aparece para outro e-mail nem vazio", async () => {
    expect(await emailEDoDono("cliente@exemplo.com")).toBe(false);
    expect(await emailEDoDono(null)).toBe(false);
  });
});
