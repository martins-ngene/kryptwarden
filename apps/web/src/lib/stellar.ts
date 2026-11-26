import * as StellarSdk from "@stellar/stellar-sdk";

export const STELLAR_CONFIG = {
  rpcUrl: process.env.NEXT_PUBLIC_STELLAR_RPC_URL || "https://soroban-testnet.stellar.org",
  horizonUrl:
    process.env.NEXT_PUBLIC_STELLAR_HORIZON_URL || "https://horizon-testnet.stellar.org",
  networkPassphrase: StellarSdk.Networks.TESTNET,
  usdcSacId:
    process.env.NEXT_PUBLIC_USDC_SAC_CONTRACT_ID ||
    "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
  factoryContractId:
    process.env.NEXT_PUBLIC_FACTORY_CONTRACT_ID ||
    "CBZF662RUYLPS3UCSRQ2XJHMF6YMFZKHBUXHAIDRYNDAAUXWAGEV5XPR",
  demoWalletId:
    process.env.NEXT_PUBLIC_DEMO_WALLET_ID ||
    "CBRSOOZPMVB3SX6LPRG6ESCRBOPP6G4OZHVIQUNCVRQPNMCUE5BB4NVO",
  demoAgentPublicKey: process.env.NEXT_PUBLIC_DEMO_AGENT_PUBLIC_KEY || "",
  defaultSellers: [
    {
      alias: "search.demo",
      address:
        process.env.NEXT_PUBLIC_SELLER_SEARCH_ADDRESS ||
        "GCHRL24OMYFAXGPGLJCIU74ZFKMIPG2P7I3OIEVM436KTQBQHX3CJ4Q2",
    },
    {
      alias: "llm.demo",
      address:
        process.env.NEXT_PUBLIC_SELLER_LLM_ADDRESS ||
        "GA6K555A3E7VJDZX2O4WEIPPN67K2V4PHW3HIZOIOH7OKPQ35EEC7ES3",
    },
    {
      alias: "data.demo",
      address:
        process.env.NEXT_PUBLIC_SELLER_DATA_ADDRESS ||
        "GB2TWY2XJE5OY33VPOQSOY6IDJ7OOUO6ZKAIAOHOJNTXIG3CAJ4ROORF",
    },
  ],
};

export const sorobanRpc = new StellarSdk.rpc.Server(STELLAR_CONFIG.rpcUrl);

let kitInitialized = false;

export async function getWalletsKit() {
  const { StellarWalletsKit, Networks } = await import("@creit.tech/stellar-wallets-kit");
  const { defaultModules } = await import("@creit.tech/stellar-wallets-kit/modules/utils");
  if (!kitInitialized) {
    StellarWalletsKit.init({
      modules: defaultModules(),
      network: Networks.TESTNET,
    });
    kitInitialized = true;
  }
  return StellarWalletsKit;
}

export function usdcToStroops(usdcDecimal: string | number): bigint {
  const cleaned = String(usdcDecimal).trim();
  const [wholePart = "0", fracPart = ""] = cleaned.split(".");
  const paddedFrac = (fracPart + "0000000").slice(0, 7);
  return BigInt(wholePart) * 10_000_000n + BigInt(paddedFrac);
}

export function stroopsToUsdc(stroops: bigint | string | number): string {
  const raw = BigInt(stroops);
  const whole = raw / 10_000_000n;
  const frac = (raw % 10_000_000n).toString().padStart(7, "0").replace(/0+$/, "");
  return frac.length > 0 ? `${whole}.${frac.padEnd(2, "0")}` : `${whole}.00`;
}

