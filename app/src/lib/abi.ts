import { parseAbi } from 'viem'

const MP = '(address loanToken, address collateralToken, address oracle, address irm, uint256 lltv)'

export const morphoAbi = parseAbi([
  `struct MarketParams { address loanToken; address collateralToken; address oracle; address irm; uint256 lltv; }`,
  'function market(bytes32 id) view returns (uint128 totalSupplyAssets, uint128 totalSupplyShares, uint128 totalBorrowAssets, uint128 totalBorrowShares, uint128 lastUpdate, uint128 fee)',
  'function position(bytes32 id, address user) view returns (uint256 supplyShares, uint128 borrowShares, uint128 collateral)',
  'function supply(MarketParams marketParams, uint256 assets, uint256 shares, address onBehalf, bytes data) returns (uint256, uint256)',
  'function withdraw(MarketParams marketParams, uint256 assets, uint256 shares, address onBehalf, address receiver) returns (uint256, uint256)',
  'function borrow(MarketParams marketParams, uint256 assets, uint256 shares, address onBehalf, address receiver) returns (uint256, uint256)',
  'function repay(MarketParams marketParams, uint256 assets, uint256 shares, address onBehalf, bytes data) returns (uint256, uint256)',
  'function supplyCollateral(MarketParams marketParams, uint256 assets, address onBehalf, bytes data)',
  'function withdrawCollateral(MarketParams marketParams, uint256 assets, address onBehalf, address receiver)',
])

export const irmAbi = parseAbi([
  `function borrowRateView(${MP} marketParams, (uint128 totalSupplyAssets, uint128 totalSupplyShares, uint128 totalBorrowAssets, uint128 totalBorrowShares, uint128 lastUpdate, uint128 fee) market) view returns (uint256)`,
])

export const oracleAbi = parseAbi(['function price() view returns (uint256)'])

export const erc20Abi = parseAbi([
  'function balanceOf(address) view returns (uint256)',
  'function allowance(address owner, address spender) view returns (uint256)',
  'function approve(address spender, uint256 amount) returns (bool)',
])

export const wethAbi = parseAbi(['function deposit() payable', 'function withdraw(uint256)'])

export const vaultAbi = parseAbi([
  'function totalAssets() view returns (uint256)',
  'function totalSupply() view returns (uint256)',
  'function balanceOf(address) view returns (uint256)',
  'function convertToAssets(uint256 shares) view returns (uint256)',
  'function maxDeposit(address receiver) view returns (uint256)',
  'function maxWithdraw(address owner) view returns (uint256)',
  'function deposit(uint256 assets, address receiver) returns (uint256)',
  'function withdraw(uint256 assets, address receiver, address owner) returns (uint256)',
  'function redeem(uint256 shares, address receiver, address owner) returns (uint256)',
  'function fee() view returns (uint96)',
  'function name() view returns (string)',
])

export const authAbi = parseAbi([
  'function isAuthorized(address authorizer, address authorized) view returns (bool)',
  'function setAuthorization(address authorized, bool newIsAuthorized)',
])

export const leverageAbi = parseAbi([
  `struct MarketParams { address loanToken; address collateralToken; address oracle; address irm; uint256 lltv; }`,
  'function open(MarketParams mp, uint256 collIn, uint256 borrow, address[] path, uint256 minCollOut) payable',
  'function close(MarketParams mp, uint256 flashAmount, uint256 sellColl, address[] path, uint256 minLoanOut)',
])

export const stakingAbi = parseAbi([
  'function stakingToken() view returns (address)',
  'function totalSupply() view returns (uint256)',
  'function balanceOf(address) view returns (uint256)',
  'function earned(address) view returns (uint256)',
  'function rewardRate() view returns (uint256)',
  'function periodFinish() view returns (uint256)',
  'function stake(uint256 amount)',
  'function withdraw(uint256 amount)',
  'function getReward()',
  'function exit()',
])

export const tokenMetaAbi = parseAbi(['function symbol() view returns (string)', 'function decimals() view returns (uint8)'])
