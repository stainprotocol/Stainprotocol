# Stain Protocol

A lending market on [Ink](https://inkonchain.com) (chain ID 57073), built on the official Morpho Blue deployment. Lenders supply USDT0. Borrowers post ETH, kBTC, kHYPE, wSPYx, wQQQx or wNVDAx.

**Status:** tested on a fork of Ink. Nothing is deployed to mainnet yet.

| Folder | What it is |
| --- | --- |
| `shared/` | Brand, tokens, markets, liquidation routes and deployed addresses. The app, API and bot all read from here |
| `contracts/` | Foundry project: deploy script, liquidator and leverage router |
| `app/` | Web app (Vite, React, viem) |
| `api/` | Cloudflare Worker: indexer, public API, MCP server and Telegram alerts |
| `bot/` | Cloudflare Worker: liquidations and vault rebalancing |

## Run

```bash
# web app
cd app && npm install && npm run dev

# contracts, tested against a fork of Ink
cd contracts
git clone https://github.com/morpho-org/morpho-blue lib/morpho-blue
git -C lib/morpho-blue checkout 019087435a57416792e0d6f074f65ca01c394a90
git -C lib/morpho-blue submodule update --init lib/forge-std
forge test -vv
```

## Deploy

1. Run `script/Deploy.s.sol` with `BRAND=Stain`, `TICKER` and `BOT` (the bot wallet) set.
2. Copy `contracts/deployments/57073.json` to `shared/deployments.json`. The app, API and bot switch on from it.
3. Create a KV namespace for `api/` and `bot/`, put the IDs in their `wrangler.toml`, then deploy. The bot needs the `BOT_KEY` secret and ETH for gas.
4. Build the app with `VITE_API_URL` and `VITE_BOT_URL` set.

## Security

Morpho Blue and MetaMorpho are used unmodified. The liquidator and leverage router have not been audited.
