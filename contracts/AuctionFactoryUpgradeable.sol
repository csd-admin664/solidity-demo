// SPDX-License-Identifier: MIT
pragma solidity ^0.8.0;

import "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/UUPSUpgradeable.sol";
import "@openzeppelin/contracts/proxy/ERC1967/ERC1967Proxy.sol";

contract AuctionFactoryUpgradeable is Initializable, UUPSUpgradeable {
    address public auctionImplementation;

    address public owner;

    address[] public allAuctions;

    event AuctionCreated(address proxy);

    function initialize(address _auctionImplementation) public initializer {
        auctionImplementation = _auctionImplementation;
        owner = msg.sender;
    }

    function _authorizeUpgrade(
        address newImplementation
    ) internal override onlyOwner {}

    modifier onlyOwner() {
        require(msg.sender == owner, "Not owner");
        _;
    }

    function createAuction(
        address seller,
        address nft,
        uint256 tokenId,
        uint256 startPrice,
        uint256 startTime,
        uint256 endTime
    ) external returns (address) {
        // 数据编码 initialize 参数
        bytes memory data = abi.encodeWithSignature(
            "initialize(address,address,uint256,uint256,uint256,uint256)",
            seller,
            nft,
            tokenId,
            startPrice,
            startTime,
            endTime
        );

        // 创建代理
        ERC1967Proxy proxy = new ERC1967Proxy(auctionImplementation, data);

        allAuctions.push(address(proxy));
        emit AuctionCreated(address(proxy));

        return address(proxy);
    }

    function getAuctions() external view returns (address[] memory) {
        return allAuctions;
    }
}
