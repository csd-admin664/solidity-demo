const {expect} = require("chai");
const {ethers, upgrades} = require("hardhat");


describe("AuctionUpgradeable", function () {
    let auction, nft, owner, seller, buyer1, buyer2;
    let tokenId = 0;
    let usdc, usdcPriceFeed;

    beforeEach(async function () {
        [owner, seller, buyer1, buyer2] = await ethers.getSigners();

        // 部署 NFT 合约
        const NFT = await ethers.getContractFactory("MyNFT");
        nft = await NFT.deploy();
        await nft.waitForDeployment();
        const nftAddress = await nft.getAddress()

        // 铸造 NFT 给 seller
        await nft.connect(owner).mint(seller.address);

        // 部署 ERC20 (USDC)
        const ERC20 = await ethers.getContractFactory("MockERC20");
        usdc = await ERC20.deploy("USDC", "USDC");
        await usdc.waitForDeployment();
        await usdc.mint(buyer1.address, 1000000 * 10 ** 6);
        await usdc.mint(buyer2.address, 1000000 * 10 ** 6);
        const usdcAddress = await usdc.getAddress()

        // 部署 MockPriceFeed
        const PriceFeed = await ethers.getContractFactory("MockPriceFeed");
        usdcPriceFeed = await PriceFeed.deploy(8, 1e8);
        await usdcPriceFeed.waitForDeployment();
        const priceFeedAddress = await usdcPriceFeed.getAddress()


        // 部署拍卖合约
        const Auction = await ethers.getContractFactory("AuctionUpgradeable");
        console.log('NFT 1111111:', nft.address); // 新版 ethers v6
        console.log('NFT 222222:',); // 新版 ethers v6
        const block = await ethers.provider.getBlock("latest");
        const startTime = block.timestamp + 360;
        const endTime = startTime + 3600;
        auction = await upgrades.deployProxy(
            Auction,
            [
                seller.address,
                nftAddress,          // ✅ 注意这里用 .address
                tokenId,
                1,                    // 起拍价 1 USD
                startTime,                    // startTime
                endTime
            ],
            {
                kind: "uups",
                initializer: "initialize",
            }
        );
        await auction.waitForDeployment();
        const auctionAddress = await auction.getAddress()
        await nft.connect(seller).approve(auctionAddress, tokenId);


        // 卖家设置 ERC20 数据源
        await auction.connect(seller).setDataFeed(usdcAddress, priceFeedAddress);

        // 卖家开始拍卖
        await auction.connect(seller).startAuction();
    });

    it("should accept ETH bids", async function () {

        const bidAmount = ethers.parseEther("1");
        await auction.connect(buyer1).bid(ethers.ZeroAddress, bidAmount,{ value: bidAmount });
        expect(await auction.highestBidder()).to.equal(buyer1.address);
        expect(await auction.highestBid()).to.equal(bidAmount);
        expect(await auction.highestCurrency()).to.equal(ethers.ZeroAddress);
    });
    it("should accept USDC bids", async function () {
        const result = await usdcPriceFeed.latestRoundData()
        console.log('result:', result);
        const bidAmount = ethers.parseUnits("1000000", 6); // 2 USDC
        await usdc.connect(buyer1).approve(auction.getAddress(), bidAmount);
        await auction.connect(buyer1).bid(usdc.getAddress(), bidAmount);
        expect(await auction.highestBidder()).to.equal(buyer1.address);
        expect(await auction.highestBid()).to.equal(bidAmount);
        expect(await auction.highestCurrency()).to.equal(await  usdc.getAddress());
        expect(await usdc.balanceOf(auction.getAddress())).to.equal(bidAmount);

    });

});
