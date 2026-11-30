import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Network } from "@x402/core/types";

import { DEFAULT_TESTNET_RELAYER_URL, resolveRelayerUrl } from "../index.js";

const TESTNET = "stellar:testnet" as Network;
const PUBNET = "stellar:pubnet" as Network;

describe("resolveRelayerUrl", () => {
  let saved: string | undefined;
  beforeEach(() => {
    saved = process.env.FACILITATOR_URL;
    delete process.env.FACILITATOR_URL;
  });
  afterEach(() => {
    if (saved === undefined) delete process.env.FACILITATOR_URL;
    else process.env.FACILITATOR_URL = saved;
  });

  it("defaults to the hosted relayer on Testnet (not localhost)", () => {
    expect(resolveRelayerUrl(TESTNET)).toBe(DEFAULT_TESTNET_RELAYER_URL);
    expect(DEFAULT_TESTNET_RELAYER_URL).toBe("https://pay.kryptwarden.xyz");
  });

  it("prefers explicit config, then FACILITATOR_URL, and trims trailing slashes", () => {
    process.env.FACILITATOR_URL = "http://localhost:4020/";
    expect(resolveRelayerUrl(TESTNET)).toBe("http://localhost:4020");
    expect(resolveRelayerUrl(TESTNET, "https://relay.example.com//")).toBe("https://relay.example.com");
  });

  it("requires an explicit relayer on networks without a hosted one", () => {
    expect(() => resolveRelayerUrl(PUBNET)).toThrow(/No KryptWarden relayer configured/);
    expect(resolveRelayerUrl(PUBNET, "https://relay.example.com")).toBe("https://relay.example.com");
  });
});
