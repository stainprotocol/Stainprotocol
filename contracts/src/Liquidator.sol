// SPDX-License-Identifier: GPL-2.0-or-later
pragma solidity 0.8.19;

import {IMorpho, MarketParams} from "morpho-blue/interfaces/IMorpho.sol";
import {IMorphoLiquidateCallback} from "morpho-blue/interfaces/IMorphoCallbacks.sol";

interface IERC20L {
    function balanceOf(address) external view returns (uint256);
    function transfer(address, uint256) external returns (bool);
    function approve(address, uint256) external returns (bool);
}

interface IV3SwapPool {
    function token0() external view returns (address);
    function token1() external view returns (address);
    function swap(address recipient, bool zeroForOne, int256 amountSpecified, uint160 sqrtPriceLimitX96, bytes calldata data)
        external
        returns (int256 amount0, int256 amount1);
}

struct PoolKey {
    address currency0;
    address currency1;
    uint24 fee;
    int24 tickSpacing;
    address hooks;
}

struct SwapParams {
    bool zeroForOne;
    int256 amountSpecified;
    uint160 sqrtPriceLimitX96;
}

interface IPoolManager {
    function unlock(bytes calldata data) external returns (bytes memory);
    function swap(PoolKey memory key, SwapParams memory params, bytes calldata hookData) external returns (int256);
    function sync(address currency) external;
    function settle() external payable returns (uint256);
    function take(address currency, address to, uint256 amount) external;
}

interface IWNative {
    function deposit() external payable;
    function withdraw(uint256) external;
}