export async function signAndSubmitSorobanCall(opts: {
  callerAddress: string;
  contractId: string;
  method: string;
  args: StellarSdk.xdr.ScVal[];
  signTransaction: (xdr: string) => Promise<string>;
}): Promise<{ txHash: string; returnValue?: StellarSdk.xdr.ScVal }> {
  const account = await sorobanRpc.getAccount(opts.callerAddress);
  const contract = new StellarSdk.Contract(opts.contractId);

  const tx = new StellarSdk.TransactionBuilder(account, {
    fee: "100000",
    networkPassphrase: STELLAR_CONFIG.networkPassphrase,
  })
    .addOperation(contract.call(opts.method, ...opts.args))
    .setTimeout(120)
    .build();

  const prepared = await sorobanRpc.prepareTransaction(tx);
  const signedXdr = await opts.signTransaction(prepared.toXDR());
  const signedTx = StellarSdk.TransactionBuilder.fromXDR(
    signedXdr,
    STELLAR_CONFIG.networkPassphrase
  ) as StellarSdk.Transaction;

  let sendRes = await sorobanRpc.sendTransaction(signedTx);
  for (let i = 0; sendRes.status === "TRY_AGAIN_LATER" && i < 4; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    sendRes = await sorobanRpc.sendTransaction(signedTx);
  }
  if (sendRes.status !== "PENDING" && sendRes.status !== "DUPLICATE") {
    throw new Error(`Transaction rejected by Soroban RPC (${sendRes.status})`);
  }

  const confirmed = await sorobanRpc.pollTransaction(sendRes.hash, { attempts: 30 });
  if (confirmed.status !== "SUCCESS") {
    throw new Error(`Transaction ${sendRes.hash} failed on-chain (${confirmed.status})`);
  }

  return {
    txHash: sendRes.hash,
    returnValue: confirmed.returnValue,
  };
}

export function buildPolicyScVal(input: {
  dailyBudgetUsdc: string;
  autoApproveLimitUsdc: string;
  allowedSellers: string[];
  expiryDays: number;
  approvalTimeoutSecs: number;
}): StellarSdk.xdr.ScVal {
  const expiresAt = BigInt(Math.floor(Date.now() / 1000) + input.expiryDays * 86_400);
  // Canonical UTF-8 key order for Soroban ScMap
  return StellarSdk.xdr.ScVal.scvMap([
    new StellarSdk.xdr.ScMapEntry({
      key: StellarSdk.xdr.ScVal.scvSymbol("allowed_sellers"),
      val: StellarSdk.xdr.ScVal.scvVec(
        input.allowedSellers.map((addr) => StellarSdk.Address.fromString(addr).toScVal())
      ),
    }),
    new StellarSdk.xdr.ScMapEntry({
      key: StellarSdk.xdr.ScVal.scvSymbol("approval_timeout_secs"),
      val: StellarSdk.nativeToScVal(BigInt(input.approvalTimeoutSecs), { type: "u64" }),
    }),
    new StellarSdk.xdr.ScMapEntry({
      key: StellarSdk.xdr.ScVal.scvSymbol("auto_approve_limit"),
      val: StellarSdk.nativeToScVal(usdcToStroops(input.autoApproveLimitUsdc), { type: "i128" }),
    }),
    new StellarSdk.xdr.ScMapEntry({
      key: StellarSdk.xdr.ScVal.scvSymbol("daily_budget"),
      val: StellarSdk.nativeToScVal(usdcToStroops(input.dailyBudgetUsdc), { type: "i128" }),
    }),
    new StellarSdk.xdr.ScMapEntry({
      key: StellarSdk.xdr.ScVal.scvSymbol("expires_at"),
      val: StellarSdk.nativeToScVal(expiresAt, { type: "u64" }),
    }),
  ]);
}

export async function lookupOwnerDeployedWallets(ownerAddress: string): Promise<string[]> {
  try {
    const dummy = new StellarSdk.Account(ownerAddress, "0");
    const factory = new StellarSdk.Contract(STELLAR_CONFIG.factoryContractId);
    const tx = new StellarSdk.TransactionBuilder(dummy, {
      fee: "100",
      networkPassphrase: STELLAR_CONFIG.networkPassphrase,
    })
      .addOperation(
        factory.call(
          "get_wallets_by_owner",
          StellarSdk.Address.fromString(ownerAddress).toScVal()
        )
      )
      .setTimeout(30)
      .build();
    const sim = await sorobanRpc.simulateTransaction(tx);
    if (!StellarSdk.rpc.Api.isSimulationSuccess(sim) || !sim.result) return [];
    const arr = StellarSdk.scValToNative(sim.result.retval);
    return Array.isArray(arr) ? arr.map(String) : [];
  } catch {
    return [];
  }
}
