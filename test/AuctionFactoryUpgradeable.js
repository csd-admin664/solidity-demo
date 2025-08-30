const { expect } = require("chai");
const { ethers, upgrades } = require("hardhat");

describe("AuctionFactoryUpgradeable", function () {
    let factory;
    let auction;
    let owner;
    let seller;
    let nft;

    beforeEach(async function () {
        [owner, seller] = await ethers.getSigners();

        // 部署 NFT 合约
        const NFT = await ethers.getContractFactory("MyNFT", owner);
        nft = await NFT.deploy();
        await nft.waitForDeployment();
        await nft.connect(owner).mint(seller.address);

        // 部署拍卖逻辑合约（实现合约）
        const Auction = await ethers.getContractFactory("AuctionUpgradeable");
        auction = await Auction.deploy();
        await auction.waitForDeployment();

        // 部署工厂合约（Proxy）
        const Factory = await ethers.getContractFactory("AuctionFactoryUpgradeable");
        factory = await upgrades.deployProxy(
            Factory,
            [auction.target],   // ethers v6 用 target
            {
                kind: "uups",
                initializer: "initialize",
            }
        );
        await factory.waitForDeployment();
    });

    it("should create auction for seller's NFT", async function () {
        const block = await ethers.provider.getBlock("latest");
        const startPrice = ethers.parseEther("0.1");
        const startTime = block.timestamp;
        const endTime = startTime + 3600;

        // 创建拍卖
        const tx = await factory.createAuction(
            seller.address,
            nft.target,   // nft 地址
            1,            // tokenId
            startPrice,
            startTime,
            endTime
        );
        const receipt = await tx.wait();

        const event = receipt.logs
            .map((log) => {
                try {
                    return factory.interface.parseLog(log);
                } catch {
                    return null;
                }
            })
            .filter((e) => e && e.name === "AuctionCreated")[0];

        const auctionAddr = event.args.proxy;
        expect(auctionAddr).to.be.properAddress;

        // 获取拍卖合约实例
        const createdAuction = await ethers.getContractAt("AuctionUpgradeable", auctionAddr);
        expect(await createdAuction.nft()).to.equal(nft.target);
        expect(await createdAuction.tokenId()).to.equal(1n);
        expect(await createdAuction.seller()).to.equal(seller.address);
    });

    it("should upgrade factory to V2", async function () {
        // 部署 V2 工厂
        const FactoryV2 = await ethers.getContractFactory("AuctionFactoryUpgradeableV2");
        const factoryV2 = await upgrades.upgradeProxy(factory.target, FactoryV2);

        // 调用 V2 新方法
        expect(await factoryV2.version()).to.equal("V2");

        // 地址保持不变
        expect(factoryV2.target).to.equal(factory.target);
    });
});
