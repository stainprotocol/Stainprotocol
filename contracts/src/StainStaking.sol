// SPDX-License-Identifier: GPL-2.0-or-later
pragma solidity 0.8.19;

interface IERC20S {
    function transfer(address, uint256) external returns (bool);
    function transferFrom(address, address, uint256) external returns (bool);
    function balanceOf(address) external view returns (uint256);
}

/// @notice Stake STAIN, earn USDT0. Synthetix StakingRewards model: no lock, rewards stream every second
///         over `rewardsDuration` after the owner funds a period with `notifyRewardAmount`.
contract StainStaking {
    IERC20S public immutable stakingToken;
    IERC20S public immutable rewardsToken;

    address public owner;
    address public pendingOwner;

    uint256 public periodFinish;
    /// @notice Reward tokens per second, scaled by 1e18 so 6-decimal rewards don't lose dust to rounding.
    uint256 public rewardRate;
    uint256 public rewardsDuration = 7 days;
    uint256 public lastUpdateTime;
    uint256 public rewardPerTokenStored;
    uint256 public totalSupply;

    mapping(address => uint256) public balanceOf;
    mapping(address => uint256) public userRewardPerTokenPaid;
    mapping(address => uint256) public rewards;

    uint256 private locked = 1;

    event Staked(address indexed user, uint256 amount);
    event Withdrawn(address indexed user, uint256 amount);
    event RewardPaid(address indexed user, uint256 reward);
    event RewardAdded(uint256 reward, uint256 periodFinish);
    event RewardsDurationUpdated(uint256 duration);
    event OwnershipTransferStarted(address indexed previousOwner, address indexed newOwner);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);

    error NotOwner();
    error ZeroAmount();
    error Reentrancy();
    error PeriodActive();
    error RewardTooHigh();
    error ProtectedToken();
    error TransferFailed();

    constructor(address _stakingToken, address _rewardsToken, address _owner) {
        stakingToken = IERC20S(_stakingToken);
        rewardsToken = IERC20S(_rewardsToken);
        owner = _owner;
        emit OwnershipTransferred(address(0), _owner);
    }

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    modifier nonReentrant() {
        if (locked != 1) revert Reentrancy();
        locked = 2;
        _;
        locked = 1;
    }

    modifier updateReward(address account) {
        rewardPerTokenStored = rewardPerToken();
        // While nobody is staked the clock stays put, so the next staker or the next funding picks those rewards up.
        if (totalSupply > 0) lastUpdateTime = lastTimeRewardApplicable();
        if (account != address(0)) {
            rewards[account] = earned(account);
            userRewardPerTokenPaid[account] = rewardPerTokenStored;
        }
        _;
    }

    function lastTimeRewardApplicable() public view returns (uint256) {
        return block.timestamp < periodFinish ? block.timestamp : periodFinish;
    }

    /// @notice Scaled by 1e36 (1e18 from `rewardRate` plus 1e18 here) so short intervals over a large stake don't round to zero.
    function rewardPerToken() public view returns (uint256) {
        if (totalSupply == 0) return rewardPerTokenStored;
        return rewardPerTokenStored + ((lastTimeRewardApplicable() - lastUpdateTime) * rewardRate * 1e18) / totalSupply;
    }

    function earned(address account) public view returns (uint256) {
        return (balanceOf[account] * (rewardPerToken() - userRewardPerTokenPaid[account])) / 1e36 + rewards[account];
    }

    function getRewardForDuration() external view returns (uint256) {
        return (rewardRate * rewardsDuration) / 1e18;
    }

    function stake(uint256 amount) external nonReentrant updateReward(msg.sender) {
        if (amount == 0) revert ZeroAmount();
        uint256 before = stakingToken.balanceOf(address(this));
        _pull(stakingToken, msg.sender, amount);
        amount = stakingToken.balanceOf(address(this)) - before;
        totalSupply += amount;
        balanceOf[msg.sender] += amount;
        emit Staked(msg.sender, amount);
    }

    function withdraw(uint256 amount) public nonReentrant updateReward(msg.sender) {
        if (amount == 0) revert ZeroAmount();
        totalSupply -= amount;
        balanceOf[msg.sender] -= amount;
        _push(stakingToken, msg.sender, amount);
        emit Withdrawn(msg.sender, amount);
    }

    function getReward() public nonReentrant updateReward(msg.sender) {
        uint256 reward = rewards[msg.sender];
        if (reward > 0) {
            rewards[msg.sender] = 0;
            _push(rewardsToken, msg.sender, reward);
            emit RewardPaid(msg.sender, reward);
        }
    }

    function exit() external {
        withdraw(balanceOf[msg.sender]);
        getReward();
    }

    /// @notice Pulls `reward` from the caller and streams it over `rewardsDuration`, rolling over anything not yet streamed to stakers.
    function notifyRewardAmount(uint256 reward) external onlyOwner nonReentrant updateReward(address(0)) {
        _pull(rewardsToken, msg.sender, reward);
        uint256 unpaid = lastUpdateTime < periodFinish ? (periodFinish - lastUpdateTime) * rewardRate : 0;
        rewardRate = (reward * 1e18 + unpaid) / rewardsDuration;
        uint256 held = rewardsToken.balanceOf(address(this));
        if (address(rewardsToken) == address(stakingToken)) held -= totalSupply;
        if (rewardRate > (held * 1e18) / rewardsDuration) revert RewardTooHigh();
        lastUpdateTime = block.timestamp;
        periodFinish = block.timestamp + rewardsDuration;
        emit RewardAdded(reward, periodFinish);
    }

    function setRewardsDuration(uint256 duration) external onlyOwner {
        if (block.timestamp <= periodFinish) revert PeriodActive();
        if (duration == 0) revert ZeroAmount();
        rewardsDuration = duration;
        emit RewardsDurationUpdated(duration);
    }

    /// @notice Rescue tokens sent here by mistake. Stake and reward tokens can never be pulled.
    function recoverERC20(address token, uint256 amount) external onlyOwner {
        if (token == address(stakingToken) || token == address(rewardsToken)) revert ProtectedToken();
        _push(IERC20S(token), owner, amount);
    }

    function transferOwnership(address next) external onlyOwner {
        pendingOwner = next;
        emit OwnershipTransferStarted(owner, next);
    }

    function acceptOwnership() external {
        if (msg.sender != pendingOwner) revert NotOwner();
        emit OwnershipTransferred(owner, msg.sender);
        owner = msg.sender;
        pendingOwner = address(0);
    }

    function _pull(IERC20S t, address from, uint256 amount) private {
        (bool ok, bytes memory d) = address(t).call(abi.encodeCall(IERC20S.transferFrom, (from, address(this), amount)));
        if (!ok || (d.length != 0 && !abi.decode(d, (bool)))) revert TransferFailed();
    }

    function _push(IERC20S t, address to, uint256 amount) private {
        (bool ok, bytes memory d) = address(t).call(abi.encodeCall(IERC20S.transfer, (to, amount)));
        if (!ok || (d.length != 0 && !abi.decode(d, (bool)))) revert TransferFailed();
    }
}