/// @notice Flash liquidator for isolated Morpho markets with mixed routes: v3-style pools, Uniswap v4 pools (including
/// native-currency pools) and native wrapping. Seizes collateral, swaps it to the loan token inside the Morpho
/// callback, repays, and sends the profit to the owner.
contract Liquidator is IMorphoLiquidateCallback {
    uint8 public constant V3 = 0;
    uint8 public constant V4 = 1;
    uint8 public constant WRAP = 2;
    uint8 public constant UNWRAP = 3;

    uint160 internal constant MIN_SQRT_RATIO_PLUS_ONE = 4295128740;
    uint160 internal constant MAX_SQRT_RATIO_MINUS_ONE = 1461446703485210103287273052203988822378723970341;

    IMorpho public immutable MORPHO;
    IPoolManager public immutable POOL_MANAGER;
    address public immutable WNATIVE;
    address public immutable OWNER;
    address internal activePool;

    error NotOwner();
    error NotMorpho();
    error NotPool();
    error BadHop();
    error Unprofitable(uint256 out, uint256 needed);

    constructor(address morpho, address poolManager, address wnative, address owner) {
        MORPHO = IMorpho(morpho);
        POOL_MANAGER = IPoolManager(poolManager);
        WNATIVE = wnative;
        OWNER = owner;
    }

    /// @param hops abi.encode(uint8 kind, bytes data): V3 data = pool address, V4 data = PoolKey, WRAP/UNWRAP data empty.
    function liquidate(
        MarketParams calldata mp,
        address borrower,
        uint256 seizedAssets,
        uint256 repaidShares,
        bytes[] calldata hops,
        uint256 minProfit
    ) external returns (uint256 profit) {
        if (msg.sender != OWNER) revert NotOwner();
        MORPHO.liquidate(mp, borrower, seizedAssets, repaidShares, abi.encode(mp, hops, minProfit));
        profit = IERC20L(mp.loanToken).balanceOf(address(this));
        if (profit > 0) _safeTransfer(mp.loanToken, OWNER, profit);
    }

    function onMorphoLiquidate(uint256 repaidAssets, bytes calldata data) external {
        if (msg.sender != address(MORPHO)) revert NotMorpho();
        (MarketParams memory mp, bytes[] memory hops, uint256 minProfit) = abi.decode(data, (MarketParams, bytes[], uint256));
        address tokenIn = mp.collateralToken;
        uint256 amount = IERC20L(tokenIn).balanceOf(address(this));
        for (uint256 i; i < hops.length; ++i) {
            (uint8 kind, bytes memory hop) = abi.decode(hops[i], (uint8, bytes));
            if (kind == V3) (tokenIn, amount) = _swapV3(abi.decode(hop, (address)), tokenIn, amount);
            else if (kind == V4) (tokenIn, amount) = _swapV4(abi.decode(hop, (PoolKey)), tokenIn, amount);
            else if (kind == WRAP && tokenIn == address(0)) (tokenIn, amount) = (WNATIVE, _wrap(amount));
            else if (kind == UNWRAP && tokenIn == WNATIVE) (tokenIn, amount) = (address(0), _unwrap(amount));
            else revert BadHop();
        }
        uint256 out = IERC20L(mp.loanToken).balanceOf(address(this));
        if (tokenIn != mp.loanToken || out < repaidAssets + minProfit) revert Unprofitable(out, repaidAssets + minProfit);
        _safeApprove(mp.loanToken, address(MORPHO), repaidAssets);
    }

    function sweep(address token) external {
        if (msg.sender != OWNER) revert NotOwner();
        if (token == address(0)) {
            (bool ok,) = OWNER.call{value: address(this).balance}("");
            require(ok, "eth");
        } else {
            _safeTransfer(token, OWNER, IERC20L(token).balanceOf(address(this)));
        }
    }

    function _wrap(uint256 amount) internal returns (uint256) {
        IWNative(WNATIVE).deposit{value: amount}();
        return amount;
    }

    function _unwrap(uint256 amount) internal returns (uint256) {
        IWNative(WNATIVE).withdraw(amount);
        return amount;
    }

    function _swapV3(address pool, address tokenIn, uint256 amountIn) internal returns (address tokenOut, uint256 amountOut) {
        address t0 = IV3SwapPool(pool).token0();
        bool zeroForOne = tokenIn == t0;
        tokenOut = zeroForOne ? IV3SwapPool(pool).token1() : t0;
        if (!zeroForOne && tokenIn != tokenOut && IV3SwapPool(pool).token1() != tokenIn) revert BadHop();
        activePool = pool;
        (int256 a0, int256 a1) = IV3SwapPool(pool).swap(
            address(this), zeroForOne, int256(amountIn), zeroForOne ? MIN_SQRT_RATIO_PLUS_ONE : MAX_SQRT_RATIO_MINUS_ONE, abi.encode(tokenIn)
        );
        activePool = address(0);
        amountOut = uint256(-(zeroForOne ? a1 : a0));
    }

    function _swapV4(PoolKey memory key, address tokenIn, uint256 amountIn) internal returns (address tokenOut, uint256 amountOut) {
        bool zeroForOne = tokenIn == key.currency0;
        if (!zeroForOne && tokenIn != key.currency1) revert BadHop();
        tokenOut = zeroForOne ? key.currency1 : key.currency0;
        amountOut = abi.decode(POOL_MANAGER.unlock(abi.encode(key, zeroForOne, amountIn)), (uint256));
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        if (msg.sender != address(POOL_MANAGER)) revert NotPool();
        (PoolKey memory key, bool zeroForOne, uint256 amountIn) = abi.decode(data, (PoolKey, bool, uint256));
        int256 delta = POOL_MANAGER.swap(
            key,
            SwapParams(zeroForOne, -int256(amountIn), zeroForOne ? MIN_SQRT_RATIO_PLUS_ONE : MAX_SQRT_RATIO_MINUS_ONE),
            ""
        );
        int128 a0 = int128(delta >> 128);
        int128 a1 = int128(delta);
        (address cIn, address cOut) = zeroForOne ? (key.currency0, key.currency1) : (key.currency1, key.currency0);
        uint256 owed = uint256(int256(-(zeroForOne ? a0 : a1)));
        uint256 got = uint256(int256(zeroForOne ? a1 : a0));
        if (cIn == address(0)) {
            POOL_MANAGER.settle{value: owed}();
        } else {
            POOL_MANAGER.sync(cIn);
            _safeTransfer(cIn, address(POOL_MANAGER), owed);
            POOL_MANAGER.settle();
        }
        POOL_MANAGER.take(cOut, address(this), got);
        return abi.encode(got);
    }

    receive() external payable {}

    /// @dev Handles the swap callback of any v3-style pool (uniswapV3SwapCallback, ramsesV2SwapCallback, ...).
    fallback() external {
        if (msg.sender != activePool || activePool == address(0)) revert NotPool();
        (int256 d0, int256 d1, bytes memory data) = abi.decode(msg.data[4:], (int256, int256, bytes));
        address tokenIn = abi.decode(data, (address));
        _safeTransfer(tokenIn, msg.sender, uint256(d0 > 0 ? d0 : d1));
    }

    function _safeTransfer(address token, address to, uint256 value) internal {
        (bool ok, bytes memory ret) = token.call(abi.encodeWithSelector(IERC20L.transfer.selector, to, value));
        require(ok && (ret.length == 0 || abi.decode(ret, (bool))), "transfer");
    }

    function _safeApprove(address token, address spender, uint256 value) internal {
        (bool ok, bytes memory ret) = token.call(abi.encodeWithSelector(IERC20L.approve.selector, spender, value));
        require(ok && (ret.length == 0 || abi.decode(ret, (bool))), "approve");
    }
}
