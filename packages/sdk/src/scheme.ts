import {
  Keypair,
  StrKey,
  authorizeEntry,
  contract,
  nativeToScVal,
  rpc,
} from "@stellar/stellar-sdk";
import { getNetworkPassphrase, getRpcUrl, getUsdcAddress } from "@x402/stellar";
import type {
  DefaultAsset,
  FindDefaultAsset,
  PaymentPayload,
  PaymentRequirements,
  SchemeNetworkClient,
} from "@x402/core/types";

import { encodeKwSignatureScVal } from "./xdr.js";

export interface CustomAccountSchemeOptions {
  walletAddress: string;
  agentSecretKey: string;
  rpcUrl?: string;
  getAuthMetadata: () => { requestIdBytes: Uint8Array; holdId?: number };
}

/**
 * Custom-account Stellar `exact` x402 scheme client.
 *
 * Uses `@stellar/stellar-sdk`'s `authorizeEntry` with `{ signatureScVal }` so a
 * `C...` Soroban custom account (`KryptWardenWallet`) signs SEP-41 `USDC.transfer`
 * authorization entries natively, producing standard Soroban XDR verified and
 * settled by unmodified `@x402/stellar` facilitators.
 */
export class KryptWardenStellarClientScheme implements SchemeNetworkClient {
  public readonly scheme = "exact";
  public readonly findDefaultAsset: FindDefaultAsset<DefaultAsset> = (asset, network) => {
    try {
      const usdc = getUsdcAddress(network);
      if (asset === usdc) {
        return { asset: usdc, decimals: 7, symbol: "USDC" };
      }
    } catch {
      // unknown network
    }
    return undefined;
  };
  private readonly walletAddress: string;
  private readonly agentKeypair: Keypair;
  private readonly agentKeyBytes: Uint8Array;
  private readonly rpcUrl?: string;
  private readonly getAuthMetadata: () => { requestIdBytes: Uint8Array; holdId?: number };

  constructor(options: CustomAccountSchemeOptions) {
    this.walletAddress = options.walletAddress;
    this.agentKeypair = Keypair.fromSecret(options.agentSecretKey);
    this.agentKeyBytes = StrKey.decodeEd25519PublicKey(this.agentKeypair.publicKey());
    this.rpcUrl = options.rpcUrl;
    this.getAuthMetadata = options.getAuthMetadata;
  }

  async createPaymentPayload(
    x402Version: number,
    paymentRequirements: PaymentRequirements
  ): Promise<Pick<PaymentPayload, "x402Version" | "payload">> {
    const { network, payTo, asset, amount, extra, maxTimeoutSeconds } = paymentRequirements;
    if (!extra?.areFeesSponsored) {
      throw new Error("KryptWarden requires a fee-sponsoring x402 facilitator (areFeesSponsored: true)");
    }

    const networkPassphrase = getNetworkPassphrase(network);
    const rpcUrl = this.rpcUrl || getRpcUrl(network);
    const rpcServer = new rpc.Server(rpcUrl, { allowHttp: rpcUrl.startsWith("http://") });

    const latestLedger = await rpcServer.getLatestLedger();
    const timeoutSecs = maxTimeoutSeconds ?? 60;
    const maxLedger = latestLedger.sequence + Math.max(12, Math.ceil(timeoutSecs / 5));

    const tx = await contract.AssembledTransaction.build({
      contractId: asset,
      method: "transfer",
      args: [
        nativeToScVal(this.walletAddress, { type: "address" }),
        nativeToScVal(payTo, { type: "address" }),
        nativeToScVal(amount, { type: "i128" }),
      ],
      networkPassphrase,
      rpcUrl,
      allowHttp: rpcUrl.startsWith("http://"),
      parseResultXdr: (res) => res,
    });

    if (rpc.Api.isSimulationError(tx.simulation!)) {
      throw new Error(`Initial transfer simulation failed: ${tx.simulation.error}`);
    }

    const { requestIdBytes, holdId } = this.getAuthMetadata();

    await tx.signAuthEntries({
      address: this.walletAddress,
      expiration: maxLedger,
      authorizeEntry: async (entry, _defaultSigner, validUntilLedgerSeq, passphrase) => {
        return authorizeEntry(
          entry,
          async (_preimage, payload) => {
            const edSig = this.agentKeypair.sign(Buffer.from(payload));
            const signatureScVal = encodeKwSignatureScVal({
              agentKeyBytes: this.agentKeyBytes,
              signatureBytes: Uint8Array.from(edSig),
              requestIdBytes,
              holdId,
            });
            return {
              signatureScVal,
              address: this.walletAddress,
            };
          },
          validUntilLedgerSeq,
          passphrase,
          this.walletAddress
        );
      },
    });

    await tx.simulate();
    if (rpc.Api.isSimulationError(tx.simulation!)) {
      throw new Error(`Signed custom-account simulation failed: ${tx.simulation.error}`);
    }

    return {
      x402Version,
      payload: {
        transaction: tx.built!.toXDR(),
      },
    };
  }
}
