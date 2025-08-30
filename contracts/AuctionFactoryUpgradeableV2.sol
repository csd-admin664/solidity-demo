// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.10;

import "./AuctionFactoryUpgradeable.sol";

contract AuctionFactoryUpgradeableV2 is AuctionFactoryUpgradeable {
    function version() public pure returns (string memory) {
        return "V2";
    }
}