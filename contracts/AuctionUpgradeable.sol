// SPDX-License-Identifier: MIT
pragma solidity ^0.8.0;

import "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/UUPSUpgradeable.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import "@openzeppelin/contracts/token/ERC721/IERC721.sol";
import "@openzeppelin/contracts/token/ERC721/IERC721Receiver.sol";
import "hardhat/console.sol";
import {AggregatorV3Interface} from "@chainlink/contracts/src/v0.8/shared/interfaces/AggregatorV3Interface.sol";

contract AuctionUpgradeable is Initializable, UUPSUpgradeable, IERC721Receiver {
    /// @notice safeTransferFrom 会自动回调这个函数
    /// 如果函数返回 selector，说明合约可以接收 NFT
    /// 否则转账会失败，避免 NFT 卡死在合约里
    function onERC721Received(
        address /*operator*/, // 调用 safeTransferFrom 的人（这里通常是 seller）
        address /*from*/, // NFT 的原持有人
        uint256 /*_tokenId*/, // NFT 的编号
        bytes calldata /*data*/ // 额外数据（一般不用）
    ) external pure override returns (bytes4) {
        // 返回固定的 selector 表示“我能接收 NFT”
        return IERC721Receiver.onERC721Received.selector;
    }

    address public seller; // 卖家
    IERC721 public nft; // NFT 合约
    uint256 public tokenId; // NFT 编号
    uint256 public startPrice; // 起拍价 USD
    bool public started; // 拍卖是否开始
    bool public ended; // 拍卖是否结束
    uint256 public startTime; // 拍卖开始时间
    uint256 public endTime; // 拍卖结束时间
    address public highestBidder; // 最高出价者
    uint256 public highestBid; // 最高出价原始货币
    uint256 public highestBidInUSD; // 最高出价的美元价值
    address public highestCurrency; // 最高出价的货币（ETH 或 USDC）
    mapping(address => mapping(address => uint256)) public bids; // 记录每个人的出价

    mapping(address => AggregatorV3Interface) public dataFeeds; // 货币对应的数据源

    // 事件：拍卖开始
    event AuctionStarted(uint256 startTime, uint256 endTime);
    //出价事件
    event BidPlaced(
        address indexed bidder,
        address indexed currency,
        uint256 amount,
        uint256 amountInUsd
    );
    //提款事件
    event Withdrawn(
        address indexed user,
        address indexed currency,
        uint256 amount
    );
    //结束拍卖时间
    event AuctionEnded(
        address indexed winner,
        address indexed currency,
        uint256 amount,
        uint256 amountInUsd
    );

    //构造函数，初始化合约
    function initialize(
        address _seller,
        address _nft,
        uint256 _tokenId,
        uint256 _startPrice,
        uint256 _startTime,
        uint256 _endTime
    ) public initializer {
        seller = _seller; // 合约创建者是卖家
        nft = IERC721(_nft); // 设置 NFT 合约地址
        tokenId = _tokenId; // 设置 NFT 编号
        startPrice = _startPrice; // 设置起拍价
        startTime = _startTime; // 设置拍卖开始时间
        endTime = _endTime; // 设置拍卖结束时间
    }

    // UUPS 升级权限
    function _authorizeUpgrade(
        address newImplementation
    ) internal override onlyOwner {}

    modifier onlyOwner() {
        require(msg.sender == seller, "Not owner");
        _;
    }

    //设置支持的货币和对应的数据源
    function setDataFeed(address currency, address dataFeed) external {
        require(msg.sender == seller, "Only seller can set data feed");
        dataFeeds[currency] = AggregatorV3Interface(dataFeed);
    }

    /**
     * Returns the latest answer.
     */
    function getChainlinkDataFeedLatestAnswer(
        address currency
    ) public view returns (int) {
        // prettier-ignore
        (
            /* uint80 roundId */,
            int256 answer,
            /*uint256 startedAt*/,
            /*uint256 updatedAt*/,
            /*uint80 answeredInRound*/
        ) = dataFeeds[currency].latestRoundData();
        // 使用 console.log 打印价格
//        console.log("The USDC price is: ", answer);
        return answer;
    }

    // 开始拍卖
    function startAuction() external {
        require(msg.sender == seller, "Only seller can start auction");
        require(!started, "Auction already started");
        require(block.timestamp < startTime, "Auction already started");
        require(block.timestamp < endTime, "Auction already ended");
        nft.safeTransferFrom(seller, address(this), tokenId); // 将 NFT 转到合约
        started = true; // 标记拍卖已开始
        startTime = block.timestamp; // 记录开始时间
        emit AuctionStarted(startTime, endTime); // 触发事件
    }

    // 结束拍卖
    function endAuction() external {
        require(msg.sender == seller, "Only seller can end auction");
        require(started, "Auction not started");
        require(!ended, "Auction already ended");
        require(block.timestamp >= endTime, "Auction not ended yet");
        ended = true; // 标记拍卖已结束
        if (highestBidder != address(0)) {
            nft.safeTransferFrom(address(this), highestBidder, tokenId); // 将 NFT 转到最高出价者
            //将最高出价转给卖家
            if (highestCurrency == address(0)) {
                payable(seller).transfer(highestBid); // 如果是 ETH，直接转账
            } else {
                IERC20(highestCurrency).transfer(seller, highestBid); // 如果是 USDC，调用 ERC20 的 transfer
            }
        } else {
            nft.safeTransferFrom(address(this), seller, tokenId); // 没人出价
        }
        emit AuctionEnded(
            highestBidder,
            highestCurrency,
            highestBid,
            highestBidInUSD
        ); // 触发事件
    }

    //拍卖函数
    function bid(address currency, uint256 amount) external payable {
        // 拍卖是否开始
        require(started && !ended && block.timestamp < endTime, "Auction not active");

        uint256 bidInUSD;

        if (currency == address(0)) {
            require(msg.value > 0, "ETH amount must be > 0");
            amount = msg.value;
            bidInUSD = convertUsd(currency, amount);
        } else {
            require(msg.value == 0, "Do not send ETH for ERC20");
            require(amount > 0, "Token amount must be > 0");
            require(dataFeeds[currency] != AggregatorV3Interface(address(0)), "No data feed");
            IERC20 token = IERC20(currency);
            require(token.balanceOf(msg.sender) >= amount, "Insufficient balance");
            require(token.allowance(msg.sender, address(this)) >= amount, "Allowance too low");
            token.transferFrom(msg.sender, address(this), amount);
            console.log("The  amount value is:", amount); // 打印到控制台
            console.log("The  currency value is:", currency); // 打印到控制台



        bidInUSD = convertUsd(currency, amount);
        }

        console.log("The  bidInUSD value is:", bidInUSD); // 打印到控制台
        console.log("The  highestBidInUSD value is:", highestBidInUSD); // 打印到控制台
        console.log("The  startPrice value is:", startPrice); // 打印到控制台
    require(bidInUSD > highestBidInUSD && bidInUSD >=startPrice , "Bid too low");

        if (highestBidder != address(0)) {
            bids[highestBidder][highestCurrency] += highestBid;
        }

        highestBidder = msg.sender;
        highestBid = amount;
        highestCurrency = currency;
        highestBidInUSD = bidInUSD;

        emit BidPlaced(msg.sender, currency, amount, bidInUSD);
    }


    function withdraw(address currency) external {
        uint256 amount = bids[msg.sender][currency];
        if (currency == address(0)) {
            bids[msg.sender][address(0)] = 0; // 避免重入攻击
            payable(msg.sender).transfer(amount); // 转账 ETH
        } else {
            bids[msg.sender][currency] = 0; // 避免重入攻击
            IERC20(currency).transfer(msg.sender, amount); // 转账代币
        }
        emit Withdrawn(msg.sender, currency, amount); // 触发提款事件
    }

    function convertUsd(
        address currency,
        uint256 amount
    ) public view returns (uint256) {
        //ETH 价格
        if (currency == address(0)) {
            int ethPrice = getChainlinkDataFeedLatestAnswer(currency);
            require(ethPrice > 0, "Invalid ETH price");
            return (amount * uint256(ethPrice)) / 10 ** 18; // Chainlink 返回的价格有 8 位小数
        } else {
            //USDC 价格
            int usdcPrice = getChainlinkDataFeedLatestAnswer(currency);
            //获取 token decimals
            uint8 tokenDecimals = IERC20Metadata(currency).decimals();
            // 计算: (amount / 10^tokenDecimals) * price
            return (amount * uint256(usdcPrice)) / (10 ** tokenDecimals);
        }
    }
}
