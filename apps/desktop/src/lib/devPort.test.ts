import { describe, expect, it } from "vitest";
import { DEFAULT_DEV_PORT, parseDevPort, tauriDevOverrides } from "./devPort";

const baseConfig = {
  build: { devUrl: "http://localhost:1420" },
  app: {
    security: {
      devCsp:
        "default-src 'self'; connect-src 'self' ipc: http://ipc.localhost ws://localhost:1420 http://localhost:1420",
    },
  },
};

describe("parseDevPort", () => {
  it("defaults to 1420 when unset or blank", () => {
    expect(parseDevPort(undefined)).toBe(DEFAULT_DEV_PORT);
    expect(parseDevPort("   ")).toBe(DEFAULT_DEV_PORT);
  });

  it("accepts valid TCP ports", () => {
    expect(parseDevPort("1421")).toBe(1421);
    expect(parseDevPort(" 65535 ")).toBe(65535);
  });

  it.each(["0", "65536", "-1", "1420.5", "abc", "14 21"])(
    "rejects invalid port %j",
    (input) => {
      expect(parseDevPort(input)).toBeNull();
    }
  );
});

describe("tauriDevOverrides", () => {
  it("does not override the default port", () => {
    expect(tauriDevOverrides(baseConfig, DEFAULT_DEV_PORT)).toBeNull();
  });

  it("moves devUrl and rewrites HMR origins in devCsp for a custom port", () => {
    const override = tauriDevOverrides(baseConfig, 1421);
    expect(override).toEqual({
      build: { devUrl: "http://localhost:1421" },
      app: {
        security: {
          devCsp:
            "default-src 'self'; connect-src 'self' ipc: http://ipc.localhost ws://localhost:1421 http://localhost:1421",
        },
      },
    });
  });

  it("leaves devCsp alone when the base config has none", () => {
    expect(tauriDevOverrides({}, 1422)).toEqual({
      build: { devUrl: "http://localhost:1422" },
      app: { security: {} },
    });
  });
});
