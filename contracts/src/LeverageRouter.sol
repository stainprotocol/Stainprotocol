// SPDX-License-Identifier: GPL-2.0-or-later
pragma solidity 0.8.19;

import {IMorpho, MarketParams, Id, Position, Market} from "morpho-blue/interfaces/IMorpho.sol";
import {IMorphoFlashLoanCallback} from "morpho-blue/interfaces/IMorphoCallbacks.sol";
import {MarketParamsLib} from "morpho-blue/libraries/MarketParamsLib.sol";

interface IERC20Lev {
    function balanceOf(address) external view returns (uint256);
    function transfer(address, uint256) external returns (bool);
    function transferFrom(address, address, uint256) external returns (bool);
    function approve(address, uint256) external returns (bool);
}

interface IV3PoolLev {
    function token0() external view returns (address);
    function token1() external view returns (address);
    function swap(address recipient, bool zeroForOne, int256 amountSpecified, uint160 sqrtPriceLimitX96, bytes calldata data)
        external
        returns (int256 amount0, int256 amount1);
}

interface IWNativeLev {
    function deposit() external payable;
}

/// @notice One-transaction leverage and deleverage for isolated Morpho markets, using a free Morpho flash loan and
/// v3-style pools. Acts only for msg.sender, who must first call `MORPHO.setAuthorization(this, true)`.
/// Holds no funds between transactions.
contract LeverageRouter is IMorphoFlashLoanCallback {
    using MarketParamsLib for MarketParams;

    uint160 internal constant MIN_SQRT_RATIO_PLUS_ONE = 4295128740;
    uint160 internal constant MAX_SQRT_RATIO_MINUS_ONE = 1461446703485210103287273052203988822378723970341;
    uint8 internal constant OPEN = 1;
    uint8 internal constant CLOSE = 2;

    IMorpho public immutable MORPHO;
    address public immutable WNATIVE;
    address internal user;
    address internal activePool;

    error Busy();
    error NotMorpho();
    error NotPool();
    error Slippage(uint256 out, uint256 min);

    constructor(address morpho, address wnative) {
        MORPHO = IMorpho(morpho);
        WNATIVE = wnative;
    }

    /// @notice Deposits `collIn` collateral (or native value when the collateral is the wrapped native token),
    /// flash-borrows `borrow` loan tokens, swaps them to collateral along `path`, posts everything as collateral
    /// and borrows `borrow` against it to repay the flash loan.
    function open(MarketParams calldata mp, uint256 collIn, uint256 borrow, address[] calldata path, uint256 minCollOut) external payable {
        if (user != address(0)) revert Busy();
        user = msg.sender;
        if (msg.value > 0) {
            require(mp.collateralToken == WNATIVE, "native");
            IWNativeLev(WNATIVE).deposit{value: msg.value}();
            collIn += msg.value;
        }
        if (collIn > msg.value) _safeTransferFrom(mp.collateralToken, msg.sender, address(this), collIn - msg.value);
        MORPHO.flashLoan(mp.loanToken, borrow, abi.encode(OPEN, mp, collIn, path, minCollOut));
        user = address(0);
    }

    /// @notice Repays the whole debt with a flash loan of `flashAmount`, withdraws all collateral, sells
    /// `sellColl` of it along `path` for at least `minLoanOut`, and returns the remaining collateral and loan tokens.
    function close(MarketParams calldata mp, uint256 flashAmount, uint256 sellColl, address[] calldata path, uint256 minLoanOut) external {
        if (user != address(0)) revert Busy();
        user = msg.sender;
        MORPHO.flashLoan(mp.loanToken, flashAmount, abi.encode(CLOSE, mp, sellColl, path, minLoanOut));
        uint256 coll = IERC20Lev(mp.collateralToken).balanceOf(address(this));
        uint256 loan = IERC20Lev(mp.loanToken).balanceOf(address(this));
        if (coll > 0) _safeTransfer(mp.collateralToken, msg.sender, coll);
        if (loan > 0) _safeTransfer(mp.loanToken, msg.sender, loan);
        user = address(0);
    }

    function onMorphoFlashLoan(uint256 assets, bytes calldata data) external {
        if (msg.sender != address(MORPHO) || user == address(0)) revert NotMorpho();
        (uint8 kind, MarketParams memory mp, uint256 amt, address[] memory path, uint256 bound) =
            abi.decode(data, (uint8, MarketParams, uint256, address[], uint256));
        if (kind == OPEN) {
            uint256 out = _swapPath(path, mp.loanToken, assets);
            if (out < bound) revert Slippage(out, bound);
            uint256 total = amt + out;
            _safeApprove(mp.collateralToken, address(MORPHO), total);
            MORPHO.supplyCollateral(mp, total, user, "");
            MORPHO.borrow(mp, assets, 0, user, address(this));
        } else {
            Position memory p = MORPHO.position(mp.id(), user);
            _safeApprove(mp.loanToken, address(MORPHO), type(uint256).max);
            if (p.borrowShares > 0) MORPHO.repay(mp, 0, p.borrowShares, user, "");
            MORPHO.withdrawCollateral(mp, p.collateral, user, address(this));
            if (amt > 0) {
                uint256 out = _swapPath(path, mp.collateralToken, amt);
                if (out < bound) revert Slippage(out, bound);
            }
            uint256 bal = IERC20Lev(mp.loanToken).balanceOf(address(this));
            if (bal < assets) revert Slippage(bal, assets);
            _safeApprove(mp.loanToken, address(MORPHO), 0);
        }
        _safeApprove(mp.loanToken, address(MORPHO), assets);
    }

    function _swapPath(address[] memory path, address tokenIn, uint256 amount) internal returns (uint256) {
        for (uint256 i; i < path.length; ++i) (tokenIn, amount) = _swap(path[i], tokenIn, amount);
        return amount;
    }

    function _swap(address pool, address tokenIn, uint256 amountIn) internal returns (address tokenOut, uint256 amountOut) {
        address t0 = IV3PoolLev(pool).token0();
        bool zeroForOne = tokenIn == t0;
        if (!zeroForOne) require(IV3PoolLev(pool).token1() == tokenIn, "path");
        tokenOut = zeroForOne ? IV3PoolLev(pool).token1() : t0;
        activePool = pool;
        (int256 a0, int256 a1) = IV3PoolLev(pool).swap(
            address(this), zeroForOne, int256(amountIn), zeroForOne ? MIN_SQRT_RATIO_PLUS_ONE : MAX_SQRT_RATIO_MINUS_ONE, abi.encode(tokenIn)
        );
        activePool = address(0);
        amountOut = uint256(-(zeroForOne ? a1 : a0));
    }

    /// @dev Swap callback of any v3-style pool.
    fallback() external {
        if (msg.sender != activePool || activePool == address(0)) revert NotPool();
        (int256 d0, int256 d1, bytes memory data) = abi.decode(msg.data[4:], (int256, int256, bytes));
        _safeTransfer(abi.decode(data, (address)), msg.sender, uint256(d0 > 0 ? d0 : d1));
    }

    function _safeTransfer(address token, address to, uint256 value) internal {
        (bool ok, bytes memory ret) = token.call(abi.encodeWithSelector(IERC20Lev.transfer.selector, to, value));
        require(ok && (ret.length == 0 || abi.decode(ret, (bool))), "transfer");
    }

    function _safeTransferFrom(address token, address from, address to, uint256 value) internal {
        (bool ok, bytes memory ret) = token.call(abi.encodeWithSelector(IERC20Lev.transferFrom.selector, from, to, value));
        require(ok && (ret.length == 0 || abi.decode(ret, (bool))), "transferFrom");
    }

    function _safeApprove(address token, address spender, uint256 value) internal {
        (bool ok, bytes memory ret) = token.call(abi.encodeWithSelector(IERC20Lev.approve.selector, spender, value));
        require(ok && (ret.length == 0 || abi.decode(ret, (bool))), "approve");
    }
}
